import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Archive, ChevronDown, Pin, Plus, RefreshCw } from 'lucide-react'
import { Brand, labels } from './brand.jsx'
import { directory, groupHistory } from './native-workspace.js'
import { sessionIdentity, sessionRows } from './session-state.js'
import { SessionMenu, sessionTrigger } from './session-menu.jsx'

// 0.3.0-rc.1 has a native project header, but no slot for third-party child rows.
// Only own the sibling we insert, never the host's header, drag handle or session nodes.
function useExpandedRows() {
  const [mounts, setMounts] = useState([])
  useLayoutEffect(() => {
    const mounted = new Map()
    const selector = '[data-sidebar-scrollport] [role="tree"] [role="treeitem"][data-row-key^="workspace:"]'
    let frame
    function sync() {
      frame = null
      const visible = new Set(document.querySelectorAll(selector + '[aria-expanded="true"]'))
      let changed = false
      for (const [row, entry] of mounted) {
        if (!visible.has(row) || row.dataset.rowKey !== 'workspace:' + entry.id) {
          entry.element.remove()
          mounted.delete(row)
          changed = true
        }
      }
      for (const row of visible) {
        if (!mounted.has(row)) {
          const element = document.createElement('div')
          element.className = 'ah-native-sessions'
          mounted.set(row, { id: row.dataset.rowKey.slice('workspace:'.length), element })
          changed = true
        }
        const { element } = mounted.get(row)
        if (row.nextElementSibling !== element) row.after(element)
      }
      if (changed) setMounts([...mounted.values()])
    }
    const observer = new MutationObserver(records => {
      if (frame != null) return
      if (records.some(r => r.type === 'attributes' || r.target.closest?.('[data-sidebar-scrollport]') ||
        [...r.addedNodes, ...r.removedNodes].some(n => n.matches?.('[data-sidebar-scrollport]') || n.querySelector?.('[data-sidebar-scrollport]')))) {
        frame = requestAnimationFrame(sync)
      }
    })
    observer.observe(document.body, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['aria-expanded', 'data-row-key', 'data-sidebar-scrollport'] })
    sync()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      for (const { element } of mounted.values()) element.remove()
    }
  }, [])
  return mounts
}

function AgentLaunchMenu({ workspace, state, project, agent, canOpen }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  useEffect(() => {
    if (!open) return
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    const key = event => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  const roster = state.agentList?.length ? state.agentList.filter(item => item.available) : [{ id: 'claude' }, { id: 'codex' }]
  const available = roster.filter(item => state.agents[item.id] !== false)
  const quick = agent ? [agent] : (state.quickAgents || []).filter(id => available.some(item => item.id === id))
  function launch(id) {
    if (!canOpen()) return
    setOpen(false)
    workspace.startInProject(id, project.path)
  }
  return <div className="ah-agent-launch" ref={root}>
    {quick.map(id => <button type="button" key={id} aria-label={'新建 ' + (labels[id] || id) + ' 会话'} title={'新建 ' + (labels[id] || id) + ' 会话'}
      onClick={() => launch(id)}>{!agent && <Brand agent={id} size={15}/>}<Plus size={14}/></button>)}
    {!agent && <button type="button" className="ah-agent-launch-more" aria-label="选择要显示在快捷栏的智能体" title="选择要放在这里的智能体"
      aria-expanded={open} onClick={() => setOpen(!open)}><Plus size={13}/><span>选择</span></button>}
    {open && <div className="ah-agent-picker" role="menu">
      {available.map(item => {
        const pinned = (state.quickAgents || []).includes(item.id)
        return <div className="ah-agent-pick-row" key={item.id}>
          <button type="button" role="menuitem" onClick={() => launch(item.id)}><Brand agent={item.id} size={15}/><span>{labels[item.id] || item.id}</span></button>
          <button type="button" className="ah-agent-pin" aria-label={(pinned ? '取消固定 ' : '固定 ') + (labels[item.id] || item.id)}
            aria-pressed={pinned} title={pinned ? '从快捷栏移除' : '固定到快捷栏'} onClick={() => workspace.toggleQuickAgent(item.id)}>{pinned ? '★' : '☆'}</button>
        </div>
      })}
      <div className="ah-agent-pick-hint">点 ☆ 选择显示在文件夹快捷栏的智能体</div>
    </div>}
  </div>
}

function ProjectSessions({ workspace, id, project, items, tabs, state }) {
  const [count, setCount] = useState(5)
  const [showArchived, setShowArchived] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState(() => new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busyAction, setBusyAction] = useState(false)
  const [notice, setNotice] = useState('')
  const { ctx } = workspace
  const agent = state.filters.provider
  const access = useMemo(() => id ? ctx.remoteAccess.source('workspace', id, 'session/create') : null, [ctx, id])
  const allowed = useSyncExternalStore(fn => access ? access.subscribe(fn) : () => {}, () => access?.getSnapshot() ?? !id)
  if (!allowed || id && !project?.path) return null
  const canOpen = () => !id || directory(ctx, id) === project.path
  const label = labels[agent] || '智能体'
  if (!id && !items.length && !tabs.length) return null
  const { visible, archived } = sessionRows(items, tabs, state.sessionFlags)
  function exitSelect() { setSelecting(false); setPicked(new Set()); setConfirmDelete(false) }
  function toggleRow(key) {
    setPicked(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
    setConfirmDelete(false)
  }
  function runBatch(changes) {
    if (!picked.size) return
    workspace.batchSessions([...picked], changes)
    setNotice('已处理 ' + picked.size + ' 条会话')
    exitSelect()
  }
  async function runDelete() {
    if (!picked.size || busyAction) return
    setBusyAction(true)
    try {
      const chosen = items.filter(item => picked.has(sessionIdentity(item).key))
      const result = await workspace.deleteSessions(chosen)
      if (result.errors?.length) setNotice(result.errors.join('；'))
      else { setNotice('已删除 ' + result.deleted + ' 条会话'); exitSelect() }
    } finally { setBusyAction(false); setConfirmDelete(false) }
  }
  const renderRow = ({ item, tab, key, flags }) => {
    const available = tab || state.agents[item.agent] !== false
    const title = labels[item.agent] + ' · ' + item.title
    const checked = !tab && selecting && picked.has(key)
    const selectable = !tab && selecting
    return <button type="button" className="ah-native-item" key={key} data-unread={!!flags.unread}
      data-selected={checked || undefined} title={title + '\n' + item.cwd} aria-disabled={!available}
      aria-pressed={selectable ? checked : tab ? state.active === item.id : undefined}
      {...(selecting ? {} : sessionTrigger(workspace, item, tab, canOpen))}
      onClick={() => {
        if (selectable) return toggleRow(key)
        if (selecting) return
        if (!canOpen() || !available) return
        if (tab) workspace.showTab(item.id)
        else workspace.startInProject(item.agent, item.cwd, item)
      }}>
      {selectable && <span className="ah-check" data-checked={checked || undefined} aria-hidden="true">{checked ? '✓' : ''}</span>}
      <Brand agent={item.agent} size={16}/><span>{item.title}</span>
      {flags.pinned && <Pin size={12} className="ah-native-pin" aria-label="已置顶"/>}
      {flags.unread && <i className="ah-native-unread" aria-label="未读"/>}
      {tab && <i data-status={item.status}/>}
    </button>
  }
  return <div role="group" aria-label={label + ' 会话'} className="ah-native-list">
    <div className="ah-native-head">
      <span>{label}</span>
      <button type="button" title="刷新智能体会话" aria-label="刷新智能体会话" disabled={state.busy}
        onClick={() => workspace.refresh(true)}><RefreshCw size={12}/></button>
      {(visible.length + archived.length) > 0 && <button type="button" className="ah-native-select-toggle"
        aria-pressed={selecting} title={selecting ? '完成多选' : '多选会话'} onClick={() => selecting ? exitSelect() : setSelecting(true)}>{selecting ? '完成' : '多选'}</button>}
      {id && <AgentLaunchMenu workspace={workspace} state={state} project={project} agent={agent} canOpen={canOpen}/>}
    </div>
    {selecting && <div className="ah-native-batch">
      <span>已选 {picked.size}</span>
      <button type="button" disabled={!picked.size || busyAction} onClick={() => runBatch({ archived: true })}>归档</button>
      <button type="button" disabled={!picked.size || busyAction} onClick={() => runBatch({ pinned: true })}>置顶</button>
      <button type="button" className="danger" disabled={!picked.size || busyAction}
        onClick={() => confirmDelete ? void runDelete() : setConfirmDelete(true)}>{confirmDelete ? '确认删除 ' + picked.size : '删除'}</button>
      {confirmDelete && <button type="button" onClick={() => setConfirmDelete(false)}>取消</button>}
    </div>}
    {notice && <div className="ah-native-notice" role="status">{notice}</div>}
    {visible.slice(0, count).map(renderRow)}
    {visible.length > count && <button type="button" className="ah-native-more" onClick={() => setCount(n => n + 10)}>
      <ChevronDown size={12}/>另有 {visible.length - count} 条</button>}
    {archived.length > 0 && <button type="button" className="ah-native-archive" aria-expanded={showArchived}
      onClick={() => setShowArchived(!showArchived)}><Archive size={13}/>已归档 · {archived.length}<ChevronDown size={13}/></button>}
    {showArchived && archived.map(renderRow)}
    {!items.length && !tabs.length && <div className="ah-native-empty">
      {state.busy ? '正在读取…' : state.errors.length ? '读取失败，请刷新' : '暂无会话'}
    </div>}
  </div>
}

export function NativeSessions({ workspace }) {
  const mounts = useExpandedRows()
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const list = workspace.ctx.workspaces.list
  const projects = useSyncExternalStore(fn => list.subscribe(fn), () => list.getSnapshot().items)
  const agent = state.filters.provider
  const history = useMemo(() => groupHistory(projects, [...state.history, ...state.archived], agent), [projects, state.history, state.archived, agent])
  const tabs = useMemo(() => groupHistory(projects, state.tabs, agent), [projects, state.tabs, agent])
  useEffect(() => {
    if (!mounts.length) return
    const refresh = () => { if (!document.hidden) void workspace.refresh() }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [mounts, workspace])
  return <>{mounts.map(({ id, element }) => {
    const opened = tabs.get(id) || []
    const items = history.get(id) || []
    return createPortal(<ProjectSessions key={agent} workspace={workspace} id={id} state={state}
      project={projects.find(p => p.workspaceId === id)} items={items} tabs={opened}/>, element, id)
  })}<SessionMenu workspace={workspace} state={state}/></>
}
