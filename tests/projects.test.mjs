import test from 'node:test'
import assert from 'node:assert/strict'
import { keyOf, readProjects, moveProject, recentGroups } from '../src/projects.js'

const history = [
  { cwd: 'C:\\One\\Work', title: 'Alpha', agent: 'codex' },
  { cwd: 'D:/Work', title: 'Beta', agent: 'claude' },
  { cwd: 'C:/Other', title: 'Gamma', agent: 'codex' },
  { cwd: 'c:/ONE/Work/', title: 'Delta', agent: 'claude' },
]
const keys = (items, order = [], opts = {}) => recentGroups(items, { query: '', ...opts }, order).map(([key]) => key)

test('start closed; distinguish folders with the same name and normalize Windows aliases', () => {
  assert.deepEqual(readProjects(null), { order: [], expanded: [] })
  assert.deepEqual(readProjects('{'), readProjects(null))
  assert.deepEqual(keys(history, [], { cwd: 'C:/Other' }), ['c:/one/work','d:/work','c:/other'])
  const saved = readProjects(JSON.stringify({ expanded: ['C:\\one\\WORK','c:/one/work/',false] }))
  assert.deepEqual(saved.expanded, ['c:/one/work'])
  assert.notEqual(keyOf('/Root'), keyOf('/root'))
})

test('filtered drag preserves hidden groups and survives history refresh and new projects', () => {
  const [from, to] = keys(history, [], { provider: 'codex' })
  const order = moveProject([], history, from, to, true)
  assert.deepEqual(order, ['d:/work', 'c:/other', 'c:/one/work'])
  const saved = readProjects(JSON.stringify({ order, expanded: [from] }))
  const next = [{ cwd: '/new' }, ...history.toReversed()]
  assert.deepEqual(keys(next, saved.order), [...order, '/new'])
  assert.deepEqual(moveProject(order, history, from, 'd:/work', false), ['c:/one/work','d:/work','c:/other'])
  assert.deepEqual(keys(history, order, { query: 'alpha' }), [from])
  assert.deepEqual(saved.expanded, [from])
})
