import { homedir } from 'node:os'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { parse } from 'smol-toml'

const root = () => join(homedir(), '.cc-switch')
const agentKeys = { claude: 'currentProviderClaude', codex: 'currentProviderCodex' }

async function readStore(directory, read) {
  let db
  try {
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(join(directory, 'cc-switch.db'), { readOnly: true })
    return read(db)
  } catch {
    throw new Error('无法读取 CC Switch，请检查本机数据库或选择「使用原有登录」')
  } finally {
    db?.close()
  }
}

function selection(row) {
  return createHash('sha256').update(JSON.stringify([row.app_type, row.id])).digest('hex')
}

export function validEndpoint(value) {
  if (typeof value !== 'string' || !/^https?:\/\/[a-z0-9][a-z0-9.:-]*(?:\/[a-z0-9._/-]*)?$/i.test(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname)
  } catch { return false }
}

export const efforts = ['minimal', 'low', 'medium', 'high', 'xhigh']
export const claudeModels = {
  haiku: 'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  sonnet: 'ANTHROPIC_DEFAULT_SONNET_MODEL',
  opus: 'ANTHROPIC_DEFAULT_OPUS_MODEL',
}

function present(value) {
  return typeof value === 'string' && value.trim() && !/[\0\r\n]/.test(value) && value !== 'PROXY_MANAGED'
}

// Import only provider routing fields. Never apply hooks, tools, shell settings or arbitrary env.
export function launchOptions(row) {
  try {
    const settings = JSON.parse(row.settings_config)
    const meta = JSON.parse(row.meta || '{}') || {}
    if (row.app_type === 'claude') {
      const source = settings.env
      if (meta.apiFormat && meta.apiFormat !== 'anthropic' || !validEndpoint(source.ANTHROPIC_BASE_URL)) return null
      const token = source.ANTHROPIC_AUTH_TOKEN
      const key = source.ANTHROPIC_API_KEY
      if (!!present(token) === !!present(key)) return null
      const env = {
        ANTHROPIC_BASE_URL: source.ANTHROPIC_BASE_URL,
        ANTHROPIC_AUTH_TOKEN: present(token) ? token : '',
        ANTHROPIC_API_KEY: present(key) ? key : '',
      }
      for (const field of ['ANTHROPIC_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL',
        'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL']) {
        if (present(source[field])) env[field] = source[field]
      }
      return { env, args: [] }
    }
    const config = parse(settings.config)
    const provider = config.model_providers?.[config.model_provider]
    const key = settings.auth?.OPENAI_API_KEY
    if (row.app_type !== 'codex' || !present(key) || !validEndpoint(provider?.base_url) || provider.wire_api !== 'responses' ||
        provider.http_headers || provider.env_http_headers || provider.query_params || provider.auth ||
        provider.experimental_bearer_token || !present(config.model) || !/^[a-zA-Z0-9._:/-]+$/.test(config.model)) return null
    // Use literal TOML strings without shell metacharacters, including through Windows npm shims.
    const overrides = {
      model_provider: 'hangar_cc',
      model: config.model,
      'model_providers.hangar_cc.name': 'CC-Switch',
      'model_providers.hangar_cc.base_url': provider.base_url,
      'model_providers.hangar_cc.wire_api': 'responses',
      'model_providers.hangar_cc.env_key': 'HANGAR_CODEX_KEY',
    }
    if (efforts.includes(config.model_reasoning_effort)) overrides.model_reasoning_effort = config.model_reasoning_effort
    return {
      env: { HANGAR_CODEX_KEY: key },
      args: Object.entries(overrides).flatMap(([name, value]) => ['-c', name + "='" + value + "'"]),
    }
  } catch {
    return null
  }
}

// The legacy list exposes only metadata. The manager may additionally request
// safe template fields; never return arbitrary settings or credential-bearing URL paths.
function template(row, launch) {
  if (!launch) return {}
  const settings = JSON.parse(row.settings_config)
  const claude = row.app_type === 'claude'
  const cfg = claude ? settings.env : parse(settings.config)
  const endpoint = claude ? cfg.ANTHROPIC_BASE_URL : cfg.model_providers[cfg.model_provider].base_url
  const model = claude ? cfg.ANTHROPIC_MODEL : cfg.model
  const data = {}
  if (/^\/(?:v1\/?)?$/.test(new URL(endpoint).pathname)) data.endpoint = endpoint
  if (/^[a-zA-Z0-9._:/-]{1,160}$/.test(model || '')) data.model = model
  if (claude) {
    data.auth = launch.env.ANTHROPIC_API_KEY ? 'api-key' : 'bearer'
    for (const [alias, variable] of Object.entries(claudeModels)) {
      if (/^[a-zA-Z0-9._:/-]{1,160}$/.test(cfg[variable] || '')) data[alias] = cfg[variable]
    }
  } else if (efforts.includes(cfg.model_reasoning_effort)) data.effort = cfg.model_reasoning_effort
  return data
}

export async function listProfiles(directory = root(), withTemplates = false) {
  let prefs = {}
  try { prefs = JSON.parse(await readFile(join(directory, 'settings.json'), 'utf8')) } catch { /* DB fallback */ }
  return readStore(directory, db => {
    const rows = db.prepare("SELECT id, app_type, name, is_current, settings_config, meta FROM providers WHERE app_type IN ('claude','codex') ORDER BY sort_index IS NULL, sort_index, name").all()
    return rows.map(row => {
      const current = prefs?.[agentKeys[row.app_type]]
      const launch = launchOptions(row)
      return {
        id: selection(row), agent: row.app_type, name: row.name,
        current: current ? row.id === current : !!row.is_current,
        available: !!launch,
        ...(withTemplates ? template(row, launch) : {}),
      }
    })
  })
}

export async function profileOptions(agent, id, directory = root()) {
  const result = await readStore(directory, db => {
    const row = db.prepare('SELECT id, app_type FROM providers WHERE app_type = ?').all(agent)
      .find(item => selection(item) === id)
    if (!row) return null
    return launchOptions(db.prepare('SELECT app_type, settings_config, meta FROM providers WHERE app_type = ? AND id = ?').get(agent, row.id))
  })
  if (!result) throw new Error('所选 CC Switch 配置不可用，请刷新后重选或选择「使用原有登录」')
  return result
}
