import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { connect } from './connection.js'
import { normalizeTheme, resolveTheme, isLightColor, oscColor } from './terminal-theme.js'
import { tr, localizeMessage } from './i18n.js'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024

function imageFiles(transfer) {
  const files = []
  if (transfer?.files?.length) {
    for (const file of transfer.files) if (file && /^image\//i.test(file.type)) files.push(file)
  }
  if (!files.length && transfer?.items) {
    for (const item of transfer.items) {
      if (item?.kind === 'file' && /^image\//i.test(item.type)) {
        const file = item.getAsFile()
        if (file) files.push(file)
      }
    }
  }
  return files
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(tr('无法读取剪贴板中的图片', 'Unable to read the image from the clipboard')))
    reader.onload = () => resolve(String(reader.result || ''))
    reader.readAsDataURL(file)
  })
}

function quotePath(path) {
  const text = String(path)
  return /\s/.test(text) ? '"' + text.replace(/"/g, '') + '"' : text
}

// A detached xterm keeps the same buffer, scroll position and PTY while DSH replaces its main slot.
export function createTerminal(tab, options = {}, update = () => {}) {
  const { font = 14, saveImage, notice, setShortcuts } = options
  let themePreference = normalizeTheme(options.theme)
  const element = document.createElement('div')
  element.className = 'ah-console'
  const term = new Terminal({
    fontFamily: '"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace',
    fontSize: font, lineHeight: 1.16, scrollback: 8000, cursorBlink: true, cursorStyle: 'bar',
    minimumContrastRatio: 4.5, scrollOnUserInput: true, allowTransparency: false,
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  let webgl = null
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
  term.onBell(() => { try { options.onBell?.() } catch { /* ignore */ } })
  let inputHookAt = 0
  term.onData(data => {
    forwarded = true
    connection?.input(data)
    if (typeof options.onInput === 'function') {
      const now = Date.now()
      if (now - inputHookAt > 150) { inputHookAt = now; try { options.onInput() } catch { /* ignore */ } }
    }
  })
  function ime(event) {
    if (!key229 || event.isComposing || event.inputType !== 'insertText' || !event.data) return
    key229 = false
    const data = event.data
    queueMicrotask(() => {
      if (!forwarded && !disposed) term.input(data, true)
    })
  }
  function currentTheme() {
    if (!element.isConnected) return resolveTheme(themePreference, null)
    const css = getComputedStyle(element)
    return resolveTheme(themePreference, { background: css.backgroundColor, color: css.color })
  }
  function applyTheme() {
    const colors = currentTheme()
    if (!opened) return colors
    term.options.theme = colors
    if (term.element) {
      term.element.style.setProperty('--ah-term-bg', colors.background || '')
      term.element.style.setProperty('--ah-term-fg', colors.foreground || '')
    }
    return colors
  }
  async function pasteImages(files) {
    if (!files.length) return
    if (typeof saveImage !== 'function') {
      notice?.(tr('当前宿主尚不支持粘贴图片，请刷新或重启 DSH 后重试', 'This host does not support image pasting yet; refresh or restart DSH'), true)
      return
    }
    for (const file of files) {
      if (file.size > MAX_IMAGE_BYTES) {
        notice?.(tr('图片超过 20 MB，无法粘贴', 'Image exceeds 20 MB and cannot be pasted'), true)
        continue
      }
      notice?.(tr('正在粘贴图片…', 'Pasting image…'))
      try {
        const data = await fileToDataUrl(file)
        const saved = await saveImage({ data, name: file.name || '' })
        if (disposed) return
        if (!saved?.path) throw new Error(tr('宿主未返回图片路径', 'Host did not return an image path'))
        if (!connection) resize()
        if (!connection) throw new Error(tr('终端尚未就绪，请稍后再试', 'Terminal is not ready yet, please try again'))
        term.focus()
        connection.input(quotePath(saved.path) + ' ')
        notice?.(tr('已粘贴图片：', 'Image pasted: ') + saved.path)
      } catch (error) {
        if (disposed) return
        const message = /unknown method/i.test(error?.message || '')
          ? tr('宿主尚未更新，请刷新或重启 DSH 后重试', 'Host is outdated; refresh or restart DSH and retry') : localizeMessage(String(error?.message || error))
        notice?.(tr('图片粘贴失败：', 'Image paste failed: ') + message, true)
      }
    }
  }
  const onPaste = event => {
    const files = imageFiles(event.clipboardData)
    if (!files.length) return
    event.preventDefault()
    event.stopPropagation()
    void pasteImages(files)
  }
  const onDragOver = event => {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = event => {
    const files = imageFiles(event.dataTransfer)
    if (!files.length) return
    event.preventDefault()
    event.stopPropagation()
    void pasteImages(files)
  }
  const onFocusIn = () => { try { setShortcuts?.(true) } catch { /* ignore */ } }
  const onFocusOut = event => { if (!element.contains(event.relatedTarget)) { try { setShortcuts?.(false) } catch { /* ignore */ } } }
  element.addEventListener('focusin', onFocusIn)
  element.addEventListener('focusout', onFocusOut)
  element.addEventListener('input', ime)
  element.addEventListener('paste', onPaste, true)
  element.addEventListener('dragover', onDragOver)
  element.addEventListener('drop', onDrop)
  term.onResize(({ cols, rows }) => connection?.resize(cols, rows))
  function resize() {
    if (disposed || !element.isConnected || element.clientWidth < 40 || element.clientHeight < 35) return
    if (!opened) {
      term.options.theme = currentTheme()
      term.open(element)
      opened = true
      applyTheme()
      try {
        const addon = new WebglAddon()
        addon.onContextLoss(() => {
          try { addon.dispose() } catch { /* ignore */ }
          if (webgl === addon) webgl = null
        })
        term.loadAddon(addon)
        webgl = addon
      } catch {
        webgl = null
      }
    }
    const dimensions = fit.proposeDimensions()
    if (!dimensions) return
    const cols = Math.min(600, Math.max(20, dimensions.cols))
    const rows = Math.min(300, Math.max(2, dimensions.rows))
    if (term.cols !== cols || term.rows !== rows) term.resize(cols, rows)
    if (!connection) {
      const { agent, cwd, resumeId, id, profileId, forkSource, extraArgs, extraEnv } = tab
      const light = isLightColor(currentTheme().background)
      connection = connect({ agent, cwd, resumeId: forkSource || resumeId, fork: !!forkSource, profileId, clientId: id, cols: term.cols, rows: term.rows, light, extraArgs, extraEnv },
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
  // Answer OSC 10/11/12 color queries so TUIs (Claude Code / Codex) can follow
  // the terminal's real light/dark surface instead of assuming dark.
  if (term.parser?.registerOscHandler) {
    for (const code of [10, 11, 12]) {
      term.parser.registerOscHandler(code, data => {
        if (String(data).trim() !== '?') return false
        const colors = currentTheme()
        const color = code === 10 ? colors.foreground : code === 11 ? colors.background : colors.cursor || colors.foreground
        connection?.input(`\x1b]${code};${oscColor(color, code === 11 ? [255, 255, 255] : [0, 0, 0])}\x07`)
        return true
      })
    }
  }
  const observer = new ResizeObserver(schedule)
  const colors = new MutationObserver(() => {
    if (opened && element.isConnected) applyTheme()
  })
  function detach() {
    observer.disconnect()
    colors.disconnect()
    cancelAnimationFrame(frame)
    if (opened) term.blur()
    try { setShortcuts?.(false) } catch { /* ignore */ }
    element.remove()
  }
  return {
    attach(host) {
      host.appendChild(element)
      observer.observe(element)
      colors.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
      if (opened) applyTheme()
      resize()
      if (opened) term.focus()
      document.fonts.ready.then(() => { if (!disposed && element.isConnected) schedule() })
      return detach
    },
    focus() { if (opened && element.isConnected) term.focus() },
    send(text) {
      if (disposed || !connection || !text) return false
      connection.input(text)
      return true
    },
    setFont(size) { term.options.fontSize = size; schedule() },
    setTheme(preference) {
      themePreference = normalizeTheme(preference)
      if (opened) applyTheme()
    },
    dispose() {
      disposed = true
      element.removeEventListener('input', ime)
      element.removeEventListener('focusin', onFocusIn)
      element.removeEventListener('focusout', onFocusOut)
      element.removeEventListener('paste', onPaste, true)
      element.removeEventListener('dragover', onDragOver)
      element.removeEventListener('drop', onDrop)
      detach()
      connection?.close()
      term.dispose()
    },
  }
}
