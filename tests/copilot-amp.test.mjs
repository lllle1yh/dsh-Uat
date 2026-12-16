import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copilotMessages, copilotSessions, parseCopilotEvents } from '../src/copilot.js'
import { ampMessages, ampSessions, parseAmpThread } from '../src/amp.js'

test('Copilot CLI events.jsonl transcripts and workspace metadata are parsed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-uat-copilot-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, 'session-state', '11111111-1111-4111-8111-111111111111')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'events.jsonl')
  await writeFile(file, [
    { type: 'session.start', data: { sessionId: '11111111-1111-4111-8111-111111111111', context: { cwd: 'C:/demo/copilot' } } },
    { type: 'user.message', data: { content: 'Hello Copilot' }, timestamp: '2026-12-16T10:00:00.000Z' },
    { type: 'user.message', data: { content: '<system_notification>note</system_notification>' } },
    { type: 'assistant.message', data: { content: 'Hi from Copilot' }, timestamp: '2026-12-16T10:00:01.000Z' },
    { type: 'assistant.message', data: { content: 'subagent reply', agentId: 'agent-1' } },
    { type: 'tool.execution_complete', data: {} },
  ].map(row => JSON.stringify(row)).join('\n') + '\n{"type":"assistant.message"')
  await writeFile(join(dir, 'workspace.yaml'), 'id: 11111111-1111-4111-8111-111111111111\nname: Demo Copilot\ncwd: C:/demo/copilot\n')
  const parsed = parseCopilotEvents(await (await import('node:fs/promises')).readFile(file, 'utf8'))
  assert.equal(parsed.title, 'Hello Copilot')
  assert.equal(parsed.cwd, 'C:/demo/copilot')
  assert.equal(JSON.stringify(parsed.messages.map(m => [m.role, m.text])), JSON.stringify([['user', 'Hello Copilot'], ['assistant', 'Hi from Copilot']]))
  const items = await copilotSessions(root, 10)
  assert.equal(items.length, 1)
  assert.equal(items[0].id, '11111111-1111-4111-8111-111111111111')
  assert.equal(items[0].title, 'Demo Copilot')
  assert.equal(items[0].cwd, 'C:/demo/copilot')
  const detail = await copilotMessages(file, root)
  assert.equal(detail.messages.length, 2)
  await assert.rejects(copilotMessages(join(root, '..', 'outside.jsonl'), root), /outside/)
})

test('Amp local thread JSON cache is parsed and listed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-uat-amp-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'T-f9941a55-3765-421e-972f-05dc1138c3a3.json')
  await writeFile(file, JSON.stringify({
    v: 1, id: 'T-f9941a55-3765-421e-972f-05dc1138c3a3', created: 1765840000000,
    title: 'Amp demo', env: { cwd: 'C:/demo/amp' },
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'Hello Amp' }] },
      { role: 'assistant', content: [{ type: 'tool_use', name: 'shell' }, { type: 'text', text: 'Hi from Amp' }] },
    ],
  }))
  const parsed = parseAmpThread(await (await import('node:fs/promises')).readFile(file, 'utf8'))
  assert.equal(parsed.title, 'Amp demo')
  assert.equal(parsed.cwd, 'C:/demo/amp')
  assert.equal(JSON.stringify(parsed.messages.map(m => [m.role, m.text])), JSON.stringify([['user', 'Hello Amp'], ['assistant', 'Hi from Amp']]))
  const items = await ampSessions(root, 10)
  assert.equal(items.length, 1)
  assert.equal(items[0].id, 'T-f9941a55-3765-421e-972f-05dc1138c3a3')
  assert.equal(items[0].named, true)
  const detail = await ampMessages(file, root)
  assert.equal(detail.messages.length, 2)
  await assert.rejects(ampMessages(join(root, '..', 'outside.json'), root), /outside/)
})
