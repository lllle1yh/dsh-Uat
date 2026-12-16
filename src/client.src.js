import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Minus, PanelLeft, Plus, RotateCcw, Settings2, SquareTerminal, X } from 'lucide-react'
import xtermCss from '@xterm/xterm/css/xterm.css'
import styles from './panel.css'
import { Brand, DshLogo, labels } from './brand.jsx'
import { Launcher, Tool } from './launcher.jsx'
import { createWorkspace } from './workspace.js'
import { nativeProjects, sessionProject } from './native-workspace.js'
import { NativeSessions } from './native-sessions.jsx'
import { ProviderDialog } from './provider-dialog.jsx'
import providerStyles from './provider-dialog.css'
import { AppCenter } from './app-center.jsx'
import appStyles from './app-center.css'
import sessionStyles from './session-menu.css'
import { sessionTrigger } from './session-menu.jsx'
import { TerminalThemePicker } from './terminal-theme-picker.jsx'

const PANEL_ID = 'dsh-uat'
function folderLabel(path) { return String(path || '').split(/[\\/]/).filter(Boolean).pop() || path || '' }
const statuses = { starting: '启动中', running: '运行中', reconnecting: '重连中', exited: '已退出', error: '连接失败', attached: '已停靠', hidden: '已收起', existing: '独立窗口', independent: '已分离', choices: '选择窗口', closing: '正在关闭', suspended: '待恢复' }

function nativeViewButtons() {
  const lists = [...document.querySelectorAll('[data-conversation-tabs]')]
  // DSH may keep previously visited conversations mounted offscreen; only use the visible header.
  const visible = lists.filter(list => list.getClientRects().length > 0)
  const source = visible.length ? visible : lists
  const buttons = source.flatMap(list => [...list.querySelectorAll('[role="tab"], button')])
  return buttons.filter((el, index) => buttons.indexOf(el) === index)
}
function selectNativeView(button, fallbackIndex) {
  if (!button) return false
  if (button.getAttribute('aria-selected') === 'true') return true
  const press = () => {
    const key = Object.keys(button).find(name => name.startsWith('__reactProps$'))
    const onClick = key && button[key]?.onClick
    if (typeof onClick === 'function') {
      onClick({ type: 'click', target: button, currentTarget: button, bubbles: true, cancelable: true, preventDefault() {}, stopPropagation() {} })
      return true
    }
    button.click()
    return true
  }
  press()
  // Retry once after React commits in case the first synthetic click hit a stale header.
  setTimeout(() => {
    if (button.getAttribute('aria-selected') === 'true') return
    const fresh = fallbackIndex != null ? nativeViewButtons()[fallbackIndex] : null
    if (fresh && fresh.getAttribute('aria-selected') !== 'true') fresh.click()
  }, 80)
  return true
}
function focusAgentView() {
  const buttons = nativeViewButtons()
  const index = buttons.findIndex(tab => (tab.textContent || '').replace(/\s+/g, '') === '智能体')
  if (index < 0) return false
  return selectNativeView(buttons[index], index)
}
function focusChatView() {
  const buttons = nativeViewButtons()
  let index = buttons.findIndex(tab => /对话|Chat/i.test(tab.textContent || ''))
  if (index < 0) index = 0
  return selectNativeView(buttons[index], index)
}

function nativeActiveLabel() {
  const active = nativeViewButtons().find(tab => tab.getAttribute('aria-selected') === 'true')
  return (active?.textContent || '').replace(/\s+/g, '')
}
function useNativeViewLabel() {
  const [label, setLabel] = useState(() => nativeActiveLabel())
  useEffect(() => {
    let frame = 0
    const sync = () => { frame = 0; const next = nativeActiveLabel(); setLabel(prev => prev === next ? prev : next) }
    const relevant = records => records.some(record => {
      const target = record.target
      if (record.type === 'attributes') return target.nodeType === 1 && Boolean(target.closest?.('[data-conversation-tabs]'))
      if (target.nodeType === 1 && target.closest?.('[data-conversation-tabs]')) return true
      for (const node of [...record.addedNodes, ...record.removedNodes]) {
        if (node.nodeType !== 1) continue
        if (node.matches?.('[data-conversation-tabs]') || node.querySelector?.('[data-conversation-tabs]')) return true
      }
      return false
    })
    sync()
    const observer = new MutationObserver(records => {
      if (!frame && relevant(records)) frame = requestAnimationFrame(sync)
    })
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] })
    return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame) }
  }, [])
  return label
}
function currentConversationSurface() {
  try {
    const list = [...document.querySelectorAll('[data-conversation-content]')]
    const el = list.find(item => item.getClientRects().length > 0) || list[0] || null
    return el ? { el, session: el.getAttribute('data-conversation-session') || '' } : null
  } catch { return null }
}
function sameSurfaceValue(a, b) {
  return (!a && !b) || (!!a && !!b && a.el === b.el && a.session === b.session)
}
function useConversationSurface() {
  const [surface, setSurface] = useState(() => currentConversationSurface())
  useEffect(() => {
    let frame = 0
    const sync = () => {
      frame = 0
      const next = currentConversationSurface()
      setSurface(prev => sameSurfaceValue(prev, next) ? prev : next)
    }
    sync()
    const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(sync) })
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-conversation-session'] })
    return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame) }
  }, [])
  return surface
}
function isChatLabel(label) { return !label || /对话|Chat/i.test(label) }

// Native 智能体 view: always the agent management/launcher page.
function AgentView({ workspace, sessionId, useSessions }) {
  const cwd = useSessions ? useSessions(state => state.byId?.[sessionId]?.cwd) : ''
  useEffect(() => { workspace.bindConversation(sessionId, cwd) }, [workspace, sessionId, cwd])
  useEffect(() => {
    workspace.setDshView('agent')
    return () => { workspace.setDshView('chat') }
  }, [workspace])
  return <Panel workspace={workspace} manager/>
}

// Renders the selected terminal tab over the native 对话 conversation while
// keeping the native 对话 tab selected.
function ChatTerminalPortal({ workspace }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const nativeLabel = useNativeViewLabel()
  const surface = useConversationSurface()
  const active = state.tabs.find(tab => tab.id === state.active)
  const blankSession = !nativeLabel
  const sameSurface = !state.overlayTarget || (!!surface && sameSurfaceValue(state.overlayTarget, surface))
  const terminalOnBlank = blankSession && !!active && sameSurface
  const managerFallback = blankSession && !active && state.dshView === 'agent' && sameSurface
  const show = (!!active && !!nativeLabel && isChatLabel(nativeLabel)) || terminalOnBlank || managerFallback
  const [host, setHost] = useState(null)
  useEffect(() => {
    if (blankSession && surface && active && !state.overlayTarget) workspace.setOverlayTarget(surface)
  }, [blankSession, surface, active, state.overlayTarget, workspace])
  useEffect(() => {
    if (!show) { setHost(null); return }
    const mount = document.createElement('div')
    mount.className = 'ah-chat-terminal'
    let frame = 0
    const sync = () => {
      frame = 0
      const contents = [...document.querySelectorAll('[data-conversation-content]')]
      const content = contents.find(el => el.getClientRects().length > 0) || contents[0]
      if (!content) { if (mount.isConnected) mount.remove(); return }
      if (mount.parentElement !== content) content.appendChild(mount)
      setHost(current => current === mount ? current : mount)
    }
    sync()
    const relevant = records => !mount.isConnected || records.some(record => {
      const target = record.target
      if (target === mount || mount.contains(target)) return false
      if (target.nodeType === 1 && target.closest?.('.ah-root, .xterm')) return false
      for (const node of [...record.addedNodes, ...record.removedNodes]) {
        if (node === mount) return true
        if (node.nodeType === 1 && (node.matches?.('[data-conversation-content]') || node.querySelector?.('[data-conversation-content]'))) return true
      }
      return false
    })
    const observer = new MutationObserver(records => { if (!frame && relevant(records)) frame = requestAnimationFrame(sync) })
    observer.observe(document.body, { subtree: true, childList: true })
    return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); mount.remove(); setHost(null) }
  }, [show])
  if (!show || !host) return null
  return createPortal(<Panel workspace={workspace} manager={managerFallback}/>, host)
}

// Older builds registered PANEL_ID as an independent main panel. Keep a tiny
// redirect entry so a stale saved/active selection never points at nothing.
function LegacyMainRedirect({ selectPanel }) {
  useEffect(() => { selectPanel(null) }, [selectPanel])
  return null
}

function CloseConfirm({ closing, onClose, onConfirm }) {
  const dialog = useRef(null)
  useLayoutEffect(() => { dialog.current?.showModal() }, [])
  const dismiss = () => { dialog.current?.close(); onClose() }
  return <dialog ref={dialog} className="ah-confirm" aria-labelledby="ah-close-title" onCancel={dismiss}>
    <strong id="ah-close-title">关闭终端？</strong>
    <p>将结束「{closing.title}」中的 {labels[closing.agent]} 进程。</p>
    <div><button className="ah-command" autoFocus onClick={dismiss}>取消</button>
      <button className="ah-command ah-danger" onClick={() => { onConfirm(); dismiss() }}>结束并关闭</button></div>
  </dialog>
}

// Unified main tab strip: the DSH conversation is the first tab, followed by
// the CLI tabs owned by dsh-Uat.
function UnifiedTabs({ workspace }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const [closing, setClosing] = useState(null)
  const [dragTab, setDragTab] = useState(null)
  const [dropTarget, setDropTarget] = useState(null)
  const active = state.tabs.find(tab => tab.id === state.active)
  const nativeLabel = useNativeViewLabel()
  const inChat = isChatLabel(nativeLabel)
  const terminalActive = !!active && inChat
  const dshActive = inChat && !active && !(nativeLabel === '' && state.dshView === 'agent')
  function requestClose(tab, event) {
    event.stopPropagation()
    if (tab.status === 'exited' || tab.status === 'error') workspace.close(tab.id)
    else setClosing(tab)
  }
  return <div className="ah-unified-tabs">
    <div className="ah-unified-tablist" role="tablist" aria-label="主标签">
      <button type="button" role="tab" className="ah-utab ah-utab-dsh" data-active={dshActive || undefined}
        aria-selected={dshActive} title="DSH 对话" onClick={() => workspace.openConversationView()}>
        <DshLogo size={18}/><span className="ah-cut">DSH 对话</span>
      </button>
      {state.tabs.map(tab => {
        const selected = terminalActive && tab === active
        const dropping = dropTarget?.id === tab.id && dragTab && dragTab !== tab.id
        return <div className="ah-utab-wrap" key={tab.id} data-active={selected || undefined} data-attention={tab.attention || undefined}
          data-drop={dropping ? (dropTarget.after ? 'after' : 'before') : undefined} data-dragging={dragTab === tab.id || undefined}
          draggable
          onDragStart={event => {
            setDragTab(tab.id)
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('application/x-dsh-uat-tab', tab.id)
          }}
          onDragOver={event => {
            if (!dragTab || dragTab === tab.id) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            const rect = event.currentTarget.getBoundingClientRect()
            const after = event.clientY >= rect.top + rect.height / 2 && event.clientX >= rect.left + rect.width / 2 ? true : event.clientX >= rect.left + rect.width / 2
            setDropTarget(current => current?.id === tab.id && current.after === after ? current : { id: tab.id, after })
          }}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setDropTarget(current => current?.id === tab.id ? null : current)
          }}
          onDrop={event => {
            event.preventDefault()
            const fromId = dragTab || event.dataTransfer.getData('application/x-dsh-uat-tab')
            if (fromId && fromId !== tab.id) workspace.moveTab(fromId, tab.id, dropTarget?.after === true)
            setDragTab(null); setDropTarget(null)
          }}
          onDragEnd={() => { setDragTab(null); setDropTarget(null) }}>
          <button type="button" role="tab" className="ah-utab" aria-selected={selected} data-active={selected || undefined}
            {...sessionTrigger(workspace, tab, true)}
            aria-label={labels[tab.agent] + ' · ' + tab.title + ' · ' + statuses[tab.status]}
            title={labels[tab.agent] + ' · ' + tab.title + '\n' + tab.cwd}
            onClick={() => workspace.openAgentView(tab.id)}>
            <Brand agent={tab.agent} size={18}/>
            <span className="ah-cut">{tab.title}</span>
            <i className="ah-ustate" data-state={tab.status} title={statuses[tab.status]}/>
          </button>
          <button type="button" className="ah-utab-close" disabled={tab.status === 'closing'}
            aria-label={'关闭 ' + labels[tab.agent] + ' · ' + tab.title}
            title={'关闭 ' + labels[tab.agent] + ' · ' + tab.title}
            onClick={event => requestClose(tab, event)}><X size={12}/></button>
        </div>
      })}
      <button type="button" className="ah-utab-add" title="新建会话" aria-label="新建会话" onClick={() => workspace.showLauncher()}><Plus size={15}/></button>
    </div>
    <div className="ah-unified-actions">
      <button type="button" className="ah-unified-action" title="管理智能体" onClick={() => workspace.apps.agents()}>
        <Settings2 size={14}/>管理智能体
      </button>
    </div>
    {closing && <CloseConfirm closing={closing} onClose={() => setClosing(null)} onConfirm={() => workspace.close(closing.id)}/>}
  </div>
}

function UnifiedTabsPortal({ workspace }) {
  const [host, setHost] = useState(null)
  useEffect(() => {
    const mount = document.createElement('div')
    mount.className = 'ah-unified-mount'
    const sync = () => {
      const native = document.querySelector('[data-conversation-tabs]')
      const row = native?.parentElement
      const header = row?.parentElement
      if (native && row && header) {
        delete mount.dataset.blank
        if (mount.parentElement !== header || mount.previousElementSibling !== row) header.insertBefore(mount, row.nextSibling)
        setHost(current => current === mount ? current : mount)
        return
      }
      // New/blank DSH session hides the native view tabs; mount the tab row in its header instead.
      const contents = [...document.querySelectorAll('[data-conversation-content]')]
      const content = contents.find(el => el.getClientRects().length > 0) || contents[0]
      const root = content?.parentElement
      const headerFallback = root ? [...root.children].find(child => child.tagName === 'HEADER') : null
      if (!content || !headerFallback) {
        if (mount.isConnected) mount.remove()
        return
      }
      mount.dataset.blank = 'true'
      if (mount.parentElement !== headerFallback) headerFallback.appendChild(mount)
      setHost(current => current === mount ? current : mount)
    }
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; sync() })
    }
    const relevant = records => {
      if (!mount.isConnected) return true
      return records.some(record => {
        const target = record.target
        if (target === mount || mount.contains(target)) return false
        if (target.nodeType === 1 && target.closest?.('.ah-root, .xterm')) return false
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node === mount) return true
          if (node.nodeType === 1 && (node.matches?.('[data-conversation-tabs], [data-conversation-content]') ||
            node.querySelector?.('[data-conversation-tabs], [data-conversation-content]'))) return true
        }
        return false
      })
    }
    sync()
    const observer = new MutationObserver(records => { if (relevant(records)) schedule() })
    observer.observe(document.body, { subtree: true, childList: true })
    return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); mount.remove(); setHost(null) }
  }, [])
  return host ? createPortal(<UnifiedTabs workspace={workspace}/>, host) : null
}

function Console({ workspace, tab, drawer = false, onToggleDrawer }) {
  const host = useRef(null)
  const terminal = workspace.terminal(tab.id)
  useLayoutEffect(() => terminal ? terminal.attach(host.current) : undefined, [terminal])
  useEffect(() => { if (!drawer) terminal?.focus() }, [drawer, terminal])
  if (!terminal) return <div className="ah-live ah-dormant">
    <div className="ah-dormant-card">
      <Brand agent={tab.agent} size={34}/>
      <strong className="ah-cut">{tab.title}</strong>
      <span className="ah-cut" title={tab.cwd}>{tab.cwd}</span>
      <button type="button" className="ah-command" onClick={() => { workspace.activateTab(tab.id) }}>
        <RotateCcw size={14}/>恢复会话
      </button>
      <small>重启后为节省资源暂未启动，点击恢复并续聊原会话。</small>
    </div>
    <div className="ah-status"><i data-state={tab.status}/>{statuses[tab.status]}<span className="ah-divider">/</span><span className="ah-cut" title={tab.cwd}>{folderLabel(tab.cwd)}</span></div>
  </div>
  const stopped = tab.status === 'exited' || tab.status === 'error'
  return <div className="ah-live">
    <div ref={host} className="ah-host" onClick={() => terminal.focus()}/>
    {stopped && <div className="ah-outcome" role="status">
      <span>{tab.message}</span><button className="ah-command" onClick={() => workspace.open(tab, tab.id)}>
        <RotateCcw size={14}/>重新打开</button>
    </div>}
    {tab.imageNotice?.restored && <div className="ah-restore-banner" role="status">
      <RotateCcw size={13}/><span>{tab.imageNotice.text}</span>
    </div>}
    <div className="ah-status">
      {onToggleDrawer && <Tool icon={PanelLeft} label={drawer ? '收起会话列表' : '展开会话列表'} aria-pressed={drawer} onClick={onToggleDrawer}/>}
      <i data-state={tab.status}/>{statuses[tab.status]}<span className="ah-divider">/</span>
      {tab.profileName && <><span className="ah-cut" title={tab.profileName}>{tab.profileName}</span><span className="ah-divider">/</span></>}
      <span className="ah-cut ah-status-path" title={tab.cwd}>{folderLabel(tab.cwd)}</span><span className="ah-space"/>
      {tab.imageNotice && !tab.imageNotice.restored && <span className="ah-image-notice" role="status" data-error={tab.imageNotice.error || undefined}
        title={tab.imageNotice.text}>{tab.imageNotice.text}</span>}
      <TerminalThemePicker workspace={workspace} preference={workspace.snapshot().terminalTheme}/>
      <Tool icon={Minus} label="缩小字号" disabled={workspace.snapshot().font <= 9} onClick={() => { workspace.setFont(workspace.snapshot().font - 1); terminal.focus() }}/>
      <button className="ah-font" title="重置字号" onClick={() => { workspace.setFont(14); terminal.focus() }}>{workspace.snapshot().font}</button>
      <Tool icon={Plus} label="放大字号" disabled={workspace.snapshot().font >= 22} onClick={() => { workspace.setFont(workspace.snapshot().font + 1); terminal.focus() }}/>
    </div>
  </div>
}

function Panel({ workspace, manager = false }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const active = manager ? null : state.tabs.find(tab => tab.id === state.active)
  const rootRef = useRef(null)
  const [drawer, setDrawer] = useState(false)
  // Keep image/file drags inside dsh-Uat from activating DSH's composer drop overlay.
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const stop = event => {
      const types = event.dataTransfer?.types
      if (!types || !Array.from(types).includes('Files')) return
      event.stopPropagation()
      if (event.type === 'dragover' || event.type === 'drop') event.preventDefault()
      if (event.type === 'dragover' && !event.target?.closest?.('.ah-console')) event.dataTransfer.dropEffect = 'none'
    }
    const types = ['dragenter', 'dragover', 'dragleave', 'drop']
    for (const type of types) el.addEventListener(type, stop)
    return () => { for (const type of types) el.removeEventListener(type, stop) }
  }, [])
  useEffect(() => { setDrawer(false) }, [state.active])
  useEffect(() => { if (!active || drawer) workspace.refresh() }, [workspace, active, drawer])
  useLayoutEffect(() => {
    if (active && !drawer) workspace.terminal(state.active)?.focus()
  }, [state.active, drawer, workspace])
  const open = (...args) => { setDrawer(false); workspace.open(...args) }
  const listVisible = !active || drawer
  return <div ref={rootRef} className="ah-root" data-dsh-uat-view="">
    <div className="ah-body">
      {active ? <Console workspace={workspace} tab={active} drawer={drawer} onToggleDrawer={() => setDrawer(!drawer)}/> : null}
      {active && drawer && <button className="ah-veil" aria-label="收起导航" onClick={() => setDrawer(false)}/>}
      {listVisible && <div className={active ? 'ah-aside' : 'ah-home'}>
        <Launcher workspace={workspace} state={state} open={open} drawer={Boolean(active)}/>
      </div>}
    </div>
  </div>
}

function SessionAction({ workspace, sessionId, useWorkspaces, useWorkspaceAccess }) {
  const agent = useSyncExternalStore(workspace.subscribe, () => workspace.snapshot().filters.provider)
  const project = useWorkspaces(list => list.items.find(row => row.sessionIds.includes(sessionId)))
  if (!agent || !project?.path) return null
  return <ProjectAction {...{ workspace, agent, sessionId, project, useWorkspaceAccess }}/>
}

function ProjectAction({ workspace, agent, sessionId, project, useWorkspaceAccess }) {
  if (!useWorkspaceAccess(project.workspaceId, 'session/create')) return null
  const label = '在此项目打开 ' + labels[agent]
  return <button type="button" className="ah-session-action" title={label} aria-label={label}
    onClick={event => {
      event.stopPropagation()
      const cwd = sessionProject(workspace.ctx, sessionId)
      if (cwd && cwd === project.path) workspace.showProject(agent, cwd)
    }}><Brand agent={agent} size={16}/></button>
}

export default {
  inject: ['slots', 'layout', 'uiWorkspace', 'contextMenus', 'workspaces', 'remoteAccess', 'shortcuts'],
  apply(ctx) {
    ctx.effect(() => {
      const setShortcuts = active => {
        try { ctx.shortcuts?.recording?.(active)?.catch?.(() => {}) } catch { /* web or unavailable */ }
      }
      const workspace = createWorkspace(ctx, { openView: focusAgentView, openConversation: focusChatView, setShortcuts })
      const selectConversation = id => ctx.layout?.selectPanel?.(id)
      try {
        if (ctx.layout?.panelInfo?.getSnapshot?.().activePanelId === PANEL_ID) selectConversation(null)
      } catch { /* layout service unavailable */ }
      const style = document.createElement('style')
      style.textContent = '@scope (.ah-host) {\n' + xtermCss + '\n}\n' + [styles, providerStyles, appStyles, sessionStyles].join('\n')
      document.head.appendChild(style)
      const entries = [
        [{ name: 'shell.overlay', id: 'dsh-uat.sessions' }, () => <>
          <UnifiedTabsPortal workspace={workspace}/><ChatTerminalPortal workspace={workspace}/>
          <NativeSessions workspace={workspace}/><ProviderDialog workspace={workspace}/>
          <AppCenter workspace={workspace}/>
        </>],
        ...Object.keys(labels).map(agent => [
          { name: 'contextMenu.icon', key: 'dsh-uat.' + agent }, () => <Brand agent={agent} size={16}/>,
        ]),
        [{ name: 'sidebar.workspaces.session.row.action', id: PANEL_ID, order: 90 },
          props => <SessionAction workspace={workspace} {...props}/>],
        [{ name: 'conversation.view', id: PANEL_ID, order: 20, label: () => '智能体' },
          props => <AgentView workspace={workspace} {...props}/>],
        [{ name: 'main', key: PANEL_ID }, () => <LegacyMainRedirect selectPanel={selectConversation}/>],
      ]
      const disposers = entries.map(([config, View]) => ctx.slots.inject(config.name, () => ctx.slots.register(config, View)))
      disposers.push(ctx.contextMenus.register(nativeProjects(workspace, labels)))
      window.addEventListener('pagehide', workspace.dispose)
      return () => {
        window.removeEventListener('pagehide', workspace.dispose)
        for (const dispose of disposers) if (typeof dispose === 'function') dispose()
        workspace.dispose()
        style.remove()
      }
    }, 'dsh-uat: workspace')
  },
}
