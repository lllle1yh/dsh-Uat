import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowUpCircle, Check, ChevronDown, Download, ExternalLink, FolderOpen, PanelsTopLeft, RefreshCw, Settings2, X } from 'lucide-react'
import { AgentCatalog } from './agent-catalog.jsx'
import { Brand } from './brand.jsx'
import { localizeMessage } from './i18n.js'

const hasUpdate = item => item.installed && item.updateAvailable
const labels = { running: '进行中', success: '已完成', cancelled: '已取消', error: '执行失败' }
const labelsEn = { running: 'Running', success: 'Done', cancelled: 'Cancelled', error: 'Failed' }

function Mark({ item }) {
  return <Brand size={32} agent={item.id}/>
}

function SoftwareRow({ item, workspace, busy, expanded, toggle, customActions, lang = 'zh' }) {
  const en = lang === 'en'
  const t = (zh, text) => en ? text : zh
  const { apps, ctx } = workspace
  const [location, setLocation] = useState('')
  const [error, setError] = useState('')
  const ref = useRef(null)
  useLayoutEffect(() => {
    if (expanded) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [expanded])
  async function choose() {
    try {
      const picker = window.__DSH_DIRECTORY_PICKER__
      const result = picker?.pick ? await picker.pick() : await ctx.uiWorkspace.pickDirectory()
      if (typeof result === 'string' && result.trim()) setLocation(result.trim())
      setError('')
    } catch { setError(t('选择器不可用，请直接填写安装目录', 'Picker unavailable; enter the install folder manually')) }
  }
  const { id, installed, name, version, latest, source, reason } = item
  const canChoose = !installed && item.canInstall && item.canChooseLocation
  const update = hasUpdate(item)
  const cli = item.kind === 'cli'
  const showLink = item.officialUrl && (!installed && !item.canInstall || installed && !item.canUpdate)
  const command = action => apps.invoke(action, id, action === 'install' && canChoose ? location.trim() || undefined : undefined)
  return <div className="ah-app-line" ref={ref}>
    <div className="ah-app-brief">
      <Mark item={item}/>
      <div className="ah-app-label"><strong>{name}</strong>
        <span>{item.detectionFailed ? t('检测失败', 'Detection failed') : installed ? version || t('已安装', 'Installed') : t('未安装', 'Not installed')}{update && <b> → {latest || t('有更新', 'Update available')}</b>}</span>
      </div>
      <div className="ah-app-actions">
        {installed && cli && (id === 'claude' || id === 'codex') && <button type="button" title={t('管理 ', 'Manage ') + name + t(' 服务商', ' provider')} aria-label={t('管理 ', 'Manage ') + name + t(' 服务商', ' provider')}
          onClick={() => { apps.hide(); workspace.manageProviders(id) }}><Settings2 size={15}/></button>}
        {customActions}
        {installed && cli && <button type="button" disabled={busy} onClick={() => {
          apps.hide()
          const cwd = workspace.snapshot().cwd
          if (cwd) workspace.startInProject(id, cwd)
          else workspace.showProvider(id)
        }}>{workspace.snapshot().cwd ? t('启动', 'Launch') : t('选择项目', 'Choose project')}</button>}
        {installed && item.canUpdate && (update || !latest || !version) && <button className={update ? 'ah-app-primary' : ''} type="button" disabled={busy}
          title={update ? t('更新到 ', 'Update to ') + latest : t('使用 ', 'Try updating via ') + source} onClick={() => command('update')}><ArrowUpCircle size={14}/>{t('更新', 'Update')}</button>}
        {!installed && item.canInstall && <button className="ah-app-primary" type="button" disabled={busy}
          onClick={() => command('install')}><Download size={14}/>{t('安装', 'Install')}</button>}
        {showLink && (!installed || update) && <a href={item.officialUrl} target="_blank" rel="noreferrer">{t('官网', 'Website')}<ExternalLink size={12}/></a>}
        <button type="button" title={canChoose ? t('选择安装位置', 'Choose install location') : t('查看详情', 'Details')} aria-label={name + (canChoose ? t(' 安装位置', ' install location') : t(' 详情', ' details'))}
          aria-expanded={expanded} onClick={toggle}><ChevronDown size={15}/></button>
      </div>
    </div>
    {expanded && <div className="ah-app-details">
      {item.path && <div>{t('位置　', 'Location  ')}<code>{item.path}</code></div>}
      {source && <div>{t('来源　', 'Source  ')}{source}</div>}
      {latest && !update && <div>{t('最新版本　', 'Latest  ')}{latest}</div>}
      {canChoose && <label>{t('安装目录', 'Install folder')}
        <span className="ah-folder-edit">
          <input value={location} aria-label={name + t(' 安装目录', ' install folder')} placeholder={t('使用默认目录', 'Use default folder')} disabled={busy}
            onChange={e => { setError(''); setLocation(e.target.value) }}/>
          {location && <button type="button" title={t('恢复默认目录', 'Reset to default folder')} aria-label={t('恢复默认目录', 'Reset to default folder')} disabled={busy} onClick={() => setLocation('')}><X size={14}/></button>}
          <button type="button" title={t('选择文件夹', 'Choose folder')} aria-label={t('选择安装文件夹', 'Choose install folder')} disabled={busy} onClick={choose}><FolderOpen size={15}/></button>
        </span>
      </label>}
      {reason && <div>{localizeMessage(reason)}</div>}
      {error && <div role="alert">{error}</div>}
      {item.officialUrl && <a href={item.officialUrl} target="_blank" rel="noreferrer">{t('官方页面', 'Official page')} <ExternalLink size={12}/></a>}
    </div>}
    {!expanded && !cli && canChoose && <button type="button" className="ah-app-location" onClick={toggle}>
      <FolderOpen size={13}/><span className="ah-cut">{location || t('自定义安装目录', 'Custom install folder')}</span></button>}
    {!expanded && reason && (!installed || update || /失败|未找到|failed|not found/i.test(reason)) && <div className="ah-app-note">{localizeMessage(reason)}</div>}
  </div>
}

function CenterDialog({ workspace, state }) {
  const en = workspace.snapshot().language === 'en'
  const t = (zh, text) => en ? text : zh
  const statusLabel = status => (en ? labelsEn[status] : labels[status]) || status
  const { apps } = workspace
  const dialog = useRef(null)
  const [expanded, setExpanded] = useState(state.focus)
  const { job, loading, checking, items, error, auto, autoUpdate, checkedAt, pending } = state
  const listed = items.filter(item => item.kind === 'cli')
  const running = job?.status === 'running'
  const busy = running || pending || loading || checking
  const count = listed.filter(i => i.installed).length
  const updates = listed.filter(hasUpdate).length
  const lang = en ? 'en' : 'zh'
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={dialog} className="ah-app-center" aria-labelledby="ah-app-center-title" onCancel={apps.hide}>
    <header>
      <PanelsTopLeft size={19}/><strong id="ah-app-center-title">{t('智能体管理', 'Agent management')}</strong>
      <button type="button" title={t('重新检测本机', 'Rescan this machine')} aria-label={t('重新检测本机', 'Rescan this machine')} disabled={busy} onClick={() => { void workspace.refresh(true); void apps.load() }}>
        <RefreshCw size={16} className={loading ? 'ah-rotating' : ''}/></button>
      <button type="button" title={running ? t('关闭（更新会在后台继续）', 'Close (updates continue in the background)') : t('关闭', 'Close')} aria-label={t('关闭智能体管理', 'Close agent management')} onClick={apps.hide}><X size={18}/></button>
    </header>
    <div className="ah-app-summary">
      <span>{loading ? t('正在检测本机…', 'Scanning this machine…') : listed.length ? t('已安装 ', 'Installed ') + count + ' / ' + listed.length : t('本机智能体', 'Local agents')}
        {updates > 0 && t(' · ' + updates + ' 项可更新', ' · ' + updates + ' update(s) available')}</span>
      <button type="button" className="ah-app-check" disabled={busy} onClick={() => apps.load(true)}>
        <RefreshCw size={13} className={checking ? 'ah-rotating' : ''}/>{checking ? t('检查中…', 'Checking…') : t('检查更新', 'Check updates')}</button>
    </div>
    {error && <div className="ah-app-feedback" role="alert">{error}</div>}
    {job && (job.status !== 'success' || listed.some(item => item.id === job.id)) && <div className="ah-app-feedback" data-result={job.status} role={job.status === 'error' ? 'alert' : 'status'}>
      {job.status === 'success' && <Check size={15}/>}
      <span>{items.find(item => item.id === job.id)?.name} · {localizeMessage(job.message) || statusLabel(job.status)}</span>
      {running && <button type="button" disabled={pending} onClick={() => apps.invoke('cancel')}>{t('取消', 'Cancel')}</button>}
      {running && <button type="button" onClick={() => apps.hide()}>{t('后台运行', 'Run in background')}</button>}
      {running && <small className="ah-bg-hint">{t('关闭窗口后会在后台继续，完成后会通知', 'Continues in the background if you close this dialog; you will be notified when done')}</small>}
      {running && <progress max="100" value={Number.isFinite(job.progress) ? job.progress : undefined}/>}
    </div>}
    <AgentCatalog workspace={workspace} items={listed} busy={busy} Row={(props) => <SoftwareRow {...props} lang={lang}/>}/>
    <footer>
      <label><input type="checkbox" checked={auto} onChange={e => apps.auto(e.target.checked)}/>{t('每 6 小时检查更新', 'Check for updates every 6 hours')}</label>
      <label><input type="checkbox" checked={autoUpdate} onChange={e => apps.autoUpdate(e.target.checked)}/>{t('自动更新 CLI', 'Auto-update CLIs')}</label>
      {checkedAt > 0 && <span>{t('上次检查 ', 'Last checked ')}{new Date(checkedAt).toLocaleTimeString(en ? 'en-US' : 'zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>}
    </footer>
  </dialog>
}

export function AppCenter({ workspace }) {
  const state = useSyncExternalStore(workspace.apps.subscribe, workspace.apps.snapshot)
  return state.visible ? <CenterDialog workspace={workspace} state={state}/> : null
}


export function AppBackgroundTasks({ workspace }) {
  const state = useSyncExternalStore(workspace.apps.subscribe, workspace.apps.snapshot)
  const [toast, setToast] = React.useState(null)
  const previous = React.useRef(null)
  const toastTimer = React.useRef(null)
  const en = workspace.snapshot().language === 'en'
  const t = (zh, text) => en ? text : zh
  const job = state.job
  const name = state.items.find(item => item.id === job?.id)?.name || labelsMap[job?.id] || job?.id || ''
  const stateRef = React.useRef(state)
  stateRef.current = state
  React.useEffect(() => {
    const wake = () => {
      const current = stateRef.current
      if (current.job?.status === 'running' || !current.ready) void workspace.apps.syncJob?.()
    }
    const visibility = () => { if (document.visibilityState === 'visible') wake() }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', wake)
    wake()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('focus', wake)
    }
  }, [workspace])
  React.useEffect(() => {
    const prior = previous.current
    previous.current = job?.status || null
    if (prior === 'running' && job && job.status !== 'running' && !state.visible) {
      const text = job.status === 'success'
        ? (name + ' · ' + localizeMessage(job.message || t('已完成', 'done')))
        : job.status === 'cancelled'
          ? (name + ' · ' + t('已取消', 'cancelled'))
          : (name + ' · ' + localizeMessage(job.message || t('执行失败', 'failed')))
      setToast({ text, error: job.status === 'error' })
      clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast(null), 6000)
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(job.status === 'success' ? t('后台更新完成', 'Background update finished') : t('后台更新结束', 'Background update ended'), { body: text })
        }
      } catch { /* ignore */ }
    }
  }, [job, state.visible])
  React.useEffect(() => () => clearTimeout(toastTimer.current), [])
  if (!toast && !(job?.status === 'running' && !state.visible)) return null
  const percent = Number.isFinite(job?.progress) ? Math.max(0, Math.min(100, Math.round(job.progress))) : null
  return <div className="ah-bg-tasks" role="status" aria-live="polite">
    {job?.status === 'running' && !state.visible && <button type="button" className="ah-bg-task" onClick={() => workspace.apps.agents()} title={t('打开智能体管理', 'Open agent management')}>
      <RefreshCw size={14} className="ah-rotating"/>
      <span className="ah-bg-task-text">{t('后台' + (job.action === 'update' ? '更新 ' : '安装 '), 'Background ' + (job.action === 'update' ? 'update: ' : 'install: ')) + name}{(job.message && !/^正在(更新|安装|后台)/.test(job.message) && !/^(Updating|Installing|Background)/.test(localizeMessage(job.message))) ? ' · ' + localizeMessage(job.message) : ''}</span>
      <span className="ah-bg-progress">{percent != null ? percent + '%' : t('运行中', 'running')}</span>
    </button>}
    {toast && <div className="ah-bg-toast" data-error={toast.error || undefined} role={toast.error ? 'alert' : 'status'}>
      <span>{toast.text}</span>
      <button type="button" onClick={() => setToast(null)} aria-label={t('关闭', 'Close')}><X size={13}/></button>
    </div>}
  </div>
}

const labelsMap = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', kimi: 'Kimi Code', zcode: 'ZCode', pi: 'Pi', qwen: 'Qwen Code', copilot: 'GitHub Copilot CLI', amp: 'Amp', doubao: 'Doubao' }
