import { join, win32 } from 'node:path'
import { homedir } from 'node:os'
import { software, inventory, runProcess, rememberCli, validateLocation } from './software-windows.js'

export { softwareCliDir } from './software-windows.js'

const sourceArgs = app => ['--id', app.winget, '--exact', '--source', app.source || 'winget']

// Try the registry the user's npm config points at, then the public registry
// and the China mirror. The first one that completes wins, so a blocked or slow
// registry does not stop an install on the others' networks.
function registryList() {
  const configured = process.env.npm_config_registry || process.env.NPM_CONFIG_REGISTRY || ''
  return [...new Set([configured.replace(/\/+$/, '') + '/', 'https://registry.npmjs.org/', 'https://registry.npmmirror.com/'])]
    .filter((value) => /^https?:\/\//.test(value))
}

function isNewer(current, candidate) {
  if (!current || !candidate) return false
  const parse = value => String(value).match(/^v?(\d+(?:\.\d+){1,3})(?:[-+].*)?$/)?.[1].split('.').map(Number)
  const local = parse(current), remote = parse(candidate)
  if (!local || !remote) return false
  for (let i = 0; i < Math.max(local.length, remote.length); i++) {
    const delta = (remote[i] || 0) - (local[i] || 0)
    if (delta) return delta > 0
  }
  return false
}

function capabilities(app, host, latest, warning = '') {
  const local = host[app.id]
  const cli = !!app.npm
  const installed = !!local
  const npm = !!(cli && host.npm && (!local || local.prefix))
  const missing = host.unsupported ? '仅支持 Windows' : !cli && host.desktopError
  const source = npm ? 'npm' : app.source === 'msstore' ? 'Microsoft Store' : 'WinGet'
  const available = !missing && (npm || !!host.winget && !local?.prefix)
  const version = local?.version || null
  const updateAvailable = installed && isNewer(version, latest)
  const reason = missing || (!available && (local?.prefix || (app.npm && !host.npm) ? '未找到 npm，请先安装 Node.js' : '未找到 WinGet，请使用官方下载页')) ||
    warning || (app.source === 'msstore' ? 'Microsoft Store 未公布版本时，请通过商店检查更新' : '')
  return {
    id: app.id, name: app.name, kind: cli ? 'cli' : 'desktop',
    installed, detectionFailed: !!missing, version, path: local?.path || null, source, officialUrl: app.officialUrl,
    latest: latest || null, updateAvailable, reason,
    canInstall: !installed && available, canOpen: installed && !cli,
    canUpdate: installed && available && (!latest || !version || updateAvailable),
    canChooseLocation: !installed && npm,
  }
}

async function check(app, host, run, signal) {
  const info = capabilities(app, host)
  if (!info.canInstall && !info.canUpdate || app.source === 'msstore') return {}
  const npm = info.source === 'npm'
  const cmd = npm ? host.npm[0] : host.winget
  const args = npm
    ? [host.npm[1], 'view', app.npm + '@latest', 'version', '--json', '--fetch-retries=0']
    : ['show', ...sourceArgs(app), '--versions', '--disable-interactivity']
  let data
  if (npm) {
    let last
    for (const registry of registryList()) {
      try {
        data = await run(cmd, [...args, '--registry=' + registry], { signal, timeout: 14000 })
        last = null
        break
      } catch (error) {
        last = error
        if (signal?.aborted) throw error
      }
    }
    if (last) throw last
  } else {
    data = await run(cmd, args, { signal, timeout: 14000 })
  }
  const latest = npm ? JSON.parse(data) : data.match(/^\s*(\d+(?:\.\d+){1,3})\s*$/m)?.[1]
  if (typeof latest !== 'string' || !/^\d+(?:\.\d+){1,3}$/.test(latest)) throw new Error('未获得版本信息')
  return { latest }
}

export function createSoftwareManager({
  detect = inventory, run = runProcess, remember = rememberCli,
} = {}) {
  const lifetime = new AbortController()
  const versions = new Map()
  let task = null, current, controller, scanning, checking

  async function list({ checkUpdates = false } = {}) {
    if (lifetime.signal.aborted) throw new Error('软件中心已关闭')
    scanning ??= detect(lifetime.signal).finally(() => { scanning = null })
    const host = await scanning
    if (checkUpdates && !checking) {
      const requests = software.map(async app => {
        try { versions.set(app.id, await check(app, host, run, lifetime.signal)) }
        catch { versions.set(app.id, { warning: '版本检查失败，请检查网络或软件源后重试' }) }
      })
      checking = Promise.all(requests).finally(() => { checking = null })
    }
    if (checkUpdates) await checking
    lifetime.signal.throwIfAborted()
    return { items: software.map(app => {
      const version = versions.get(app.id)
      return capabilities(app, host, version?.latest, version?.warning)
    }) }
  }

  function status() { return task ? { ...task } : null }
  function start({ id, action, location = '' } = {}) {
    if (lifetime.signal.aborted) throw new Error('软件中心已关闭')
    if (task?.status === 'running') throw new Error('请等待当前软件操作结束')
    const app = software.find(item => item.id === id)
    if (!app || !['install', 'update'].includes(action)) throw new Error('不支持的软件操作')
    if (typeof location !== 'string' || location && (action !== 'install' || !app.npm)) throw new Error('此操作不能自定义目录')
    const custom = location ? validateLocation(location) : ''
    controller = new AbortController()
    const { signal } = controller
    task = { id, action, status: 'running', message: '正在确认本机安装状态…' }
    current = execute(app, action, custom, signal).then(message => {
      task = { id, action, status: 'success', message, progress: 100 }
    }).catch(error => {
      task = { id, action, status: signal.aborted ? 'cancelled' : 'error',
        message: signal.aborted ? '已取消，请刷新确认本机状态' : error.message }
    })
    return status()
  }

  async function execute(app, action, custom, signal) {
    const host = await detect(signal)
    signal.throwIfAborted()
    const before = capabilities(app, host, versions.get(app.id)?.latest)
    const update = action === 'update'
    if (update !== before.installed) throw new Error(update ? '尚未安装，请先刷新' : '已经安装，请改用更新')
    if (update && before.latest && before.version && !before.updateAvailable) throw new Error('当前版本不低于软件源版本')
    if (!(update ? before.canUpdate : before.canInstall)) throw new Error(before.reason || '此软件暂不支持该操作')
    if (custom && !before.canChooseLocation) throw new Error('当前安装渠道不支持选择目录')
    task.message = update ? '正在更新 ' + app.name : '正在安装 ' + app.name
    const npm = before.source === 'npm'
    const prefix = npm ? host[app.id]?.prefix || custom || join(homedir(), '.dsh', 'agent-hangar', 'tools', app.id) : ''
    const command = npm ? host.npm[0] : host.winget
    const args = npm
      ? [host.npm[1], 'install', '--global', '--prefix', prefix, '--no-audit', '--no-fund', app.npm + '@latest']
      : [update ? 'upgrade' : 'install', ...sourceArgs(app), '--accept-source-agreements', '--accept-package-agreements',
          '--disable-interactivity', '--silent']
    if (update && npm && !before.latest) {
      const { latest } = await check(app, host, run, signal)
      signal.throwIfAborted()
      if (!isNewer(before.version, latest)) throw new Error('当前版本不低于软件源版本')
    }
    if (npm) {
      let last
      for (const registry of registryList()) {
        try {
          await run(command, [...args.slice(0, -1), '--registry=' + registry, args.at(-1)], {
            signal, timeout: 600000, progress: value => { task.progress = value },
          })
          last = null
          break
        } catch (error) {
          last = error
          if (signal.aborted) throw error
        }
      }
      if (last) throw last
    } else {
      await run(command, args, { signal, timeout: 600000, progress: value => { task.progress = value } })
    }
    signal.throwIfAborted()
    task.message = '正在核对安装结果…'
    const after = (await detect(signal, prefix ? { [app.id]: prefix } : {}))[app.id]
    signal.throwIfAborted()
    if (!after || prefix && (!after.prefix || win32.relative(prefix, after.prefix))) throw new Error('未检测到目标安装，请刷新或检查安装位置')
    if (update && !isNewer(before.version, after.version)) throw new Error('未检测到版本变化，可能已是最新版本')
    if (prefix && !update) await remember(app, prefix)
    versions.delete(app.id)
    return (update ? '已更新' : '已安装') + (after.version ? ' · ' + after.version : '')
  }

  async function cancel() {
    if (task?.status === 'running') {
      controller.abort()
      await current
    }
    return status()
  }
  async function dispose() {
    lifetime.abort()
    await Promise.allSettled([cancel(), scanning, checking])
  }
  return { list, start, status, cancel, dispose }
}
