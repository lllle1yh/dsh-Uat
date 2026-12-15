import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, ArrowRight, Minus, PanelLeft, PanelRight, Plus, RotateCcw, SquareTerminal, X, ExternalLink } from 'lucide-react'
import xtermCss from '@xterm/xterm/css/xterm.css'
import styles from './panel.css'
import { Brand, labels } from './brand.jsx'
import { Launcher, Tool } from './launcher.jsx'
import { createWorkspace } from './workspace.js'
import { AgentNavigation, Disclosure } from './sidebar.jsx'
import { nativeProjects, sessionProject } from './native-workspace.js'
import { NativeSessions } from './native-sessions.jsx'
import { ProviderDialog } from './provider-dialog.jsx'
import providerStyles from './provider-dialog.css'
import { AppCenter, AppCenterButton } from './app-center.jsx'
import appStyles from './app-center.css'
import { DesktopMark, DesktopPanel } from './desktop-panel.jsx'
import desktopStyles from './desktop-panel.css'
import sessionStyles from './session-menu.css'
import { sessionTrigger } from './session-menu.jsx'
import { RightCanvas, canvasDefinition } from './app-canvas.jsx'
import canvasStyles from './app-canvas.css'
import { TerminalThemePicker } from './terminal-theme-picker.jsx'

const PANEL_ID = 'agent-hangar'
const statuses = { starting: '启动中', running: '运行中', reconnecting: '重连中', exited: '已退出', error: '连接失败', attached: '已停靠', hidden: '已收起', existing: '独立窗口', independent: '已分离', choices: '选择窗口', closing: '正在关闭' }

function Console({ workspace, tab, drawer }) {
  const host = useRef(null)
  const terminal = workspace.terminal(tab.id)
  useLayoutEffect(() => terminal.attach(host.current), [terminal])
  useEffect(() => { if (!drawer) terminal.focus() }, [drawer, terminal])
  const stopped = tab.status === 'exited' || tab.status === 'error'
  return <div className="ah-live">
    <div ref={host} className="ah-host" onClick={() => terminal.focus()}/>
    {stopped && <div className="ah-outcome" role="status">
      <span>{tab.message}</span><button className="ah-command" onClick={() => workspace.open(tab, tab.id)}>
        <RotateCcw size={14}/>重新打开</button>
    </div>}
    <div className="ah-status">
      <i data-state={tab.status}/>{statuses[tab.status]}<span className="ah-divider">/</span>
      {tab.profileName && <><span className="ah-cut" title={tab.profileName}>{tab.profileName}</span><span className="ah-divider">/</span></>}
      <span className="ah-cut" title={tab.cwd}>{tab.cwd}</span><span className="ah-space"/>
      {tab.imageNotice && <span className="ah-image-notice" role="status" data-error={tab.imageNotice.error || undefined}
        title={tab.imageNotice.text}>{tab.imageNotice.text}</span>}
      <TerminalThemePicker workspace={workspace} preference={workspace.snapshot().terminalTheme}/>
      <Tool icon={Minus} label="缩小字号" disabled={workspace.snapshot().font <= 9} onClick={() => { workspace.setFont(workspace.snapshot().font - 1); terminal.focus() }}/>
      <button className="ah-font" title="重置字号" onClick={() => { workspace.setFont(14); terminal.focus() }}>{workspace.snapshot().font}</button>
      <Tool icon={Plus} label="放大字号" disabled={workspace.snapshot().font >= 22} onClick={() => { workspace.setFont(workspace.snapshot().font + 1); terminal.focus() }}/>
    </div>
  </div>
}

function Panel({ workspace }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const appsVisible = useSyncExternalStore(workspace.apps.subscribe, () => workspace.apps.snapshot().visible)
  const active = state.tabs.find(tab => tab.id === state.active)
  // DesktopPanel hides its viewport when DSH replaces this panel. Keep the lease
  // until the tab closes so returning to a conversation cannot undock the app.
  const [drawer, setDrawer] = useState(false)
  const [closing, setClosing] = useState(null)
  const current = useRef(null)
  const dialog = useRef(null)
  const listVisible = !active || drawer
  useEffect(() => { setDrawer(false) }, [state.active])
  useEffect(() => { if (listVisible) workspace.refresh() }, [workspace, listVisible])
  useLayoutEffect(() => {
    current.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [state.active])
  useLayoutEffect(() => {
    if (closing) dialog.current.showModal()
    else if (!drawer) workspace.terminal(state.active)?.focus()
  }, [closing, drawer, state.active, workspace])
  const open = (...args) => { setDrawer(false); workspace.open(...args) }
  function change(tab) {
    setDrawer(false)
    workspace.select(tab.id)
  }
  function requestClose(tab) {
    if (tab.desktop) return workspace.desktop(tab.id)?.closeWindow()
    if (tab.status === 'exited' || tab.status === 'error') workspace.close(tab.id)
    else setClosing(tab)
  }
  function dismiss() {
    dialog.current?.close()
    setClosing(null)
  }
  return <div className="ah-root" onKeyDown={e => {
    if (e.key === 'Escape' && drawer && !closing && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      setDrawer(false)
      e.stopPropagation()
    }
  }}>
    <header className="ah-bar">
      {active ? <Tool icon={PanelLeft} label={drawer ? '收起会话列表' : '展开会话列表'}
        aria-pressed={drawer} onClick={() => setDrawer(!drawer)}/> :
        <div className="ah-heading"><SquareTerminal size={18}/>智能体</div>}
      <div className="ah-tabs">
        {state.tabs.map(tab => <div className="ah-tab" key={tab.id} ref={tab === active ? current : null} data-active={tab === active}>
          <button aria-pressed={tab === active} {...(!tab.desktop && sessionTrigger(workspace, tab, true))}
            aria-label={(tab.desktop ? tab.title : labels[tab.agent] + ' · ' + tab.title) + ' · ' + statuses[tab.status]}
            title={tab.desktop ? tab.title : labels[tab.agent] + ' · ' + tab.title + '\n' + tab.cwd} onClick={() => change(tab)}>
            {tab.desktop ? <DesktopMark id={tab.desktop}/> : <Brand agent={tab.agent} size={20}/>}<span className="ah-cut">{tab.title}</span>
            <i data-state={tab.status} title={statuses[tab.status]}/>
          </button>
          <Tool label={tab.desktop ? '关闭 ' + tab.title : '关闭 ' + labels[tab.agent] + ' · ' + tab.title} icon={X} disabled={tab.status === 'closing'} onClick={() => requestClose(tab)}/>
        </div>)}
      </div>
      {active && <Tool label="新建会话" icon={Plus} onClick={() => {
        setDrawer(false); workspace.showLauncher()
      }}/>}
      <div className="ah-space"/>
      {active?.desktop && active.status === 'attached' && active.message && <span className="ah-cut" role="status">{active.message}</span>}
      {active?.desktop && <button disabled={active.status === 'closing'} className="ah-back ah-undock" aria-label="独立使用" title="解除停靠并还原独立窗口"
        onClick={() => workspace.close(active.id)}><ExternalLink size={15}/><span>独立使用</span></button>}
      <AppCenterButton apps={workspace.apps}/>
      <button className="ah-back" title="回到对话" aria-label="回到对话" onClick={() => workspace.ctx.layout.selectPanel(null)}>
        <ArrowLeft size={15}/><span>回到对话</span>
      </button>
    </header>
    <div className="ah-body">
      {active?.desktop ? <DesktopPanel key={active.id} workspace={workspace} tab={active}
        obscured={!!(drawer || closing || state.providerDialog || state.sessionMenu || appsVisible)}/> :
        active && <Console workspace={workspace} tab={active} drawer={drawer}/>}
      {active && drawer && <button className="ah-veil" aria-label="收起导航" onClick={() => setDrawer(false)}/>}
      {listVisible && <div className={active ? 'ah-aside' : 'ah-home'}>
        <Launcher workspace={workspace} state={state} open={open} drawer={Boolean(active)}/>
      </div>}
    </div>
    {closing && <dialog ref={dialog} className="ah-confirm" aria-labelledby="ah-close-title" onCancel={dismiss}>
      <strong id="ah-close-title">关闭终端？</strong>
      <p>将结束「{closing.title}」中的 {labels[closing.agent]} 进程。</p>
      <div><button className="ah-command" autoFocus onClick={dismiss}>取消</button>
        <button className="ah-command ah-danger" onClick={() => { workspace.close(closing.id); dismiss() }}>结束并关闭</button></div>
    </dialog>}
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
  inject: ['slots', 'layout', 'uiWorkspace', 'contextMenus', 'workspaces', 'remoteAccess', 'sidebarRightTabs', 'sidebarRight'],
  apply(ctx) {
    ctx.effect(() => {
      const workspace = createWorkspace(ctx)
      const style = document.createElement('style')
      style.textContent = '@scope (.ah-host) {\n' + xtermCss + '\n}\n' + [styles, providerStyles, appStyles, desktopStyles, canvasStyles, sessionStyles].join('\n')
      document.head.appendChild(style)
      const open = () => ctx.layout.selectPanel(PANEL_ID)
      const openCanvas = () => {
        const target = ctx.sidebarRight.commandTarget(null)
        if (target) ctx.sidebarRight.openTabFromTarget(canvasDefinition.kind, target)
        else ctx.sidebarRight.openTab(canvasDefinition.kind)
      }
      const entries = [
        [{ name: 'sidebar.right.pane.tab', key: canvasDefinition.id }, () => <RightCanvas workspace={workspace}/>],
        [{ name: 'sidebar.right.pane.tab.title', key: canvasDefinition.id }, () => <><SquareTerminal size={15}/>常用应用</>],
        [{ name: 'shell.overlay', id: 'agent-hangar.sessions' }, () => <>
          <NativeSessions workspace={workspace}/><ProviderDialog workspace={workspace}/>
          <AppCenter workspace={workspace}/>
        </>],
        ...Object.keys(labels).map(agent => [
          { name: 'contextMenu.icon', key: 'agent-hangar.' + agent }, () => <Brand agent={agent} size={16}/>,
        ]),
        [{ name: 'sidebar.workspaces.session.row.action', id: PANEL_ID, order: 90 },
          props => <SessionAction workspace={workspace} {...props}/>],
        [{ name: 'sidebar.panellist', id: PANEL_ID, order: 24, label: '智能体' }, props => <AgentNavigation workspace={workspace} {...props}/>],
        [{ name: 'sidebar.panellist.trailing', id: PANEL_ID }, props => <Disclosure workspace={workspace} {...props}/>],
        [{ name: 'main', key: PANEL_ID }, () => <Panel workspace={workspace}/>],
        [{ name: 'conversation.session.header.utilities', id: 'agent-hangar-open', order: 40, label: '智能体' },
          () => <>
            <button className="ah-entry" title="打开智能体" onClick={open}><SquareTerminal size={15}/>智能体<ArrowRight size={13}/></button>
            <button className="ah-entry" title="在右栏打开常用应用和已打开的标签" onClick={openCanvas}><PanelRight size={15}/>常用应用</button>
          </>],
      ]
      const disposers = entries.map(([config, View]) => ctx.slots.inject(config.name, () => ctx.slots.register(config, View)))
      disposers.push(ctx.sidebarRightTabs.register(canvasDefinition))
      disposers.push(ctx.contextMenus.register(nativeProjects(workspace, labels)))
      window.addEventListener('pagehide', workspace.dispose)
      return () => {
        window.removeEventListener('pagehide', workspace.dispose)
        for (const dispose of disposers) if (typeof dispose === 'function') dispose()
        workspace.dispose()
        style.remove()
      }
    }, 'agent-hangar: workspace')
  },
}
