import test from 'node:test'
import assert from 'node:assert/strict'
import { nativeProjects, sessionProject, groupHistory } from '../src/native-workspace.js'

test('DSH workspace menu follows selection, scopes recent items and rechecks project access', () => {
  const project = { workspaceId: 'p', path: 'C:/demo', sessionIds: ['dsh-1'] }
  const calls = []
  let allowed = true
  const ctx = {
    workspaces: { list: { getSnapshot: () => ({ items: [project] }) } },
    remoteAccess: { source: () => ({ getSnapshot: () => allowed }) },
  }
  const item = { agent: 'codex', cwd: 'C:/Demo', id: 'codex-1', title: 'task' }
  const state = { filters: { provider: '' }, agents: {}, choices: {}, profiles: [
    { id: 'custom', agent: 'codex', available: true, name: 'custom' },
  ], history: [item, { ...item, cwd: 'C:/demo-2' }, { ...item, agent: 'claude' }] }
  const menu = nativeProjects({
    ctx, snapshot: () => state, loadMenu() {},
    showProject: (...args) => calls.push(args), startInProject: (...args) => calls.push(args),
    chooseProfile: (...args) => calls.push(args),
  }, { claude: 'Claude Code', codex: 'Codex' })
  assert.equal(menu.resolve(project).length, 2)
  state.filters.provider = 'codex'
  const actions = menu.resolve(project)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].id, 'codex')
  const [start, view, profiles, recent] = actions[0].children
  assert.equal(actions[0].children.length, 4)
  assert.equal(sessionProject(ctx, 'dsh-1'), project.path)
  assert.equal(sessionProject(ctx, 'alien'), undefined)
  assert.deepEqual(calls, [])
  profiles.children[1].run()
  view.run()
  start.run()
  recent.run()
  assert.deepEqual(calls, [['codex', 'custom'], ['codex', project.path], ['codex', project.path], ['codex', item.cwd, item]])
  allowed = false
  assert.deepEqual(menu.resolve(project), [])
  assert.throws(start.run, /工作区/)
  assert.equal(sessionProject(ctx, 'dsh-1'), undefined)
  allowed = true
  project.path = 'C:/other'
  assert.throws(recent.run, /工作区/)
})

test('native folders use the nearest ancestor, preserve ungrouped and hide other agents', () => {
  const projects = [{ path: 'C:/code', workspaceId: 'a' }, { path: 'c:/code/app', workspaceId: 'b' }]
  const items = ['C:/Code/app/src', 'C:/code/app-old', 'C:/codec', ''].map((cwd, id) => ({ agent: 'claude', id, cwd }))
  const groups = groupHistory(projects, [...items, ...items, { agent: 'codex', id: 'other', cwd: 'C:/code' }], 'claude')
  assert.deepEqual(groups.get('a'), [items[1]])
  assert.deepEqual(groups.get('b'), [items[0]])
  assert.deepEqual(groups.get(''), [items[2]])
})
