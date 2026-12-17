import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { runInNewContext } from 'node:vm'

// Exercise the actual workspace without creating an xterm or a native window.
async function workspace(t, sharedStorage) {
  const bundle = await build({
    absWorkingDir: import.meta.dirname, entryPoints: ['../src/workspace.js'],
    write: false, bundle: true, format: 'iife', globalName: 'uat',
    plugins: [{ name: 'isolated-views', setup(builder) {
      builder.onLoad({ filter: /[\\/]terminal\.js$/ }, () => ({
        contents: 'export const createTerminal = () => ({ focus() {}, dispose() {} })',
      }))
    } }],
  })
  const storage = sharedStorage || new Map()
  const api = runInNewContext(bundle.outputFiles[0].text + '\nuat', {
    crypto: globalThis.crypto, clearTimeout, setTimeout,
    localStorage: { getItem: key => storage.get(key), setItem: (k,v) => storage.set(k,v) },
  })
  const ws = api.createWorkspace({layout:{selectPanel() {}}})
  t.after(ws.dispose)
  return ws
}

test('only agent navigation changes the workspace scope, even when revisiting an older tab', async t => {
  const ws = await workspace(t)
  const provider = () => ws.snapshot().filters.provider
  ws.startInProject('codex', 'C:/project', {id:'c1', title:'Codex'})
  const codex = ws.snapshot().active
  assert.equal(provider(), '')
  ws.startInProject('claude', 'C:/other', {id:'a1', title:'Claude'})
  const claude = ws.snapshot().active
  assert.equal(provider(), '')
  ws.showProvider('codex')
  ws.showTab(claude)
  assert.equal(provider(), 'codex')
  assert.equal(ws.snapshot().cwd, 'C:/project')
  ws.showLauncher()
  assert.equal(provider(), 'codex')
  ws.showTab(codex)
  ws.close(codex)
  assert.equal(ws.snapshot().active, claude)
  assert.equal(provider(), 'codex')
  ws.showProvider('')
  ws.showProject('claude', 'C:/other')
  assert.equal(provider(), '')
  ws.filter({query:'demo'})
  ws.startInProject('claude', 'C:/other', {id:'a1', title:'Claude'})
  assert.equal(ws.snapshot().filters.query, 'demo')
  assert.equal(provider(), '')
})


test('open terminal tabs restore after workspace recreation with their active tab', async t => {
  const storage = new Map()
  const first = await workspace(t, storage)
  first.startInProject('claude', 'C:/project', { id: 's1', title: 'Claude session' })
  const claudeId = first.snapshot().active
  first.startInProject('codex', 'C:/other', { id: 's2', title: 'Codex session' })
  first.select(claudeId)
  first.dispose()
  const second = await workspace(t, storage)
  await new Promise(resolve => setTimeout(resolve, 20))
  const state = second.snapshot()
  assert.equal(state.tabs.length, 2)
  assert.equal(JSON.stringify(state.tabs.map(tab => [tab.agent, tab.resumeId])), JSON.stringify([['claude', 's1'], ['codex', 's2']]))
  const active = state.tabs.find(tab => tab.id === state.active)
  assert.equal(active?.resumeId, 's1')
})


test('terminal tabs can be reordered and keep their persisted order', async t => {
  const storage = new Map()
  const ws = await workspace(t, storage)
  ws.startInProject('claude', 'C:/a', { id: 'a1', title: 'A' })
  const first = ws.snapshot().active
  ws.startInProject('codex', 'C:/b', { id: 'b1', title: 'B' })
  const second = ws.snapshot().active
  ws.startInProject('opencode', 'C:/c', { id: 'c1', title: 'C' })
  const third = ws.snapshot().active
  ws.moveTab(third, first, false)
  assert.equal(JSON.stringify(ws.snapshot().tabs.map(tab => tab.title)), JSON.stringify(['C', 'A', 'B']))
  ws.moveTab(first, second, true)
  assert.equal(JSON.stringify(ws.snapshot().tabs.map(tab => tab.title)), JSON.stringify(['C', 'B', 'A']))
  ws.moveTab(first, second, false)
  assert.equal(JSON.stringify(ws.snapshot().tabs.map(tab => tab.title)), JSON.stringify(['C', 'A', 'B']))
})


test('launch presets, language, settings and project bindings persist', async t => {
  const storage = new Map()
  const ws = await workspace(t, storage)
  ws.setLanguage('en')
  ws.setSettings({ notifications: false, closeConfirm: false, trashDays: 7 })
  ws.saveLaunchPreset('claude', { name: 'Plan', args: '--permission-mode plan', env: 'FOO=bar', active: true })
  ws.bindProjectProfile('claude', 'C:/Project', 'local:11111111-1111-4111-8111-111111111111')
  const preset = ws.snapshot().launchConfigs.claude.presets[0]
  assert.equal(ws.snapshot().launchConfigs.claude.activeId, preset.id)
  assert.equal(ws.projectProfileId('claude', 'c:/project/'), 'local:11111111-1111-4111-8111-111111111111')
  ws.startInProject('claude', 'C:/Project')
  const tab = ws.snapshot().tabs.find(item => item.id === ws.snapshot().active)
  assert.equal(tab.extraArgs, '--permission-mode plan')
  assert.equal(tab.extraEnv, 'FOO=bar')
  assert.equal(tab.presetName, 'Plan')
  ws.dispose()
  const second = await workspace(t, storage)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(second.snapshot().language, 'en')
  assert.equal(second.snapshot().settings.notifications, false)
  assert.equal(second.snapshot().settings.trashDays, 7)
  assert.equal(second.snapshot().launchConfigs.claude.presets[0].name, 'Plan')
  assert.equal(second.projectProfileId('claude', 'C:/Project'), 'local:11111111-1111-4111-8111-111111111111')
  second.setActivePreset('claude', '')
  assert.equal(second.snapshot().launchConfigs.claude.activeId, '')
  second.deleteLaunchPreset('claude', preset.id)
  assert.equal(second.snapshot().launchConfigs.claude.presets.length, 0)
})
