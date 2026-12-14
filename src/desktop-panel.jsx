import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { LayoutGrid, LoaderCircle, MessageCircle, Monitor, RotateCcw, SlidersHorizontal, PanelsTopLeft } from 'lucide-react'
import { Brand } from './brand.jsx'
import { api } from './connection.js'

export const desktopApps = {
  'codex-desktop': 'Codex 桌面端',
  doubao: '豆包电脑版',
  'cc-switch': 'CC Switch',
}

let icons = {}, loadingIcons
const iconListeners = new Set()
export function rememberIcons(images) {
  for (const [id, value] of Object.entries(images || {})) {
    if (typeof value === 'string' && value.startsWith('data:image/png;base64,')) icons[id] = value
  }
  for (const fn of iconListeners) fn()
}
function subscribeIcons(notify) {
  iconListeners.add(notify)
  if (!loadingIcons) {
    loadingIcons = api('desktopIcons').then(result => {
      rememberIcons(result)
    }).catch(() => { loadingIcons = null })
  }
  return () => iconListeners.delete(notify)
}

export function DesktopMark({ id, size = 19 }) {
  const src = useSyncExternalStore(subscribeIcons, () => icons[id])
  if (src?.startsWith('data:image/png;base64,')) {
    return <img className="ah-native-icon" alt="" width={size} height={size} draggable={false} src={src}/>
  }
  if (id === 'codex-desktop') return <Brand agent="codex" size={size}/>
  const Icon = id === 'doubao' ? MessageCircle : id === 'cc-switch' ? SlidersHorizontal : Monitor
  return <span aria-hidden="true" className="ah-desktop-mark" data-app={id} style={{width:size,height:size}}><Icon size={size * .72}/></span>
}

// Each visit owns a separate lease. An old reply must never move a newly selected window.
export function createDesktopSession(id, token, update) {
  let rect, busy = false, dirty = false, started = false, disposed = false, supported = false
  let timer, failed = false, move = false, status = 'starting', ending = Promise.resolve()
  let pick = 0, closing = false, previousChoices
  function notify(next, message, choices) {
    const signature = choices && JSON.stringify(choices)
    if (status === next && !message && signature === previousChoices) return
    previousChoices = signature
    status = next
    update(next, message, choices)
  }
  function release() {
    clearTimeout(timer)
    const old = token
    token = crypto.randomUUID()
    if (started) ending = api('desktopRelease', { id, token: old }, { keepalive: true }).catch(() => {})
    busy = dirty = started = failed = move = false
  }
  async function sync() {
    if (disposed || failed || closing || (!rect && !started)) return
    if (busy) { dirty = true; return }
    clearTimeout(timer)
    const current = token
    busy = true
    try {
      await ending
      if (!supported) {
        const caps = await api('agents')
        if (caps.desktopApi !== 3) throw Error('桌面嵌入模块尚未更新，请重新加载 DSH 后重试。')
        supported = true
      }
      if (disposed || current !== token || dirty || (!rect && !started)) return
      if (closing) return
      const request = rect ? { id, token, visible: true, rect, move, pick } : { id, token, visible: false }
      if (rect) pick = 0
      move = false
      started = true
      const result = await api('desktopSync', request)
      if (disposed || closing || current !== token) return
      if (!['attached','existing','independent','starting','hidden','choices','closed'].includes(result?.status)) throw Error('桌面窗口没有返回有效状态')
      if (result.status === 'closed') return notify('closed')
      if (result.status === 'independent') {
        release()
        failed = true
        notify('independent')
        return
      }
      if (!dirty) notify(result.status, undefined, result.choices)
    } catch (error) {
      if (!disposed && current === token) {
        release()
        failed = true
        notify('error', /unknown method/i.test(error.message) ? '桌面停靠模块尚未加载，请重新加载 DSH 后重试。' : error.message)
      }
    } finally {
      if (current === token) {
        busy = false
        if (!disposed && !failed && !closing) {
          if (dirty) { dirty = false; void sync() }
          else if (started) timer = setTimeout(sync, status === 'starting' && rect ? 220 : 2000)
        }
      }
    }
  }
  return {
    position(value) {
      if (disposed || value === rect || value && rect && Object.keys(value).every(k => rect[k] === value[k])) return
      rect = value
      void sync()
    },
    retry(accept = false, choice = 0) {
      if (disposed) return
      failed = false
      move = accept && status === 'existing'
      pick = status === 'choices' ? choice : 0
      notify('starting')
      void sync()
    },
    async closeWindow() {
      if (closing || disposed) return
      if (!started) return notify('closed')
      closing = true
      clearTimeout(timer)
      const before = status
      notify('closing')
      try {
        const result = await api('desktopClose', { id, token })
        if (disposed) return
        if (result.status === 'closed') {
          started = false
          return notify('closed')
        }
        notify(before, '应用尚未关闭，请检查是否有待确认的操作')
      } catch (error) {
        if (!disposed) notify(before, error.message)
      } finally {
        closing = false
        if (!disposed) void sync()
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      release()
    },
  }
}

const overlaySelector = 'dialog[open], [aria-modal="true"], [role="dialog"], [role="menu"], [role="listbox"], [data-context-menu], [popover]:popover-open'

function panelRect(host) {
  if (document.hidden || !host?.isConnected || !host.getClientRects().length) return null
  const box = host.getBoundingClientRect()
  const viewWidth = window.innerWidth, viewHeight = window.innerHeight
  const x = Math.max(0, Math.ceil(box.left)), y = Math.max(0, Math.ceil(box.top))
  const width = Math.min(viewWidth, Math.floor(box.right)) - x
  const height = Math.min(viewHeight, Math.floor(box.bottom)) - y
  if (width < 40 || height < 40) return null
  for (const layer of document.querySelectorAll(overlaySelector)) {
    if (layer.contains(host) || layer.closest('[aria-hidden="true"]')) continue
    const r = layer.getBoundingClientRect()
    if (r.width && r.height && r.left < x + width && r.top < y + height && r.right > x && r.bottom > y &&
      getComputedStyle(layer).visibility !== 'hidden') return null
  }
  return { x, y, width, height, viewWidth, viewHeight }
}

export function DesktopPanel({ workspace, tab, obscured }) {
  const host = useRef(null)
  const session = workspace.desktop(tab.id)
  useLayoutEffect(() => {
    if (!session || obscured) return
    let frame
    function measure() {
      frame = null
      session.position(panelRect(host.current))
    }
    function schedule() {
      if (frame == null) frame = requestAnimationFrame(measure)
    }
    function visibility() { document.hidden ? session.position(null) : schedule() }
    const size = new ResizeObserver(schedule)
    size.observe(host.current)
    const layers = new MutationObserver(schedule)
    layers.observe(document.body, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['open', 'aria-hidden', 'aria-modal', 'data-state', 'role'] })
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    document.addEventListener('visibilitychange', visibility)
    // Position-only layout changes (e.g. sidebar animation) do not fire ResizeObserver.
    const positionTimer = setInterval(schedule, 300)
    schedule()
    return () => {
      clearInterval(positionTimer)
      cancelAnimationFrame(frame)
      layers.disconnect()
      size.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      document.removeEventListener('visibilitychange', visibility)
      session.position(null)
    }
  }, [session, obscured])

  const error = tab.status === 'error'
  return <section className="ah-desktop-panel" ref={host} aria-label={tab.title}>
    {tab.status === 'choices' ? <div className="ah-desktop-state ah-window-picker">
      <DesktopMark id={tab.desktop} size={32}/>
      <strong>选择要移入 DSH 的{tab.title}窗口</strong>
      {tab.choices?.map(({ key, title, width, height }, i) => <button key={key}
        type="button" title={title || tab.title} onClick={() => session.retry(false, key)}>
        <PanelsTopLeft size={16}/><span className="ah-cut">{title || tab.title} · {i + 1}</span>
        <small>{width} × {height}</small>
      </button>)}
    </div> : tab.status === 'existing' || tab.status === 'independent' ? <div className="ah-desktop-state" role="status">
      <DesktopMark id={tab.desktop} size={36}/>
      <strong>{tab.title} 正在独立使用</strong>
      <div>
        <button className="ah-command" onClick={() => workspace.close(tab.id)}>保持独立</button>
        <button className="ah-command" onClick={() => session.retry(true)}><PanelsTopLeft size={14}/>
          {tab.status === 'existing' ? '移入 DSH' : '重新连接'}</button>
      </div>
    </div> : error ? <div className="ah-desktop-state" role="alert">
      <DesktopMark id={tab.desktop}/>
      <strong>无法停靠 {tab.title}</strong>
      <span>{tab.message}</span>
      <div>
        <button className="ah-command" onClick={() => session.retry(false)}><RotateCcw size={14}/>重试</button>
        <button className="ah-command" onClick={() => workspace.apps.show(tab.desktop.startsWith('app:') ? '' : tab.desktop)}><LayoutGrid size={14}/>应用中心</button>
      </div>
    </div> : tab.status !== 'attached' && !obscured && <div className="ah-desktop-state" role="status">
      <LoaderCircle size={20} className="ah-rotating"/>{tab.status === 'closing' ? '正在关闭' : '正在连接'} {tab.title}…
    </div>}
  </section>
}
