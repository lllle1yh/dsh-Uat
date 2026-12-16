import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdir, mkdtemp, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseCopilotEvents, copilotSessions } from '../src/copilot.js'
import { parseAmpThread } from '../src/amp.js'
import { parseQwenTranscript, qwenSessions } from '../src/qwen.js'
import { parsePiSession } from '../src/pi.js'
import { sessionsFromSqlite, messagesFromSqlite, deleteSqliteSession } from '../src/opencode.js'

const fixture = (...parts) => resolve(import.meta.dirname, 'fixtures', ...parts)

test('CLI fixture regressions: Copilot, Amp, Qwen and Pi parsers tolerate real-world noise', async t => {
  const copilot = parseCopilotEvents(await readFile(fixture('copilot', 'events.jsonl'), 'utf8'))
  assert.equal(copilot.title, 'Inspect the project')
  assert.equal(copilot.cwd, 'C:/demo/copilot')
  assert.equal(JSON.stringify(copilot.messages.map(m => [m.role, m.text])),
    JSON.stringify([['user', 'Inspect the project'], ['assistant', 'Here is the summary.']]))
  const copilotRoot = await mkdtemp(join(tmpdir(), 'dsh-uat-copilot-fixture-'))
  t.after(() => rm(copilotRoot, { recursive: true, force: true }))
  const copilotDir = join(copilotRoot, 'session-state', 'copilot-fixture-1')
  await mkdir(copilotDir, { recursive: true })
  await copyFile(fixture('copilot', 'events.jsonl'), join(copilotDir, 'events.jsonl'))
  await copyFile(fixture('copilot', 'workspace.yaml'), join(copilotDir, 'workspace.yaml'))
  const copilotList = await copilotSessions(copilotRoot, 10)
  assert.equal(copilotList.length, 1)
  assert.equal(copilotList[0].title, 'Copilot Demo')
  assert.equal(copilotList[0].named, true)

  const amp = parseAmpThread(await readFile(fixture('amp', 'T-fixture-thread.json'), 'utf8'))
  assert.equal(amp.id, 'T-fixture-thread')
  assert.equal(amp.title, 'Refactor the parser')
  assert.equal(amp.cwd, 'C:/demo/amp')
  assert.equal(JSON.stringify(amp.messages.map(m => [m.role, m.text])), JSON.stringify([
    ['user', 'Refactor the parser'], ['assistant', 'I will start by reading files.'],
    ['user', 'Thanks'], ['assistant', 'Done.'],
  ]))

  const qwenRoot = await mkdtemp(join(tmpdir(), 'dsh-uat-qwen-fixture-'))
  t.after(() => rm(qwenRoot, { recursive: true, force: true }))
  const chats = join(qwenRoot, 'projects', 'demo', 'chats')
  await mkdir(chats, { recursive: true })
  await copyFile(fixture('qwen', 'valid.jsonl'), join(chats, 'qwen-fixture-1.jsonl'))
  await copyFile(fixture('qwen', 'bad.jsonl'), join(chats, 'bad.jsonl'))
  assert.equal(parseQwenTranscript(await readFile(fixture('qwen', 'valid.jsonl'), 'utf8')).title, 'Hello Qwen')
  const qwenList = await qwenSessions(qwenRoot, 10)
  assert.equal(qwenList.length, 1)
  assert.equal(qwenList[0].id, 'qwen-fixture-1')

  const pi = parsePiSession(await readFile(fixture('pi', 'valid.jsonl'), 'utf8'))
  assert.equal(pi.title, 'Hello Pi')
  assert.equal(pi.messages.length, 2)
  const partial = parsePiSession(await readFile(fixture('pi', 'partial.jsonl'), 'utf8'))
  assert.equal(partial.id, 'pi-bad')
  assert.equal(partial.messages.length, 1)
})

test('SQLite history degrades safely on unexpected schema', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-uat-sqlite-fixture-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const dbPath = join(dir, 'opencode.db')
  const db = new DatabaseSync(dbPath)
  try { db.exec('create table session(id text primary key)') } finally { db.close() }
  assert.deepEqual(sessionsFromSqlite(dbPath, 10), [])
  assert.throws(() => messagesFromSqlite(dbPath, 'bad id!'), /会话 ID 无效/)
  await assert.rejects(deleteSqliteSession(dbPath, 'ses-1', 'opencode'), /不支持删除/)
})
