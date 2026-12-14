import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowUpCircle, Check, ChevronDown, Download, ExternalLink, FolderOpen, LayoutGrid, PanelsTopLeft, RefreshCw, Settings2, X } from 'lucide-react'
import { AgentCatalog } from './agent-catalog.jsx'
import { Brand } from './brand.jsx'
import { DesktopMark } from './desktop-panel.jsx'
import { Library } from './app-canvas.jsx'

const hasUpdate = item => item.installed && item.updateAvailable
const labels = { running: '进行中', success: '已完成', cancelled: '已取消', error: '执行失败' }

export function AppCenterButton({ apps }) {
  const { items, job } = useSyncExternalStore(apps.subscribe, apps.snapshot)
  return <button type="button" className="ah-back ah-app-control" title="应用中心" aria-label="应用中心" onClick={() => apps.show()}>
    <LayoutGrid size={15}/><span>应用中心</span>
    {job?.status === 'running' ? <RefreshCw size={12} className="ah-rotating"/> :
      items.some(hasUpdate) && <i aria-label="有可用更新"/>}
  </button>
}

function Mark({ item }) {
  if (item.kind === 'cli') return <Brand size={32} agent={item.id}/>
  return <DesktopMark id={item.id} size={32}/>
}

function SoftwareRow({ item, workspace, busy, expanded, toggle, customActions }) {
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
    } catch { setError('选择器不可用，请直接填写安装目录') }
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
        <span>{item.detectionFailed ? '检测失败' : installed ? version || '已安装' : '未安装'}{update && <b> → {latest || '有更新'}</b>}</span>
      </div>
      <div className="ah-app-actions">
        {installed && cli && (id === 'claude' || id === 'codex') && <button type="button" title={'管理 ' + name + ' 服务商'} aria-label={'管理 ' + name + ' 服务商'}
          onClick={() => { apps.hide(); workspace.manageProviders(id) }}><Settings2 size={15}/></button>}
        {installed && !cli && <button type="button" disabled={busy} title={'在 DSH 中嵌入 ' + name}
          onClick={() => { apps.hide(); workspace.showDesktop(id) }}><PanelsTopLeft size={14}/>嵌入</button>}
        {customActions}
        {installed && cli && <button type="button" disabled={busy} onClick={() => {
          apps.hide()
          const cwd = workspace.snapshot().cwd
          if (cwd) workspace.startInProject(id, cwd)
          else workspace.showProvider(id)
        }}>{workspace.snapshot().cwd ? '启动' : '选择项目'}</button>}
        {installed && item.canUpdate && (update || !latest || !version) && <button className={update ? 'ah-app-primary' : ''} type="button" disabled={busy}
          title={update ? '更新到 ' + latest : '使用 ' + source + ' 尝试更新'} onClick={() => command('update')}><ArrowUpCircle size={14}/>更新</button>}
        {!installed && item.canInstall && <button className="ah-app-primary" type="button" disabled={busy}
          onClick={() => command('install')}><Download size={14}/>安装</button>}
        {showLink && (!installed || update) && <a href={item.officialUrl} target="_blank" rel="noreferrer">官网<ExternalLink size={12}/></a>}
        <button type="button" title={canChoose ? '选择安装位置' : '查看详情'} aria-label={name + (canChoose ? ' 安装位置' : ' 详情')}
          aria-expanded={expanded} onClick={toggle}><ChevronDown size={15}/></button>
      </div>
    </div>
    {expanded && <div className="ah-app-details">
      {item.path && <div>位置　<code>{item.path}</code></div>}
      {source && <div>来源　{source}</div>}
      {latest && !update && <div>最新版本　{latest}</div>}
      {canChoose && <label>安装目录
        <span className="ah-folder-edit">
          <input value={location} aria-label={name + ' 安装目录'} placeholder="使用默认目录" disabled={busy}
            onChange={e => { setError(''); setLocation(e.target.value) }}/>
          {location && <button type="button" title="恢复默认目录" aria-label="恢复默认目录" disabled={busy} onClick={() => setLocation('')}><X size={14}/></button>}
          <button type="button" title="选择文件夹" aria-label="选择安装文件夹" disabled={busy} onClick={choose}><FolderOpen size={15}/></button>
        </span>
      </label>}
      {reason && <div>{reason}</div>}
      {error && <div role="alert">{error}</div>}
      {item.officialUrl && <a href={item.officialUrl} target="_blank" rel="noreferrer">官方页面 <ExternalLink size={12}/></a>}
    </div>}
    {!expanded && !cli && canChoose && <button type="button" className="ah-app-location" onClick={toggle}>
      <FolderOpen size={13}/><span className="ah-cut">{location || '自定义安装目录'}</span></button>}
    {!expanded && reason && (!installed || update || /失败|未找到/.test(reason)) && <div className="ah-app-note">{reason}</div>}
  </div>
}

function CenterDialog({ workspace, state }) {
  const { apps } = workspace
  const dialog = useRef(null)
  const [expanded, setExpanded] = useState(state.focus)
  const { job, loading, checking, items, error, auto, autoUpdate, checkedAt, pending } = state
  const catalog = state.page === 'agents'
  const listed = items.filter(item => (item.kind === 'cli') === catalog)
  const running = job?.status === 'running'
  const busy = running || pending || loading || checking
  const count = listed.filter(i => i.installed).length
  const updates = listed.filter(hasUpdate).length
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={dialog} className="ah-app-center" aria-labelledby="ah-app-center-title" onCancel={apps.hide}>
    <header>
      <LayoutGrid size={19}/><strong id="ah-app-center-title">应用中心</strong>
      {state.page !== 'library' && <button type="button" title="重新检测本机" aria-label="重新检测本机" disabled={busy} onClick={() => { void workspace.refresh(true); void apps.load() }}>
        <RefreshCw size={16} className={loading ? 'ah-rotating' : ''}/></button>
      }
      <button type="button" title="关闭" aria-label="关闭应用中心" onClick={apps.hide}><X size={18}/></button>
    </header>
    <div className="ah-library-nav" role="group" aria-label="应用中心页面">
      <button aria-pressed={state.page === 'library'} onClick={() => apps.page('library')}><LayoutGrid size={14}/>本机应用</button>
      <button aria-pressed={catalog} onClick={() => apps.agents()}><PanelsTopLeft size={14}/>智能体</button>
      <button aria-pressed={state.page === 'manage'} onClick={() => apps.page('manage')}><Download size={14}/>桌面更新{running && ' · 进行中'}</button>
    </div>
    {state.page === 'library' ? <Library workspace={workspace}/> : <>
    <div className="ah-app-summary">
      <span>{loading ? '正在检测本机…' : listed.length ? '已安装 ' + count + ' / ' + listed.length : '本机应用'}
        {updates > 0 && ' · ' + updates + ' 项可更新'}</span>
      <button type="button" className="ah-app-check" disabled={busy} onClick={() => apps.load(true)}>
        <RefreshCw size={13} className={checking ? 'ah-rotating' : ''}/>{checking ? '检查中…' : '检查更新'}</button>
    </div>
    {error && <div className="ah-app-feedback" role="alert">{error}</div>}
    {job && (job.status !== 'success' || listed.some(item => item.id === job.id)) && <div className="ah-app-feedback" data-result={job.status} role={job.status === 'error' ? 'alert' : 'status'}>
      {job.status === 'success' && <Check size={15}/>}
      <span>{items.find(item => item.id === job.id)?.name} · {job.message || labels[job.status]}</span>
      {running && <button type="button" disabled={pending} onClick={() => apps.invoke('cancel')}>取消</button>}
      {running && <progress max="100" value={Number.isFinite(job.progress) ? job.progress : undefined}/>}
    </div>}
    {catalog ? <AgentCatalog workspace={workspace} items={listed} busy={busy} Row={SoftwareRow}/> :
    <div className="ah-app-scroll">
      {listed.map(item => <SoftwareRow key={item.id} item={item} busy={busy} workspace={workspace}
        expanded={expanded === item.id} toggle={() => setExpanded(expanded === item.id ? '' : item.id)}/>)}
      {!items.length && !busy && <button type="button" onClick={() => apps.load()}>重新检测</button>}
    </div>}
    <footer>
      <label><input type="checkbox" checked={auto} onChange={e => apps.auto(e.target.checked)}/>每 6 小时检查更新</label>
      {catalog && <label><input type="checkbox" checked={autoUpdate} onChange={e => apps.autoUpdate(e.target.checked)}/>自动更新 CLI</label>}
      {checkedAt > 0 && <span>上次检查 {new Date(checkedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>}
    </footer>
    </>}
  </dialog>
}

export function AppCenter({ workspace }) {
  const state = useSyncExternalStore(workspace.apps.subscribe, workspace.apps.snapshot)
  return state.visible ? <CenterDialog workspace={workspace} state={state}/> : null
}
