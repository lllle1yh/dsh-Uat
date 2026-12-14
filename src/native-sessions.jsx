import React, { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Archive, ChevronDown, Pin, Plus, RefreshCw } from 'lucide-react'
import { Brand, labels } from './brand.jsx'
import { directory, groupHistory } from './native-workspace.js'
import { sessionRows } from './session-state.js'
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

function ProjectSessions({ workspace, id, project, items, tabs, state }) {
  const [count, setCount] = useState(5)
  const [showArchived, setShowArchived] = useState(false)
  const { ctx } = workspace
  const agent = state.filters.provider
  const access = useMemo(() => id ? ctx.remoteAccess.source('workspace', id, 'session/create') : null, [ctx, id])
  const allowed = useSyncExternalStore(fn => access ? access.subscribe(fn) : () => {}, () => access?.getSnapshot() ?? !id)
  if (!allowed || id && !project?.path) return null
  const canOpen = () => !id || directory(ctx, id) === project.path
  const label = labels[agent] || '智能体'
  if (!id && !items.length && !tabs.length) return null
  const { visible, archived } = sessionRows(items, tabs, state.sessionFlags)
  const renderRow = ({ item, tab, key, flags }) => {
    const available = tab || state.agents[item.agent] !== false
    const title = labels[item.agent] + ' · ' + item.title
    return <button type="button" className="ah-native-item" key={key} data-unread={!!flags.unread}
      title={title + '\n' + item.cwd} aria-disabled={!available} aria-pressed={tab ? state.active === item.id : undefined}
      {...sessionTrigger(workspace, item, tab, canOpen)}
      onClick={() => {
        if (!canOpen() || !available) return
        if (tab) workspace.showTab(item.id)
        else workspace.startInProject(item.agent, item.cwd, item)
      }}>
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
      {id && (agent ? [agent] : (state.agentList?.length ? state.agentList.filter(item => item.available).map(item => item.id) : ['claude', 'codex'])).map(a => <button type="button" key={a}
        aria-label={'新建 ' + labels[a] + ' 会话'} title={'新建 ' + labels[a] + ' 会话'}
        disabled={state.agents[a] === false} onClick={() => canOpen() && workspace.startInProject(a, project.path)}>
        {!agent && <Brand agent={a} size={15}/>}<Plus size={14}/>
      </button>)}
    </div>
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
