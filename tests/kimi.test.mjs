import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { kimiMessages, kimiSessions, parseKimiWire } from '../src/kimi.js'

test('Kimi Code wire transcripts and session index are parsed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-uat-kimi-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, 'sessions', 'proj', 'ses_demo')
  await mkdir(join(dir, 'agents', 'main'), { recursive: true })
  const wire = join(dir, 'agents', 'main', 'wire.jsonl')
  await writeFile(wire, [
    { type: 'metadata', min_protocol_version: '1.0' },
    { type: 'context.append_message', agentId: 'main', message: { role: 'user', content: [{ type: 'text', text: 'Hello Kimi' }] } },
    { type: 'context.append_message', agentId: 'main', message: { role: 'user', origin: { kind: 'injection' }, content: 'injected' } },
    { type: 'context.append_loop_event', agentId: 'main', event: { type: 'content.part', part: { type: 'text', text: 'Hi there' } } },
    { type: 'context.append_loop_event', agentId: 'main', event: { type: 'content.part', part: { type: 'think', text: 'hidden' } } },
    { type: 'context.append_loop_event', agentId: 'main', event: { type: 'content.part', part: { type: 'text', text: 'Done' } } },
  ].map(row => JSON.stringify(row)).join('\n'))
  await writeFile(join(root, 'session_index.jsonl'), JSON.stringify({ sessionId: 'ses_demo', sessionDir: dir, workDir: 'C:/demo/kimi' }) + '\n')
  const parsed = parseKimiWire(await (await import('node:fs/promises')).readFile(wire, 'utf8'))
  assert.equal(parsed.title, 'Hello Kimi')
  assert.deepEqual(parsed.messages.map(message => [message.role, message.text]), [['user', 'Hello Kimi'], ['assistant', 'Hi there\nDone']])
  const items = await kimiSessions(root, 10)
  assert.equal(items.length, 1)
  assert.equal(items[0].id, 'ses_demo')
  assert.equal(items[0].cwd, 'C:/demo/kimi')
  const detail = await kimiMessages(wire, root)
  assert.equal(detail.messages.length, 2)
  await assert.rejects(kimiMessages(join(root, '..', 'outside.jsonl'), root), /outside/)
})
