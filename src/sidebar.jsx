import React, { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronRight, Plus, Folders, PanelsTopLeft, SquareTerminal } from 'lucide-react'
import { Brand, labels } from './brand.jsx'
import { DesktopMark } from './desktop-panel.jsx'
import { useIcons } from './app-canvas.jsx'

export function Disclosure({ workspace, wide }) {
  const expanded = useSyncExternalStore(workspace.subscribe, () => workspace.snapshot().menuOpen)
  if (!wide) return null
  return expanded ? <ChevronDown size={14} aria-hidden="true"/> : <ChevronRight size={14} aria-hidden="true"/>
}

export function AgentNavigation({ workspace, size = 16, active }) {
  const glyph = useRef(null)
  const trigger = useRef(null)
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const { menuOpen, filters } = state
  useLayoutEffect(() => {
    if (menuOpen) void workspace.refresh()
  }, [menuOpen, workspace])
  const { pins } = useSyncExternalStore(workspace.apps.canvas.subscribe, workspace.apps.canvas.snapshot)
  useIcons(menuOpen && size <= 16 ? pins : [])
  const desktop = state.tabs.find(tab => tab.id === state.active)?.desktop
  const [mount] = useState(() => document.createElement('div'))
  const id = useId()
  // DSH owns the button and the unpin control. Insert a sibling only for our expanded nav row.
  useLayoutEffect(() => {
    const button = glyph.current?.closest('button[aria-label]')
    const nav = button?.closest('nav')
    if (!nav || size > 16) return
    let row = button
    while (row.parentElement && row.parentElement !== nav) row = row.parentElement
    if (row.parentElement !== nav) return
    trigger.current = button
    const toggle = event => {
      event.preventDefault()
      event.stopPropagation()
      workspace.toggleMenu()
    }
    button.addEventListener('click', toggle, true)
    button.setAttribute('aria-expanded', String(menuOpen))
    if (menuOpen) {
      mount.id = id
      mount.className = 'ah-submenu'
      button.setAttribute('aria-controls', id)
      row.after(mount)
    }
    return () => {
      button.removeEventListener('click', toggle, true)
      button.removeAttribute('aria-controls')
      button.removeAttribute('aria-expanded')
      mount.remove()
      trigger.current = null
    }
  }, [workspace, menuOpen, size, mount, id])
  return <>
    <SquareTerminal ref={glyph} size={size}/>
    {menuOpen && size <= 16 && createPortal(
      <div role="group" aria-label="智能体入口" onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          event.stopPropagation()
          if (event.key === 'Escape') {
            trigger.current?.focus()
            workspace.toggleMenu()
          }
        }}>
        {['', ...(state.agentList?.length ? state.agentList.filter(agent => agent.available).map(agent => agent.id) : ['claude', 'codex'])].map(provider =>
          <button key={provider} type="button" aria-current={active && !desktop && filters.provider === provider ? 'page' : undefined}
            onClick={event => { event.stopPropagation(); workspace.showProvider(provider) }}>
            {provider ? <Brand agent={provider} size={19}/> : <Folders size={17}/>}
            {labels[provider] || '全部项目'}
          </button>)}
        <button type="button" onClick={() => workspace.apps.agents()}><Plus size={17}/>管理智能体</button>
        {pins.length > 0 && <div className="ah-desktop-links" role="group" aria-label="桌面应用">
          {pins.map(({ id: appId, name }) =>
            <button key={appId} type="button" title={name} aria-current={active && desktop === appId ? 'page' : undefined}
              onClick={() => workspace.showDesktop(appId, name)}><DesktopMark id={appId}/><span className="ah-cut">{name}</span></button>)}
        </div>}
        <button type="button" onClick={() => workspace.apps.show()}><PanelsTopLeft size={17}/>应用中心</button>
      </div>, mount)}
  </>
}
