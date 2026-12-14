import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { runInNewContext } from 'node:vm'

// Exercise the actual workspace without creating an xterm or a native window.
async function workspace(t) {
  const bundle = await build({
    absWorkingDir: import.meta.dirname, entryPoints: ['../src/workspace.js'],
    write: false, bundle: true, format: 'iife', globalName: 'hangar',
    plugins: [{ name: 'isolated-views', setup(builder) {
      builder.onLoad({ filter: /[\\/]terminal\.js$/ }, () => ({
        contents: 'export const createTerminal = () => ({ focus() {}, dispose() {} })',
      }))
      builder.onLoad({ filter: /[\\/]desktop-panel\.jsx$/ }, () => ({
        contents: 'export const desktopApps = {}, createDesktopSession = () => ({ dispose() {} })',
      }))
    } }],
  })
  const storage = new Map()
  const api = runInNewContext(bundle.outputFiles[0].text + '\nhangar', {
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
