// In-memory software catalog for the local preview. No downloads or processes.
export function demoApps() {
  const items = [
    ['claude', 'Claude Code', 'cli', '2.1.0'],
    ['codex', 'Codex', 'cli', '0.166.0'],
    ['opencode', 'OpenCode', 'cli', '1.19.6'],
    ['kimi', 'Kimi Code', 'cli', ''],
    ['zcode', 'ZCode', 'cli', ''],
    ['pi', 'Pi', 'cli', '0.73.1'],
    ['qwen', 'Qwen Code', 'cli', ''],
    ['copilot', 'GitHub Copilot CLI', 'cli', ''],
    ['amp', 'Amp', 'cli', ''],
    ['doubao', 'Doubao CLI', 'cli', ''],
    ['codex-desktop', 'Codex 桌面端', 'desktop', '26.12.1'],
    ['doubao-desktop', '豆包电脑版', 'desktop', ''],
    ['cc-switch', 'CC Switch', 'desktop', '3.14.1'],
  ].map(([id,name,kind,version]) => ({
    id, name, kind, installed: !!version, version, source: '预览数据',
    canOpen: kind === 'desktop' && !!version, canChooseLocation: kind === 'cli',
    canInstall: !version, canUpdate: !!version,
  }))
  let job = null, started
  function status() {
    if (job?.status === 'running') {
      job.progress = Math.min(100, Math.floor((Date.now() - started) / 50))
      if (job.progress >= 100) {
        const item = items.find(x => x.id === job.id)
        Object.assign(item, { installed: true, version: item.latest || '1.0.0', updateAvailable: false,
          canInstall: false, canOpen: item.kind === 'desktop' })
        job = { ...job, status: 'success', message: '模拟安装完成' }
      }
    }
    return job
  }
  return (method, args) => {
    if (method === 'softwareList') {
      if (args.checkUpdates) Object.assign(items[0], { latest: '2.2.0', updateAvailable: items[0].version !== '2.2.0' })
      return { items }
    }
    if (method === 'softwareStart') {
      started = Date.now()
      job = { id: args.id, action: args.action, status: 'running', message: '模拟操作中' }
    }
    if (method === 'softwareCancel' && job) job = { ...job, status: 'cancelled', message: '已取消' }
    return status()
  }
}
