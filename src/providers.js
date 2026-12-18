import { execFile } from 'node:child_process'
import { access, copyFile, mkdir, readdir, readFile, rename, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises'
import { join, isAbsolute, basename } from 'node:path'
import { homedir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { claudeModels, efforts, launchOptions, listProfiles, profileOptions, validEndpoint } from './cc-switch.js'

const windows = process.platform === 'win32'
const storage = () => join(homedir(), '.dsh', 'dsh-uat')
const filename = 'providers-v1.json'
const supported = agent => ['claude', 'codex', 'opencode', 'pi', 'qwen'].includes(agent)
const allProtocols = ['openai-chat', 'openai-responses', 'anthropic']
const defaultProtocol = agent => agent === 'claude' ? 'anthropic' : agent === 'codex' ? 'openai-responses' : 'openai-chat'
const protocolOf = (agent, value) => allProtocols.includes(value) ? value : defaultProtocol(agent)

function powershell(script, input = '', timeout = 30000) {
  const command = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise((resolve, reject) => {
    const child = execFile(command, ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; " + script],
      { windowsHide: true, timeout, maxBuffer: 65536 }, (err, stdout) => {
        if (err) reject(new Error('Windows 本地服务不可用，请重试'))
        else resolve(stdout.trim())
      })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

async function protect(value, decrypt = false) {
  if (!windows) throw new Error('当前系统不支持本地配置加密')
  const input = decrypt ? value : Buffer.from(value, 'utf8').toString('base64')
  const script = 'Add-Type -AssemblyName System.Security; $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd()); ' +
    '$result = [Security.Cryptography.ProtectedData]::' + (decrypt ? 'Unprotect' : 'Protect') +
    '($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
    '[Console]::Write([Convert]::ToBase64String($result))'
  let result
  try { result = await powershell(script, input) }
  catch { result = await powershell(script, input) }
  if (!result) throw new Error('无法读取本机密钥，请重新输入')
  return decrypt ? Buffer.from(result, 'base64').toString('utf8') : result
}

let installed
export async function findSwitch() {
  if (!windows) return null
  if (installed && await access(installed).then(() => true, () => false)) return installed
  const exe = await powershell(String.raw`
    $roots = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
               'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
               'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
    foreach ($app in Get-ItemProperty -Path $roots -ErrorAction SilentlyContinue) {
      if ($app.DisplayName -eq 'CC Switch' -and $app.InstallLocation) {
        $file = Join-Path $app.InstallLocation 'cc-switch.exe'
        if (Test-Path -LiteralPath $file -PathType Leaf) { [Console]::Write($file); break }
      }
    }
  `).catch(() => '')
  installed = isAbsolute(exe) && basename(exe).toLowerCase() === 'cc-switch.exe' ? exe : null
  return installed
}

const decryptedKeys = new Map()

async function decryptRowKey(row) {
  const cacheKey = row.agent + '\0' + row.id + '\0' + row.encrypted
  if (decryptedKeys.has(cacheKey)) return decryptedKeys.get(cacheKey)
  const value = await protect(row.encrypted, true)
  if (decryptedKeys.size >= 64) decryptedKeys.clear()
  decryptedKeys.set(cacheKey, value)
  return value
}

async function localRows() {
  try {
    const rows = JSON.parse(await readFile(join(storage(), filename), 'utf8'))
    if (!Array.isArray(rows) || !rows.every(row => supported(row?.agent) && (typeof row.encrypted === 'string' || row.needsKey === true))) throw new Error()
    return rows
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw new Error('本地服务商文件无法读取，原文件已保留')
  }
}

function visible({ id, agent, name, endpoint, model, auth, sonnet, haiku, opus, effort, needsKey, protocol }) {
  const pending = needsKey === true
  const resolved = protocolOf(agent, protocol)
  return { id, agent, name, endpoint, model, protocol: resolved, local: true, available: !pending, needsKey: pending,
    ...(agent === 'claude' || resolved === 'anthropic' ? { auth: auth || 'bearer', sonnet, haiku, opus } : { effort }) }
}

export async function providers() {
  const app = findSwitch()
  const notes = []
  const local = await localRows().catch(error => { notes.push(error.message); return [] })
  let profiles = []
  try {
    await access(join(homedir(), '.cc-switch', 'cc-switch.db'))
    profiles = await listProfiles(undefined, true)
  } catch (error) {
    if (error.code !== 'ENOENT') notes.push('CC Switch 配置暂时无法读取。')
  }
  return { profiles: [...local.map(visible), ...profiles], canSave: windows,
    canOpen: !!(await app), hasSwitchProfiles: profiles.length > 0, notes }
}

function validate({ name, endpoint, model, agent, auth, haiku, sonnet, opus, effort, protocol }) {
  if (!supported(agent)) throw new Error('请选择智能体')
  if (!name || name.length > 64 || /[\0\r\n]/.test(name)) throw new Error('请填写服务商名称')
  if (protocol && !allProtocols.includes(protocol)) throw new Error('请选择有效的接口协议')
  if (!validEndpoint(endpoint) || endpoint.length > 500) throw new Error('请输入有效的 HTTP(S) 接口地址，建议使用 HTTPS')
  if (/\/(?:v1\/)?(?:responses|messages|chat\/completions)\/?$/i.test(endpoint)) throw new Error('请填写接口根地址，去掉末尾的消息或响应路径')
  const models = agent === 'claude' ? [model, haiku, sonnet, opus] : [model]
  if (!model || models.some(value => value && (typeof value !== 'string' || !/^[a-zA-Z0-9._:/-]{1,160}$/.test(value)))) {
    throw new Error('请填写有效的模型 ID')
  }
  if ((agent === 'claude' || protocol === 'anthropic') && auth && !['bearer', 'api-key'].includes(auth)) throw new Error('请选择有效的鉴权方式')
  if (agent === 'codex' && effort && !efforts.includes(effort)) throw new Error('请选择有效的推理强度')
}

export async function changeProvider(args, remove = false) {
  const rows = await localRows()
  const index = rows.findIndex(row => row.id === args.id && row.agent === args.agent)
  if ((remove || args.id) && index < 0) throw new Error('服务商已移除，请刷新')
  let row
  if (remove) rows.splice(index, 1)
  else {
    const field = key => typeof args[key] === 'string' ? args[key].trim() : ''
    const requestedProtocol = field('protocol')
    if (requestedProtocol && !allProtocols.includes(requestedProtocol)) throw new Error('请选择有效的接口协议')
    row = { agent: args.agent, id: args.id || 'local:' + randomUUID(),
      name: field('name'), endpoint: field('endpoint'), model: field('model'),
      protocol: requestedProtocol || (index >= 0 ? protocolOf(args.agent, rows[index]?.protocol) : defaultProtocol(args.agent)) }
    if (row.agent === 'claude' || row.protocol === 'anthropic') {
      row.auth = field('auth') || 'bearer'
      for (const alias of Object.keys(claudeModels)) if (field(alias)) row[alias] = field(alias)
    } else if (field('effort')) row.effort = field('effort')
    validate(row)
    if (rows.some(item => item.agent === row.agent && item.id !== row.id && item.name.toLowerCase() === row.name.toLowerCase())) {
      throw new Error('该智能体已有同名本地配置，请更换名称')
    }
    const key = field('apiKey')
    if (!key && (index < 0 || rows[index].endpoint !== row.endpoint || rows[index].needsKey || !rows[index].encrypted)) throw new Error('首次配置或修改接口地址时，请重新填写 API Key')
    if (key.length > 8192 || /[\0\s]/.test(key) || key === 'PROXY_MANAGED') throw new Error('请填写不含空格和前缀的密钥')
    row.encrypted = key ? await protect(key) : rows[index].encrypted
    if (index < 0) rows.push(row)
    else rows[index] = row
  }
  await saveLocalRows(rows)
  return row ? visible(row) : { removed: true }
}

async function saveLocalRows(rows) {
  const folder = storage()
  const temp = join(folder, randomUUID() + '.tmp')
  try {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeFile(temp, JSON.stringify(rows), { flag: 'wx', mode: 0o600 })
    await rename(temp, join(folder, filename))
  } catch {
    await unlink(temp).catch(() => {})
    throw new Error('无法保存本地服务商，请重试')
  }
}

export async function exportProviderMetadata() {
  const rows = await localRows()
  return { providers: rows.map(({ encrypted, ...rest }) => rest).map(({ agent, name, endpoint, model, auth, sonnet, haiku, opus, effort, protocol }) =>
    ({ agent, name, endpoint, model, protocol: protocolOf(agent, protocol), ...(auth ? { auth } : {}), ...(sonnet ? { sonnet } : {}), ...(haiku ? { haiku } : {}),
      ...(opus ? { opus } : {}), ...(effort ? { effort } : {}) })) }
}

export async function importProviderMetadata(args = {}) {
  const incoming = Array.isArray(args?.providers) ? args.providers.slice(0, 100) : []
  const rows = await localRows()
  let imported = 0, skipped = 0
  for (const item of incoming) {
    try {
      if (!item || typeof item !== 'object') { skipped++; continue }
      const agent = String(item.agent || '')
      const row = { agent, id: 'local:' + randomUUID(), name: String(item.name || '').trim().slice(0, 64),
        endpoint: String(item.endpoint || '').trim().slice(0, 500), model: String(item.model || '').trim().slice(0, 160),
        protocol: protocolOf(agent, typeof item.protocol === 'string' ? item.protocol : '') }
      if (agent === 'claude' || row.protocol === 'anthropic') {
        row.auth = item.auth === 'api-key' ? 'api-key' : 'bearer'
        for (const alias of ['sonnet', 'haiku', 'opus']) {
          const value = typeof item[alias] === 'string' ? item[alias].trim().slice(0, 160) : ''
          if (value) row[alias] = value
        }
      } else if (typeof item.effort === 'string' && item.effort) row.effort = item.effort
      validate(row)
      if (rows.some(existing => existing.agent === row.agent && existing.name.toLowerCase() === row.name.toLowerCase())) { skipped++; continue }
      row.needsKey = true
      rows.push(row); imported++
    } catch { skipped++ }
  }
  if (imported) await saveLocalRows(rows)
  return { imported, skipped }
}

// Pi reads custom providers from <agentDir>/models.json. Build a small profile
// directory that links the user's existing settings/sessions and overlays only
// the dsh-Uat provider, without editing the user's own models.json.
async function exists(path) {
  return access(path).then(() => true, () => false)
}

async function prunePiProfiles(keepName) {
  const folder = join(storage(), 'provider-profiles')
  let entries = []
  try { entries = await readdir(folder, { withFileTypes: true }) } catch { return }
  const cutoff = Date.now() - 7 * 24 * 60 * 60_000
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('pi-') || entry.name === keepName) continue
    const path = join(folder, entry.name)
    const info = await stat(path).catch(() => null)
    if (info && info.mtimeMs < cutoff) await rm(path, { recursive: true, force: true }).catch(() => {})
  }
}

async function preparePiProfile(id, model, endpoint, key, protocol = 'openai-chat') {
  const source = process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent')
  const safeId = String(id).replace(/[^a-zA-Z0-9-]/g, '').slice(-60) || 'profile'
  const name = 'pi-' + safeId
  const target = join(storage(), 'provider-profiles', name)
  let existing = {}
  try {
    const raw = await readFile(join(source, 'models.json'), 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) existing = parsed
  } catch (error) {
    if (error?.code !== 'ENOENT') throw new Error('Pi 的 models.json 无法解析，无法注入服务商配置')
  }
  const providers = existing.providers && typeof existing.providers === 'object' && !Array.isArray(existing.providers)
    ? { ...existing.providers } : {}
  const api = protocol === 'anthropic' ? 'anthropic-messages' : protocol === 'openai-responses' ? 'openai-responses' : 'openai-completions'
  providers['dsh-uat'] = {
    name: 'dsh-Uat', baseUrl: endpoint, apiKey: key, api,
    models: [{ id: model, name: model }],
  }
  await mkdir(target, { recursive: true, mode: 0o700 })
  let entries = []
  try { entries = await readdir(source, { withFileTypes: true }) } catch { /* new Pi install */ }
  for (const entry of entries) {
    if (entry.name === 'models.json') continue
    const from = join(source, entry.name)
    const to = join(target, entry.name)
    try {
      if (entry.isDirectory()) {
        if (!(await exists(to))) await symlink(from, to, process.platform === 'win32' ? 'junction' : 'dir')
      } else if (entry.isFile()) {
        // Refresh copied settings/credentials on every launch.
        await copyFile(from, to)
      }
    } catch { /* optional entry */ }
  }
  const sessionsTarget = join(target, 'sessions')
  if (!(await exists(sessionsTarget))) {
    const sessionsSource = join(source, 'sessions')
    await mkdir(sessionsSource, { recursive: true })
    try { await symlink(sessionsSource, sessionsTarget, process.platform === 'win32' ? 'junction' : 'dir') } catch { /* fallback below */ }
  }
  const temp = join(target, 'models.json.' + randomUUID() + '.tmp')
  try {
    await writeFile(temp, JSON.stringify({ ...existing, providers }, null, 2), { flag: 'wx', mode: 0o600 })
    await rename(temp, join(target, 'models.json'))
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw new Error('无法写入 Pi 服务商配置：' + (error?.message || String(error)))
  }
  void prunePiProfiles(name)
  return target
}

export async function localOptions(agent, id) {
  const row = (await localRows()).find(r => r.agent === agent && r.id === id)
  if (!row) throw new Error('所选本地配置已移除，请重选')
  if (row.needsKey || !row.encrypted) throw new Error('该服务商需要重新填写 API Key')
  validate(row)
  const protocol = protocolOf(agent, row.protocol)
  const key = await decryptRowKey(row)
  let settings
  if (agent === 'claude') {
    const env = { ANTHROPIC_BASE_URL: row.endpoint, ANTHROPIC_MODEL: row.model }
    env[row.auth === 'api-key' ? 'ANTHROPIC_API_KEY' : 'ANTHROPIC_AUTH_TOKEN'] = key
    for (const [alias, variable] of Object.entries(claudeModels)) if (row[alias]) env[variable] = row[alias]
    settings = { env }
  } else if (agent === 'opencode') {
    const npm = protocol === 'anthropic' ? '@ai-sdk/anthropic' : protocol === 'openai-responses' ? '@ai-sdk/openai' : '@ai-sdk/openai-compatible'
    const content = {
      provider: {
        'dsh-uat': {
          npm,
          name: 'dsh-Uat',
          options: { baseURL: row.endpoint, apiKey: key },
          models: { [row.model]: { name: row.model } },
        },
      },
    }
    return { env: { OPENCODE_CONFIG_CONTENT: JSON.stringify(content) }, args: ['-m', 'dsh-uat/' + row.model] }
  } else if (agent === 'pi') {
    const profileDir = await preparePiProfile(row.id, row.model, row.endpoint, key, protocol)
    return { env: { PI_CODING_AGENT_DIR: profileDir }, args: ['--provider', 'dsh-uat', '--model', row.model] }
  } else if (agent === 'qwen') {
    return {
      env: { OPENAI_API_KEY: key, OPENAI_BASE_URL: row.endpoint, OPENAI_MODEL: row.model },
      args: [],
    }
  } else {
    const config = ['model_provider="local"', 'model="' + row.model + '"']
    if (row.effort) config.push('model_reasoning_effort="' + row.effort + '"')
    config.push('[model_providers.local]', 'wire_api="responses"', 'base_url="' + row.endpoint + '"')
    settings = { auth: { OPENAI_API_KEY: key }, config: config.join('\n') }
  }
  const options = launchOptions({ app_type: agent, settings_config: JSON.stringify(settings) })
  if (!options) throw new Error('本地服务商配置不完整，请重新编辑')
  return options
}

const maxModelBody = 4_000_000
const modelCache = new Map()
const modelCacheTtl = 5 * 60_000

function modelUrls(agent, endpoint) {
  const base = endpoint.replace(/\/+$/, '')
  const urls = []
  const addBase = value => {
    const clean = value.replace(/\/+$/, '')
    if (!clean) return
    if (/\/v1$/i.test(clean)) urls.push(clean + '/models')
    else { urls.push(clean + '/v1/models'); urls.push(clean + '/models') }
  }
  // Anthropic-compatible endpoints (e.g. DeepSeek /anthropic, Kimi /anthropic)
  // mount Messages under /anthropic, while the model list usually lives at the provider root.
  if (/\/anthropic$/i.test(base)) addBase(base.replace(/\/anthropic$/i, ''))
  addBase(base)
  return [...new Set(urls)]
}

function modelIds(payload) {
  const rows = Array.isArray(payload) ? payload
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.models) ? payload.models : []
  const ids = new Set()
  for (const row of rows) {
    const id = typeof row === 'string' ? row
      : row && typeof row === 'object' ? (row.id ?? row.name ?? row.model) : ''
    if (typeof id === 'string' && /^[a-zA-Z0-9._:\/-]{1,160}$/.test(id)) ids.add(id)
  }
  return [...ids].sort((a, b) => a.localeCompare(b))
}

function modelHttpError(status) {
  if (status === 401) return '鉴权失败（401）：请检查 API Key 或鉴权方式'
  if (status === 403) return '没有权限读取模型列表（403）：请检查密钥权限'
  if (status === 404) return '接口地址不正确或该服务不支持模型列表（404）'
  if (status === 429) return '请求过于频繁（429），请稍后重试'
  return '服务商返回错误（HTTP ' + status + '）'
}

function codexBaseUrl(args = []) {
  for (const arg of args) {
    const match = String(arg).match(/^model_providers\.dsh_uat\.base_url='([^']+)'$/)
    if (match) return match[1]
  }
  return ''
}

async function resolveCredential(args = {}) {
  const agent = String(args?.agent || '')
  if (!supported(agent)) throw new Error('不支持该智能体的服务商配置')
  let endpoint = typeof args.endpoint === 'string' ? args.endpoint.trim() : ''
  let key = typeof args.apiKey === 'string' ? args.apiKey.trim() : ''
  let auth = (agent === 'claude' || args.protocol === 'anthropic') && args.auth === 'api-key' ? 'api-key' : 'bearer'
  let protocol = protocolOf(agent, typeof args.protocol === 'string' ? args.protocol : '')
  if (typeof args.id === 'string' && args.id) {
    if (args.id.startsWith('local:')) {
      const row = (await localRows()).find(item => item.agent === agent && item.id === args.id)
      if (row) {
        if (!endpoint) endpoint = row.endpoint
        if (!key && row.endpoint === endpoint) {
          if (row.needsKey || !row.encrypted) throw new Error('该服务商需要重新填写 API Key')
          key = await decryptRowKey(row)
        }
        if (!args.protocol) protocol = protocolOf(agent, row.protocol)
        if ((agent === 'claude' || protocol === 'anthropic') && !args.auth && row.auth) auth = row.auth === 'api-key' ? 'api-key' : 'bearer'
      }
    } else if (/^[a-f0-9]{64}$/.test(args.id)) {
      try {
        const options = await profileOptions(agent, args.id)
        if (!endpoint) endpoint = agent === 'claude' ? (options.env?.ANTHROPIC_BASE_URL || '') : codexBaseUrl(options.args)
        if (!key) key = agent === 'claude'
          ? (options.env?.ANTHROPIC_API_KEY || options.env?.ANTHROPIC_AUTH_TOKEN || '')
          : (options.env?.DSH_UAT_CODEX_KEY || '')
        if (agent === 'claude' && !args.auth) auth = options.env?.ANTHROPIC_API_KEY ? 'api-key' : 'bearer'
      } catch {
        throw new Error('所选服务商配置不可用，请刷新后重试')
      }
    }
  }
  return { agent, endpoint, key, auth, protocol }
}

export async function listModels(args = {}, request = fetch) {
  const startedAt = Date.now()
  const agent = String(args?.agent || '')
  if (!supported(agent)) throw new Error('仅支持 Claude Code 和 Codex 服务商')
  const credential = await resolveCredential(args)
  const endpoint = credential.endpoint, key = credential.key, auth = credential.auth
  if (!validEndpoint(endpoint)) throw new Error('请先填写有效的接口地址')
  if (!key) throw new Error('请先填写 API Key，再获取模型列表')
  if (key.length > 8192 || /\s/.test(key)) throw new Error('请填写不含空格的密钥')
  const cacheKey = agent + '|' + credential.protocol + '|' + endpoint + '|' + auth + '|' + createHash('sha256').update(key).digest('hex')
  const cached = modelCache.get(cacheKey)
  if (cached && Date.now() - cached.at < modelCacheTtl) {
    return { models: [...cached.models], latencyMs: cached.latencyMs, cached: true }
  }
  const headers = { Accept: 'application/json' }
  if (agent === 'claude' || credential.protocol === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01'
    if (auth === 'api-key') headers['x-api-key'] = key
    else headers['Authorization'] = 'Bearer ' + key
  } else headers['Authorization'] = 'Bearer ' + key
  let lastError
  for (const url of modelUrls(agent, endpoint)) {
    let response
    try {
      response = await request(url, { method: 'GET', headers, redirect: 'follow', signal: AbortSignal.timeout(12000) })
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new Error('连接超时，请检查接口地址或网络')
      const code = error?.cause?.code || error?.code
      throw new Error('无法连接接口地址' + (code ? '（' + code + '）' : '') + '，请检查地址或网络')
    }
    if (response.status === 404 || response.status === 405) { lastError = new Error(modelHttpError(response.status)); continue }
    if (!response.ok) throw new Error(modelHttpError(response.status))
    const declared = Number(response.headers?.get?.('content-length') || 0)
    if (declared > maxModelBody) throw new Error('模型列表响应过大')
    const text = await response.text()
    if (text.length > maxModelBody) throw new Error('模型列表响应过大')
    let payload
    try { payload = JSON.parse(text) } catch { throw new Error('接口返回的不是 JSON，请检查接口地址') }
    const models = modelIds(payload)
    if (!models.length) throw new Error('接口未返回模型列表，请手动填写模型 ID')
    const latencyMs = Date.now() - startedAt
    if (modelCache.size >= 32) modelCache.clear()
    modelCache.set(cacheKey, { at: Date.now(), models, latencyMs })
    return { models, latencyMs }
  }
  throw lastError || new Error('无法获取模型列表')
}


export async function probeProviders(args = {}, request = fetch) {
  const agent = typeof args.agent === 'string' ? args.agent : ''
  let rows = []
  try {
    const result = await providers()
    rows = result.profiles.filter(row => supported(row.agent) && (!agent || row.agent === agent) && row.available && !row.needsKey).slice(0, 16)
  } catch (error) {
    return { items: [], checkedAt: Date.now(), error: String(error?.message || error) }
  }
  const items = await Promise.all(rows.map(async row => {
    const startedAt = Date.now()
    try {
      const result = await listModels({ agent: row.agent, id: row.id }, request)
      return { agent: row.agent, id: row.id, name: row.name, local: row.local === true, ok: true, latencyMs: Number.isFinite(result.latencyMs) ? result.latencyMs : Date.now() - startedAt,
        models: Array.isArray(result.models) ? result.models.length : 0, cached: result.cached === true }
    } catch (error) {
      return { agent: row.agent, id: row.id, name: row.name, local: row.local === true, ok: false, error: String(error?.message || error) }
    }
  }))
  return { items, checkedAt: Date.now() }
}

function balanceTarget(endpoint) {
  let url
  try { url = new URL(endpoint) } catch { return null }
  const host = url.hostname.toLowerCase()
  const origin = url.origin
  if (host === 'api.deepseek.com' || host.endsWith('.deepseek.com')) {
    return { url: origin + '/user/balance', parse(data) {
      const info = Array.isArray(data?.balance_infos) ? data.balance_infos[0] : null
      if (!info) throw new Error('余额响应格式异常')
      return { amount: Number(info.total_balance), currency: info.currency || 'CNY', detail: data?.is_available === false ? '余额不可用' : '' }
    } }
  }
  if (host.includes('moonshot')) {
    return { url: origin + '/v1/users/me/balance', parse(data) {
      const info = data?.data || {}
      const amount = Number(info.available_balance ?? info.cash_balance ?? info.voucher_balance)
      if (!Number.isFinite(amount)) throw new Error('余额响应格式异常')
      return { amount, currency: 'CNY', detail: '' }
    } }
  }
  if (host.includes('openrouter.ai')) {
    return { url: origin + '/api/v1/credits', parse(data) {
      const info = data?.data || {}
      const amount = Number(info.total_credits || 0) - Number(info.total_usage || 0)
      if (!Number.isFinite(amount)) throw new Error('余额响应格式异常')
      return { amount, currency: 'USD', detail: '' }
    } }
  }
  if (host.includes('siliconflow')) {
    return { url: origin + '/v1/user/info', parse(data) {
      const info = data?.data || {}
      const amount = Number(info.balance ?? info.totalBalance)
      if (!Number.isFinite(amount)) throw new Error('余额响应格式异常')
      return { amount, currency: 'CNY', detail: typeof info.name === 'string' ? info.name : '' }
    } }
  }
  return null
}

export async function providerBalance(args = {}, request = fetch) {
  const credential = await resolveCredential(args)
  if (!validEndpoint(credential.endpoint)) throw new Error('请先填写有效的接口地址')
  const target = balanceTarget(credential.endpoint)
  if (!target) return { supported: false, message: '该服务商未提供公开的余额查询接口' }
  if (!credential.key) throw new Error('该服务商需要重新填写 API Key')
  let response
  try {
    response = await request(target.url, { method: 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer ' + credential.key },
      redirect: 'follow', signal: AbortSignal.timeout(10000) })
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new Error('余额查询超时，请检查网络')
    throw new Error('无法连接余额查询接口')
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('鉴权失败，无法查询余额')
    if (response.status === 404) return { supported: false, message: '该接口不支持余额查询' }
    throw new Error('余额查询失败（HTTP ' + response.status + '）')
  }
  let text = ''
  try { text = await response.text() } catch { throw new Error('余额查询响应读取失败') }
  let payload
  try { payload = JSON.parse(text) } catch { throw new Error('余额查询返回的不是 JSON') }
  const parsed = target.parse(payload)
  return { supported: true, balance: parsed.amount, currency: parsed.currency, detail: parsed.detail || '' }
}

export async function nativeAuthStatus() {
  const result = []
  // Claude Code: environment key or ~/.claude/.credentials.json (never return the secret itself).
  try {
    let loggedIn = false, source = '', plan = '', expiresAt = 0
    if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) { loggedIn = true; source = '环境变量' }
    try {
      const raw = await readFile(join(homedir(), '.claude', '.credentials.json'), 'utf8')
      const parsed = JSON.parse(raw)
      const oauth = parsed?.claudeAiOauth
      if (oauth && (oauth.accessToken || oauth.refreshToken)) {
        loggedIn = true; source = 'Claude Code 登录凭据'
        if (typeof oauth.subscriptionType === 'string') plan = oauth.subscriptionType
        if (Number.isFinite(Number(oauth.expiresAt))) expiresAt = Number(oauth.expiresAt)
      }
    } catch { /* no credentials file */ }
    result.push({ agent: 'claude', loggedIn, source, plan, expiresAt, detail: loggedIn ? '已检测到原生登录' : '未检测到原生登录凭据' })
  } catch { result.push({ agent: 'claude', loggedIn: false, detail: '无法检测原生登录状态' }) }
  // Codex CLI: environment key or ~/.codex/auth.json.
  try {
    let loggedIn = false, source = '', plan = ''
    if (process.env.OPENAI_API_KEY) { loggedIn = true; source = '环境变量 OPENAI_API_KEY' }
    try {
      const raw = await readFile(join(homedir(), '.codex', 'auth.json'), 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && (parsed.OPENAI_API_KEY || parsed.tokens || parsed.auth_mode)) {
        loggedIn = true; source = 'Codex 登录凭据'
        if (typeof parsed.auth_mode === 'string') plan = parsed.auth_mode
      }
    } catch { /* no auth file */ }
    result.push({ agent: 'codex', loggedIn, source, plan, detail: loggedIn ? '已检测到原生登录' : '未检测到原生登录凭据' })
  } catch { result.push({ agent: 'codex', loggedIn: false, detail: '无法检测原生登录状态' }) }
  return { items: result, checkedAt: Date.now() }
}
