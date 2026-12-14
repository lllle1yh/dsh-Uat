import { spawn, execFile } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { basename, join, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { desktopInventory } from './software-windows.js'

const ids = new Set(['codex-desktop', 'doubao', 'cc-switch'])
const errors = {
  VIEWPORT_FAILED: '无法创建 DSH 子窗口容器',
  STYLE_DENIED: '应用拒绝切换为子窗口，已停止嵌入',
  PARENT_DENIED: '应用不支持嵌入，或窗口权限不同',
  HOST_WINDOW: '找不到唯一的 DSH 桌面主窗口',
  WINDOW_CHANGED: '应用窗口已关闭或变更，请重试',
  START_FAILED: '无法启动本机应用，请在应用中心检查程序路径和权限',
  START_TIMEOUT: '未获得可嵌入的主窗口，请检查应用状态后重试',
  DPI_MISMATCH: '应用与 DSH 的缩放模式不兼容',
  NOT_RESPONDING: '应用没有响应，请稍后重试',
  RESTORE_FAILED: '无法还原应用窗口',
  RESIZE_FAILED: '无法将窗口调整到面板大小',
  SHOW_FAILED: '窗口未能正常显示，请重试',
  TOO_SMALL: '工作区小于应用的最小窗口尺寸，请放大 DSH 后重试',
}
function check({ id, token }) {
  if ((!ids.has(id) && !(typeof id === 'string' && /^app:[0-9a-f]{64}$/.test(id))) ||
      typeof token !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) {
    throw Error('无效的桌面标签')
  }
}
function bounds(rect) {
  const { x, y, width, height, viewWidth, viewHeight } = rect ?? {}
  if (![x, y, width, height, viewWidth, viewHeight].every(Number.isSafeInteger) ||
      x < 0 || y < 0 || width < 40 || height < 40 || viewWidth > 32768 || viewHeight > 32768 ||
      x + width > viewWidth || y + height > viewHeight) throw Error('桌面面板尺寸无效')
  return { x, y, width, height, viewWidth, viewHeight }
}

// The native helper launches the first path and only uses the second for matching.
export function windowTargets(id, exe) {
  const binary = win32.basename(exe)
  if (id !== 'doubao' || binary.toLowerCase() !== 'doubao.exe') return [exe]
  const folder = win32.dirname(exe)
  const name = win32.basename(folder).toLowerCase()
  if (name === 'launcher' && win32.basename(win32.dirname(folder)).toLowerCase() === 'app') {
    return [exe, win32.join(folder, '..', 'Doubao.exe')]
  }
  if (name === 'app') return [exe, win32.join(folder, '..', 'Doubao.exe')]
  return [exe, win32.join(folder, 'app', 'Doubao.exe')]
}

export async function nativeTargets(id, exe, exists = path => access(path).then(() => true, () => false)) {
  const paths = windowTargets(id, exe)
  const folder = win32.dirname(exe)
  if (id === 'doubao' && paths[1] && win32.basename(folder).toLowerCase() !== 'app' && await exists(paths[1])) {
    return [paths[1], exe]
  }
  if (paths.length === 1 && /^app:/.test(id) && win32.basename(folder).toLowerCase() !== 'app') {
    const sibling = win32.join(folder, 'app', win32.basename(exe))
    if (await exists(sibling)) return [exe, sibling]
  }
  return paths
}

export async function compileBridge() {
  const folder = await mkdtemp(join(tmpdir(), 'hangar-window-'))
  const source = fileURLToPath(new URL('./DesktopDock.cs', import.meta.url))
  const command = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const helper = join(folder, 'DesktopDock.exe')
  const cleanup = () => rm(folder, { force: true, recursive: true, maxRetries: 3 }).catch(() => {})
  try {
    await promisify(execFile)(command, ['/nologo', '/target:exe', '/out:' + helper, source],
      { cwd: folder, windowsHide: true, timeout: 10000 })
  } catch {
    await cleanup()
    throw Error('无法编译桌面助手，请检查 Windows .NET Framework 4.x')
  }
  return { helper, cleanup }
}

export async function startBridge(hostPid, hostPath, compiled) {
  const { helper, cleanup } = compiled || await compileBridge()
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(helper, [String(hostPid), hostPath], {
    cwd: tmpdir(), windowsHide: true, stdio: ['pipe','pipe','ignore'], env,
  })
  const lines = createInterface({ input: child.stdout })
  let pending, closed = false, failure, ending = false, assigned = false
  const done = Promise.withResolvers()
  const wait = () => new Promise((resolve, reject) => {
    if (closed || failure) return reject(failure || Error('桌面助手已退出，请重试'))
    const timer = setTimeout(() => {
      pending = null
      child.stdin.end()
      reject(Error('等待桌面助手超时'))
    }, 12000)
    pending = { finish(value) { clearTimeout(timer); pending = null; failure ? reject(failure) : resolve(value) } }
  })
  const ready = wait()
  ready.catch(() => {})
  lines.on('line', value => {
    if (value.startsWith('error:')) failure = Error(errors[value.slice(6)] || '无法嵌入该应用窗口')
    pending?.finish(value)
  })
  child.stdin.on('error', () => {})
  child.once('error', () => { failure = Error('无法启动 Windows 桌面助手') })
  child.once('close', () => {
    closed = true
    if (!ending && !failure) failure = Error('桌面助手已退出，请检查应用状态')
    pending?.finish()
    done.resolve(compiled ? undefined : cleanup())
  })
  return {
    ready,
    get available() { return !closed && !ending && !assigned && !failure },
    assign(exe, id, targets = windowTargets(id, exe)) {
      if (!this.available) throw Error('桌面助手不可用，请重试')
      assigned = true
      child.stdin.write(Buffer.from(targets.join('\n'), 'utf8').toString('base64') + '\n')
      return this
    },
    async closeWindow() {
      if (!assigned || closed) return true
      await ready
      const result = wait()
      child.stdin.write('close\n')
      return (await result) === 'closed'
    },
    async sync(rect, move = false, pick = 0) {
      if (!assigned) throw Error('尚未选择桌面应用')
      if (!Number.isSafeInteger(pick) || pick < 0 || pick > 2147483647) throw Error('无效的窗口选项')
      if (await ready !== 'ready') throw Error('桌面助手初始化失败')
      const result = wait()
      const prefix = pick ? 'pick ' + pick + ' ' : move ? 'move ' : ''
      if (!closed && !ending) child.stdin.write((rect ? prefix + [rect.x, rect.y, rect.width, rect.height, rect.viewWidth, rect.viewHeight].join(' ') : 'hide') + '\n')
      const status = await result
      if (status.startsWith('choices:')) {
        const choices = status.slice(8).split(';').filter(Boolean).map(row => {
          const [key, width, height, encoded] = row.split(',')
          return { key:Number(key), width:Number(width), height:Number(height),
            title:Buffer.from(encoded, 'base64').toString('utf8').replace(/[\u0000-\u001f]/g,' ').trim() }
        })
        if (!choices.length) throw Error(errors.WINDOW_CHANGED)
        return { status:'choices', choices }
      }
      if (!['attached','hidden','starting','existing','independent','closed'].includes(status)) throw Error('无法确认窗口状态')
      return { status }
    },
    async release() {
      if (!ending) {
        ending = true
        if (!closed) child.stdin.end('release\n')
      }
      await ready.catch(() => {})
      await done.promise
      if (failure?.message === errors.RESTORE_FAILED) throw failure
    },
  }
}

// A tab cannot claim another tab's native window. Serialize layout and teardown.
export function createDesktopHost({ attach, library, ttl = 30000, scan = desktopInventory, compile = compileBridge } = {}) {
  const sessions = new Map()
  const released = new Set()
  const lifetime = new AbortController()
  const native = process.platform === 'win32' && basename(process.execPath).toLowerCase() === 'deepseek harness.exe'
  let closed = false, catalog, prepared, spare, expires = 0
  let lastInventory
  function discover(force = false) {
    if (force || !catalog || Date.now() >= expires) {
      expires = Date.now() + 120000
      catalog = scan(lifetime.signal).then(apps => {
        lastInventory = apps
        return apps
      }).catch(() => { expires = 0; return {} })
    }
    return catalog
  }
  function prepare() {
    prepared ??= compile().catch(error => { prepared = null; throw error })
    return prepared
  }
  function warm() {
    if (closed || spare) return
    spare = prepare().then(async compiled => {
      if (closed) return null
      const worker = await startBridge(process.ppid, process.execPath, compiled)
      try {
        await worker.ready
        return worker
      } catch (error) {
        await worker.release()
        throw error
      }
    }).catch(() => null)
  }
  async function connect(id, signal) {
    if (!native) throw Error('仅支持 Windows 本机 DSH 桌面端')
    const known = ids.has(id)
    // A verified path remains usable after the icon inventory expires.
    const [apps, compiled] = await Promise.all([known ? lastInventory ?? discover() : library?.resolve(id), prepare()])
    signal.throwIfAborted()
    let exe = known ? apps[id]?.path : apps
    if (known && (!exe || !await access(exe).then(() => true, () => false))) exe = (await discover(true))[id]?.path
    signal.throwIfAborted()
    if (!exe) throw Error('未检测到应用，请在应用中心安装后重试')
    const targets = await nativeTargets(id, exe)
    signal.throwIfAborted()
    const idle = spare
    spare = null
    warm()
    let worker = await idle
    if (!worker?.available) worker = await startBridge(process.ppid, process.execPath, compiled)
    if (signal.aborted) {
      await worker.release()
      signal.throwIfAborted()
    }
    return worker.assign(exe, id, targets)
  }
  if (native && !attach) {
    void discover()
    warm()
  }
  async function remove(entry) {
    if (entry.end) return entry.end
    clearTimeout(entry.timer)
    entry.signal.abort()
    entry.end = entry.queue.catch(() => {}).then(async () => {
      try { await entry.bridge?.release() }
      finally { if (sessions.get(entry.id) === entry) sessions.delete(entry.id) }
    })
    return entry.end
  }
  async function sync(args) {
    check(args)
    const { id, token, visible } = args
    if (typeof visible !== 'boolean') throw Error('无效的桌面窗口状态')
    const rect = visible ? bounds(args.rect) : null
    let entry = sessions.get(id)
    if (entry?.end) { await entry.end; entry = sessions.get(id) }
    if (closed || released.has(token)) throw Error('桌面标签已关闭')
    if (entry && entry.token !== token) throw Error('该应用已在其他标签中使用')
    if (!entry) {
      if (!visible) return { status: 'hidden' }
      entry = { id, token, signal: new AbortController(), queue: Promise.resolve() }
      sessions.set(id, entry)
    }
    clearTimeout(entry.timer)
    entry.timer = setTimeout(() => { void remove(entry).catch(() => {}) }, ttl)
    entry.timer.unref()
    entry.queue = entry.queue.then(async () => {
      entry.signal.signal.throwIfAborted()
      entry.bridge ??= await (attach || connect)(id, entry.signal.signal)
      entry.signal.signal.throwIfAborted()
      return entry.bridge.sync(rect, args.move === true, args.pick)
    })
    try { return await entry.queue }
    catch (error) { await remove(entry); throw error }
  }
  return {
    sync,
    async closeWindow(args) {
      check(args)
      const entry = sessions.get(args.id)
      if (entry && entry.token !== args.token) throw Error('该应用已在其他标签中使用')
      if (entry && !entry.end) {
        entry.queue = entry.queue.then(() => entry.bridge.closeWindow())
        if (!await entry.queue) return { status:'retained' }
      }
      await this.release(args)
      return { status:'closed' }
    },
    async icons() {
      const apps = await discover()
      return Object.fromEntries([...ids].filter(id => apps[id]?.icon).map(id => [id, apps[id].icon]))
    },
    invalidate() { expires = 0; lastInventory = null },
    async release(args) {
      check(args)
      const entry = sessions.get(args.id)
      released.add(args.token)
      if (released.size > 256) released.delete(released.values().next().value)
      if (entry?.token === args.token) await remove(entry)
      return { status: 'released' }
    },
    async dispose() {
      closed = true
      lifetime.abort()
      await Promise.allSettled([...sessions.values()].map(remove))
      const idle = await spare
      await idle?.release()
      const compiled = await prepared?.catch(() => null)
      await compiled?.cleanup()
    },
  }
}
