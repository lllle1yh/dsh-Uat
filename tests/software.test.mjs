import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { createSoftwareManager } from '../src/software.js'

const npm = ['D:\\Node\\node.exe', 'D:\\Node\\npm-cli.js']
const winget = 'C:\\WindowsApps\\winget.exe'
const inert = async () => assert.fail('unexpected process launch')
function fixture(t, host, overrides = {}) {
  const manager = createSoftwareManager({
    detect: async () => host, run: inert, remember: inert, ...overrides,
  })
  t.after(() => manager.dispose())
  return manager
}
async function settle(manager) {
  for (let i = 0; i < 30 && manager.status()?.status === 'running'; i++) await tick()
  return manager.status()
}

test('Windows inventory separates same-name CLI and desktop, checks versions, tolerates partial failure', async t => {
  const manager = fixture(t, {
    npm, winget,
    codex: { prefix: 'D:\\bin', path: 'D:\\bin\\codex.cmd', version: '0.9.0' },
    'codex-desktop': { path: 'C:\\Store\\ChatGPT.exe', version: '26.1.0.0' },
    'doubao-desktop': { path: 'D:\\豆包\\Doubao.exe', version: '2.3.0' },
  }, { run: async (command, args) => {
    if (command === npm[0]) return '"0.10.0"'
    if (args.includes('ByteDance.Doubao')) return 'Version\n--------\n2.12.0\n2.8.0'
    throw new Error('offline')
  } })
  const items = (await manager.list({ checkUpdates: true })).items
  assert.equal(items.length, 13)
  const byId = Object.fromEntries(items.map(i => [i.id, i]))
  assert.ok(byId.codex.updateAvailable && !byId.codex.canOpen)
  assert.equal(byId['doubao-desktop'].latest, '2.12.0')
  assert.ok(byId['doubao-desktop'].canOpen && byId['doubao-desktop'].updateAvailable)
  assert.equal(byId.doubao.canOpen, false)
  assert.equal(byId.doubao.canInstall, true)
  assert.equal(byId.doubao.kind, 'cli')
  assert.equal(byId['codex-desktop'].latest, null)
  assert.equal(byId['codex-desktop'].source, 'Microsoft Store')
  assert.match(byId['cc-switch'].reason, /版本检查失败/)
  assert.equal(byId.claude.canChooseLocation, true)
  assert.equal(byId.opencode.canChooseLocation, true)
  assert.equal(byId.kimi.canChooseLocation, true)
  assert.equal(byId.zcode.canChooseLocation, true)
  assert.equal(byId.pi.canChooseLocation, true)
})

test('npm checks and installs fall back to the next registry when one fails', async t => {
  const host = { npm }
  const seen = []
  const manager = fixture(t, host, {
    run: async (cmd, args) => {
      seen.push(args.find(arg => String(arg).startsWith('--registry=')))
      if (seen.length === 1) throw new Error('offline')
      return '"0.10.0"'
    },
  })
  const items = (await manager.list({ checkUpdates: true })).items
  const claude = items.find(item => item.id === 'claude')
  assert.equal(claude.latest, '0.10.0')
  assert.ok(seen.some(arg => arg === '--registry=https://registry.npmjs.org/'))
  assert.ok(seen.some(arg => arg === '--registry=https://registry.npmmirror.com/'))
  seen.length = 0
  manager.start({ id: 'opencode', action: 'install' })
  await settle(manager)
  assert.ok(seen.some(arg => arg === '--registry=https://registry.npmjs.org/'))
  assert.equal(seen.length >= 2, true)
})

test('npm installation preserves exact path arguments, validates result and saves only a verified prefix', async t => {
  const host = { npm }
  const location = 'D:\\应用 程序\\Codex'
  let saved
  const manager = fixture(t, host, {
    run: async (cmd, args) => {
      assert.equal(cmd, npm[0])
      if (args.includes('view')) return '"1.0.0"'
      assert.equal(args[args.indexOf('--prefix') + 1], location)
      assert.equal(args.at(-1), '@openai/codex@latest')
      host.codex = { prefix: location, version: '1.0.0' }
    },
    remember: async (app, dir) => { saved = [app.id, dir] },
  })
  assert.equal(manager.status(), null)
  assert.throws(() => manager.start({ id: 'arbitrary', action: 'install' }), /不支持/)
  assert.throws(() => manager.start({ id: 'codex', action: 'install', location: '..\\invalid' }), /绝对目录/)
  assert.throws(() => manager.start({ id: 'doubao-desktop', action: 'install', location }), /目录/)
  assert.equal(manager.start({ id: 'codex', action: 'install', location }).status, 'running')
  assert.throws(() => manager.start({ id: 'doubao-desktop', action: 'install' }), /等待/)
  assert.equal((await settle(manager)).status, 'success')
  assert.deepEqual(saved, ['codex', location])
})

test('WinGet uses exact identities, never treats exit alone as proof, and refuses external launches', async t => {
  const host = { winget }
  const requests = []
  const manager = fixture(t, host, {
    run: async (cmd, args) => requests.push([cmd, ...args]),
  })
  manager.start({ id: 'codex-desktop', action: 'install' })
  assert.equal((await settle(manager)).status, 'error')
  assert.deepEqual(requests[0].slice(0, 7), [winget, 'install', '--id', '9PLM9XGG6VKS', '--exact', '--source', 'msstore'])
  host['doubao-desktop'] = { version: '2.0.1', path: 'D:\\apps\\Doubao.exe' }
  manager.start({ id: 'doubao-desktop', action: 'update' })
  assert.match((await settle(manager)).message, /未检测到版本变化/)
  assert.ok(requests[1].includes('ByteDance.Doubao'))
  assert.throws(() => manager.start({ id: 'doubao-desktop', action: 'open' }), /不支持/)
})

test('software manager aborts active tasks and closes once; missing managers offer only official links', async t => {
  const missing = fixture(t, {})
  assert.ok((await missing.list()).items.every(i => !i.canInstall && /^https:/.test(i.officialUrl)))
  const manager = fixture(t, { winget }, {
    run: (cmd, args, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }),
  })
  manager.start({ id: 'cc-switch', action: 'install' })
  await tick()
  assert.equal((await manager.cancel()).status, 'cancelled')
  manager.start({ id: 'doubao-desktop', action: 'install' })
  await manager.dispose()
  assert.equal(manager.status().status, 'cancelled')
  assert.throws(() => manager.start({ id: 'claude', action: 'install' }), /关闭/)
})

test('a fresh PC with only WinGet cannot install npm-only agents via an undefined package', async t => {
  const manager = fixture(t, {winget})
  const {items} = await manager.list()
  const open = items.find(row => row.id === 'opencode')
  assert.equal(open.canInstall,false)
  assert.match(open.reason,/npm/)
  assert.equal(items.find(row => row.id==='claude').canInstall,true)
  manager.start({id:'opencode',action:'install'})
  assert.equal((await settle(manager)).status,'error')
})

test('skip malformed registry replies and reuse a verified registry for installation', async t => {
  const host = {npm}
  let bad,chosen,download
  const manager = fixture(t,host,{run:async (_,args)=>{
    const registry = args.find(arg=>arg.startsWith('--registry='))
    if (args.includes('view')) {
      if (!bad) { bad=registry;return '<html>network login</html>' }
      chosen=registry
      return '"1.2.3"'
    }
    download=registry
    host.opencode={prefix:args[args.indexOf('--prefix')+1],version:'1.2.3'}
  },remember:async()=>{}})
  manager.start({id:'opencode',action:'install'})
  assert.equal((await settle(manager)).status,'success')
  assert.notEqual(chosen,bad)
  assert.equal(download,chosen)
})


test('accepts build-suffixed versions such as ZCode 4.2.0-54 and detects updates between them', async t => {
  const host = { npm, zcode: { prefix: 'D:\\bin', path: 'D:\\bin\\zcode.cmd', version: '4.2.0-53' } }
  const manager = fixture(t, host, {
    run: async (cmd, args) => {
      if (args.includes('view')) {
        if (args.some(arg => String(arg).includes('zcode-app-cli'))) return '"4.2.0-54"'
        return '"1.0.0"'
      }
      assert.equal(args.at(-1), 'zcode-app-cli@latest')
      host.zcode = { prefix: args[args.indexOf('--prefix') + 1], version: '4.2.0-54' }
    },
    remember: async () => {},
  })
  const zcode = (await manager.list({ checkUpdates: true })).items.find(item => item.id === 'zcode')
  assert.equal(zcode.latest, '4.2.0-54')
  assert.equal(zcode.version, '4.2.0-53')
  assert.equal(zcode.updateAvailable, true)
  manager.start({ id: 'zcode', action: 'update' })
  const result = await settle(manager)
  assert.equal(result.status, 'success', result.message)
})
