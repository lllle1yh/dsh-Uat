import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, stat } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'

test('deleteSession moves a local session file to the plugin trash and rejects other paths', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-delete-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  let cleanup = []
  t.after(async () => {
    while (cleanup.length) await cleanup.pop()?.()
    cleanup = []
    mock.mock.restore()
    syncBuiltinESMExports()
    await rm(dir, { recursive: true, force: true })
  })
  const { apply } = await import('../index.js?delete')
  let route
  apply({
    effect(setup) { cleanup.push(setup()) },
    webServer: { register(value) { route = value } },
    subprocess: {},
  })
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
      route.handler(req, res)
    })
  }
  const sessionDir = join(dir, '.claude', 'projects', 'demo')
  await mkdir(sessionDir, { recursive: true })
  const file = join(sessionDir, 'thread.jsonl')
  await writeFile(file, '{"type":"user","message":{"content":"hello"}}\n')
  await assert.rejects(call('deleteSession', { agent: 'opencode', path: file }), /会话 ID 无效/)
  await assert.rejects(call('deleteSession', { agent: 'claude', path: join(dir, 'outside.jsonl') }), /路径无效/)
  await assert.rejects(call('deleteSession', { agent: 'claude', path: join(sessionDir, '..', '..', 'outside.jsonl') }), /路径无效|不存在/)
  const result = await call('deleteSession', { agent: 'claude', path: file })
  assert.equal(result.deleted, true)
  await assert.rejects(stat(file))
  const trash = join(dir, '.dsh', 'dsh-uat', 'trash')
  const names = (await import('node:fs/promises')).readdir(trash)
  const entries = await names
  assert.equal(entries.length, 1)
  assert.match(entries[0], /^claude-.*-thread\.jsonl$/)
  assert.equal(await readFile(join(trash, entries[0]), 'utf8'), '{"type":"user","message":{"content":"hello"}}\n')
  const trashed = await call('trashList')
  const claudeTrash = trashed.items.find(item => item.agent === 'claude' && item.restorable)
  assert.ok(claudeTrash)
  assert.equal(claudeTrash.target, file)
  await assert.rejects(call('trashRestore', { name: '../outside' }), /无效/)
  const restored = await call('trashRestore', { name: claudeTrash.name })
  assert.equal(restored.restored, true)
  assert.equal(await readFile(file, 'utf8'), '{"type":"user","message":{"content":"hello"}}\n')
  await assert.rejects(call('trashRestore', { name: claudeTrash.name }), /不存在或已还原/)

  // Pi JSONL session
  const piDir = join(dir, '.pi', 'agent', 'sessions', '--demo--')
  await mkdir(piDir, { recursive: true })
  const piFile = join(piDir, 'pi.jsonl')
  await writeFile(piFile, '{"type":"session","id":"pi-1","cwd":"C:/demo"}\n')
  assert.equal((await call('deleteSession', { agent: 'pi', path: piFile })).deleted, true)
  await assert.rejects(stat(piFile))

  // Qwen transcript and title sidecar
  const qwenDir = join(dir, '.qwen', 'projects', 'demo', 'chats')
  await mkdir(qwenDir, { recursive: true })
  const qwenFile = join(qwenDir, 'qwen-1.jsonl')
  const qwenTitle = join(qwenDir, 'qwen-1.title.json')
  await writeFile(qwenFile, '{"type":"user","sessionId":"qwen-1","cwd":"C:/demo","message":{"parts":[{"text":"hi"}]}}\n')
  await writeFile(qwenTitle, '{"displayName":"Qwen"}')
  assert.equal((await call('deleteSession', { agent: 'qwen', path: qwenFile })).deleted, true)
  await assert.rejects(stat(qwenFile))
  await assert.rejects(stat(qwenTitle))

  // Kimi session directory
  const kimiDir = join(dir, '.kimi-code', 'sessions', 'project', 'kimi-session', 'agents', 'main')
  await mkdir(kimiDir, { recursive: true })
  const kimiWire = join(kimiDir, 'wire.jsonl')
  await writeFile(kimiWire, '{"type":"context.append_message","message":{"role":"user","content":"hi"}}\n')
  assert.equal((await call('deleteSession', { agent: 'kimi', path: kimiWire })).deleted, true)
  await assert.rejects(stat(join(dir, '.kimi-code', 'sessions', 'project', 'kimi-session')))

  // OpenCode SQLite session with backup
  const openDir = join(dir, '.local', 'share', 'opencode')
  await mkdir(openDir, { recursive: true })
  const openDb = join(openDir, 'opencode.db')
  const db = new DatabaseSync(openDb)
  try {
    db.exec('create table session(id text primary key, title text, directory text, parent_id text, time_updated integer)')
    db.exec('create table message(id text primary key, session_id text, data text, time_created integer)')
    db.exec('create table part(id text primary key, message_id text, data text, time_created integer)')
    db.prepare('insert into session values (?, ?, ?, ?, ?)').run('ses-1', 'Demo', 'C:/demo', null, 1)
    db.prepare('insert into message values (?, ?, ?, ?)').run('msg-1', 'ses-1', '{"role":"user"}', 1)
    db.prepare('insert into part values (?, ?, ?, ?)').run('part-1', 'msg-1', '{"type":"text","text":"hi"}', 1)
  } finally { db.close() }
  assert.equal((await call('deleteSession', { agent: 'opencode', id: 'ses-1', path: 'ses-1' })).deleted, true)
  const check = new DatabaseSync(openDb, { readOnly: true })
  try {
    assert.equal(check.prepare('select count(*) as n from session').get().n, 0)
    assert.equal(check.prepare('select count(*) as n from message').get().n, 0)
    assert.equal(check.prepare('select count(*) as n from part').get().n, 0)
  } finally { check.close() }
  const trashEntries = await readdir(trash)
  assert.ok(trashEntries.some(name => /^opencode-.*-db\.sqlite$/.test(name)))

  // Copilot session directory
  const coDir = join(dir, '.copilot', 'session-state', 'copilot-session')
  await mkdir(coDir, { recursive: true })
  const coFile = join(coDir, 'events.jsonl')
  await writeFile(coFile, '{"type":"session.start","data":{"sessionId":"copilot-session"}}\n')
  assert.equal((await call('deleteSession', { agent: 'copilot', path: coFile })).deleted, true)
  await assert.rejects(stat(coDir))

  // Amp legacy thread file
  const ampDir = join(dir, '.local', 'share', 'amp', 'threads')
  await mkdir(ampDir, { recursive: true })
  const ampFile = join(ampDir, 'T-demo.json')
  await writeFile(ampFile, '{"id":"T-demo","messages":[]}')
  assert.equal((await call('deleteSession', { agent: 'amp', path: ampFile })).deleted, true)
  await assert.rejects(stat(ampFile))
})
