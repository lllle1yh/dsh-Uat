import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { connect } from './connection.js'

function theme(host) {
  const css = getComputedStyle(host)
  const bg = css.backgroundColor
  const [r, g, b] = bg.match(/[\d.]+/g)?.map(Number) || [255,255,255]
  const light = r * .299 + g * .587 + b * .114 > 145
  return {
    background: bg, foreground: css.color, cursor: css.color, cursorAccent: bg,
    selectionBackground: light ? '#bad8ff' : '#395582',
    ...(light ? {
      black: '#26272b', red: '#b42f39', green: '#117047', yellow: '#946100', blue: '#2053be',
      magenta: '#923998', cyan: '#057384', white: '#616876', brightBlack: '#707885',
      brightBlue: '#325fd0', brightCyan: '#08829a', brightGreen: '#0f875b',
      brightMagenta: '#ae419c', brightRed: '#d33440', brightYellow: '#996300', brightWhite: '#32363f',
    } : {}),
  }
}

// A detached xterm keeps the same buffer, scroll position and PTY while DSH replaces its main slot.
export function createTerminal(tab, fontSize, update) {
  const element = document.createElement('div')
  element.className = 'ah-console'
  const term = new Terminal({
    fontFamily: '"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace',
    fontSize, lineHeight: 1.16, scrollback: 8000, cursorBlink: true, cursorStyle: 'bar',
    minimumContrastRatio: 4.5, scrollOnUserInput: true, allowTransparency: false,
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  let connection, frame, opened = false, disposed = false
  let key229 = false, forwarded = false
  const onKey = event => {
    key229 = event.keyCode === 229
    forwarded = false
    if (event.type !== 'keydown' || !(event.ctrlKey || event.metaKey)) return true
    const key = event.key.toLowerCase()
    // Let the browser dispatch native copy/paste events to xterm (including bracketed paste).
    if (key === 'v' || (key === 'c' && term.hasSelection())) return false
    return true
  }
  term.attachCustomKeyEventHandler(onKey)
  term.onData(data => {
    forwarded = true
    connection?.input(data)
  })
  function ime(event) {
    if (!key229 || event.isComposing || event.inputType !== 'insertText' || !event.data) return
    key229 = false
    const data = event.data
    queueMicrotask(() => {
      if (!forwarded && !disposed) term.input(data, true)
    })
  }
  element.addEventListener('input', ime)
  term.onResize(({ cols, rows }) => connection?.resize(cols, rows))
  function resize() {
    if (disposed || !element.isConnected || element.clientWidth < 40 || element.clientHeight < 35) return
    if (!opened) {
      term.options.theme = theme(element)
      term.open(element)
      opened = true
    }
    const dimensions = fit.proposeDimensions()
    if (!dimensions) return
    const cols = Math.min(600, Math.max(20, dimensions.cols))
    const rows = Math.min(300, Math.max(2, dimensions.rows))
    if (term.cols !== cols || term.rows !== rows) term.resize(cols, rows)
    if (!connection) {
      const { agent, cwd, resumeId, id, profileId, forkSource } = tab
      connection = connect({ agent, cwd, resumeId: forkSource || resumeId, fork: !!forkSource, profileId, clientId: id, cols: term.cols, rows: term.rows },
        data => term.write(data), (status, message) => {
          term.options.disableStdin = status === 'exited' || status === 'error'
          update(status, message)
        })
    }
  }
  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(resize)
  }
  const observer = new ResizeObserver(schedule)
  const colors = new MutationObserver(() => {
    if (opened && element.isConnected) term.options.theme = theme(element)
  })
  function detach() {
    observer.disconnect()
    colors.disconnect()
    cancelAnimationFrame(frame)
    if (opened) term.blur()
    element.remove()
  }
  return {
    attach(host) {
      host.appendChild(element)
      observer.observe(element)
      colors.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
      if (opened) term.options.theme = theme(element)
      resize()
      if (opened) term.focus()
      document.fonts.ready.then(() => { if (!disposed && element.isConnected) schedule() })
      return detach
    },
    focus() { if (opened && element.isConnected) term.focus() },
    setFont(size) { term.options.fontSize = size; schedule() },
    dispose() {
      disposed = true
      detach()
      connection?.close()
      term.dispose()
    },
  }
}
