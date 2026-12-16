/**
 * Kimi Code session reader. Sessions live under `~/.kimi-code` (or
 * `KIMI_CODE_HOME`): `session_index.jsonl` maps session ids to directories,
 * and each session stores its main agent transcript in `agents/main/wire.jsonl`.
 */

import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'

export function kimiRoot() {
  return process.env.KIMI_CODE_HOME || join(homedir(), '.kimi-code')
}

function extractText(value) {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return typeof value?.text === 'string' ? value.text : ''
  return value.map(part => {
    if (typeof part === 'string') return part
    if (part && typeof part.text === 'string' && (part.type === 'text' || part.type === 'input_text' || part.type === 'output_text' || part.type === undefined)) return part.text
    return ''
  }).filter(Boolean).join('\n')
}

export function parseKimiWire(raw) {
  let title = ''
  const messages = []
  let assistant = ''
  const flush = () => {
    if (assistant.trim()) messages.push({ role: 'assistant', text: assistant.trim().slice(0, 6000), ts: null })
    assistant = ''
  }
  for (const line of String(raw).split(/\r?\n/)) {
    if (!line || line[0] !== '{') continue
    let record
    try { record = JSON.parse(line) } catch { continue }
    if (!record) continue
    if (record.type === 'context.append_message' || (record.type === 'message' && record.message)) {
      const message = record.message || record.payload?.message
      if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue
      if (message.origin?.kind === 'injection') continue
      const text = extractText(message.content ?? message.parts ?? message.text).trim()
      if (!text) continue
      if (message.role === 'user') {
        flush()
        if (!title) title = text.replace(/\s+/g, ' ').slice(0, 140)
        messages.push({ role: 'user', text: text.slice(0, 6000), ts: null })
      } else {
        assistant += (assistant ? '\n' : '') + text
      }
      continue
    }
    if (record.type === 'context.append_loop_event') {
      const event = record.event || record.payload?.event
      if (event?.type === 'content.part' && event.part?.type === 'text' && typeof event.part.text === 'string' && event.part.text.trim()) {
        assistant += (assistant ? '\n' : '') + event.part.text.trim()
      }
    }
  }
  flush()
  return { title, messages }
}

async function readText(file, limit = 12 * 1024 * 1024) {
  const info = await stat(file).catch(() => null)
  if (!info?.isFile() || info.size > limit) return ''
  const handle = await open(file, 'r')
  try { return await handle.readFile({ encoding: 'utf8' }) } finally { await handle.close() }
}

async function indexMap(root) {
  const map = new Map()
  for (const candidate of [join(root, 'session_index.jsonl'), join(root, 'sessions', 'session_index.jsonl')]) {
    const text = await readText(candidate)
    if (!text) continue
    for (const line of text.split(/\r?\n/)) {
      if (!line || line[0] !== '{') continue
      try {
        const row = JSON.parse(line)
        if (!row || typeof row.sessionId !== 'string') continue
        if (row.deleted === true) { map.delete(row.sessionId); continue }
        if (typeof row.workDir === 'string' || typeof row.sessionDir === 'string') {
          map.set(row.sessionId, { workDir: typeof row.workDir === 'string' ? row.workDir : '', sessionDir: typeof row.sessionDir === 'string' ? row.sessionDir : '' })
        }
      } catch { /* skip malformed row */ }
    }
    if (map.size) break
  }
  return map
}

async function wireFiles(root, index) {
  const files = []
  const seen = new Set()
  const add = (id, dir) => {
    if (!dir) return
    for (const rel of [join('agents', 'main', 'wire.jsonl'), 'wire.jsonl']) {
      const file = join(dir, rel)
      if (!seen.has(file)) { seen.add(file); files.push({ id, dir, file }) }
    }
  }
  for (const [id, entry] of index) add(id, entry.sessionDir)
  // Fallback: discover sessions by directory layout when no index is present.
  const sessionsRoot = join(root, 'sessions')
  let projects = []
  try { projects = await readdir(sessionsRoot, { withFileTypes: true }) } catch { /* none */ }
  for (const project of projects) {
    if (!project.isDirectory()) continue
    let sessions = []
    try { sessions = await readdir(join(sessionsRoot, project.name), { withFileTypes: true }) } catch { continue }
    for (const session of sessions) {
      if (!session.isDirectory()) continue
      add(session.name, join(sessionsRoot, project.name, session.name))
    }
  }
  return files
}

export async function kimiSessions(root = kimiRoot(), limit = 60) {
  const index = await indexMap(root)
  const files = await wireFiles(root, index)
  const rows = []
  for (const candidate of files) {
    const info = await stat(candidate.file).catch(() => null)
    if (!info?.isFile()) continue
    rows.push({ ...candidate, mtimeMs: info.mtimeMs, size: info.size })
  }
  rows.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const items = []
  for (const row of rows) {
    if (items.length >= limit) break
    try {
      const raw = await readText(row.file)
      if (!raw) continue
      const parsed = parseKimiWire(raw)
      if (!parsed.title) continue
      const cwd = index.get(row.id)?.workDir || ''
      items.push({
        id: row.id,
        path: row.file,
        title: parsed.title,
        cwd,
        project: basename(cwd || ''),
        updatedAt: row.mtimeMs,
        size: row.size,
        named: false,
      })
    } catch { /* skip unreadable session */ }
  }
  return items
}

export async function kimiMessages(file, root = kimiRoot()) {
  const target = resolve(String(file || ''))
  const rel = relative(resolve(root), target)
  if (!rel || rel.startsWith('..') || rel.includes(':')) throw new Error('session path is outside the known store')
  const raw = await readText(target)
  if (!raw) throw new Error('会话文件不存在或过大')
  const parsed = parseKimiWire(raw)
  return { path: target, title: parsed.title, messages: parsed.messages.slice(-400) }
}
