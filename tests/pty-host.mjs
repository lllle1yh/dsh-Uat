// Run with `node tests/pty-host.mjs`, or pass an onRequest handler for the UI preview.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, delimiter } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PassThrough, Readable } from 'node:stream'
import { once } from 'node:events'
import { apply } from '../index.js'
import { demoApps } from './demo-apps.mjs'

function findPty() {
  const require = createRequire(import.meta.url)
  // npm installs global CLI packages next to their shims on Windows and under ../lib on Unix.
  const paths = [import.meta.dirname]
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    paths.push(join(dir, 'node_modules/@deepseek-ai/dsh'), join(dir, '../lib/node_modules/@deepseek-ai/dsh'))
  }
  return require(require.resolve('node-pty', { paths }))
}

function echoTerminal(pty, active, { cols, rows }) {
  const child = pty.spawn(process.execPath, [join(import.meta.dirname, 'echo.mjs')], {
    cwd: import.meta.dirname, cols, rows, name: 'xterm-256color',
    env: { TERM: 'xterm-256color', SystemRoot: process.env.SystemRoot, LANG: 'en_US.UTF-8' },
    useConptyDll: process.platform === 'win32',
  })
  const output = new PassThrough()
  const { promise: done, resolve } = Promise.withResolvers()
  let running = true
  const handle = {
    output, done,
    write: async (data) => child.write(data),
    resize: async (columns, lines) => child.resize(columns, lines),
    async terminate() {
      if (running) {
        running = false
        child.kill()
      }
      await done
    },
  }
  active.add(handle)
  child.onData((data) => output.write(data))
  child.onExit(({ exitCode }) => {
    // The bundled Windows ConPTY worker otherwise waits indefinitely after a natural exit.
    if (process.platform === 'win32') {
      child._agent?._conoutSocketWorker?.dispose()
      child._agent?._inSocket?.destroy()
    }
    running = false
    output.end()
    active.delete(handle)
    resolve({ exitCode, signal: null })
  })
  return handle
}

const agents = [
  { id: 'claude', label: 'Claude Code', available: true, sessions: true },
  { id: 'codex', label: 'Codex', available: true, sessions: true },
]

function sessions(agent) {
  return ['整理主题配色', '修复工作区切换', '导出报表样式'].map((title, i) => {
    const project = i === 2 ? 'Reports' : 'Workbench'
    const id = `00000000-0000-4000-8000-0000000000${agent === 'codex' ? 1 : 2}${i}`
    return { id, title, project, cwd: `C:\\Demo\\${project}`, named: true, updatedAt: Date.now() - (i + 1) * 3600000 }
  })
}

const methods = new Set(['termStart', 'termPoll', 'termInput', 'termResize', 'termKill'])

export async function startPtyHost({ onRequest, fixtures = {}, port = 0 } = {}) {
  const pty = findPty()
  const active = new Set()
  let demoProviders = []
  let demoAgents = []
  const software = demoApps()
  const samples = ['Obsidian', 'Calculator', 'Paint', 'Notepad', 'Code', '飞书'].map((name,i) => ({
    id:'app:' + String(i + 1).repeat(64), name, available:true, path:'C:\\Demo\\' + name + '.exe', source:'开始菜单',
  }))
  const sockets = new Set()
  const disposers = []
  let api, ws
  apply({
    effect(setup) { disposers.push(setup()) },
    subprocess: { spawnTerminal: async (spec) => echoTerminal(pty, active, spec) },
    webServer: {
      register(route) { api = route },
      registerUpgrade(route) { ws = route },
    },
  })

  function allowed(req) {
    return req.headers.host === server.address()?.address + ':' + server.address()?.port &&
      (!req.headers.origin || req.headers.origin === 'http://' + req.headers.host)
  }

  const server = createServer(async (req, res) => {
    if (!allowed(req)) return res.writeHead(403).end()
    if (req.url !== api.path) {
      if (onRequest) return onRequest(req, res)
      return res.writeHead(404).end()
    }
    if (req.method !== 'POST') return res.writeHead(405).end()
    const reply = (body) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    try {
      const chunks = []
      let length = 0
      for await (const chunk of req) {
        length += chunk.length
        if (length > 1048576) return res.writeHead(413).end()
        chunks.push(chunk)
      }
      const { method, args = {} } = JSON.parse(Buffer.concat(chunks).toString())
      if (method === 'agents') {
        const rows = software('softwareList', {}).items.filter(a => a.kind === 'cli').map(a => ({
          id:a.id, label:a.name, command:a.id, available:a.installed, installable:true,
          sessions:['codex','claude','opencode'].includes(a.id),
        }))
        return reply({ ok:true, result:{ agents:fixtures.agents ?? [...rows,...demoAgents], agentApi:1, agentEdit:true,
          providerApi:1, softwareApi:1, desktopApi:3, libraryApi:1, sessionFork:true } })
      }
      if (method === 'saveAgent' || method === 'deleteAgent') {
        const { id='custom-'+crypto.randomUUID().slice(0,8), label, command, args:tokens='', resume='' } = args
        const row = { id, label, command, args:tokens.split(' ').filter(Boolean), resume:resume.split(' ').filter(Boolean),
          custom:true, available:command==='node', sessions:false }
        demoAgents = demoAgents.filter(item => item.id !== id)
        if (method === 'saveAgent') demoAgents.push(row)
        return reply({ ok:true, result:row })
      }
      if (method === 'desktopIcons') return reply({ ok: true, result: fixtures.icons || {} })
      if (method === 'appLibrary') return reply({ ok:true, result:{items:fixtures.library || samples} })
      if (method === 'appIcons') return reply({ ok:true, result:{} })
      if (method === 'appImport') return reply({ ok:true, result:null })
      if (method === 'desktopSync') return reply({ ok: false, error: '预览环境没有 DSH 原生窗口' })
      if (method === 'desktopRelease') return reply({ ok: true, result: { status: 'released' } })
      if (method.startsWith('software')) return reply({ ok: true, result: software(method, args) })
      if (method === 'providers') return reply({ ok: true, result: { canSave: true, canOpen: false, hasSwitchProfiles: true,
        profiles: [...demoProviders, ...agents.flatMap(({ id: agent }) =>
        ['默认服务', '项目专用', '代理配置'].map((name, i) => ({
          agent, name, id: agent + i, current: i === 0, available: i !== 2,
        })))] } })
      if (method === 'saveProvider' || method === 'deleteProvider') {
        const { name, endpoint, model, agent, auth, effort, sonnet, haiku, opus, id = 'demo-' + crypto.randomUUID() } = args
        const row = { name, endpoint, model, agent, auth, effort, sonnet, haiku, opus, id, available: true, local: true }
        demoProviders = demoProviders.filter(item => item.id !== id)
        if (method === 'saveProvider') demoProviders.push(row)
        return reply({ ok: true, result: row })
      }
      if (method === 'sessions') {
        const agent = args.agent
        const items = fixtures.sessions?.[agent] ?? sessions(agent)
        return reply({ ok: true, result: { agent, root: 'C:\\Demo', items } })
      }
      if (!methods.has(method)) return reply({ ok: false, error: 'Unavailable in the PTY demo' })
      // The sample projects are synthetic. The real backend should validate only our test directory.
      if (method === 'termStart') {
        args.cwd = import.meta.dirname
        // Never resolve sample profiles against the user's CC Switch database.
        if (args.profileId && ![args.agent + '0', args.agent + '1'].includes(args.profileId) &&
            !demoProviders.some(p => p.agent === args.agent && p.id === args.profileId)) {
          return reply({ ok: false, error: '无效的预览配置' })
        }
        delete args.profileId
      }
      const body = Buffer.from(JSON.stringify({ method, args }))
      const request = Object.assign(Readable.from([body]), { method: req.method, headers: req.headers, url: req.url })
      await api.handler(request, res)
    } catch (error) {
      reply({ ok: false, error: error.message })
    }
  })
  server.on('upgrade', (req, socket, head) => {
    if (!allowed(req) || req.url !== ws?.path) return socket.destroy()
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    ws.handler(req, socket, head)
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}`
  async function close() {
    const closed = new Promise((resolve) => server.close(resolve))
    for (const socket of sockets) socket.destroy()
    server.closeAllConnections()
    for (const dispose of disposers.reverse()) await dispose?.()
    await Promise.all([...active].map((handle) => handle.terminate()))
    await closed
  }
  return { server, url, close }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const host = await startPtyHost()
  console.log(`PTY demo: POST ${host.url}/agent-hangar/api`)
  process.once('SIGINT', host.close)
  process.once('SIGTERM', host.close)
}
