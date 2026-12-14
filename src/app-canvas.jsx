import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, CirclePlus, FolderOpen, GripVertical, LayoutGrid, Monitor, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { Brand, labels } from './brand.jsx'
import { desktopApps, DesktopMark, rememberIcons } from './desktop-panel.jsx'
import { api } from './connection.js'

export const canvasDefinition = {
  id: 'agent-hangar.canvas', kind: 'agent-hangar.canvas', multiple: false,
  title: () => '常用应用',
  guide: [{ id: 'canvas', order: 40, title: () => '常用应用', description: () => '应用画布和已打开的标签', icon: LayoutGrid }],
}

function useCanvas(workspace) {
  const canvas = workspace.apps.canvas
  return [canvas, useSyncExternalStore(canvas.subscribe, canvas.snapshot)]
}

export function useIcons(items) {
  const key = items.filter(item => item.available !== false && item.id.startsWith('app:')).map(i => i.id).join(',')
  useEffect(() => {
    if (!key) return
    let stop = false
    const ids = key.split(',')
    async function fetchIcons() {
      for (let i = 0; i < ids.length && !stop; i += 32) {
        const images = await api('appIcons', { ids: ids.slice(i, i + 32) })
        if (!stop) rememberIcons(images)
      }
    }
    void fetchIcons().catch(() => {})
    return () => { stop = true }
  }, [key])
}

export function Canvas({ workspace }) {
  const [canvas, state] = useCanvas(workspace)
  const [editing, setEditing] = useState(false)
  const [over, setOver] = useState('')
  const dragging = useRef(null)
  const pins = state.pins
  useIcons(pins)
  const known = new Map(state.items.map(i => [i.id, i]))
  function shift(event, index) {
    const delta = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-1, ArrowDown:1 }[event.key]
    if (!editing || !delta) return
    event.preventDefault()
    event.stopPropagation()
    const to = pins[index + delta]
    if (!to) return
    const origin = event.currentTarget
    canvas.move(pins[index].id, to.id)
    requestAnimationFrame(() => { if (origin.isConnected) origin.focus() })
  }
  return <section className="ah-canvas" aria-label="常用应用">
    <header><strong>常用应用</strong><span className="ah-canvas-count">{pins.length}</span>
      <button type="button" aria-pressed={editing} aria-label={editing ? '完成整理' : '整理画布'} title={editing ? '完成整理' : '整理画布'}
        onClick={() => setEditing(!editing)}>{editing ? <Check size={15}/> : <Pencil size={14}/>}</button>
      <button type="button" aria-label="添加常用应用" title="添加常用应用" onClick={() => workspace.apps.show()}><Plus size={17}/></button>
    </header>
    <div className="ah-canvas-grid">
      {pins.map(({id,name}, index) => {
        const item = known.get(id)
        const missing = item?.available === false || state.ready && !item && !desktopApps[id] && !state.error
        return <div key={id} className="ah-canvas-cell" data-over={over === id} onDragOver={e => {
          if (!dragging.current) return
          e.preventDefault()
          setOver(id)
        }} onDrop={e => {
          e.preventDefault()
          canvas.move(dragging.current, id)
          dragging.current = null
          setOver('')
        }}>
          <button type="button" className="ah-canvas-open" draggable onDragStart={e => {
            dragging.current = id
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('application/x-agent-hangar-app', id)
          }} onDragEnd={() => { dragging.current = null; setOver('') }}
            onKeyDown={e => shift(e,index)} title={editing ? '拖动或用方向键排序' : item?.path || name}
            aria-label={editing ? '移动 ' + name : name} onClick={() => {
              if (!editing) missing ? workspace.apps.show() : workspace.showDesktop(id,name)
            }}>
            {editing && <GripVertical size={13} className="ah-canvas-grip"/>}
            <DesktopMark id={id} size={32}/>
            <span className="ah-cut">{name}</span>
            {missing && <small>已失效</small>}
          </button>
          {editing && <button type="button" aria-label={'从画布移除 ' + name} title="从画布移除" className="ah-canvas-remove"
            onClick={() => canvas.unpin(id)}><X size={13}/></button>}
        </div>
      })}
      <button type="button" className="ah-canvas-add" onClick={() => workspace.apps.show()}><CirclePlus size={23}/>添加应用</button>
    </div>
  </section>
}

export function Library({ workspace }) {
  const [canvas, state] = useCanvas(workspace)
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState('all')
  const [limit, setLimit] = useState(40)
  const [note, setNote] = useState('')
  const pinned = new Set(state.pins.map(item => item.id))
  const needle = query.trim().toLowerCase()
  const matches = state.items.filter(item => (mode === 'all' || mode === 'pins' && pinned.has(item.id) || mode === 'manual' && item.manual) &&
    (!needle || [item.name, item.path, item.source].some(value => value?.toLowerCase().includes(needle))))
  const shown = matches.slice(0,limit)
  useIcons(shown)
  const busy = state.busy || state.picking
  const list = useRef(null)
  function reset() {
    setNote('')
    setLimit(40)
    if (list.current) list.current.scrollTop = 0
  }
  async function pick() {
    reset()
    const item = await canvas.pick()
    if (item) {
      rememberIcons({ [item.id]:item.icon })
      setQuery('')
      setMode('manual')
      setNote(item.name + ' 已加入画布')
    }
  }
  return <div className="ah-library">
    <div className="ah-library-tools">
      <label><Search size={15}/><input autoFocus type="search" placeholder="搜索应用、目录" aria-label="搜索本机应用"
        value={query} onChange={e => { reset(); setQuery(e.target.value) }}/></label>
      <button type="button" aria-label="重新扫描应用" title="重新扫描应用" disabled={busy} onClick={() => { reset(); void canvas.load(true) }}>
        <RefreshCw size={15} className={state.busy ? 'ah-rotating' : ''}/></button>
      <button type="button" className="ah-library-import" title="从本机选择 .exe 文件" disabled={busy} onClick={pick}><FolderOpen size={15}/>{state.picking ? '处理中…' : '手动导入'}</button>
    </div>
    <div role="group" aria-label="应用来源" className="ah-library-filters">
      {[['all','全部'],['pins','在画布上'],['manual','已导入']].map(([id,label]) =>
        <button type="button" key={id} aria-pressed={mode===id} onClick={() => { reset(); setMode(id) }}>{label}</button>)}
      <span>{matches.length} 个应用</span>
    </div>
    {state.error && <div className="ah-app-feedback" role="alert">{state.error}</div>}
    {note && <div className="ah-app-feedback" role="status">{note}</div>}
    <div className="ah-library-list" ref={list} onScroll={e => {
      const el = e.currentTarget
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80 && limit < matches.length) setLimit(limit + 40)
    }}>
      {shown.map(item => {
        const added = pinned.has(item.id)
        const action = added ? '从画布移除' : '添加到画布'
        return <div className="ah-library-row" key={item.id}>
          <DesktopMark id={item.id} size={28}/>
          <div className="ah-library-title" title={item.path || item.name}><strong className="ah-cut">{item.name}</strong>
            <span className="ah-cut">{item.available === false ? '文件不存在' : item.source}{item.path ? ' · ' + item.path : ''}</span>
          </div>
          {item.manual && <button type="button" title="移除导入记录" aria-label={'移除导入记录 ' + item.name}
            disabled={busy} onClick={() => { setNote(''); void canvas.forget(item.id) }}><Trash2 size={15}/></button>}
          <button type="button" aria-pressed={added} disabled={busy || (!added && item.available === false)}
            title={action} aria-label={action + ' ' + item.name} onClick={() => {
              setNote('')
              if (added) canvas.unpin(item.id)
              else canvas.pin(item)
            }}>{added ? <Check size={17}/> : <Plus size={17}/>}</button>
        </div>
      })}
      {shown.length < matches.length && <button className="ah-library-next" onClick={() => setLimit(limit+40)}>显示更多</button>}
      {!shown.length && <div className="ah-library-empty" role="status"><Monitor size={24}/>
        {state.busy ? '正在扫描应用…' : state.error ? '暂无可用应用' : needle ? '没有匹配的应用' : '列表为空'}</div>}
    </div>
    <footer><span>画布 · {state.pins.length}</span><button type="button" onClick={workspace.apps.hide}><Check size={15}/>完成</button></footer>
  </div>
}

export function RightCanvas({ workspace }) {
  const { tabs, active } = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  return <div className="ah-right-canvas">
    <Canvas workspace={workspace}/>
    <section><strong>已打开 · {tabs.length}</strong>
      {tabs.map(tab => <button type="button" className="ah-right-tab" key={tab.id} aria-pressed={active === tab.id}
        title={tab.desktop ? tab.title : labels[tab.agent] + ' · ' + tab.cwd} onClick={() => workspace.showTab(tab.id)}>
        {tab.desktop ? <DesktopMark id={tab.desktop}/> : <Brand agent={tab.agent} size={19}/>}
        <span className="ah-cut">{tab.title}</span><i data-state={tab.status}/>
      </button>)}
    </section>
  </div>
}
