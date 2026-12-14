import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, win32 } from 'node:path'
import { appIcons, chooseApp, discoverApps } from './app-library-windows.js'

const unsupported = /^(?:cmd|pwsh|powershell(?:_ise)?|wscript|cscript|mshta|rundll32|regsvr32|msiexec|node|deno|bash|wsl|pythonw?[\d.]*|javaw?|conhost|wt|WindowsTerminal|DesktopDock|DeepSeek Harness|explorer|control|regedit|mmc|dllhost|msedgewebview2|setup|instal(?:ler)?|update(?:r)?|unins.*|uninst.*|uninstall.*|remove|repair|maintenance)$/i
const matchesId = id => typeof id === 'string' && /^app:[0-9a-f]{64}$/.test(id)

function candidate(file, title, source, manual = false) {
  if (typeof file !== 'string' || !/^[a-z]:[\\/][^:*?"<>|\0-\x1f]+\.exe$/i.test(file)) return null
  const path = win32.normalize(file)
  const base = win32.basename(path, win32.extname(path))
  if (!base || unsupported.test(base) || /(?:uninstall|卸载|[\s._-](?:setup|update|installer|helper|crashpad|unins))/i.test(base)) return null
  const id = 'app:' + createHash('sha256').update(path.toLowerCase()).digest('hex')
  const name = typeof title === 'string' && title.trim() || base
  return { id, name, path, source, manual }
}

// The PE subsystem distinguishes windowed programs from console tools without running either.
async function guiExecutable(path) {
  let file
  try {
    file = await open(path, 'r')
    const header = Buffer.alloc(96)
    if ((await file.read(header, 0, 64, 0)).bytesRead !== 64 || header.toString('ascii', 0, 2) !== 'MZ') return false
    const offset = header.readUInt32LE(60)
    if (offset < 64 || (await file.read(header, 0, 96, offset)).bytesRead !== 96) return false
    return header.readUInt32LE(0) === 0x4550 && [0x10b, 0x20b].includes(header.readUInt16LE(24)) &&
      !(header.readUInt16LE(22) & 0x2000) && header.readUInt16LE(92) === 2
  } catch { return false }
  finally { await file?.close().catch(() => {}) }
}

export function createAppLibrary({
  directory = join(homedir(), '.dsh', 'agent-hangar'), windows = process.platform === 'win32',
  discover = discoverApps, choose = chooseApp, inspect = guiExecutable, extract = appIcons,
} = {}) {
  const file = join(directory, 'library-v1.json')
  const lifetime = new AbortController()
  const signal = lifetime.signal
  const images = new Map()
  let auto = new Map(), manual = new Map(), warning, scan, reading, picker, iconQueue = Promise.resolve()
  let writing = Promise.resolve(), freshUntil = 0

  function check() {
    if (signal.aborted) throw new Error('应用库已关闭')
  }
  function load() {
    reading ??= readFile(file, 'utf8').then(async data => {
      const paths = JSON.parse(data)
      if (!Array.isArray(paths)) throw new Error()
      for (const path of paths) {
        const item = candidate(path, '', '手动导入', true)
        if (!item) throw new Error()
        manual.set(item.id, { ...item, available: await inspect(item.path) })
      }
    }).catch(error => {
      if (error.code === 'ENOENT') return
      reading = null
      throw new Error('无法读取手动导入列表，原文件已保留')
    })
    return reading
  }

  function save(change) {
    const task = writing.then(async () => {
      await load()
      check()
      const next = new Map(manual)
      change(next)
      const temp = join(directory, randomUUID() + '.tmp')
      try {
        await mkdir(directory, { recursive: true })
        await writeFile(temp, JSON.stringify([...next.values()].map(row => row.path)), { flag:'wx', mode:0o600 })
        check()
        await rename(temp, file)
        manual = next
      } catch {
        await unlink(temp).catch(() => {})
        throw new Error('无法保存手动导入列表')
      }
    })
    writing = task.catch(() => {})
    return task
  }

  async function refresh() {
    try {
      const { rows, issues } = await discover(signal)
      const found = new Map()
      for (const row of rows) {
        const item = candidate(row.path, row.name, row.source)
        if (item && !found.has(item.id)) found.set(item.id, item)
      }
      const items = [...found.values(), ...manual.values()]
      for (let i = 0; i < items.length; i += 16) {
        check()
        await Promise.all(items.slice(i, i+16).map(async item => {
          item.available = await inspect(item.path)
          if (!item.available && !item.manual) found.delete(item.id)
        }))
      }
      check()
      auto = found
      warning = issues?.length ? '部分来源读取失败：' + issues.join('、') : ''
      images.clear()
      freshUntil = Date.now() + 120000
    } catch {
      check()
      warning = '无法扫描本机应用，请刷新重试'
      freshUntil = Date.now() + 5000
    }
  }
  async function list({ refresh: force = false } = {}) {
    check()
    if (!windows) return { items: [], warning: '本机应用库仅支持 Windows' }
    let loadWarning = ''
    try { await load() } catch (error) { loadWarning = error.message }
    if (force || Date.now() >= freshUntil) scan ??= refresh().finally(() => { scan = null })
    await scan
    check()
    const merged = new Map([...auto, ...manual])
    const items = [...merged.values()].map(row => ({ ...row, icon: images.get(row.id) || undefined }))
    items.sort((a,b) => Number(b.manual) - Number(a.manual) || a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
    return { items, warning: loadWarning || warning || undefined }
  }

  async function lookup(id) {
    check()
    if (!windows || !matchesId(id)) return null
    if (!manual.has(id) && !auto.has(id)) await list()
    const item = manual.get(id) || auto.get(id)
    if (!item || !await inspect(item.path)) return null
    return item
  }
  async function icons(ids) {
    check()
    if (!Array.isArray(ids) || !windows) return {}
    const keys = [...new Set(ids.filter(matchesId))].slice(0, 512)
    if (!keys.length) return {}
    if (!freshUntil) await list()
    const task = iconQueue.then(async () => {
      check()
      const missing = keys.filter(id => !images.has(id)).map(id => manual.get(id) || auto.get(id)).filter(item => item?.available)
      if (missing.length) {
        const loaded = await extract(missing, signal)
        for (const item of missing) {
          const image = loaded?.[item.id]
          images.set(item.id, typeof image === 'string' && image.startsWith('data:image/png;base64,') ? image : null)
        }
      }
      return Object.fromEntries(keys.filter(id => images.get(id)).map(id => [id, images.get(id)]))
    })
    iconQueue = task.catch(() => {})
    return task
  }

  async function importFile() {
    check()
    if (!windows) throw new Error('本机应用库仅支持 Windows')
    const path = await choose(signal)
    check()
    if (!path) return null
    const item = candidate(path, '', '手动导入', true)
    if (!item || !await inspect(item.path)) throw new Error('请选择有效的本机 Windows 桌面程序（.exe）')
    item.available = true
    await save(next => next.set(item.id, item))
    const image = await extract([item], signal).catch(() => null)
    const icon = image?.[item.id]
    if (icon) images.set(item.id, icon)
    return { ...item, icon }
  }

  return {
    list, icons,
    pick() { return picker ??= importFile().finally(() => { picker = null }) },
    async resolve(id) { return (await lookup(id))?.path || null },
    async forget(id) {
      if (!matchesId(id) || !windows) throw new Error('无效的应用 ID')
      await save(next => { if (!next.delete(id)) throw new Error('只能移除手动导入的应用') })
      images.delete(id)
      return { removed:true }
    },
    async dispose() {
      lifetime.abort()
      await Promise.allSettled([scan, picker, writing, reading, iconQueue])
      images.clear()
    },
  }
}
