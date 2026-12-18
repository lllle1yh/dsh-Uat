/**
 * DSH-UAT host.
 *
 * One same-origin JSON endpoint used by the browser half:
 *
 *   POST /dsh-uat/api   body: { method, args }
 *   200 { ok: true,  result }
 *   200 { ok: false, error }
 *
 * Methods:
 *   agents        -> available local agent CLIs
 *   ccProfiles    -> CC Switch names, selection IDs and availability
 *   sessions      -> local sessions of one agent (newest first)
 *   session       -> one local session's messages
 *   start         -> start a headless run (claude -p / codex exec)
 *   poll          -> incremental output of a run
 *   stop          -> terminate a run
 *   openTerminal  -> open the native CLI in an OS terminal window
 *   termStart/termPoll/termInput/termResize/termKill -> process owned by a tab
 *   /dsh-uat/ws -> attach to an existing terminal and stream from offset
 *
 * Every failure is reported as { ok: false }; a broken store or a missing CLI
 * never takes the host down.
 */

import { cp, mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { listProfiles, profileOptions } from './src/cc-switch.js'
import { providers, changeProvider, localOptions, listModels, probeProviders, providerBalance, nativeAuthStatus, exportProviderMetadata, importProviderMetadata } from './src/providers.js'
import { usageStats } from './src/usage-stats.js'
import { createSoftwareManager, softwareCliDir } from './src/software.js'
import { checkPluginUpdate } from './src/plugin-update.js'
import { searchDirs, refreshSearchDirs } from './src/software-windows.js'
import { allAgents, resolveAgent, saveCustomAgent, deleteCustomAgent, agentTokens } from './src/agents.js'
import { opencodeSessions, opencodeMessages, opencodeDatabasePath, deleteSqliteSession, searchSqlite } from './src/opencode.js'
import { piSessions, piMessages, piRoot } from './src/pi.js'
import { kimiSessions, kimiMessages, kimiRoot } from './src/kimi.js'
import { zcodeSessions, zcodeMessages, zcodeDatabasePath } from './src/zcode.js'
import { qwenSessions, qwenMessages, qwenRoot } from './src/qwen.js'
import { copilotSessions, copilotMessages, copilotRoot, copilotSessionStateRoot } from './src/copilot.js'
import { ampSessions, ampMessages, ampThreadsRoot } from './src/amp.js'

/** Cordis service injection. */
export const inject = ['webServer', 'subprocess']

const API_PATH = '/dsh-uat/api'
const CLAUDE_ROOT = join(homedir(), '.claude', 'projects')
const CODEX_ROOT = join(homedir(), '.codex', 'sessions')

const MAX_OUTPUT = 4_000_000
const MAX_BODY = 32 * 1024 * 1024
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const HEAD_BYTES = 96 * 1024
const TAIL_BYTES = 96 * 1024
const MAX_TRANSCRIPT_BYTES = 12 * 1024 * 1024
const CODEX_INDEX = join(homedir(), '.codex', 'session_index.jsonl')

const JSON_HEADERS = Object.freeze({
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
})

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function sendJson(res, status, payload) {
  try {
    if (!res.headersSent) res.writeHead(status, JSON_HEADERS)
    if (!res.writableEnded) res.end(JSON.stringify(payload))
  } catch {
    /* the peer is gone */
  }
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

function isInside(root, candidate) {
  const normalizedRoot = root.toLowerCase().replace(/[\\/]+$/, '')
  const normalized = candidate.toLowerCase()
  return normalized === normalizedRoot || normalized.startsWith(normalizedRoot + '\\') || normalized.startsWith(normalizedRoot + '/')
}

function clip(text, limit) {
  const value = String(text ?? '')
  return value.length > limit ? `${value.slice(0, limit)}...` : value
}

/* ------------------------------------------------------------------ */
/* CLI discovery                                                       */
/* ------------------------------------------------------------------ */

function executableNames(cmd) {
  if (process.platform !== 'win32') return [cmd]
  if (/\.(exe|cmd|bat)$/i.test(cmd)) return [cmd]
  return [`${cmd}.exe`, `${cmd}.cmd`, `${cmd}.bat`]
}

function findExecutable(cmd) {
  const isFile = path => {
    try { return statSync(path).isFile() } catch { return false }
  }
  if (/^(?:[A-Za-z]:[\\/]|[\\/])/.test(cmd)) return isFile(cmd) ? cmd : undefined
  const dirs = searchDirs()
  const managed = softwareCliDir(cmd)
  if (managed) dirs.unshift(managed)
  for (const dir of dirs) {
    for (const name of executableNames(cmd)) {
      const candidate = join(dir, name)
      if (isFile(candidate)) return candidate
    }
  }
  return undefined
}

async function agentList() {
  refreshSearchDirs()
  return (await allAgents()).map((agent) => {
    const location = findExecutable(agent.command)
    return {
      id: agent.id,
      label: agent.label,
      available: Boolean(location),
      location: location ?? null,
      custom: Boolean(agent.custom),
      command: agent.command,
      ...(agent.custom && { args: agent.args, resume: agent.resume }),
      sessions: Boolean(agent.sessions),
      installable: Boolean(agent.npm),
      npm: agent.npm ?? null,
      homepage: agent.homepage ?? null,
    }
  })
}

/* ------------------------------------------------------------------ */
/* Local session stores                                                */
/* ------------------------------------------------------------------ */

async function walkFiles(root, depth, out) {
  if (depth < 0) return
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = join(root, entry.name)
    if (entry.isDirectory() && entry.name !== 'subagents') await walkFiles(full, depth - 1, out)
    else if (entry.isFile() && entry.name.endsWith('.jsonl') && !entry.name.startsWith('agent-')) out.push(full)
  }
}

async function readHead(file, bytes = HEAD_BYTES) {
  const handle = await open(file, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

function firstLineRecords(head) {
  return head.split(/\r?\n/).filter(Boolean).slice(0, 80)
}

async function readTail(file, bytes) {
  const handle = await open(file, 'r')
  try {
    const info = await handle.stat()
    const length = Math.min(bytes, info.size)
    const buffer = Buffer.alloc(length)
    await handle.read(buffer, 0, length, info.size - length)
    return buffer.toString('utf8')
  } finally {
    await handle.close()
  }
}

function claudeCustomTitle(tail) {
  let title = ''
  for (const line of tail.split(/\r?\n/)) {
    if (!line.includes('custom-title')) continue
    try {
      const record = JSON.parse(line)
      if (record && typeof record.customTitle === 'string' && record.customTitle.trim()) title = record.customTitle.trim()
    } catch {
      /* partial line at the boundary */
    }
  }
  return title
}

async function codexThreadNames(state) {
  try {
    const info = await stat(CODEX_INDEX)
    if (state.codexIndex && state.codexIndex.mtimeMs === info.mtimeMs) return state.codexIndex.names
    const handle = await open(CODEX_INDEX, 'r')
    let text = ''
    try {
      text = await handle.readFile({ encoding: 'utf8' })
    } finally {
      await handle.close()
    }
    const names = new Map()
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        const record = JSON.parse(line)
        if (record && record.id && typeof record.thread_name === 'string') names.set(record.id, record.thread_name)
      } catch {
        /* skip malformed row */
      }
    }
    state.codexIndex = { mtimeMs: info.mtimeMs, names }
    return names
  } catch {
    return new Map()
  }
}

function claudeHeadInfo(head) {
  let cwd = ''
  let title = ''
  for (const line of firstLineRecords(head)) {
    let record
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (!record || record.isSidechain) continue
    if (!cwd && typeof record.cwd === 'string') cwd = record.cwd
    if (record.type === 'user' && record.message && !title) {
      const content = record.message.content
      const text = typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.filter((part) => part && part.type === 'text').map((part) => part.text).join('\n')
          : ''
      if (text && !text.trim().startsWith('<') && !text.includes('Caveat:')) title = clip(text.replace(/\s+/g, ' ').trim(), 140)
    }
    if (cwd && title) break
  }
  return { cwd, title }
}

function codexTitle(text) {
  const cleaned = String(text ?? '')
    .replace(/<environment_context>[\s\S]*?<\/environment_context>/g, '')
    .replace(/<INSTRUCTIONS>[\s\S]*?<\/INSTRUCTIONS>/g, '')
    .replace(/^# AGENTS\.md instructions for [^\n]*/i, '')
    .trim()
  if (/^<(?:permissions|skills_instructions|turn_aborted|system-reminder|app-context)\b/.test(cleaned)) return ''
  return clip(cleaned.replace(/\s+/g, ' '), 140)
}

function codexHeadInfo(head) {
  let cwd = ''
  let title = ''
  let sessionId = ''
  for (const line of head.split(/\r?\n/)) {
    let record
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (!record) continue
    if (record.type === 'session_meta' && record.payload) {
      if (record.payload.source?.subagent || record.payload.source === 'subagent') return { hidden: true }
      if (typeof record.payload.cwd === 'string') cwd = record.payload.cwd
      const payloadId = record.payload.session_id ?? record.payload.id
      if (!sessionId && typeof payloadId === 'string') sessionId = payloadId
    }
    if (!title && record.type === 'event_msg' && record.payload?.type === 'user_message') {
      title = codexTitle(record.payload.message)
    }
    if (!title && record.type === 'response_item' && record.payload && record.payload.type === 'message') {
      const payload = record.payload
      if (payload.role === 'user' && Array.isArray(payload.content)) {
        const text = payload.content.filter((part) => part && typeof part.text === 'string').map((part) => part.text).join('\n')
        title = codexTitle(text)
      }
    }
    if (cwd && title && sessionId) break
  }
  return { cwd, title, sessionId }
}

function projectLabel(cwd, fallback) {
  if (!cwd) return fallback
  const trimmed = cwd.replace(/[\\/]+$/, '')
  const parts = trimmed.split(/[\\/]/)
  return parts[parts.length - 1] || fallback
}

async function listSessions(state, args) {
  const requested = typeof args?.agent === 'string' && args.agent ? args.agent : 'claude'
  if (requested === 'opencode') {
    const limit = Math.min(Math.max(Number(args?.limit) || 60, 1), 200)
    return { agent: 'opencode', root: 'opencode.db', items: opencodeSessions(limit) }
  }
  if (requested === 'pi') {
    const limit = Math.min(Math.max(Number(args?.limit) || 60, 1), 200)
    return { agent: 'pi', root: piRoot(), items: await piSessions(piRoot(), limit) }
  }
  if (requested === 'kimi') {
    const limit = Math.min(Math.max(Number(args?.limit) || 60, 1), 200)
    return { agent: 'kimi', root: kimiRoot(), items: await kimiSessions(kimiRoot(), limit) }
  }
  if (requested === 'zcode') {
    const limit = Math.min(Math.max(Number(args?.limit) || 60, 1), 200)
    return { agent: 'zcode', root: zcodeDatabasePath(), items: zcodeSessions(limit) }
  }
  if (requested === 'qwen') {
    const limit = Math.min(Math.max(Number(args?.limit) || 60, 1), 200)
    return { agent: 'qwen', root: qwenRoot(), items: await qwenSessions(qwenRoot(), limit) }
  }
  if (requested === 'copilot') {
    const limit = Math.min(Math.max(Number(args?.limit) || 60, 1), 200)
    return { agent: 'copilot', root: copilotSessionStateRoot(), items: await copilotSessions(copilotRoot(), limit) }
  }
  if (requested === 'amp') {
    const limit = Math.min(Math.max(Number(args?.limit) || 60, 1), 200)
    return { agent: 'amp', root: ampThreadsRoot(), items: await ampSessions(ampThreadsRoot(), limit) }
  }
  if (requested !== 'claude' && requested !== 'codex') return { agent: requested, root: '', items: [] }
  const agentId = requested
  const limit = Math.min(Math.max(Number(args?.limit) || 60, 1), 200)
  const root = agentId === 'claude' ? CLAUDE_ROOT : CODEX_ROOT
  const files = []
  await walkFiles(root, 3, files)
  // Avoid serial round trips for every file without exhausting the host's file handles.
  const stats = []
  for (let i = 0; i < files.length; i += 24) {
    await Promise.all(files.slice(i, i + 24).map(async file => {
      const info = await stat(file).catch(() => null)
      if (info?.size) stats.push({ file, mtimeMs: info.mtimeMs, size: info.size })
    }))
  }
  stats.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const threadNames = agentId === 'codex' ? await codexThreadNames(state) : null
  const items = []
  async function describe(entry) {
    const cacheKey = entry.file + ':' + entry.mtimeMs + ':' + entry.size
    let info = state.cache.get(cacheKey)
    if (!info) {
      const head = await readHead(entry.file)
      info = agentId === 'claude' ? claudeHeadInfo(head) : codexHeadInfo(head)
      // Codex can write tool and environment metadata before the first user turn.
      if (agentId === 'codex' && !info.hidden && (!info.title || !info.cwd) && entry.size > HEAD_BYTES) {
        info = codexHeadInfo(await readHead(entry.file, Math.min(entry.size, 1024 * 1024)))
      }
      if (agentId === 'claude') {
        const tail = entry.size > HEAD_BYTES ? await readTail(entry.file, TAIL_BYTES) : head
        info.customTitle = claudeCustomTitle(tail) || (tail !== head ? claudeCustomTitle(head) : '')
      }
      if (state.cache.size >= 2000) state.cache.delete(state.cache.keys().next().value)
      state.cache.set(cacheKey, info)
    }
    if (info.hidden) return null
    const stem = basename(entry.file, '.jsonl')
    // A rollout's metadata may exceed the head limit. Never resume by its timestamped filename.
    const id = agentId === 'claude' ? stem : info.sessionId ||
      stem.match(/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i)?.[1]
    if (!id) return null
    const named = threadNames?.get(id)?.trim() || info.customTitle
    const title = named || info.title
    if (!title) return null
    return {
      id, path: entry.file, title,
      cwd: info.cwd || '',
      project: projectLabel(info.cwd, basename(join(root, '..'))),
      updatedAt: entry.mtimeMs,
      size: entry.size,
      named: Boolean(named),
    }
  }
  for (let i = 0; i < stats.length && items.length < limit; i += 8) {
    const batch = await Promise.all(stats.slice(i, i + 8).map(entry => describe(entry).catch(() => null)))
    for (const item of batch) {
      if (item && items.length < limit) items.push(item)
    }
  }
  return { agent: agentId, root, items }
}

function claudeMessages(text) {
  const messages = []
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] !== '{') continue
    let record
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (record.isSidechain) continue
    if (record.type !== 'user' && record.type !== 'assistant') continue
    const message = record.message
    if (!message) continue
    const content = message.content
    let body = ''
    if (typeof content === 'string') body = content
    else if (Array.isArray(content)) {
      body = content
        .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('\n')
    }
    body = body.trim()
    if (!body) continue
    if (body.startsWith('<') || body.includes('<environment_context>')) continue
    messages.push({ role: record.type, text: clip(body, 6000), ts: record.timestamp ?? null })
  }
  return messages
}

function codexMessages(text) {
  const messages = []
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] !== '{') continue
    let record
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (record.type !== 'response_item') continue
    const payload = record.payload
    if (!payload || payload.type !== 'message') continue
    if (payload.role !== 'user' && payload.role !== 'assistant') continue
    if (!Array.isArray(payload.content)) continue
    let body = payload.content
      .filter((part) => part && typeof part.text === 'string')
      .map((part) => part.text)
      .join('\n')
      .replace(/<environment_context>[\s\S]*?<\/environment_context>/g, '')
      .trim()
    if (!body) continue
    messages.push({ role: payload.role, text: clip(body, 6000), ts: record.timestamp ?? null })
  }
  return messages
}

async function readSession(args) {
  const requested = typeof args?.agent === 'string' && args.agent ? args.agent : 'claude'
  if (requested === 'opencode') {
    const id = String(args?.path ?? '')
    const messages = opencodeMessages(id)
    return {
      agent: 'opencode',
      path: id,
      title: messages.find((message) => message.role === 'user')?.text ?? '',
      messages,
    }
  }
  if (requested === 'pi') {
    const result = await piMessages(args?.path, piRoot())
    return { agent: 'pi', ...result }
  }
  if (requested === 'kimi') {
    const result = await kimiMessages(args?.path, kimiRoot())
    return { agent: 'kimi', ...result }
  }
  if (requested === 'zcode') {
    const id = String(args?.path ?? '')
    const messages = zcodeMessages(id)
    return { agent: 'zcode', path: id, title: messages.find(message => message.role === 'user')?.text ?? '', messages }
  }
  if (requested === 'qwen') {
    const result = await qwenMessages(args?.path, qwenRoot())
    return { agent: 'qwen', ...result }
  }
  if (requested === 'copilot') {
    const result = await copilotMessages(args?.path, copilotRoot())
    return { agent: 'copilot', ...result }
  }
  if (requested === 'amp') {
    const result = await ampMessages(args?.path, ampThreadsRoot())
    return { agent: 'amp', ...result }
  }
  if (requested !== 'claude' && requested !== 'codex') return { agent: requested, path: '', title: '', messages: [] }
  const agentId = requested
  const file = String(args?.path ?? '')
  const root = agentId === 'claude' ? CLAUDE_ROOT : CODEX_ROOT
  if (!file || !isInside(root, file)) throw new Error('session path is outside the known store')
  const info = await stat(file)
  if (info.size > MAX_TRANSCRIPT_BYTES) throw new Error('session file is too large to open')
  const handle = await open(file, 'r')
  let raw = ''
  try {
    raw = await handle.readFile({ encoding: 'utf8' })
  } finally {
    await handle.close()
  }
  const messages = agentId === 'claude' ? claudeMessages(raw) : codexMessages(raw)
  return {
    agent: agentId,
    path: file,
    title: messages.find((message) => message.role === 'user')?.text ?? '',
    messages: messages.slice(-400),
  }
}

/* ------------------------------------------------------------------ */
/* Session full-text search                                            */
/* ------------------------------------------------------------------ */

function searchTerms(query) {
  const cleaned = String(query ?? '').trim().slice(0, 100)
  if (!cleaned) return []
  return [...new Set(cleaned.toLowerCase().split(/\s+/).filter(Boolean))]
}

function countMatches(text, term) {
  if (!term) return 0
  let count = 0
  let index = 0
  while ((index = text.indexOf(term, index)) >= 0) {
    count++
    index += Math.max(1, term.length)
  }
  return count
}

function buildSearchResult(agent, item, messages, terms) {
  const title = String(item.title || '')
  const cleanMessages = (messages || []).filter(message => message && typeof message.text === 'string' && message.text.trim())
  const haystack = [title, ...cleanMessages.map(message => message.text)].join('\n').toLowerCase()
  if (!terms.every(term => haystack.includes(term))) return null
  let bestMessage = null
  let bestScore = -1
  for (const message of cleanMessages) {
    const low = message.text.toLowerCase()
    if (!terms.some(term => low.includes(term))) continue
    const score = (terms.every(term => low.includes(term)) ? 100000 : 0) +
      terms.reduce((sum, term) => sum + countMatches(low, term), 0)
    if (score > bestScore) { bestScore = score; bestMessage = message }
  }
  const source = bestMessage ? bestMessage.text : title
  const lowSource = source.toLowerCase()
  let index = -1
  let matchedTerm = ''
  for (const term of terms) {
    const at = lowSource.indexOf(term)
    if (at >= 0 && (index < 0 || at < index)) { index = at; matchedTerm = term }
  }
  const start = Math.max(0, index - 36)
  const end = Math.min(source.length, (index < 0 ? 0 : index + matchedTerm.length) + 64)
  const snippet = (start > 0 ? '…' : '') + source.slice(start, end).replace(/\s+/g, ' ').trim() + (end < source.length ? '…' : '')
  const matches = terms.reduce((sum, term) => sum + countMatches(haystack, term), 0)
  return {
    agent,
    id: String(item.id || ''),
    path: String(item.path || item.id || ''),
    title: title || snippet.slice(0, 60),
    cwd: String(item.cwd || ''),
    project: String(item.project || projectLabel(item.cwd, '')),
    updatedAt: Number(item.updatedAt) || 0,
    snippet,
    matches,
  }
}

async function searchSessions(state, args) {
  const terms = searchTerms(args?.query)
  if (!terms.length) return { items: [], total: 0, truncated: false, scanned: 0 }
  const limit = clampInt(args?.limit, 1, 100, 40)
  const perAgent = clampInt(args?.perAgentLimit, 10, 200, 80)
  const allAgents = ['claude', 'codex', 'opencode', 'zcode', 'pi', 'kimi', 'qwen', 'copilot', 'amp']
  const requested = Array.isArray(args?.agents) ? args.agents.filter(agent => allAgents.includes(agent)) : allAgents
  const results = []
  let scanned = 0
  await Promise.all(requested.map(async agent => {
    try {
      if (agent === 'claude' || agent === 'codex') {
        const { items } = await listSessions(state, { agent, limit: perAgent })
        for (const item of items) {
          if (state.closed) return
          scanned++
          try {
            const detail = await readSession({ agent, path: item.path })
            const result = buildSearchResult(agent, item, detail.messages, terms)
            if (result) results.push(result)
          } catch { /* skip unreadable session */ }
        }
        return
      }
      if (agent === 'opencode' || agent === 'zcode') {
        const dbPath = agent === 'opencode' ? opencodeDatabasePath() : zcodeDatabasePath()
        const items = searchSqlite(dbPath, terms, perAgent)
        for (const item of items) {
          scanned++
          const result = buildSearchResult(agent, item, item.messages, terms)
          if (result) results.push(result)
        }
        return
      }
      if (agent === 'pi') {
        const root = piRoot()
        for (const item of await piSessions(root, perAgent)) {
          scanned++
          try {
            const detail = await piMessages(item.path, root)
            const result = buildSearchResult(agent, item, detail.messages, terms)
            if (result) results.push(result)
          } catch { /* skip */ }
        }
        return
      }
      if (agent === 'qwen') {
        const root = qwenRoot()
        for (const item of await qwenSessions(root, perAgent)) {
          scanned++
          try {
            const detail = await qwenMessages(item.path, root)
            const result = buildSearchResult(agent, item, detail.messages, terms)
            if (result) results.push(result)
          } catch { /* skip */ }
        }
        return
      }
      if (agent === 'kimi') {
        const root = kimiRoot()
        for (const item of await kimiSessions(root, perAgent)) {
          scanned++
          try {
            const detail = await kimiMessages(item.path, root)
            const result = buildSearchResult(agent, item, detail.messages, terms)
            if (result) results.push(result)
          } catch { /* skip */ }
        }
        return
      }
      if (agent === 'copilot') {
        const root = copilotRoot()
        for (const item of await copilotSessions(root, perAgent)) {
          scanned++
          try {
            const detail = await copilotMessages(item.path, root)
            const result = buildSearchResult(agent, item, detail.messages, terms)
            if (result) results.push(result)
          } catch { /* skip */ }
        }
        return
      }
      if (agent === 'amp') {
        const root = ampThreadsRoot()
        for (const item of await ampSessions(root, perAgent)) {
          scanned++
          try {
            const detail = await ampMessages(item.path, root)
            const result = buildSearchResult(agent, item, detail.messages, terms)
            if (result) results.push(result)
          } catch { /* skip */ }
        }
      }
    } catch { /* keep other agents */ }
  }))
  results.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
  const total = results.length
  return { items: results.slice(0, limit), total, truncated: total > limit, scanned }
}

/* ------------------------------------------------------------------ */
/* Session deletion                                                    */
/* ------------------------------------------------------------------ */

function sessionPathInRoot(root, file) {
  const target = resolve(file)
  const rel = file ? relative(resolve(root), target) : ''
  if (!rel || rel.startsWith('..') || rel.includes(':')) throw new Error('会话路径无效')
  return target
}

function trashFolder() {
  return join(homedir(), '.dsh', 'dsh-uat', 'trash')
}

function trashIndexPath() {
  return join(homedir(), '.dsh', 'dsh-uat', 'trash-index.json')
}

async function readTrashIndex() {
  try {
    const raw = JSON.parse(await readFile(trashIndexPath(), 'utf8'))
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch { return {} }
}

async function writeTrashIndex(index) {
  const file = trashIndexPath()
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    await writeFile(temp, JSON.stringify(index, null, 2), { flag: 'wx', mode: 0o600 })
    await rename(temp, file)
  } catch {
    await unlink(temp).catch(() => {})
    throw new Error('无法写入回收站索引')
  }
}

function restoreRootFor(agent) {
  if (agent === 'claude') return CLAUDE_ROOT
  if (agent === 'codex') return CODEX_ROOT
  if (agent === 'pi') return piRoot()
  if (agent === 'qwen') return qwenRoot()
  if (agent === 'kimi') return kimiRoot()
  if (agent === 'copilot') return copilotSessionStateRoot()
  if (agent === 'amp') return ampThreadsRoot()
  return ''
}

function restorableTarget(agent, target) {
  if (!target || typeof target !== 'string' || !isAbsolute(target)) return false
  const root = restoreRootFor(agent)
  if (!root) return false
  const rel = relative(resolve(root), resolve(target))
  return Boolean(rel) && !rel.startsWith('..') && !rel.includes(':')
}

async function moveSessionToTrash(agent, target, recursive = false, meta = {}) {
  const trash = trashFolder()
  await mkdir(trash, { recursive: true, mode: 0o700 })
  const destination = join(trash, `${agent}-${Date.now()}-${randomUUID().slice(0, 8)}-${basename(target)}`)
  try {
    await rename(target, destination)
  } catch (error) {
    if (error.code === 'EXDEV') {
      await cp(target, destination, { recursive })
      await rm(target, { recursive: true, force: true })
    } else if (!recursive) {
      await unlink(target)
    } else {
      throw error
    }
  }
  try {
    const index = await readTrashIndex()
    index[basename(destination)] = { agent, target: resolve(target), recursive, title: typeof meta.title === 'string' ? meta.title.slice(0, 200) : '', cwd: typeof meta.cwd === 'string' ? meta.cwd : '', deletedAt: Date.now() }
    await writeTrashIndex(index)
  } catch { /* restoring will be unavailable for this entry */ }
  return destination
}

async function inferTrashTitle(agent, file, info) {
  if (!info.isFile()) return ''
  if (agent !== 'claude' && agent !== 'codex') return ''
  try {
    const handle = await open(file, 'r')
    let head = ''
    try {
      const buffer = Buffer.alloc(Math.min(info.size, HEAD_BYTES))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      head = buffer.subarray(0, bytesRead).toString('utf8')
    } finally { await handle.close() }
    return (agent === 'claude' ? claudeHeadInfo(head) : codexHeadInfo(head)).title || ''
  } catch { return '' }
}

async function trashList() {
  let entries = []
  try { entries = await readdir(trashFolder(), { withFileTypes: true }) } catch { return { items: [] } }
  const index = await readTrashIndex()
  const items = []
  for (const entry of entries) {
    const name = entry.name
    const file = join(trashFolder(), name)
    const info = await stat(file).catch(() => null)
    if (!info) continue
    const meta = index[name]
    const agent = meta?.agent || String(name).split('-')[0] || ''
    const target = typeof meta?.target === 'string' ? meta.target : ''
    const title = (typeof meta?.title === 'string' && meta.title) || (await inferTrashTitle(agent, file, info)) || (target ? basename(target) : name)
    items.push({
      name,
      agent,
      kind: entry.isDirectory() ? 'dir' : 'file',
      target,
      title,
      restorable: Boolean(target && restorableTarget(agent, target)),
      deletedAt: Number(meta?.deletedAt) || info.mtimeMs || 0,
      size: info.size || 0,
    })
  }
  items.sort((a, b) => b.deletedAt - a.deletedAt)
  return { items }
}

async function trashRestore(args) {
  const name = typeof args?.name === 'string' ? args.name : ''
  if (!name || basename(name) !== name || name.includes('..')) throw new Error('回收站条目无效')
  const source = join(trashFolder(), name)
  const info = await stat(source).catch(() => null)
  if (!info) throw new Error('回收站条目不存在或已还原')
  const index = await readTrashIndex()
  const meta = index[name]
  if (!meta || !meta.agent || !restorableTarget(meta.agent, meta.target)) {
    throw new Error('该回收站条目缺少原始路径记录，无法自动还原')
  }
  const target = resolve(meta.target)
  if (await stat(target).catch(() => null)) throw new Error('原位置已存在同名文件或目录，无法还原')
  await mkdir(dirname(target), { recursive: true })
  try {
    await rename(source, target)
  } catch (error) {
    if (error.code === 'EXDEV') {
      await cp(source, target, { recursive: Boolean(meta.recursive) })
      await rm(source, { recursive: true, force: true })
    } else {
      throw error
    }
  }
  delete index[name]
  await writeTrashIndex(index).catch(() => {})
  return { restored: true, target, agent: meta.agent }
}

async function trashPrune(args = {}) {
  const days = Number(args?.days)
  if (!Number.isFinite(days) || days <= 0) return { removed: 0 }
  const cutoff = Date.now() - days * 24 * 60 * 60_000
  let entries = []
  try { entries = await readdir(trashFolder()) } catch { return { removed: 0 } }
  const index = await readTrashIndex()
  let removed = 0
  for (const name of entries) {
    const file = join(trashFolder(), name)
    const info = await stat(file).catch(() => null)
    if (!info) continue
    const deletedAt = Number(index[name]?.deletedAt) || info.mtimeMs || 0
    if (deletedAt >= cutoff) continue
    try { await rm(file, { recursive: true, force: true }); delete index[name]; removed++ } catch { /* keep item */ }
  }
  if (removed) await writeTrashIndex(index).catch(() => {})
  return { removed }
}

async function trashEmpty() {
  let entries = []
  try { entries = await readdir(trashFolder()) } catch { return { removed: 0 } }
  let removed = 0
  for (const name of entries) {
    try {
      await rm(join(trashFolder(), name), { recursive: true, force: true })
      removed++
    } catch { /* keep item on failure */ }
  }
  await writeTrashIndex({}).catch(() => {})
  return { removed }
}

async function deleteSession(args) {
  const agent = String(args?.agent || '')
  const file = typeof args?.path === 'string' ? args.path : ''
  const meta = { title: typeof args?.title === 'string' ? args.title : '', cwd: typeof args?.cwd === 'string' ? args.cwd : '' }
  if (agent === 'claude' || agent === 'codex') {
    const target = sessionPathInRoot(agent === 'claude' ? CLAUDE_ROOT : CODEX_ROOT, file)
    const info = await stat(target).catch(() => null)
    if (!info?.isFile() || !target.toLowerCase().endsWith('.jsonl')) throw new Error('会话文件不存在或已删除')
    await moveSessionToTrash(agent, target, false, meta)
    return { deleted: true }
  }
  if (agent === 'pi') {
    const target = sessionPathInRoot(piRoot(), file)
    const info = await stat(target).catch(() => null)
    if (!info?.isFile() || !target.toLowerCase().endsWith('.jsonl')) throw new Error('会话文件不存在或已删除')
    await moveSessionToTrash(agent, target, false, meta)
    return { deleted: true }
  }
  if (agent === 'qwen') {
    const target = sessionPathInRoot(qwenRoot(), file)
    const info = await stat(target).catch(() => null)
    if (!info?.isFile() || !target.toLowerCase().endsWith('.jsonl')) throw new Error('会话文件不存在或已删除')
    await moveSessionToTrash(agent, target)
    const sidecar = target.replace(/\.jsonl$/i, '.title.json')
    if (sidecar !== target && await stat(sidecar).catch(() => null).then(info => info?.isFile())) {
      await moveSessionToTrash(agent, sidecar, false, { ...meta, title: meta.title ? meta.title + ' (标题)' : '' })
    }
    return { deleted: true }
  }
  if (agent === 'kimi') {
    const target = sessionPathInRoot(kimiRoot(), file)
    const info = await stat(target).catch(() => null)
    if (!info?.isFile()) throw new Error('会话文件不存在或已删除')
    const normalized = target.replace(/\\/g, '/')
    let dir = null
    if (normalized.toLowerCase().endsWith('/agents/main/wire.jsonl')) {
      dir = resolve(target, '..', '..', '..')
    } else if (basename(target).toLowerCase() === 'wire.jsonl') {
      dir = resolve(target, '..')
    }
    if (!dir) throw new Error('会话路径无效')
    const rel = relative(resolve(kimiRoot()), dir)
    if (!rel || rel.startsWith('..') || rel.includes(':')) throw new Error('会话路径无效')
    const folder = await stat(dir).catch(() => null)
    if (!folder?.isDirectory()) throw new Error('会话目录不存在或已删除')
    await moveSessionToTrash(agent, dir, true, meta)
    return { deleted: true }
  }
  if (agent === 'copilot') {
    const target = sessionPathInRoot(copilotSessionStateRoot(), file)
    const info = await stat(target).catch(() => null)
    if (!info?.isFile()) throw new Error('会话文件不存在或已删除')
    const dir = resolve(target, '..')
    const rel = relative(resolve(copilotSessionStateRoot()), dir)
    if (!rel || rel.startsWith('..') || rel.includes(':')) throw new Error('会话路径无效')
    const folder = await stat(dir).catch(() => null)
    if (!folder?.isDirectory()) throw new Error('会话目录不存在或已删除')
    await moveSessionToTrash(agent, dir, true, meta)
    return { deleted: true }
  }
  if (agent === 'amp') {
    const target = sessionPathInRoot(ampThreadsRoot(), file)
    const info = await stat(target).catch(() => null)
    if (!info?.isFile() || !target.toLowerCase().endsWith('.json')) throw new Error('会话文件不存在或已删除')
    await moveSessionToTrash(agent, target, false, meta)
    return { deleted: true }
  }
  if (agent === 'opencode' || agent === 'zcode') {
    const id = String(args?.id || args?.path || '').trim()
    const dbPath = agent === 'opencode' ? opencodeDatabasePath() : zcodeDatabasePath()
    return deleteSqliteSession(dbPath, id, agent)
  }
  throw new Error('该智能体暂不支持删除本机会话')
}

/* ------------------------------------------------------------------ */
/* Pasted images                                                       */
/* ------------------------------------------------------------------ */

const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp' }
let lastImagePrune = 0

function imageDir() {
  return join(homedir(), '.dsh', 'dsh-uat', 'images')
}

function matchesImage(buffer, type) {
  if (buffer.length < 8) return false
  const text = (start, end) => buffer.subarray(start, end).toString('ascii')
  if (type === 'image/png') return buffer[0] === 0x89 && text(1, 4) === 'PNG' && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  if (type === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  if (type === 'image/gif') return text(0, 6) === 'GIF87a' || text(0, 6) === 'GIF89a'
  if (type === 'image/webp') return buffer.length >= 12 && text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP'
  if (type === 'image/bmp') return buffer[0] === 0x42 && buffer[1] === 0x4d
  return false
}

async function pruneImages(folder) {
  if (Date.now() - lastImagePrune < 60 * 60_000) return
  lastImagePrune = Date.now()
  const cutoff = Date.now() - 7 * 24 * 60 * 60_000
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith('paste-')) continue
    const file = join(folder, entry.name)
    const info = await stat(file).catch(() => null)
    if (info && info.mtimeMs < cutoff) await unlink(file).catch(() => {})
  }
}

async function saveImage(args) {
  const data = typeof args?.data === 'string' ? args.data : ''
  const match = /^data:(image\/(?:png|jpeg|gif|webp|bmp));base64,([A-Za-z0-9+/=]+)$/.exec(data)
  if (!match) throw new Error('仅支持粘贴 PNG、JPEG、GIF、WebP 或 BMP 图片')
  const raw = match[2]
  if (raw.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4) throw new Error('图片超过 20 MB，无法粘贴')
  const buffer = Buffer.from(raw, 'base64')
  if (!buffer.length) throw new Error('图片内容为空')
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error('图片超过 20 MB，无法粘贴')
  const type = match[1]
  if (!matchesImage(buffer, type)) throw new Error('图片内容与格式不符，无法粘贴')
  const folder = imageDir()
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const file = join(folder, `paste-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}.${IMAGE_TYPES[type]}`)
  await writeFile(file, buffer, { mode: 0o600 })
  void pruneImages(folder).catch(() => {})
  return { path: file, size: buffer.length }
}

/* ------------------------------------------------------------------ */
/* Headless runs                                                       */
/* ------------------------------------------------------------------ */

function commandLine(agentId, { model, resumeId }) {
  const quote = (value) => {
    const text = String(value)
    return /^[\w@%+=:,./-]+$/.test(text) ? text : `"${text.replace(/"/g, '')}"`
  }
  if (agentId === 'claude') {
    const parts = ['claude', '-p', '--permission-mode', 'acceptEdits']
    if (model) parts.push('--model', quote(model))
    if (resumeId) parts.push('--resume', quote(resumeId))
    return parts.join(' ')
  }
  if (agentId !== 'codex') throw new Error('该智能体仅支持终端模式')
  const parts = ['codex', 'exec', '--skip-git-repo-check']
  if (model) parts.push('-m', quote(model))
  if (resumeId) parts.push('resume', quote(resumeId))
  return parts.join(' ')
}

async function spawnRun(state, args) {
  const agentId = typeof args?.agent === 'string' && args.agent ? args.agent : 'claude'
  if (agentId !== 'claude' && agentId !== 'codex') throw new Error('该智能体仅支持终端模式')
  const prompt = String(args?.prompt ?? '').trim()
  if (!prompt) throw new Error('prompt is required')
  const cwd = String(args?.cwd ?? '').trim() || process.cwd()
  if (!existsSync(cwd)) throw new Error(`working directory does not exist: ${cwd}`)

  const line = commandLine(agentId, { model: args?.model, resumeId: args?.resumeId })
  const child = process.platform === 'win32'
    ? spawn('cmd.exe', ['/d', '/s', '/c', line], { cwd, windowsHide: true })
    : spawn('/bin/sh', ['-lc', line], { cwd })

  const id = `run-${Date.now()}-${(state.seq += 1)}`
  const run = {
    id,
    agent: agentId,
    cwd,
    line,
    status: 'running',
    exitCode: null,
    error: null,
    text: '',
    dropped: 0,
    startedAt: Date.now(),
    child,
  }
  state.runs.set(id, run)

  const append = (chunk) => {
    run.text += chunk
    if (run.text.length > MAX_OUTPUT) {
      const cut = run.text.length - Math.floor(MAX_OUTPUT * 0.7)
      run.text = run.text.slice(cut)
      run.dropped += cut
    }
  }
  child.stdout?.setEncoding('utf8')
  child.stderr?.setEncoding('utf8')
  child.stdout?.on('data', (chunk) => append(String(chunk)))
  child.stderr?.on('data', (chunk) => append(String(chunk)))

  child.on('error', (error) => {
    run.status = 'error'
    run.error = error.message
    run.text += `\n[launch failed] ${error.message}`
  })
  child.on('close', (code) => {
    if (run.status === 'running') run.status = 'done'
    run.exitCode = code
    run.finishedAt = Date.now()
  })

  try {
    child.stdin?.write(prompt)
    child.stdin?.end()
  } catch {
    /* a CLI that never reads stdin is fine */
  }

  return { runId: id, command: line, cwd }
}

function pollRun(state, args) {
  const run = state.runs.get(String(args?.runId ?? ''))
  if (!run) throw new Error('unknown run')
  const offset = Math.max(0, Number(args?.offset) || 0)
  const start = Math.max(offset, run.dropped)
  const chunk = run.text.slice(start - run.dropped)
  return {
    runId: run.id,
    status: run.status,
    exitCode: run.exitCode,
    error: run.error,
    offset: start + chunk.length,
    chunk,
    command: run.line,
    cwd: run.cwd,
    agent: run.agent,
    startedAt: run.startedAt,
  }
}

function stopRun(state, args) {
  const run = state.runs.get(String(args?.runId ?? ''))
  if (!run) throw new Error('unknown run')
  try {
    if (process.platform === 'win32' && run.child?.pid) {
      spawn('taskkill', ['/pid', String(run.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } else {
      run.child?.kill('SIGTERM')
    }
    run.status = 'stopped'
  } catch (error) {
    run.error = String(error?.message ?? error)
  }
  return { runId: run.id, status: run.status }
}

/* ------------------------------------------------------------------ */
/* Native terminal                                                     */
/* ------------------------------------------------------------------ */

async function openTerminal(args) {
  const agentId = typeof args?.agent === 'string' && args.agent ? args.agent : 'claude'
  const agent = await resolveAgent(agentId)
  const cwd = String(args?.cwd ?? '').trim() || process.cwd()
  if (!existsSync(cwd)) throw new Error(`working directory does not exist: ${cwd}`)
  const resumeId = args?.resumeId ? String(args.resumeId) : ''
  const cli = agentTokens(agent, { resumeId }).map((token) => (/^[\w@%+=:,./-]+$/.test(token) ? token : `"${token}"`)).join(' ')
  if (process.platform === 'win32') {
    const inner = `cd /d "${cwd}" && ${cli}`
    spawn('cmd.exe', ['/c', 'start', '', 'cmd', '/k', inner], {
      cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    }).unref()
  } else {
    const shell = process.env.SHELL || '/bin/bash'
    spawn(shell, ['-lc', `cd "${cwd}" && ${cli}`], { cwd, detached: true, stdio: 'ignore' }).unref()
  }
  return { opened: true, cwd, command: cli }
}

/* ------------------------------------------------------------------ */
/* Claude Code session migration                                      */
/* ------------------------------------------------------------------ */

function claudeProjectDir(cwd) {
  return String(cwd).replace(/[\/]+$/, '').replace(/[^a-zA-Z0-9]/g, '-')
}

function samePath(a, b) {
  const norm = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return norm(a) === norm(b)
}

async function migrateClaudeSession(state, args = {}) {
  const agent = String(args.agent || '')
  if (agent !== 'claude') throw new Error('目前仅支持迁移 Claude Code 会话')
  const file = typeof args.path === 'string' ? args.path : ''
  if (!file || !isInside(CLAUDE_ROOT, file) || !file.toLowerCase().endsWith('.jsonl')) throw new Error('会话路径无效')
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) throw new Error('会话文件不存在或已删除')
  const id = basename(file, '.jsonl')
  const targetRaw = typeof args.targetCwd === 'string' ? args.targetCwd.trim() : ''
  if (!targetRaw || !isAbsolute(targetRaw)) throw new Error('请填写有效的目标项目目录')
  const targetCwd = resolve(targetRaw)
  const head = await readHead(file)
  const oldCwd = claudeHeadInfo(head).cwd || (typeof args.cwd === 'string' ? args.cwd : '')
  if (!oldCwd) throw new Error('无法读取会话原项目目录')
  if (samePath(oldCwd, targetCwd)) throw new Error('目标项目与当前项目相同')
  // Refuse to move a transcript that an active PTY may still be writing.
  for (const term of state.terms?.values?.() || []) {
    if (term.exited) continue
    try {
      const key = JSON.parse(term.slot?.key || '[]')
      if (key[0] === 'claude' && key[2] === id) throw new Error('该会话正在运行，请先关闭对应终端标签后再迁移')
    } catch (error) {
      if (/正在运行/.test(error?.message || '')) throw error
    }
  }
  await ensureWorkingDirectory(targetCwd)
  const sourceDir = dirname(file)
  const targetDir = join(CLAUDE_ROOT, claudeProjectDir(targetCwd))
  const targetFile = join(targetDir, id + '.jsonl')
  const sourceCompanion = join(sourceDir, id)
  const targetCompanion = join(targetDir, id)
  const sameDir = sourceDir.toLowerCase() === targetDir.toLowerCase()
  await mkdir(targetDir, { recursive: true, mode: 0o700 })
  if (!samePath(targetFile, file) && await stat(targetFile).then(() => true, () => false)) {
    throw new Error('目标项目中已存在相同 ID 的会话')
  }
  const companionInfo = await stat(sourceCompanion).catch(() => null)
  const hasCompanion = companionInfo?.isDirectory() === true
  if (hasCompanion && !sameDir && await stat(targetCompanion).then(() => true, () => false)) {
    throw new Error('目标项目中已存在同 ID 的附属会话目录')
  }
  const temp = join(targetDir, '.' + id + '.' + randomUUID() + '.migrating')
  let cwdFields = 0
  const input = createReadStream(file, { encoding: 'utf8' })
  const lines = createInterface({ input, crlfDelay: Infinity })
  async function* rewrite() {
    for await (const line of lines) {
      let text = line
      if (line && line.trimStart().startsWith('{')) {
        try {
          const record = JSON.parse(line)
          if (record && typeof record === 'object' && typeof record.cwd === 'string' && samePath(record.cwd, oldCwd)) {
            record.cwd = targetCwd
            text = JSON.stringify(record)
            cwdFields++
          }
        } catch { /* keep raw line */ }
      }
      yield text + '\n'
    }
  }
  try {
    await pipeline(rewrite(), createWriteStream(temp, { mode: 0o600 }))
  } catch (error) {
    lines.close()
    input.destroy()
    await rm(temp, { force: true }).catch(() => {})
    throw new Error('写入迁移后的会话文件失败：' + (error?.message || String(error)))
  }
  if (hasCompanion && !sameDir) {
    try { await cp(sourceCompanion, targetCompanion, { recursive: true, force: false, errorOnExist: true }) }
    catch (error) { await rm(temp, { force: true }).catch(() => {}); throw new Error('迁移附属会话目录失败：' + (error?.message || String(error))) }
  }
  try {
    if (samePath(file, targetFile)) {
      const backup = join(targetDir, '.' + id + '.' + randomUUID() + '.backup')
      await rename(file, backup)
      try { await rename(temp, targetFile) }
      catch (error) { await rename(backup, file).catch(() => {}); throw error }
      await rm(backup, { force: true }).catch(() => {})
    } else {
      await rename(temp, targetFile)
      await unlink(file)
    }
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    if (hasCompanion && !sameDir) await rm(targetCompanion, { recursive: true, force: true }).catch(() => {})
    throw new Error('迁移会话文件失败：' + (error?.message || String(error)))
  }
  if (hasCompanion && !sameDir) await rm(sourceCompanion, { recursive: true, force: true }).catch(() => {})
  try { state.cache?.clear?.() } catch { /* ignore */ }
  return { migrated: true, agent: 'claude', id, from: oldCwd, to: targetCwd, path: targetFile, cwdFields }
}

/* ------------------------------------------------------------------ */
/* Session export                                                      */
/* ------------------------------------------------------------------ */

async function exportSession(args) {
  const agent = String(args?.agent || '')
  const file = typeof args?.path === 'string' ? args.path : ''
  if (agent === 'claude' || agent === 'codex') {
    const root = agent === 'claude' ? CLAUDE_ROOT : CODEX_ROOT
    if (!file || !isInside(root, file)) throw new Error('session path is outside the known store')
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) throw new Error('会话文件不存在或已删除')
    const messages = []
    const input = createReadStream(file, { encoding: 'utf8' })
    const lines = createInterface({ input, crlfDelay: Infinity })
    try {
      for await (const line of lines) {
        if (!line || line[0] !== '{') continue
        let parsed = []
        try { parsed = agent === 'claude' ? claudeMessages(line) : codexMessages(line) } catch { continue }
        for (const message of parsed) messages.push(message)
        if (messages.length > 10000) messages.splice(0, messages.length - 10000)
      }
    } finally {
      lines.close()
      input.destroy()
    }
    return { agent, path: file, title: messages.find(message => message.role === 'user')?.text ?? '', messages }
  }
  return readSession(args)
}

/* ------------------------------------------------------------------ */
/* Dispatch                                                            */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Embedded terminal over WebSocket                                    */
/* ------------------------------------------------------------------ */

const WS_PATH = '/dsh-uat/ws'
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
let claudeThemeDir
const claudeThemeFiles = new Map()

// Claude Code keeps its own theme setting; make it follow the terminal's
// light/dark surface via a temporary --settings overlay.
async function claudeThemeArgs(light) {
  const mode = light ? 'light' : 'dark'
  if (claudeThemeFiles.has(mode)) return ['--settings', claudeThemeFiles.get(mode)]
  try {
    claudeThemeDir ??= mkdtemp(join(tmpdir(), 'dsh-uat-claude-'))
    const folder = await claudeThemeDir
    const file = join(folder, `theme-${mode}.json`)
    await writeFile(file, JSON.stringify({ theme: mode }), { mode: 0o600 })
    claudeThemeFiles.set(mode, file)
    return ['--settings', file]
  } catch {
    return []
  }
}

function terminalArgv(agent, options) {
  const tokens = agentTokens(agent, options)
  if (Array.isArray(options?.extra) && options.extra.length) {
    const at = 1 + (Array.isArray(agent.args) ? agent.args.length : 0)
    tokens.splice(at, 0, ...options.extra)
  }
  const cmd = tokens[0]
  const args = tokens.slice(1)
  if (agent.custom && process.platform === 'win32' && /^[a-z]:[\\/]/i.test(cmd)) {
    if (/\.exe$/i.test(cmd)) return tokens
    return ['cmd.exe', '/d', '/c', basename(cmd), ...args]
  }
  // npm commonly installs .cmd shims on Windows; /c propagates the CLI exit status.
  return process.platform === 'win32' ? ['cmd.exe', '/d', '/c', cmd, ...args] : [cmd, ...args]
}

function clampInt(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(Math.max(Math.round(number), min), max)
}

function wsAccept(key) {
  return createHash('sha1').update(key + WS_GUID).digest('base64')
}

function wsFrame(text) {
  const payload = Buffer.from(text, 'utf8')
  const length = payload.length
  let header
  if (length < 126) {
    header = Buffer.from([0x81, length])
  } else if (length < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x81
    header[1] = 126
    header.writeUInt16BE(length, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x81
    header[1] = 127
    header.writeBigUInt64BE(BigInt(length), 2)
  }
  return Buffer.concat([header, payload])
}

function readFrames(buffer, onText, onClose) {
  let offset = 0
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset]
    const second = buffer[offset + 1]
    const opcode = first & 0x0f
    const masked = (second & 0x80) !== 0
    let length = second & 0x7f
    let cursor = offset + 2
    if (length === 126) {
      if (cursor + 2 > buffer.length) break
      length = buffer.readUInt16BE(cursor)
      cursor += 2
    } else if (length === 127) {
      if (cursor + 8 > buffer.length) break
      length = Number(buffer.readBigUInt64BE(cursor))
      cursor += 8
    }
    const maskLength = masked ? 4 : 0
    if (cursor + maskLength + length > buffer.length) break
    const mask = masked ? buffer.subarray(cursor, cursor + 4) : null
    cursor += maskLength
    const payload = Buffer.from(buffer.subarray(cursor, cursor + length))
    if (mask) {
      for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index & 3]
    }
    cursor += length
    offset = cursor
    if (opcode === 0x8) {
      onClose()
      return buffer.subarray(offset)
    }
    if (opcode === 0x1) onText(payload.toString('utf8'))
  }
  return buffer.subarray(offset)
}

function sendWs(socket, payload) {
  try {
    socket.write(wsFrame(JSON.stringify(payload)))
  } catch {
    /* peer gone */
  }
}


const MAX_TERM_CHARS = 2_000_000
const ORPHAN_MS = 30 * 60_000
const EXIT_REPLAY_MS = 2 * 60_000

function armExpiry(state, term) {
  clearTimeout(term.expiry)
  if (term.removed || (!term.exited && (term.peers.size || term.waiters.size))) return
  term.expiry = setTimeout(() => {
    disposeTerm(state, term).catch(() => {})
  }, term.exited ? EXIT_REPLAY_MS : ORPHAN_MS)
  term.expiry.unref?.()
}

function terminalById(state, id) {
  const term = state.terms.get(String(id ?? ''))
  if (!term) throw new Error('终端已关闭，请重新启动')
  if (!term.exited) armExpiry(state, term)
  return term
}

function readSince(term, offset) {
  const end = term.dropped + term.text.length
  const start = clampInt(offset, 0, end, 0)
  return {
    id: term.id,
    chunk: term.text.slice(Math.max(0, start - term.dropped)),
    offset: end,
    truncated: start < term.dropped,
    exited: term.exited,
    exitCode: term.exitCode,
    error: term.error,
  }
}

function appendTerminal(term, data) {
  if (!data || term.exited) return
  term.text += data
  if (term.text.length > MAX_TERM_CHARS) {
    let cut = term.text.length - Math.floor(MAX_TERM_CHARS * 0.6)
    if (/[\uDC00-\uDFFF]/.test(term.text[cut])) cut++
    term.text = term.text.slice(cut)
    term.dropped += cut
  }
  const offset = term.dropped + term.text.length
  for (const peer of term.peers) sendWs(peer.socket, { type: 'output', data, offset })
  for (const wake of term.waiters) wake()
}

function finishTerminal(state, term, code, error) {
  if (term.exited) return
  appendTerminal(term, term.decoder.decode())
  term.exited = true
  term.exitCode = code ?? null
  term.error = error ? String(error.message ?? error) : null
  if (state.clients.get(term.clientId) === term.slot) state.clients.delete(term.clientId)
  for (const peer of term.peers) sendWs(peer.socket, { type: 'exit', code: term.exitCode, error: term.error })
  for (const wake of term.waiters) wake()
  armExpiry(state, term)
}

async function disposeTerm(state, term) {
  if (term.removed) return term.removal
  term.removed = true
  clearTimeout(term.expiry)
  state.terms.delete(term.id)
  if (!term.exited) {
    finishTerminal(state, term, null)
    term.removal = Promise.resolve().then(() => term.handle.terminate())
  }
  for (const peer of term.peers) {
    peer.term = null
    peer.socket.end()
  }
  term.peers.clear()
  return term.removal
}

async function ensureWorkingDirectory(cwd) {
  if (typeof cwd !== 'string' || !cwd) throw new Error('工作目录不存在或不可用')
  let folder = await stat(cwd).catch(() => null)
  if (folder?.isDirectory()) return
  if (folder) throw new Error('工作目录不可用：' + cwd)
  // Recreate a missing project directory so existing sessions can still be resumed.
  try { await mkdir(cwd, { recursive: true }) } catch { /* report below */ }
  folder = await stat(cwd).catch(() => null)
  if (!folder?.isDirectory()) throw new Error('工作目录不存在或不可用：' + cwd)
}

function splitArgString(text) {
  const args = []
  let current = '', quote = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) quote = ''
      else if (ch === '\\' && quote === '"' && i + 1 < text.length) current += text[++i]
      else current += ch
    } else if (ch === '"' || ch === "'") quote = ch
    else if (/\s/.test(ch)) { if (current) { args.push(current); current = '' } }
    else current += ch
  }
  if (current) args.push(current)
  return args
}

function parseExtraArgs(value) {
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return []
    try { value = JSON.parse(text) } catch { value = splitArgString(text) }
  }
  if (!Array.isArray(value)) return []
  return value.slice(0, 30).map(item => String(item ?? '')).filter(item => item.length > 0 && item.length <= 500 && !/[\0\r\n]/.test(item))
}

function parseExtraEnv(value) {
  if (typeof value === 'string') {
    const result = {}
    for (const line of value.split(/\r?\n/)) {
      const text = line.trim()
      if (!text || text.startsWith('#')) continue
      const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(text)
      if (match) result[match[1]] = match[2]
    }
    return Object.fromEntries(Object.entries(result).slice(0, 50))
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result = {}
  for (const [key, raw] of Object.entries(value)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,80}$/.test(key)) continue
    const text = String(raw ?? '')
    if (text.length > 4000 || /[\0\r\n]/.test(text)) continue
    result[key] = text
    if (Object.keys(result).length >= 50) break
  }
  return result
}

async function allocateTerminal(state, ctx, slot, spec) {
  const { cwd, agent, resumeId, clientId, cols, rows } = spec
  await ensureWorkingDirectory(cwd)
  if (state.closed) throw new Error('插件已关闭')
  const agentDef = await resolveAgent(agent)
  const themeArgs = agentDef.id === 'claude' && typeof spec.light === 'boolean' ? await claudeThemeArgs(spec.light) : []
  const argv = terminalArgv(agentDef, { resumeId, fork: spec.fork, extra: themeArgs })
  if (spec.profileId && !['claude', 'codex', 'opencode', 'pi', 'qwen'].includes(agent)) throw new Error('该智能体不支持服务商配置')
  const profile = spec.profileId?.startsWith('local:') ? await localOptions(agent, spec.profileId)
    : spec.profileId ? await profileOptions(agent, spec.profileId) : null
  if (profile) argv.push(...profile.args)
  if (Array.isArray(spec.extraArgs)) argv.push(...spec.extraArgs)
  if (state.closed) throw new Error('插件已关闭')
  const location = agentDef.custom && findExecutable(agentDef.command)
  const managed = location ? dirname(location) : softwareCliDir(agentDef.id)
  const envNeeded = profile || managed || agentDef.custom || spec.light !== undefined || (spec.extraEnv && Object.keys(spec.extraEnv).length)
  const handle = await ctx.subprocess.spawnTerminal({
    ...(envNeeded ? { env: { ...profile?.env, ...(spec.extraEnv || {}),
      ...(spec.light !== undefined && { COLORFGBG: spec.light ? '0;15' : '15;0' }),
      NoDefaultCurrentDirectoryInExePath: '1',
      ...(managed && { PATH: managed + (process.platform === 'win32' ? ';' : ':') + (process.env.PATH || '') }),
    } } : {}),
    argv, cwd, rows, cols, terminalType: 'xterm-256color', graceMs: 3000,
    signal: state.abort.signal,
  })
  if (state.closed) {
    await handle.terminate()
    throw new Error('插件已关闭')
  }
  const term = {
    id: randomUUID(), handle, slot, clientId, cols, rows,
    text: '', dropped: 0, exited: false, exitCode: null, error: null,
    decoder: new TextDecoder(), peers: new Set(), waiters: new Set(), operations: Promise.resolve(),
  }
  state.terms.set(term.id, term)
  armExpiry(state, term)
  handle.output.on('data', chunk => {
    appendTerminal(term, typeof chunk === 'string' ? chunk : term.decoder.decode(chunk, { stream: true }))
  })
  handle.output.once('error', error => {
    finishTerminal(state, term, null, error)
    Promise.resolve().then(() => handle.terminate()).catch(() => {})
  })
  handle.done.then(
    outcome => finishTerminal(state, term, outcome?.exitCode),
    error => finishTerminal(state, term, null, error),
  )
  return term
}

// A tab owns the process. Its transports may change without starting the CLI again.
async function startTerminalHttp(state, ctx, args) {
  if (state.closed) throw new Error('插件已关闭')
  const agent = typeof args?.agent === 'string' && args.agent ? args.agent : 'claude'
  const cwd = String(args?.cwd ?? '').trim() || process.cwd()
  const resumeId = String(args?.resumeId ?? '')
  const clientId = String(args?.clientId ?? '')
  const cols = clampInt(args?.cols, 20, 600, 100)
  const rows = clampInt(args?.rows, 2, 300, 30)
  const profileId = args?.profileId ?? ''
  if (typeof profileId !== 'string' || (profileId && !/^(?:[a-f0-9]{64}|local:[a-f0-9-]{36})$/.test(profileId))) throw new Error('服务商配置标识无效')
  const fork = args?.fork === true
  const light = args?.light === true ? true : args?.light === false ? false : undefined
  const extraArgs = parseExtraArgs(args?.extraArgs)
  const extraEnv = parseExtraEnv(args?.extraEnv)
  const key = JSON.stringify([agent, cwd, resumeId, profileId, fork, extraArgs, extraEnv])
  let slot = clientId && state.clients.get(clientId)
  if (slot && slot.key !== key) throw new Error('该标签已关联其他终端')
  if (!slot) {
    slot = { key }
    if (clientId) state.clients.set(clientId, slot)
    slot.ready = allocateTerminal(state, ctx, slot, { agent, cwd, resumeId, fork, clientId, cols, rows, profileId, light, extraArgs, extraEnv })
    state.pending.add(slot.ready)
    try {
      await slot.ready
    } catch (error) {
      if (state.clients.get(clientId) === slot) state.clients.delete(clientId)
      throw error
    } finally {
      state.pending.delete(slot.ready)
    }
  }
  const term = await slot.ready
  if (term.removed) throw new Error('终端已关闭')
  armExpiry(state, term)
  return { id: term.id, cols: term.cols, rows: term.rows, attach: typeof ctx.webServer.registerUpgrade === 'function' }
}

async function pollTerminalHttp(state, args, res) {
  const term = terminalById(state, args?.id)
  const waitMs = clampInt(args?.waitMs, 0, 25000, 0)
  const offset = Number(args?.offset) || 0
  if (waitMs && !term.exited && offset === term.dropped + term.text.length && !res?.destroyed) {
    await new Promise(resolve => {
      const wake = () => {
        clearTimeout(timer)
        term.waiters.delete(wake)
        res?.off('close', wake)
        armExpiry(state, term)
        resolve()
      }
      const timer = setTimeout(wake, waitMs)
      term.waiters.add(wake)
      res?.once('close', wake)
      armExpiry(state, term)
    })
  }
  return readSince(term, offset)
}

function terminalOperation(term, type, args) {
  const operation = term.operations.then(async () => {
    if (term.exited) throw new Error('终端进程已退出')
    if (type === 'input') {
      const data = String(args?.data ?? '')
      if (data) await term.handle.write(data)
      return { ok: true }
    }
    const cols = clampInt(args?.cols, 20, 600, term.cols)
    const rows = clampInt(args?.rows, 2, 300, term.rows)
    if (cols !== term.cols || rows !== term.rows) {
      await term.handle.resize(cols, rows)
      term.cols = cols
      term.rows = rows
    }
    return { ok: true, cols, rows }
  })
  term.operations = operation.catch(() => {})
  return operation
}

async function killTerminalHttp(state, args) {
  const term = state.terms.get(String(args?.id ?? ''))
  if (term) await disposeTerm(state, term)
  return { ok: true }
}

function detach(state, peer) {
  const term = peer.term
  if (!term) return
  peer.term = null
  term.peers.delete(peer)
  if (peer.legacy) return disposeTerm(state, term)
  armExpiry(state, term)
}

async function handleWsMessage(state, ctx, peer, text) {
  const message = JSON.parse(text)
  const type = message?.type
  if (type === 'attach' || type === 'start') {
    await detach(state, peer)
    if (peer.closed) return
    // Older browser bundles start a process on the socket and own it until close.
    peer.legacy = type === 'start'
    const id = peer.legacy ? (await startTerminalHttp(state, ctx, message)).id : message.id
    const term = terminalById(state, id)
    if (peer.closed) {
      if (peer.legacy) await disposeTerm(state, term)
      return
    }
    peer.term = term
    term.peers.add(peer)
    armExpiry(state, term)
    sendWs(peer.socket, { type: 'started', id: term.id, cols: term.cols, rows: term.rows })
    const { chunk, offset, truncated } = readSince(term, message.offset)
    if (chunk) sendWs(peer.socket, { type: 'output', data: chunk, offset, truncated })
    if (term.exited) sendWs(peer.socket, { type: 'exit', code: term.exitCode, error: term.error })
    return
  }
  if (!peer.term) throw new Error('终端未连接')
  if (type === 'input' || type === 'resize') await terminalOperation(peer.term, type, message)
}

function upgradeHandler(state, ctx) {
  return (req, socket, head) => {
    const key = req.headers['sec-websocket-key']
    if (!key || state.closed) return socket.destroy()
    const peer = { socket, term: null, closed: false }
    state.peers.add(peer)
    const cleanup = () => {
      if (peer.closed) return
      peer.closed = true
      state.peers.delete(peer)
      Promise.resolve(detach(state, peer)).catch(() => {})
    }
    socket.on('error', cleanup)
    socket.on('close', cleanup)
    socket.on('end', () => { cleanup(); socket.end() })
    socket.setNoDelay?.(true)
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        'Sec-WebSocket-Accept: ' + wsAccept(String(key)) + '\r\n\r\n',
    )
    let pending = Buffer.alloc(0)
    let queue = Promise.resolve()
    const receive = chunk => {
      if (peer.closed) return
      pending = readFrames(
        Buffer.concat([pending, chunk]),
        text => {
          queue = queue.then(() => {
            if (!peer.closed) return handleWsMessage(state, ctx, peer, text)
          }).catch(error => sendWs(socket, { type: 'error', message: String(error?.message ?? error) }))
        },
        () => { cleanup(); socket.end(Buffer.from([0x88, 0])) },
      )
    }
    socket.on('data', receive)
    if (head?.length) receive(head)
  }
}

const pluginUpdateCache = { at: 0, ttl: 0, result: null, running: null }

async function pluginUpdate(args = {}) {
  const force = args?.force === true
  const now = Date.now()
  if (!force && pluginUpdateCache.result && now - pluginUpdateCache.at < pluginUpdateCache.ttl) {
    return { ...pluginUpdateCache.result, cached: true }
  }
  if (pluginUpdateCache.running) return pluginUpdateCache.running
  pluginUpdateCache.running = (async () => {
    let name = 'dsh-uat', current = ''
    try {
      const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'))
      if (typeof pkg.name === 'string' && pkg.name) name = pkg.name
      if (typeof pkg.version === 'string' && pkg.version) current = pkg.version
    } catch { /* use defaults */ }
    const result = await checkPluginUpdate({ current, name })
    pluginUpdateCache.result = result
    pluginUpdateCache.at = Date.now()
    pluginUpdateCache.ttl = result.error ? 5 * 60_000 : 6 * 60 * 60_000
    return result
  })()
  try {
    return await pluginUpdateCache.running
  } finally {
    pluginUpdateCache.running = null
  }
}

async function dispatch(state, ctx, body, res) {
  const method = String(body?.method ?? '')
  const args = body?.args ?? {}
  switch (method) {
    case 'agents':
      return { agents: await agentList(), providerApi: 1, softwareApi: 1, searchApi: 1, pluginUpdateApi: 1, providerInsightsApi: 1, usageStatsApi: 1, sessionMigrateApi: 1, sessionFork: true, agentApi: 1, agentEdit: true, imageApi: 1 }
    case 'saveImage':
      return saveImage(args)
    case 'deleteSession':
      return deleteSession(args)
    case 'trashList':
      return trashList()
    case 'trashRestore':
      return trashRestore(args)
    case 'trashPrune':
      return trashPrune(args)
    case 'trashEmpty':
      return trashEmpty()
    case 'searchSessions':
      return searchSessions(state, args)
    case 'pluginUpdate':
      return pluginUpdate(args)
    case 'exportSession':
      return exportSession(args)
    case 'migrateSession':
      return migrateClaudeSession(state, args)
    case 'saveAgent':
      return saveCustomAgent(args)
    case 'deleteAgent':
      return deleteCustomAgent(args?.id)
    case 'softwareList':
      return state.software.list({ checkUpdates: args.checkUpdates === true })
    case 'softwareStart':
      return state.software.start({ id: args.id, action: args.action, location: args.location })
    case 'softwareStatus':
      return state.software.status()
    case 'softwareCancel':
      return state.software.cancel()
    case 'providers':
      return providers()
    case 'providerModels':
      return listModels(args)
    case 'providerProbe':
      return probeProviders(args)
    case 'providerBalance':
      return providerBalance(args)
    case 'nativeAuth':
      return nativeAuthStatus()
    case 'usageStats':
      return usageStats(args)
    case 'exportConfig':
      return { version: 1, plugin: 'dsh-uat', exportedAt: Date.now(), secretsIncluded: false, ...(await exportProviderMetadata()) }
    case 'importProviders':
      return importProviderMetadata(args)
    case 'saveProvider':
    case 'deleteProvider': {
      if (state.closed) throw new Error('插件已关闭')
      const update = state.providerWrite.then(() => changeProvider(args, method === 'deleteProvider'))
      state.providerWrite = update.catch(() => {})
      return update
    }
    case 'ccProfiles':
      return { profiles: await listProfiles() }
    case 'sessions':
      return listSessions(state, args)
    case 'session':
      return readSession(args)
    case 'start':
      return spawnRun(state, args)
    case 'poll':
      return pollRun(state, args)
    case 'stop':
      return stopRun(state, args)
    case 'openTerminal':
      return openTerminal(args)
    case 'termStart':
      return startTerminalHttp(state, ctx, args)
    case 'termPoll':
      return pollTerminalHttp(state, args, res)
    case 'termInput':
      return terminalOperation(terminalById(state, args.id), 'input', args)
    case 'termResize':
      return terminalOperation(terminalById(state, args.id), 'resize', args)
    case 'termKill':
      return killTerminalHttp(state, args)
    default:
      throw new Error(`unknown method: ${method}`)
  }
}

/**
 * Mount the API route.
 * @param {object} ctx Cordis context
 */
function migrateLegacyDataDir() {
  const base = join(homedir(), '.dsh')
  const legacyName = ['agent', 'hangar'].join('-')
  const legacy = join(base, legacyName)
  const current = join(base, 'dsh-uat')
  if (existsSync(legacy) && !existsSync(current)) {
    try { renameSync(legacy, current) } catch { try { cpSync(legacy, current, { recursive: true }) } catch { return } }
  }
  if (!existsSync(current)) return
  try {
    for (const name of readdirSync(current)) {
      if (!/-install-v1\.json$/.test(name)) continue
      const file = join(current, name)
      try {
        const data = JSON.parse(readFileSync(file, 'utf8'))
        if (typeof data?.dir === 'string' && data.dir.includes(legacyName)) {
          data.dir = data.dir.split(legacyName).join('dsh-uat')
          writeFileSync(file, JSON.stringify(data))
        }
      } catch { /* keep unreadable marker */ }
    }
  } catch { /* ignore migration errors */ }
}

export function apply(ctx) {
  migrateLegacyDataDir()
  const state = {
    software: createSoftwareManager(),
    providerWrite: Promise.resolve(),
    runs: new Map(), seq: 0, cache: new Map(), terms: new Map(), clients: new Map(),
    peers: new Set(), pending: new Set(), abort: new AbortController(), closed: false,
  }
  ctx.effect(
    () => async () => {
      state.closed = true
      state.abort.abort()
      for (const peer of state.peers) peer.socket.destroy()
      const closing = [...state.terms.values()].map(term => disposeTerm(state, term))
      for (const run of state.runs.values()) {
        if (run.status === 'running') stopRun(state, { runId: run.id })
      }
      await Promise.allSettled([state.software.dispose(), state.providerWrite, ...state.pending, ...closing])
      state.clients.clear()
    },
    'dsh-uat: terminal cleanup',
  )
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: API_PATH,
        handler: (req, res) => {
          if (req.headers && (req.method !== 'POST' || !/^application\/json\b/i.test(req.headers['content-type'] || '') ||
              (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])))) {
            return sendJson(res, 403, { ok: false, error: '请通过 DSH 本机页面操作' })
          }
          readBody(req, MAX_BODY)
            .then((body) => dispatch(state, ctx, body, res))
            .then((result) => sendJson(res, 200, { ok: true, result }))
            .catch((error) => sendJson(res, 200, { ok: false, error: String(error?.message ?? error) }))
        },
      }),
    'dsh-uat: /dsh-uat/api',
  )
  if (typeof ctx.webServer.registerUpgrade !== 'function') return
  ctx.effect(
    () => ctx.webServer.registerUpgrade({ path: WS_PATH, handler: upgradeHandler(state, ctx) }),
    'dsh-uat: /dsh-uat/ws',
  )
}
