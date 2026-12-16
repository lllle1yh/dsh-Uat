import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'

test('searchSessions matches session content across Claude, OpenCode and Pi', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-search-'))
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
  const { apply } = await import('../index.js?search')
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
        writeHead() {}, end(body) {
          const reply = JSON.parse(body)
          if (reply.ok) resolve(reply.result)
          else reject(new Error(reply.error))
        },
      })
      route.handler(req, res)
    })
  }
  const claudeDir = join(dir, '.claude', 'projects', 'demo')
  await mkdir(claudeDir, { recursive: true })
  await writeFile(join(claudeDir, 'thread.jsonl'), [
    { type: 'user', cwd: dir, message: { content: '调研量子计算资料' } },
    { type: 'assistant', message: { content: '量子比特是量子计算的基本单位。' } },
  ].map(row => JSON.stringify(row)).join('\n'))

  const openDir = join(dir, '.local', 'share', 'opencode')
  await mkdir(openDir, { recursive: true })
  const db = new DatabaseSync(join(openDir, 'opencode.db'))
  try {
    db.exec('create table session(id text primary key, title text, directory text, parent_id text, time_updated integer)')
    db.exec('create table message(id text primary key, session_id text, data text, time_created integer)')
    db.exec('create table part(id text primary key, message_id text, data text, time_created integer)')
    db.prepare('insert into session values (?, ?, ?, ?, ?)').run('ses-1', '苹果派', 'C:/demo', null, 2)
    db.prepare('insert into message values (?, ?, ?, ?)').run('msg-1', 'ses-1', '{"role":"user"}', 1)
    db.prepare('insert into part values (?, ?, ?, ?)').run('part-1', 'msg-1', JSON.stringify({ type: 'text', text: '分享一个苹果派的做法' }), 1)
  } finally { db.close() }

  const piDir = join(dir, '.pi', 'agent', 'sessions', '--demo--')
  await mkdir(piDir, { recursive: true })
  await writeFile(join(piDir, 'session.jsonl'), [
    { type: 'session', version: 3, id: 'pi-1', cwd: 'C:/demo', timestamp: '2026-12-16T10:00:00.000Z' },
    { type: 'message', id: 'm1', parentId: null, message: { role: 'user', content: '苹果派和香蕉' } },
    { type: 'message', id: 'm2', parentId: 'm1', message: { role: 'assistant', content: '好的' } },
  ].map(row => JSON.stringify(row)).join('\n'))

  const quantum = await call('searchSessions', { query: '量子 比特' })
  assert.equal(quantum.items.length, 1)
  assert.equal(quantum.items[0].agent, 'claude')
  assert.match(quantum.items[0].snippet, /量子/)

  const apple = await call('searchSessions', { query: '苹果派' })
  assert.equal(apple.total >= 2, true)
  assert.deepEqual(apple.items.map(item => item.agent).sort(), ['opencode', 'pi'])
  assert.ok(apple.items.every(item => /苹果派/.test(item.snippet)))

  assert.equal((await call('searchSessions', { query: '苹果 量子' })).items.length, 0)
  assert.equal((await call('searchSessions', { query: '   ' })).items.length, 0)
})
