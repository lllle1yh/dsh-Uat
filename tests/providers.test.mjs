import { test } from 'node:test'
import assert from 'node:assert/strict'
import { syncBuiltinESMExports } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, readFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { changeProvider, localOptions, listModels, providerBalance, exportProviderMetadata, importProviderMetadata, providers } from '../src/providers.js'
import { validEndpoint } from '../src/cc-switch.js'
import { listProfiles, launchOptions } from '../src/cc-switch.js'

async function isolated(t) {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-profile-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  t.after(async () => {
    mock.mock.restore()
    syncBuiltinESMExports()
    await rm(dir, { recursive: true, force: true })
  })
  return dir
}
const base = { name: 'Demo', endpoint: 'https://example.invalid/v1', model: 'example-model', agent: 'codex' }

test('provider validation rejects invalid routing fields before writes', async t => {
  await isolated(t)
  for (const [values, expected] of [
    [{ auth: 'unknown', agent: 'claude' }, /鉴权方式/],
    [{ sonnet: 'invalid alias', agent: 'claude' }, /模型/],
    [{ effort: 'invalid' }, /推理强度/],
    [{ endpoint: 'https://example.invalid/v1/responses' }, /根地址/],
    [{ apiKey: 'Bearer sample' }, /前缀/],
  ]) await assert.rejects(changeProvider({ ...base, ...values }), expected)
  assert.equal(validEndpoint('http://39.102.121.4:3000/v1'), true)
  assert.equal(validEndpoint('javascript:alert(1)'), false)
})

test('native auth, alias models, and reasoning survive encrypted local round trips', { skip: process.platform !== 'win32' }, async t => {
  const dir = await isolated(t)
  const claude = await changeProvider({ ...base, agent: 'claude', auth: 'api-key', sonnet: 's', haiku: 'h', opus: 'o', apiKey: 'sample-claude' })
  assert.doesNotMatch(JSON.stringify(claude), /encrypted|sample-claude/)
  const { env } = await localOptions('claude', claude.id)
  assert.equal(env.ANTHROPIC_API_KEY, 'sample-claude')
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, '')
  assert.equal(env.ANTHROPIC_DEFAULT_OPUS_MODEL, 'o')
  assert.equal(env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'h')
  assert.equal(env.ANTHROPIC_DEFAULT_SONNET_MODEL, 's')
  await assert.rejects(changeProvider({ ...claude, endpoint: 'https://other.invalid' }), /API Key/)
  await assert.rejects(changeProvider({ ...claude, id: undefined }), /同名/)
  const codex = await changeProvider({ ...base, effort: 'high', apiKey: 'sample-codex' })
  const launch = await localOptions('codex', codex.id)
  assert.ok(launch.args.includes("model_reasoning_effort='high'"))
  assert.doesNotMatch(launch.args.join(' '), /sample-codex/)
  const opencode = await changeProvider({ ...base, agent: 'opencode', apiKey: 'sample-opencode' })
  const ocLaunch = await localOptions('opencode', opencode.id)
  assert.deepEqual(ocLaunch.args, ['-m', 'dsh-uat/example-model'])
  const ocConfig = JSON.parse(ocLaunch.env.OPENCODE_CONFIG_CONTENT)
  assert.equal(ocConfig.provider['dsh-uat'].options.baseURL, base.endpoint)
  assert.equal(ocConfig.provider['dsh-uat'].options.apiKey, 'sample-opencode')
  assert.ok(ocConfig.provider['dsh-uat'].models['example-model'])
  const pi = await changeProvider({ ...base, agent: 'pi', apiKey: 'sample-pi' })
  const piLaunch = await localOptions('pi', pi.id)
  assert.deepEqual(piLaunch.args, ['--provider', 'dsh-uat', '--model', 'example-model'])
  assert.ok(piLaunch.env.PI_CODING_AGENT_DIR)
  const piModels = JSON.parse(await readFile(join(piLaunch.env.PI_CODING_AGENT_DIR, 'models.json'), 'utf8'))
  assert.equal(piModels.providers['dsh-uat'].baseUrl, base.endpoint)
  assert.equal(piModels.providers['dsh-uat'].apiKey, 'sample-pi')
  assert.equal(piModels.providers['dsh-uat'].models[0].id, 'example-model')
  const opencodeAnthropic = await changeProvider({ ...base, name: 'Demo Anthropic', agent: 'opencode', protocol: 'anthropic', apiKey: 'sample-oc-a' })
  const ocAnthropic = JSON.parse((await localOptions('opencode', opencodeAnthropic.id)).env.OPENCODE_CONFIG_CONTENT)
  assert.equal(ocAnthropic.provider['dsh-uat'].npm, '@ai-sdk/anthropic')
  const piResponses = await changeProvider({ ...base, name: 'Demo Responses', agent: 'pi', protocol: 'openai-responses', apiKey: 'sample-pi-r' })
  const piResponsesModels = JSON.parse(await readFile(join((await localOptions('pi', piResponses.id)).env.PI_CODING_AGENT_DIR, 'models.json'), 'utf8'))
  assert.equal(piResponsesModels.providers['dsh-uat'].api, 'openai-responses')
  const claudeProtocol = await changeProvider({ ...base, name: 'Demo Chat', agent: 'claude', protocol: 'openai-chat', apiKey: 'sample-claude-chat' })
  assert.equal((await localOptions('claude', claudeProtocol.id)).env.ANTHROPIC_MODEL, 'example-model')
  await assert.rejects(changeProvider({ ...base, name: 'Bad Proto', agent: 'claude', protocol: 'invalid', apiKey: 'sample' }), /接口协议/)
  const qwen = await changeProvider({ ...base, agent: 'qwen', apiKey: 'sample-qwen' })
  const qwenLaunch = await localOptions('qwen', qwen.id)
  assert.deepEqual(qwenLaunch.args, [])
  assert.equal(qwenLaunch.env.OPENAI_API_KEY, 'sample-qwen')
  assert.equal(qwenLaunch.env.OPENAI_BASE_URL, base.endpoint)
  assert.equal(qwenLaunch.env.OPENAI_MODEL, 'example-model')
  assert.doesNotMatch(await readFile(join(dir, '.dsh', 'dsh-uat', 'providers-v1.json'), 'utf8'), /sample-claude|sample-codex|sample-opencode|sample-pi|sample-qwen/)
})

test('CC Switch templates expose only whitelisted fields and omit private URL paths', async t => {
  const dir = await isolated(t)
  const ccDir = join(dir, '.cc-switch')
  await mkdir(ccDir, { recursive: true })
  const db = new DatabaseSync(join(ccDir, 'cc-switch.db'))
  try {
    db.exec('create table providers(id, app_type, name, settings_config, meta, is_current, sort_index)')
    const insert = db.prepare('insert into providers values (?, ?, ?, ?, ?, ?, ?)')
    const settings = { env: { ANTHROPIC_MODEL: 'example', ANTHROPIC_BASE_URL: 'https://example.invalid/private-path',
      ANTHROPIC_API_KEY: 'sample-claude', INTERNAL: 'ignored', ANTHROPIC_DEFAULT_SONNET_MODEL: 'sonnet' } }
    insert.run('1', 'claude', 'Example', JSON.stringify(settings), '{}', 1, 1)
    const codex = { auth: { OPENAI_API_KEY: 'sample-codex' },
      config: 'model="example"\nmodel_provider="demo"\nmodel_reasoning_effort="high"\n[model_providers.demo]\nbase_url="https://example.invalid/v1"\nwire_api="responses"' }
    insert.run('2', 'codex', 'Example', JSON.stringify(codex), '{}', 1, 2)
    const rows = await listProfiles(ccDir, true)
    assert.doesNotMatch(JSON.stringify(rows), /private-path|ignored|sample-|ANTHROPIC_API_KEY|OPENAI_API_KEY|settings_config/)
    assert.equal(rows[0].auth, 'api-key')
    assert.equal(rows[0].sonnet, 'sonnet')
    assert.equal(rows[0].endpoint, undefined)
    assert.equal(rows[1].effort, 'high')
    assert.equal(rows[1].endpoint, base.endpoint)
    assert.equal((await listProfiles(ccDir))[1].endpoint, undefined)
    const args = launchOptions({ app_type: 'codex', settings_config: JSON.stringify(codex) })
    assert.ok(args.args.includes("model_reasoning_effort='high'"))
    const selection = createHash('sha256').update(JSON.stringify(['claude', '1'])).digest('hex')
    const models = await listModels({ agent: 'claude', id: selection }, async (url, init) => {
      assert.equal(url, 'https://example.invalid/private-path/v1/models')
      assert.equal(init.headers['x-api-key'], 'sample-claude')
      return { status: 200, ok: true, text: async () => JSON.stringify({ data: [{ id: 'claude-demo' }] }) }
    })
    assert.deepEqual(models.models, ['claude-demo'])
  } finally { db.close() }
})


test('provider model list API accepts OpenAI and Anthropic responses with URL fallback', async () => {
  const seen = []
  const openai = await listModels({ agent: 'codex', endpoint: 'https://example.invalid', apiKey: 'sample-key' }, async (url, init) => {
    seen.push(url)
    assert.equal(init.headers.Authorization, 'Bearer sample-key')
    if (url.endsWith('/v1/models')) return { status: 404, ok: false }
    return { status: 200, ok: true, text: async () => JSON.stringify({ data: [{ id: 'model-b' }, { id: 'model-a' }] }) }
  })
  assert.deepEqual(openai.models, ['model-a', 'model-b'])
  assert.deepEqual(seen, ['https://example.invalid/v1/models', 'https://example.invalid/models'])
  const anthropic = await listModels({ agent: 'claude', endpoint: 'https://api.anthropic.com', auth: 'api-key', apiKey: 'sample-key' }, async (url, init) => {
    assert.equal(url, 'https://api.anthropic.com/v1/models')
    assert.equal(init.headers['x-api-key'], 'sample-key')
    assert.equal(init.headers['anthropic-version'], '2023-06-01')
    return { status: 200, ok: true, text: async () => JSON.stringify({ data: [{ id: 'claude-model' }] }) }
  })
  assert.deepEqual(anthropic.models, ['claude-model'])
  const deepseekSeen = []
  const deepseek = await listModels({ agent: 'claude', endpoint: 'https://api.deepseek.com/anthropic', auth: 'bearer', apiKey: 'sample-key' }, async (url, init) => {
    deepseekSeen.push(url)
    assert.equal(init.headers.Authorization, 'Bearer sample-key')
    if (url.includes('/anthropic/')) return { status: 404, ok: false }
    return { status: 200, ok: true, text: async () => JSON.stringify({ data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }] }) }
  })
  assert.deepEqual(deepseek.models, ['deepseek-flash', 'deepseek-v4-pro'])
  assert.equal(deepseekSeen[0], 'https://api.deepseek.com/v1/models')
  await assert.rejects(listModels({ agent: 'codex', endpoint: 'https://example.invalid', apiKey: '' }, async () => ({})), /API Key/)
  await assert.rejects(listModels({ agent: 'codex', endpoint: 'https://example.invalid', apiKey: 'bad-key' }, async () => ({ status: 401, ok: false })), /鉴权失败/)
})


test('provider balance queries supported endpoints and reports unsupported ones', async t => {
  const seen = []
  const request = async (url, options) => {
    seen.push({ url, auth: options.headers.Authorization })
    return { ok: true, status: 200, text: async () => JSON.stringify({
      is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '12.34' }],
    }) }
  }
  const result = await providerBalance({ agent: 'claude', endpoint: 'https://api.deepseek.com/anthropic', apiKey: 'demo' }, request)
  assert.equal(result.supported, true)
  assert.equal(result.balance, 12.34)
  assert.equal(result.currency, 'CNY')
  assert.equal(seen[0].url, 'https://api.deepseek.com/user/balance')
  assert.equal(seen[0].auth, 'Bearer demo')
  const unsupported = await providerBalance({ agent: 'codex', endpoint: 'https://api.openai.com/v1', apiKey: 'demo' }, request)
  assert.equal(unsupported.supported, false)
  assert.equal(seen.length, 1)
})

test('provider config export omits secrets and import creates key-pending profiles', async t => {
  const dir = await isolated(t)
  const host = join(dir, '.dsh', 'dsh-uat')
  await mkdir(host, { recursive: true })
  const { writeFile } = await import('node:fs/promises')
  await writeFile(join(host, 'providers-v1.json'), JSON.stringify([
    { agent: 'codex', id: 'local:11111111-1111-4111-8111-111111111111', name: 'Demo', endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat', encrypted: 'c2VjcmV0' },
  ]))
  const exported = await exportProviderMetadata()
  assert.equal(exported.providers.length, 1)
  assert.equal(exported.providers[0].name, 'Demo')
  assert.doesNotMatch(JSON.stringify(exported), /encrypted|c2VjcmV0|apiKey/)
  const imported = await importProviderMetadata({ providers: [
    { agent: 'codex', name: 'Imported', endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    { agent: 'codex', name: 'Demo', endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    { agent: 'claude', name: 'Bad', endpoint: 'javascript:alert(1)', model: 'x' },
  ] })
  assert.equal(imported.imported, 1)
  assert.equal(imported.skipped, 2)
  const list = await providers()
  const pending = list.profiles.find(profile => profile.name === 'Imported')
  assert.equal(pending.needsKey, true)
  assert.equal(pending.available, false)
  await assert.rejects(localOptions('codex', pending.id), /API Key/)
  assert.doesNotMatch(JSON.stringify(list), /c2VjcmV0/)
})
