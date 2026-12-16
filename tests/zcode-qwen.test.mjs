import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zcodeMessages, zcodeSessions } from '../src/zcode.js'
import { parseQwenTranscript, qwenMessages, qwenSessions } from '../src/qwen.js'

test('ZCode sessions and messages are read from the SQLite database', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-uat-zcode-'))
  const dbPath = join(root, 'db.sqlite')
  const old = process.env.ZCODE_SESSION_DB_PATH
  process.env.ZCODE_SESSION_DB_PATH = dbPath
  t.after(async () => {
    if (old === undefined) delete process.env.ZCODE_SESSION_DB_PATH
    else process.env.ZCODE_SESSION_DB_PATH = old
    await rm(root, { recursive: true, force: true })
  })
  const db = new DatabaseSync(dbPath)
  db.exec('CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, title TEXT, time_updated INTEGER)')
  db.exec('CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT)')
  db.exec('CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT)')
  db.exec("INSERT INTO session VALUES ('ses_z', NULL, 'C:/demo/zcode', 'ZCode task', 5000)")
  db.exec(`INSERT INTO message VALUES ('m1', 'ses_z', 10, '{"role":"user"}')`)
  db.exec(`INSERT INTO part VALUES ('p1', 'm1', 'ses_z', 10, '{"type":"text","text":"Hello Z"}')`)
  db.exec(`INSERT INTO message VALUES ('m2', 'ses_z', 11, '{"role":"assistant"}')`)
  db.exec(`INSERT INTO part VALUES ('p2', 'm2', 'ses_z', 11, '{"type":"text","text":"Done Z"}')`)
  db.close()
  const items = zcodeSessions(10)
  assert.equal(items.length, 1)
  assert.equal(items[0].id, 'ses_z')
  assert.equal(items[0].title, 'ZCode task')
  assert.equal(items[0].cwd, 'C:/demo/zcode')
  assert.deepEqual(zcodeMessages('ses_z').map(message => message.text), ['Hello Z', 'Done Z'])
})

test('Qwen Code transcripts and session listing are parsed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-uat-qwen-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const chats = join(root, 'projects', 'c--demo-project', 'chats')
  await mkdir(chats, { recursive: true })
  const id = '11111111-1111-4111-8111-111111111111'
  const file = join(chats, id + '.jsonl')
  await writeFile(file, [
    { type: 'user', uuid: 'u1', sessionId: id, cwd: 'C:/demo/project', timestamp: '2026-12-15T10:00:00Z', message: { role: 'user', parts: [{ type: 'text', text: 'Hello Qwen' }] } },
    { type: 'assistant', uuid: 'a1', sessionId: id, timestamp: '2026-12-15T10:00:01Z', message: { role: 'assistant', parts: [{ type: 'text', text: 'Hi from Qwen' }] } },
  ].map(row => JSON.stringify(row)).join('\n'))
  await writeFile(join(chats, id + '.title.json'), JSON.stringify({ version: 1, displayName: 'Qwen Named' }))
  const parsed = parseQwenTranscript(await (await import('node:fs/promises')).readFile(file, 'utf8'))
  assert.equal(parsed.id, id)
  assert.equal(parsed.cwd, 'C:/demo/project')
  assert.deepEqual(parsed.messages.map(message => message.text), ['Hello Qwen', 'Hi from Qwen'])
  const items = await qwenSessions(root, 10)
  assert.equal(items.length, 1)
  assert.equal(items[0].title, 'Qwen Named')
  assert.equal(items[0].named, true)
  const detail = await qwenMessages(file, root)
  assert.equal(detail.messages.length, 2)
  await assert.rejects(qwenMessages(join(root, '..', 'outside.jsonl'), root), /outside/)
})
