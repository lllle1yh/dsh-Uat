import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { PassThrough, Readable } from 'node:stream'
import { setImmediate as tick } from 'node:timers/promises'
import { syncBuiltinESMExports } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import os from 'node:os'
import { join } from 'node:path'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { apply } from '../index.js'
import { startPtyHost } from './pty-host.mjs'

function fixture(t, plugin = apply) {
  let api
  const handles = []
  const cleanup = []
  plugin({
    effect(setup) { cleanup.push(setup()) },
    webServer: { register(route) { api = route } },
    subprocess: {
      async spawnTerminal(spec) {
        const deferred = Promise.withResolvers()
        const handle = {
          spec, output: new PassThrough(), done: deferred.promise, calls: [], stopped: 0,
          async write(data) { await tick(); this.calls.push(data) },
          async resize(cols, rows) { this.calls.push([cols, rows]) },
          async terminate() { this.stopped++; this.exit(null) },
          exit(exitCode) { this.output.end(); deferred.resolve({ exitCode }) },
        }
        handles.push(handle)
        return handle
      },
    },
  })
  async function close() {
    while (cleanup.length) await cleanup.pop()?.()
  }
  t.after(close)
  function call(method, args = {}) {
    return new Promise((resolve, reject) => {
      const req = Readable.from([Buffer.from(JSON.stringify({ method, args }))])
      const res = Object.assign(new EventEmitter(), {
        writeHead() {},
        end(body) {
          const reply = JSON.parse(body)
          if (reply.ok) resolve(reply.result)
          else reject(new Error(reply.error))
        },
      })
      api.handler(req, res)
    })
  }
  return { handles, call, close }
}

test('simultaneous mounts share a single process; input and resize stay ordered', async t => {
  const { handles, call } = fixture(t)
  const spec = { clientId: 'tab', agent: 'codex', resumeId: 'sample-789', cols: 104, rows: 29 }
  const [first, second] = await Promise.all([call('termStart', spec), call('termStart', spec)])
  assert.equal(first.id, second.id)
  assert.equal(first.attach, false)
  assert.equal(handles.length, 1)
  assert.deepEqual(handles[0].spec.argv.slice(-3), ['codex', 'resume', 'sample-789'])
  await assert.rejects(call('termStart', { ...spec, agent: 'claude' }), /标签/)
  const { id } = first
  await Promise.all([
    call('termInput', { id, data: '中文' }),
    call('termResize', { id, cols: 120, rows: 42 }),
    call('termInput', { id, data: '\r' }),
  ])
  assert.deepEqual(handles[0].calls, ['中文', [120, 42], '\r'])
  const sent = Buffer.from('测试😀')
  handles[0].output.write(sent.subarray(0, 2))
  const poll = call('termPoll', { id, offset: 0, waitMs: 1000 })
  await tick()
  handles[0].output.write(sent.subarray(2))
  const reply = await poll
  assert.equal(reply.chunk, '测试😀')
  assert.equal(reply.offset, reply.chunk.length)
  const end = call('termPoll', { id, offset: reply.offset, waitMs: 1000 })
  await tick()
  handles[0].exit(7)
  assert.equal((await end).exitCode, 7)
  await assert.rejects(call('termInput', { id, data: 'x' }), /退出/)
  const next = await call('termStart', spec)
  assert.notEqual(next.id, id)
  await call('termKill', next)
  await call('termKill', next)
  assert.equal(handles[1].stopped, 1)
})

test('fork a native session without resuming the source or reusing an existing tab', async t => {
  const {handles,call} = fixture(t)
  assert.equal((await call('agents')).sessionFork, true)
  await assert.rejects(call('termStart', {agent:'codex',fork:true}), /原生会话 ID/)
  const spec = {agent:'codex',clientId:'branch',resumeId:'source-1',fork:true}
  await call('termStart',spec)
  await assert.rejects(call('termStart',{...spec,fork:false}),/标签/)
  await call('termStart',{...spec,agent:'claude',clientId:'branch-2'})
  assert.deepEqual(handles[0].spec.argv.slice(-3), ['codex','fork','source-1'])
  assert.deepEqual(handles[1].spec.argv.slice(-4), ['claude','--resume','source-1','--fork-session'])
})

test('invalid launches leave the tab reusable; disposal stops live terminals and wakes polls', async t => {
  const { call, handles, close } = fixture(t)
  const opts = { agent: 'claude', clientId: 'retry' }
  await assert.rejects(call('termStart', { ...opts, cwd: import.meta.filename }), /目录/)
  await assert.rejects(call('termStart', { ...opts, resumeId: 'not an id' }), /ID/)
  assert.equal(handles.length, 0)
  const { id } = await call('termStart', { ...opts, resumeId: 'resume-sample' })
  assert.deepEqual(handles[0].spec.argv.slice(-3), ['claude', '--resume', 'resume-sample'])
  const poll = call('termPoll', { id, waitMs: 20000 })
  await tick()
  await close()
  assert.equal((await poll).exited, true)
  assert.equal(handles[0].stopped, 1)
  await assert.rejects(call('termPoll', { id }), /终端已关闭/)
})

test('session names, user titles and resume IDs come from primary sessions only', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-sessions-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  const { apply: local } = await import('../index.js?fixture')
  mock.mock.restore()
  syncBuiltinESMExports()
  const { call } = fixture(t, local)
  const claude = join(dir, '.claude', 'projects', 'demo')
  const codex = join(dir, '.codex', 'sessions', '2026', '01', '01')
  await mkdir(join(claude, 'thread', 'subagents'), { recursive: true })
  await mkdir(codex, { recursive: true })
  const rows = (...records) => records.map(record => JSON.stringify(record)).join('\n')
  const first = { type: 'user', cwd: dir, message: { content: 'Initial title' } }
  await writeFile(join(claude, 'thread.jsonl'), rows(first, { type: 'custom-title', customTitle: '我的标题' }))
  await writeFile(join(claude, 'thread', 'subagents', 'agent-1.jsonl'), rows(first))
  const result = await call('sessions', { agent: 'claude' })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].title, '我的标题')
  assert.equal(result.items[0].named, true)
  const id = '00000000-0000-4333-8000-000000000000'
  const meta = { type: 'session_meta', payload: { id, cwd: dir, source: 'cli' } }
  const input = { type: 'event_msg', payload: { type: 'user_message', message: 'Actual task' } }
  await writeFile(join(codex, 'rollout-a.jsonl'), rows(meta, {
    type: 'response_item', payload: { type: 'message', role: 'user',
      content: [{ text: '# AGENTS.md instructions for demo\n<INSTRUCTIONS>ignore</INSTRUCTIONS>' }] },
  }, input))
  await writeFile(join(codex, 'rollout-b.jsonl'), rows({
    type: 'session_meta', payload: { id: 'child', source: { subagent: { thread_spawn: {} } } },
  }, input))
  const longId = '00000000-0000-4333-8000-000000000001'
  await writeFile(join(codex, 'rollout-2026-01-01-' + longId + '.jsonl'), rows({
    type: 'session_meta', payload: { id: longId, cwd: dir, instructions: 'x'.repeat(100000) },
  }))
  await writeFile(join(dir, '.codex', 'session_index.jsonl'), rows({ id: longId, thread_name: 'Renamed' }))
  const list = (await call('sessions', { agent: 'codex' })).items
  assert.equal(list.length, 2)
  assert.equal(list.find(entry => entry.id === id).title, 'Actual task')
  assert.equal(list.find(entry => entry.id === longId).title, 'Renamed')
  const late = { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ text: 'Delayed prompt' }] } }
  const prefix = Array.from({ length: 92 }, () => ({ type: 'event_msg', payload: { detail:'x'.repeat(1700) } }))
  await writeFile(join(codex, 'rollout-late.jsonl'), rows(
    { type:'session_meta', payload:{ id:'late', cwd:dir } }, ...prefix, late))
  await writeFile(join(codex, 'rollout-child.jsonl'), rows(
    { type:'session_meta', payload:{ id:'sub', source:'subagent', instructions:'x'.repeat(115000) } }, late))
  const expanded = (await call('sessions', { agent: 'codex' })).items
  assert.equal(expanded.length, 3)
  assert.equal(expanded.find(entry => entry.id === 'late').title, 'Delayed prompt')
  assert.equal(expanded.find(entry => entry.id === longId).cwd, dir)
})

test('CC Switch selections are scoped to an agent and only affect the next terminal', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-cc-'))
  const root = join(dir, '.cc-switch')
  let db
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  t.after(async () => {
    mock.mock.restore()
    syncBuiltinESMExports()
    db?.close()
    await rm(dir, { recursive: true, force: true })
  })
  const { call, handles } = fixture(t)
  await assert.rejects(call('ccProfiles'), /无法读取/)
  await mkdir(root)
  db = new DatabaseSync(join(root, 'cc-switch.db'))
  db.exec('CREATE TABLE providers (id, app_type, name, settings_config, meta, is_current, sort_index)')
  const add = db.prepare('INSERT INTO providers VALUES (?, ?, ?, ?, ?, ?, ?)')
  const claude = { env: { ANTHROPIC_BASE_URL: 'https://example.invalid', ANTHROPIC_AUTH_TOKEN: 'fixture-claude', PATH: 'ignored' } }
  add.run('one', 'claude', 'Example', JSON.stringify(claude), '{}', 0, 1)
  add.run('broken', 'claude', 'Other', 'not-json', '{}', 1, 2)
  add.run('proxy', 'claude', 'Not direct', JSON.stringify(claude), '{"apiFormat":"openai_chat"}', 0, 3)
  const config = 'model_provider="demo"\nmodel="model-a"\n[model_providers.demo]\nbase_url="https://example.invalid/v1"\nwire_api="responses"'
  const codex = { config, auth: { OPENAI_API_KEY: 'fixture-codex' } }
  add.run('one', 'codex', 'Example', JSON.stringify(codex), '{}', 1, 4)
  await writeFile(join(root, 'settings.json'), '{"currentProviderClaude":"one"}')
  const result = await call('ccProfiles')
  const [first, bad, proxy, second] = result.profiles
  assert.doesNotMatch(JSON.stringify(result), /fixture-|example\.invalid|settings_config|ANTHROPIC|OPENAI/)
  assert.ok(first.current && !bad.current && !bad.available && !proxy.available && second.available)
  assert.notEqual(first.id, second.id)
  const spec = { agent: 'claude', profileId: first.id, clientId: 'first', cwd: dir }
  await assert.rejects(call('termStart', { ...spec, agent: 'codex' }), /不可用/)
  await assert.rejects(call('termStart', { ...spec, profileId: bad.id }), /不可用/)
  await call('termStart', spec)
  assert.equal(handles[0].spec.env.ANTHROPIC_AUTH_TOKEN, 'fixture-claude')
  assert.equal(handles[0].spec.env.PATH, undefined)
  await assert.rejects(call('termStart', { ...spec, profileId: '' }), /标签/)
  await call('termStart', { agent: 'codex', cwd: dir, profileId: second.id, resumeId: 'native-id' })
  const { argv, env } = handles[1].spec
  assert.equal(env.DSH_UAT_CODEX_KEY, 'fixture-codex')
  assert.doesNotMatch(argv.join(' '), /fixture-/)
  assert.ok(argv.includes('native-id') && argv.includes("model_providers.dsh_uat.env_key='DSH_UAT_CODEX_KEY'"))
  db.exec('DELETE FROM providers')
  await assert.rejects(call('termStart', { ...spec, clientId: 'deleted' }), /不可用/)
  await call('termStart', { agent: 'codex', cwd: dir })
  assert.equal(handles.length, 3)
  assert.equal(handles[2].spec.env, undefined)
  assert.equal(handles[0].stopped, 0)
})

test('without CC Switch: save, reopen, edit and remove Windows user-protected profiles', { skip: process.platform !== 'win32' }, async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-providers-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  t.after(async () => {
    mock.mock.restore()
    syncBuiltinESMExports()
    await rm(dir, { recursive: true, force: true })
  })
  const { call, handles } = fixture(t)
  const initial = await call('providers')
  assert.equal(initial.hasSwitchProfiles, false)
  assert.deepEqual(initial.profiles, [])
  assert.equal((await call('agents')).providerApi, 1)
  const config = { name: 'Local', agent: 'codex', endpoint: 'https://example.invalid/v1', model: 'demo-1' }
  await assert.rejects(call('saveProvider', config), /API Key/)
  const entry = await call('saveProvider', { ...config, apiKey: 'fixture-only-key' })
  const file = join(dir, '.dsh', 'dsh-uat', 'providers-v1.json')
  assert.doesNotMatch(await readFile(file, 'utf8'), /fixture-only-key/)
  assert.doesNotMatch(JSON.stringify(await call('providers')), /fixture-only-key|encrypted|apiKey/)
  await assert.rejects(call('saveProvider', { ...entry, endpoint: 'https://other.invalid' }), /API Key/)
  await call('saveProvider', { ...entry, name: 'Renamed' })
  assert.equal((await call('providers')).profiles[0].name, 'Renamed')
  const spec = { cwd: dir, agent: 'codex', profileId: entry.id }
  await assert.rejects(call('termStart', { ...spec, agent: 'claude' }), /移除/)
  await call('termStart', spec)
  assert.equal(handles[0].spec.env.DSH_UAT_CODEX_KEY, 'fixture-only-key')
  await call('deleteProvider', entry)
  await assert.rejects(call('termStart', spec), /移除/)
  assert.equal(handles[0].stopped, 0)
  const alt = await call('saveProvider', { ...config, agent: 'claude', apiKey: 'fixture-claude' })
  await call('termStart', { cwd: dir, agent: 'claude', profileId: alt.id })
  assert.equal(handles[1].spec.env.ANTHROPIC_MODEL, config.model)
  assert.equal(handles[1].spec.env.ANTHROPIC_AUTH_TOKEN, 'fixture-claude')
})

test('real PTY: switch WebSocket to HTTP and reattach, preserving output, size and exit', { timeout: 60000 }, async t => {
  const host = await startPtyHost()
  t.after(() => host.close())
  const call = async (method, args) => {
    const res = await fetch(host.url + '/dsh-uat/api', {
      method: 'POST', body: JSON.stringify({ method, args }),
      headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
    })
    const body = await res.json()
    assert.ok(body.ok, body.error)
    return body.result
  }
  const { id, attach } = await call('termStart', { agent: 'codex', clientId: 'test', cols: 91, rows: 25 })
  assert.equal(attach, true)
  let offset = 0
  const connect = async () => {
    const socket = new WebSocket(host.url.replace('http:', 'ws:') + '/dsh-uat/ws')
    const events = new EventEmitter()
    const send = msg => socket.send(JSON.stringify(msg))
    let output = ''
    socket.addEventListener('message', e => {
      const msg = JSON.parse(e.data)
      if (msg.type === 'output') {
        output += msg.data
        offset = msg.offset
        if (msg.data.includes('\x1b[c')) send({ type: 'input', data: '\x1b[?1;2c' })
      }
      events.emit('message', msg)
    })
    const next = () => once(events, 'message', { signal: AbortSignal.timeout(10000) })
    await once(socket, 'open', { signal: AbortSignal.timeout(10000) })
    send({ type: 'attach', id, offset })
    assert.equal((await next())[0].type, 'started')
    return {
      socket, send,
      async until(text) {
        while (!output.includes(text)) await next()
        return output
      },
    }
  }
  const first = await connect()
  await first.until('PTY ready')
  first.send({ type: 'input', data: '你好\r' })
  await first.until('echo: 你好')
  first.socket.close()
  await once(first.socket, 'close')
  await call('termResize', { id, cols: 87, rows: 31 })
  await call('termInput', { id, data: 'size\r' })
  let polled = ''
  while (!polled.includes('size: 87x31')) {
    const r = await call('termPoll', { id, offset, waitMs: 1500 })
    assert.equal(r.exited, false)
    polled += r.chunk
    offset = r.offset
  }
  assert.ok(!polled.includes('echo: 你好'))
  await call('termInput', { id, data: 'replay\r' })
  const second = await connect()
  const replay = await second.until('echo: replay')
  assert.ok(!replay.includes('PTY ready'))
  second.send({ type: 'input', data: 'exit\r' })
  let last
  do {
    last = await call('termPoll', { id, offset, waitMs: 1500 })
    offset = last.offset
  } while (!last.exited)
  assert.equal(last.exitCode, 0)
  await call('termKill', { id })
  second.socket.close()
})

test('custom agents are detected, launched with tokens and removed; built-in catalog includes popular agents', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-agents-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  t.after(async () => {
    mock.mock.restore()
    syncBuiltinESMExports()
    await rm(dir, { recursive: true, force: true })
  })
  const { call, handles } = fixture(t)
  const listed = await call('agents')
  assert.equal(listed.agentApi, 1)
  const ids = listed.agents.map(agent => agent.id)
  for (const id of ['claude', 'codex', 'opencode', 'kimi', 'zcode', 'pi', 'qwen', 'copilot', 'amp', 'doubao']) {
    assert.ok(ids.includes(id), id)
  }
  assert.equal(listed.agents.find(agent => agent.id === 'opencode').sessions, true)
  assert.equal(listed.agents.find(agent => agent.id === 'codex').installable, true)
  assert.equal(listed.agents.find(agent => agent.id === 'doubao').installable, true)
  assert.equal(listed.agents.find(agent => agent.id === 'doubao').sessions, false)
  await assert.rejects(call('saveAgent', { label: 'Bad', command: 'node & calc' }), /命令/)
  await assert.rejects(call('saveAgent', { label: 'No Id', command: 'node', resume: '--resume' }), /占位符/)
  const saved = await call('saveAgent', { label: 'My Agent', command: 'node', args: ['--version'], resume: ['--resume', '{id}'] })
  assert.match(saved.id, /^custom-[0-9a-f]{8}$/)
  const after = await call('agents')
  const custom = after.agents.find(agent => agent.id === saved.id)
  assert.equal(custom.label, 'My Agent')
  assert.equal(custom.custom, true)
  await call('termStart', { agent: saved.id, cwd: dir, clientId: 'custom', resumeId: 'abc-123' })
  const argv = handles.at(-1).spec.argv
  assert.ok(argv.includes('node') && argv.includes('--version'))
  assert.deepEqual(argv.slice(-2), ['--resume', 'abc-123'])
  const path = join(dir,'工具 路径','my agent.exe')
  await mkdir(join(dir,'工具 路径'))
  await writeFile(path,'')
  await call('saveAgent',{id:saved.id, label:'Edited', command:path})
  const changed = (await call('agents')).agents.find(agent => agent.id === saved.id)
  assert.equal(changed.location,path)
  assert.equal(changed.label,'Edited')
  await assert.rejects(call('saveAgent',{label:'Bad input', command:'node',args:'--arg &'}), /参数/)
  await call('deleteAgent', { id: saved.id })
  const store = join(dir,'.dsh','dsh-uat','agents-v1.json')
  await writeFile(store,'not-json')
  await assert.rejects(call('saveAgent',{label:'Another', command:'node'}), /保留原文件/)
  assert.equal(await readFile(store,'utf8'),'not-json')
  await assert.rejects(call('termStart', { agent: saved.id, cwd: dir, clientId: 'custom-2' }), /未知智能体/)
  await assert.rejects(call('deleteAgent', { id: 'claude' }), /不能删除/)
})

test('OpenCode sessions and transcripts are read from its SQLite database', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-opencode-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  const folder = join(dir, '.local', 'share', 'opencode')
  await mkdir(folder, { recursive: true })
  const db = new DatabaseSync(join(folder, 'opencode.db'))
  db.exec('CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, title TEXT, time_updated INTEGER)')
  db.exec('CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT)')
  db.exec('CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT)')
  db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?)').run('ses_one', null, 'C:/demo', 'Older session', 1000)
  db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?)').run('ses_two', null, 'C:/demo', 'Newer session', 2000)
  db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?)').run('ses_child', 'ses_two', 'C:/demo', 'Child', 3000)
  db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('m1', 'ses_two', 10, JSON.stringify({ role: 'user' }))
  db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run('p1', 'm1', 'ses_two', 10, JSON.stringify({ type: 'text', text: 'hello' }))
  db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('m2', 'ses_two', 11, JSON.stringify({ role: 'assistant' }))
  db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run('p2', 'm2', 'ses_two', 11, JSON.stringify({ type: 'text', text: 'world' }))
  db.close()
  t.after(async () => {
    mock.mock.restore()
    syncBuiltinESMExports()
    await rm(dir, { recursive: true, force: true })
  })
  const { call } = fixture(t)
  const list = (await call('sessions', { agent: 'opencode' })).items
  assert.deepEqual(list.map(item => item.id), ['ses_two', 'ses_one'])
  assert.equal(list[0].title, 'Newer session')
  assert.equal(list[0].cwd, 'C:/demo')
  const detail = await call('session', { agent: 'opencode', path: 'ses_two' })
  assert.deepEqual(detail.messages.map(message => message.text), ['hello', 'world'])
})

test('terminal start forwards the resolved light/dark hint as COLORFGBG', async t => {
  const { handles, call } = fixture(t)
  await call('termStart', { agent: 'claude', clientId: 'theme-light', light: true })
  await call('termStart', { agent: 'claude', clientId: 'theme-dark', light: false })
  await call('termStart', { agent: 'claude', clientId: 'theme-default' })
  assert.equal(handles[0].spec.env.COLORFGBG, '0;15')
  assert.equal(handles[1].spec.env.COLORFGBG, '15;0')
  assert.equal(handles[2].spec.env, undefined)
  for (const [index, theme] of [[0, 'light'], [1, 'dark']]) {
    const argv = handles[index].spec.argv
    const at = argv.indexOf('--settings')
    assert.ok(at > 0)
    assert.equal(JSON.parse(await readFile(argv[at + 1], 'utf8')).theme, theme)
  }
  assert.equal(handles[2].spec.argv.includes('--settings'), false)
})
