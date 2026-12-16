import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parsePiSession, piMessages, piSessions } from '../src/pi.js'

test('Pi sessions are parsed from jsonl trees and listed newest first', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-uat-pi-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, '--demo-project--')
  await mkdir(folder, { recursive: true })
  const older = join(folder, '2026-12-14T10-00-00_11111111-1111-4111-8111-111111111111.jsonl')
  const newer = join(folder, '2026-12-15T10-00-00_22222222-2222-4222-8222-222222222222.jsonl')
  await writeFile(older, [
    { type: 'session', version: 3, id: '11111111-1111-4111-8111-111111111111', timestamp: '2026-12-14T10:00:00.000Z', cwd: 'C:/demo/project' },
    { type: 'message', id: 'm1', parentId: null, message: { role: 'user', content: 'First prompt', timestamp: 1 } },
    { type: 'message', id: 'm2', parentId: 'm1', message: { role: 'assistant', content: [{ type: 'text', text: 'Answer one' }, { type: 'thinking', thinking: 'hmm' }], timestamp: 2 } },
  ].map(row => JSON.stringify(row)).join('\n'))
  await writeFile(newer, [
    { type: 'session', version: 3, id: '22222222-2222-4222-8222-222222222222', timestamp: '2026-12-15T10:00:00.000Z', cwd: 'C:/demo/project' },
    { type: 'message', id: 'm1', parentId: null, message: { role: 'user', content: [{ type: 'text', text: 'Hello Pi' }], timestamp: 3 } },
    { type: 'session_info', id: 'n1', parentId: 'm1', name: 'Named session' },
    { type: 'message', id: 'm2', parentId: 'n1', message: { role: 'assistant', content: [{ type: 'text', text: 'Hi there' }], timestamp: 4 } },
  ].map(row => JSON.stringify(row)).join('\n'))
  await utimes(older, new Date('2026-12-14T10:00:00Z'), new Date('2026-12-14T10:00:00Z'))
  await utimes(newer, new Date('2026-12-15T10:00:00Z'), new Date('2026-12-15T10:00:00Z'))
  const parsed = parsePiSession(await (await import('node:fs/promises')).readFile(newer, 'utf8'))
  assert.equal(parsed.id, '22222222-2222-4222-8222-222222222222')
  assert.equal(parsed.cwd, 'C:/demo/project')
  assert.equal(parsed.title, 'Named session')
  assert.deepEqual(parsed.messages.map(message => message.text), ['Hello Pi', 'Hi there'])
  const items = await piSessions(root, 10)
  assert.equal(items.length, 2)
  assert.equal(items[0].id, '22222222-2222-4222-8222-222222222222')
  assert.equal(items[0].named, true)
  assert.equal(items[1].title, 'First prompt')
  assert.equal(items[1].agent, undefined)
  const detail = await piMessages(older, root)
  assert.equal(detail.messages.length, 2)
  await assert.rejects(piMessages(join(root, '..', 'outside.jsonl'), root), /outside/)
})
