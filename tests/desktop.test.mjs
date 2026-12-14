import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { compileBridge, createDesktopHost, startBridge, windowTargets, nativeTargets } from '../src/desktop-host.js'

const args = { id: 'doubao', token: randomUUID(), visible: true,
  rect: { x: 100, y: 50, width: 320, height: 250, viewWidth: 500, viewHeight: 400 } }

test('desktop leases reject arbitrary targets, malformed bounds, duplicate claims and late layout after close', async t => {
  let connections = 0, releases = 0
  const host = createDesktopHost({ attach: async () => {
    connections++
    return { sync: async rect => ({ status: rect ? 'attached' : 'hidden' }), release: async () => { releases++ } }
  } })
  t.after(() => host.dispose())
  await assert.rejects(host.sync({ ...args, id:'other' }), /无效/)
  await assert.rejects(host.sync({ ...args, rect:{ ...args.rect, x:-1 } }), /尺寸/)
  await host.sync({ ...args, visible:false })
  assert.equal(connections, 0)
  assert.equal((await host.sync(args)).status, 'attached')
  await assert.rejects(host.sync({ ...args, token:randomUUID() }), /其他标签/)
  await host.sync({ ...args, visible:false })
  await host.sync(args)
  assert.equal(connections, 1)
  await host.release(args)
  await host.release(args)
  await assert.rejects(host.sync(args), /已关闭/)
  assert.equal(releases, 1)
})

test('closing during detection aborts the attach; expiry restores a disconnected window', async t => {
  const gate = Promise.withResolvers()
  let released = 0
  const host = createDesktopHost({ ttl: 40, attach: () => gate.promise })
  t.after(() => host.dispose())
  const sync = host.sync(args)
  await Promise.resolve()
  const close = host.release(args)
  gate.resolve({ sync: () => assert.fail(), release: () => { released++ } })
  await assert.rejects(sync)
  await close
  assert.equal(released, 1)
  const second = createDesktopHost({ ttl: 40, attach: async () => ({ sync: () => ({status:'attached'}), release: () => { released++ } }) })
  await second.sync(args)
  await delay(100)
  await second.dispose()
  assert.equal(released, 2)
})

test('Doubao launcher matches only the paired GUI, and arbitrary imports stay exact', () => {
  const launcher = 'D:\\Apps\\Doubao\\Doubao.exe'
  const gui = 'D:\\Apps\\Doubao\\app\\Doubao.exe'
  assert.deepEqual(windowTargets('doubao',launcher), [launcher,gui])
  assert.deepEqual(windowTargets('doubao',gui), [gui,launcher])
  assert.deepEqual(windowTargets('app:' + '0'.repeat(64),launcher), [launcher])
})

test('cold start resolves Doubao GUI first and tracks launcher apps without substituting arbitrary programs', async () => {
  const root = 'D:\\Tools\\Doubao.exe', gui = 'D:\\Tools\\app\\Doubao.exe'
  assert.deepEqual(await nativeTargets('doubao', root, async p => p === gui), [gui, root])
  assert.deepEqual(await nativeTargets('doubao', root, async () => false), [root, gui])
  assert.deepEqual(await nativeTargets('doubao', gui), [gui, root])
  const id = 'app:' + '3'.repeat(64)
  assert.deepEqual(await nativeTargets(id, 'D:\\Tools\\Feishu.exe', async () => true),
    ['D:\\Tools\\Feishu.exe', 'D:\\Tools\\app\\Feishu.exe'])
  assert.deepEqual(await nativeTargets(id, 'D:\\Tools\\Notes.exe', async () => false), ['D:\\Tools\\Notes.exe'])
})

test('isolated desktop routes key messages to the focused guest across tab changes', {
  skip: process.platform !== 'win32', timeout: 45000,
}, async () => {
  const compiled = await compileBridge()
  const dir = dirname(compiled.helper)
  try {
    const exe = join(dir, 'FocusProbe.exe')
    execFileSync(join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),
      ['/nologo','/target:winexe','/out:'+exe,'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
        join(import.meta.dirname,'FocusProbe.cs')], { windowsHide:true, timeout:12000 })
    await copyFile(exe,join(dir,'Guest.exe'))
    execFileSync(exe,[],{windowsHide:true,timeout:22000})
    const result = await readFile(join(dir,'focus.log'),'utf8')
    assert.doesNotMatch(result, /ERROR|guestFocus=False|leftGuest=False/)
    assert.match(result,/guest=1 host=\r?\n/)
    assert.match(result,/guest=12 host=\r?\n/)
  } finally {
    await compiled.cleanup()
  }
})

test('Windows: an accepted window is a child of a clipped helper viewport inside the host and restores on release', {
  skip: process.platform !== 'win32', timeout: 75000,
}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'hangar-embed-'))
  const children = []
  async function fixture(name) {
    const exe = join(dir, name + '.exe')
    execFileSync(join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
      ['/nologo','/target:winexe','/out:' + exe,'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
        join(import.meta.dirname, 'DockFixture.cs')], { windowsHide:true, timeout:6000 })
    const child = spawn(exe, [], { windowsHide:true, stdio:['pipe','pipe','ignore'] })
    children.push(child)
    const lines = createInterface({ input:child.stdout })
    const read = async () => (await once(lines,'line',{signal:AbortSignal.timeout(4000)}))[0]
    const ready = await read()
    assert.equal(ready,'ready')
    return { exe, pid:child.pid, async state(command = 'state') { const reply = read(); child.stdin.write(command + '\n'); return reply } }
  }
  let bridge, compiled
  try {
    const parent = await fixture('HangarFixtureParent')
    // The launch path deliberately does not exist. Only a matching GUI in app/ can work.
    await mkdir(join(dir,'app'))
    const app = await fixture(join('app', 'Doubao'))
    const before = await app.state()
    const cold = performance.now()
    compiled = await compileBridge()
    bridge = await startBridge(parent.pid, parent.exe, compiled)
    await bridge.ready
    assert.equal(await app.state(), before)
    const warm = performance.now()
    bridge.assign(join(dir,'Doubao.exe'), 'doubao')
    assert.equal((await bridge.sync(args.rect)).status,'existing')
    t.diagnostic('background preparation ' + Math.round(warm-cold) + ' ms; prepared window lookup ' + Math.round(performance.now()-warm) + ' ms')
    assert.equal(await app.state(), before)
    assert.equal((await bridge.sync(args.rect, true)).status,'attached')
    const [owner, helper, ...geometry] = (await app.state('container')).split(' ')
    assert.equal(Number(owner), parent.pid)
    assert.ok(Number(helper) && ![parent.pid, app.pid].includes(Number(helper)))
    assert.equal(geometry.join(' '), '200 100 640 500 True True')
    assert.equal(await app.state(),'1 1 0 0 640 500')
    assert.equal(await app.state('input'), 'test-123')
    assert.equal(await app.state('control'), 'clicked-1')
    assert.equal((await bridge.sync(null)).status,'hidden')
    assert.match(await app.state(),/^1 0 /)
    await bridge.sync({ ...args.rect, width:260 })
    assert.equal(await app.state(),'1 1 0 0 520 500')
    assert.equal(await app.state('container'), owner + ' ' + helper + ' 200 100 520 500 True True')
    assert.equal(await app.state('control'), 'clicked-2')
    assert.equal(await app.state('input'), 'test-123')
    await bridge.release()
    assert.equal(await app.state(),before)
    bridge = await startBridge(parent.pid, parent.exe, compiled)
    bridge.assign(app.exe)
    assert.equal((await bridge.sync(args.rect)).status,'existing')
    assert.equal((await bridge.sync(args.rect, true)).status,'attached')
    assert.equal((await bridge.sync(null)).status, 'hidden')
    await bridge.release()
    assert.equal(await app.state(),before)
    bridge = await startBridge(parent.pid, parent.exe, compiled)
    bridge.assign(app.exe)
    assert.equal((await bridge.sync(args.rect)).status, 'existing')
    await assert.rejects(bridge.sync({ ...args.rect, width:60 }, true), /最小窗口尺寸/)
    await bridge.release()
    assert.equal(await app.state(),before)

    await t.test('skip an early blank Chromium window until the actual renderer is embedded', async () => {
      const exe = join(dir, 'HangarContent.exe')
      const log = exe + '.state'
      await copyFile(parent.exe, exe)
      bridge = await startBridge(parent.pid, parent.exe, compiled)
      try {
        await bridge.ready
        bridge.assign(exe)
        assert.equal((await bridge.sync(args.rect)).status, 'starting')
        const surface = async size => {
          let observed
          for (let i = 0; i < 120; i++) {
            await delay(40)
            observed = await readFile(log, 'utf8').catch(() => '')
            assert.doesNotMatch(observed, /blank/)
            if (observed.trim().endsWith('content ' + parent.pid + ' ' + size)) return
          }
          assert.fail('Expected surface ' + size + '; got ' + observed)
        }
        await surface('640x500')
        assert.equal((await bridge.sync(args.rect)).status, 'attached')
        await bridge.sync({ ...args.rect, width:380, height:310 })
        await surface('760x620')
        await bridge.sync({ ...args.rect, width:260 })
        await surface('520x500')
      } finally {
        await bridge.release()
        await writeFile(log + '.stop', '')
      }
    })

    await t.test('one sync cold-starts and embeds the new app without a second renderer request', async () => {
      const exe = join(dir, 'HangarCold.exe')
      const log = exe + '.state'
      await copyFile(parent.exe, exe)
      const expectState = async expected => {
        let states
        for (let i = 0; i < 100; ++i) {
          states = await readFile(log, 'utf8').catch(() => '')
          if (states.trim().split(/\r?\n/).at(-1) === expected) return
          await delay(40)
        }
        assert.fail('Expected ' + expected + '; observed ' + states)
      }
      bridge = await startBridge(parent.pid, parent.exe, compiled)
      try {
        await bridge.ready
        bridge.assign(exe)
        assert.equal((await bridge.sync(args.rect)).status, 'starting')
        await expectState(parent.pid + ' True 640 500')
        assert.equal((await bridge.sync(null)).status, 'hidden')
        await expectState(parent.pid + ' False 640 500')
        assert.equal((await bridge.sync({ ...args.rect, width:260 })).status, 'attached')
        await expectState(parent.pid + ' True 520 500')
        await bridge.release()
        await expectState('0 True 1000 800')
      } finally {
        await bridge.release()
        await writeFile(log + '.stop', '')
      }
    })
    await t.test('a tab close sends the normal close request even when the tab is hidden', async () => {
      const exe = join(dir,'HangarClose.exe')
      await copyFile(parent.exe,exe)
      const target = spawn(exe, [], { windowsHide:true, stdio:['pipe','pipe','ignore'] })
      children.push(target)
      const stdout = createInterface({ input:target.stdout })
      await once(stdout,'line',{signal:AbortSignal.timeout(5000)})
      bridge = await startBridge(parent.pid,parent.exe,compiled)
      bridge.assign(exe)
      assert.equal((await bridge.sync(args.rect)).status,'existing')
      assert.equal((await bridge.sync(args.rect,true)).status,'attached')
      await bridge.sync(null)
      const exited = once(target,'exit',{signal:AbortSignal.timeout(5000)})
      assert.equal(await bridge.closeWindow(),true)
      assert.equal((await exited)[0],0)
      await bridge.release()
    })

    await t.test('a stale selection never takes a different window; cancellation and tray close stay local', async () => {
      assert.equal(await app.state('extra'), 'extra')
      bridge = await startBridge(parent.pid, parent.exe, compiled)
      bridge.assign(app.exe)
      const options = await bridge.sync(args.rect)
      assert.equal(options.status, 'choices')
      const extra = options.choices.find(c => c.title === 'Secondary')
      const main = options.choices.find(c => c.width === 1000)
      assert.ok(extra && main)
      assert.equal(await app.state('remove'), 'removed')
      const fresh = await bridge.sync(args.rect, false, extra.key)
      assert.equal(fresh.status, 'choices')
      assert.deepEqual(fresh.choices, [main])
      assert.equal(await app.state(), before)
      assert.equal((await bridge.sync(args.rect, false, main.key)).status, 'attached')
      assert.equal(await app.state('refuse'), 'refuse')
      assert.equal(await bridge.closeWindow(), false)
      assert.equal(await app.state(), '1 1 0 0 640 500')
      assert.equal(await app.state('tray'), 'tray')
      assert.equal(await bridge.closeWindow(), true)
      await bridge.release()
      assert.match(await app.state(), /^0 0 /)
    })
  } finally {
    await bridge?.release().catch(() => {})
    await compiled?.cleanup()
    for (const child of children.reverse()) {
      if (child.exitCode !== null) continue
      const exited = once(child,'exit',{ signal:AbortSignal.timeout(2500) })
      child.stdin.end('stop\n')
      await exited.catch(() => child.kill())
    }
    await rm(dir, {recursive:true, force:true, maxRetries:3})
  }
})
