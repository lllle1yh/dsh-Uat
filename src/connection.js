import { localizeMessage, tr } from './i18n.js'
export async function api(method, args = {}, options = {}) {
  const response = await fetch('/dsh-uat/api', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, args }), ...options,
  })
  if (!response.ok) throw new Error(tr('请求失败（HTTP ' + response.status + '）', 'Request failed (HTTP ' + response.status + ')'))
  const data = await response.json()
  if (!data?.ok) throw new Error(localizeMessage(data?.error || tr('终端服务不可用', 'Terminal service unavailable')))
  return data.result
}

// A terminal belongs to a tab. Changing transports must never start a second CLI.
export function connect(spec, output, status) {
  let id, socket, timer, pending = '', offset = 0, writing = false, done = false
  let size = { cols: spec.cols, rows: spec.rows }
  let queuedSize = null
  const abort = new AbortController()
  function kill(termId) {
    api('termKill', { id: termId }, { keepalive: true }).catch(() => {})
  }
  function close() {
    if (done) return
    done = true
    clearTimeout(timer)
    abort.abort()
    socket?.close()
    if (id) kill(id)
  }
  function fail(error) {
    if (done) return
    status('error', error?.message || String(error))
    close()
  }
  function finish(code, error) {
    if (done) return
    if (error) return fail(new Error(error))
    status('exited', code == null ? tr('进程已结束', 'Process ended') : tr('进程已退出，退出码 ' + code, 'Process exited with code ' + code))
    close()
  }
  async function flush() {
    if (done || writing || !id) return
    writing = true
    try {
      while (!done && (pending || queuedSize)) {
        const packet = queuedSize ? { type: 'resize', ...queuedSize } : { type: 'input', data: pending.slice(0, 64000) }
        if (queuedSize) queuedSize = null
        else {
          if (/[\uD800-\uDBFF]$/.test(packet.data) && packet.data.length < pending.length) packet.data = packet.data.slice(0, -1)
          pending = pending.slice(packet.data.length)
        }
        if (socket?.readyState === 1 && attached) socket.send(JSON.stringify(packet))
        else await api(packet.type === 'input' ? 'termInput' : 'termResize', { id, ...packet }, { signal: abort.signal })
      }
    } catch (err) { fail(err) }
    finally { writing = false }
  }
  function receive(data, next, truncated) {
    if (truncated) output('\r\n' + tr('[连接中断期间的部分输出已超出缓冲区]', '[Some output during the disconnect exceeded the buffer]') + '\r\n')
    if (data) output(data)
    offset = next ?? offset + (data?.length || 0)
  }
  let attached = false, polling = false
  async function poll(longPoll) {
    if (done || polling) return
    polling = true
    clearTimeout(timer)
    const ws = socket
    socket = null
    ws?.close()
    let failures = 0
    while (!done) {
      try {
        const packet = await api('termPoll', { id, offset, waitMs: longPoll ? 15000 : 0 }, { signal: abort.signal })
        if (done) return
        receive(packet.chunk, packet.offset, packet.truncated)
        if (packet.exited) return finish(packet.exitCode, packet.error)
        if (failures) status('running')
        failures = 0
      } catch (err) {
        if (done) return
        if (++failures > 3 || /unknown terminal|终端已关闭|Terminal closed/i.test(err.message)) return fail(err)
        status('reconnecting', tr('正在重新连接', 'Reconnecting'))
      }
      const delay = failures ? 400 * failures : longPoll ? 0 : 65
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    }
  }
  function subscribe() {
    try {
      const url = new URL('/dsh-uat/ws', location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = socket = new WebSocket(url)
      ws.onopen = () => {
        if (!done && socket === ws) ws.send(JSON.stringify({ type: 'attach', id, offset }))
      }
      ws.onmessage = event => {
        if (done || socket !== ws) return
        let msg
        try { msg = JSON.parse(event.data) } catch { return poll(true) }
        if (msg.type === 'started') {
          attached = true
          clearTimeout(timer)
        } else if (msg.type === 'output') receive(msg.data, msg.offset, msg.truncated)
        else if (msg.type === 'exit') finish(msg.code, msg.error)
        else if (msg.type === 'error') attached ? fail(new Error(msg.message)) : poll(true)
      }
      ws.onclose = ws.onerror = () => poll(true)
      timer = setTimeout(() => poll(true), 1800)
    } catch { poll(true) }
  }
  api('termStart', spec).then(result => {
    if (done) return kill(result.id)
    id = result.id
    status('running')
    if (result.attach) subscribe()
    else poll(result.attach === false)
    flush()
  }).catch(fail)
  return {
    close,
    input(data) {
      if (done || !data) return
      pending += data
      flush()
    },
    resize(cols, rows) {
      if (done || (size.cols === cols && size.rows === rows)) return
      size = queuedSize = { cols, rows }
      flush()
    },
  }
}
