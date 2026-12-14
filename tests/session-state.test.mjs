import test from 'node:test'
import assert from 'node:assert/strict'
import { projectHistory, readFlags, sessionIdentity, sessionRows, updateFlags } from '../src/session-state.js'

test('pin, rename, unread, archive and restore remain separate per native agent across refreshes', () => {
  const a = { agent: 'codex', id: '1', title: 'Codex' }
  const b = { agent: 'claude', id: '1', title: 'Claude' }
  let saved = updateFlags({}, 'claude:1', { title: '  项目 Alpha  ', pinned: true, unread: true, accidental: 'x' })
  saved = readFlags(JSON.stringify(saved))
  assert.deepEqual(saved, { 'claude:1': { title: '项目 Alpha', pinned: true, unread: true } })
  const { history } = projectHistory([a, b], saved)
  assert.deepEqual(history, [{ ...b, title: '项目 Alpha', named: true }, a])
  assert.equal(b.title, 'Claude')
  saved = updateFlags(saved, 'claude:1', { archived: true })
  const archived = projectHistory([a, b], saved)
  assert.deepEqual(archived.history, [a])
  assert.equal(archived.archived.length, 1)
  const restored = projectHistory([a, b], updateFlags(saved, 'claude:1', { archived: false }))
  assert.deepEqual(restored.history, history)
  assert.deepEqual(readFlags('bad'), {})
})

test('an independent fork cannot masquerade as the resumed source or duplicate an archived row', () => {
  const source = { agent: 'codex', id: 'source', title: 'Task' }
  const resumed = { agent: 'codex', id: 'running', resumeId: source.id }
  const fork = { agent: 'codex', id: 'fresh', forkSource: source.id }
  assert.deepEqual(sessionIdentity(fork, true), { key: 'tab:fresh', id: null })
  assert.deepEqual(sessionIdentity(resumed, true), { key: 'codex:source', id: 'source' })
  const rows = sessionRows([source], [resumed, fork], { 'codex:source': { archived: true } })
  assert.equal(rows.visible.length, 1)
  assert.equal(rows.visible[0].item, fork)
  assert.equal(rows.archived.length, 1)
  assert.equal(rows.archived[0].item, resumed)
  assert.deepEqual(readFlags('{"tab:fresh":{"title":"Temporary"}}'), {})
})

test('OpenCode pin and archive survive a storage round trip', () => {
  const item = {agent:'opencode',id:'ses_demo',title:'demo'}
  const flags = updateFlags({},sessionIdentity(item).key,{archived:true,pinned:true})
  assert.equal(sessionRows([item],[],readFlags(JSON.stringify(flags))).archived[0].flags.pinned,true)
})
