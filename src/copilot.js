/**
 * GitHub Copilot CLI session reader. Sessions live under
 * `$COPILOT_HOME/session-state/<session-id>/events.jsonl` (default
 * `~/.copilot/session-state`). The transcript is an append-only JSONL stream.
 */

import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'

export function copilotRoot() {
  return process.env.COPILOT_HOME || join(homedir(), '.copilot')
}

export function copilotSessionStateRoot(root = copilotRoot()) {
  return join(root, 'session-state')
}

function notificationOnly(text) {
  return /^\s*<system_notification>[\s\S]*<\/system_notification>\s*$/.test(text)
}

export function parseCopilotEvents(raw) {
  let sessionId = ''
  let cwd = ''
  let title = ''
  const messages = []
  for (const line of String(raw).split(/\r?\n/)) {
    if (!line || line[0] !== '{') continue
    let record
    try { record = JSON.parse(line) } catch { continue }
    if (!record || typeof record !== 'object') continue
    const data = record.data && typeof record.data === 'object' ? record.data : {}
    if (record.type === 'session.start') {
      if (typeof data.sessionId === 'string' && data.sessionId) sessionId = data.sessionId
      if (typeof data.context?.cwd === 'string' && data.context.cwd) cwd = data.context.cwd
      continue
    }
    if (record.type === 'user.message') {
      const source = typeof data.source === 'string' ? data.source : ''
      if (source && source !== 'user') continue
      const content = typeof data.content === 'string' ? data.content.trim() : ''
      if (!content || notificationOnly(content)) continue
      if (!title) title = content.replace(/\s+/g, ' ').slice(0, 140)
      messages.push({ role: 'user', text: content.slice(0, 6000), ts: record.timestamp ?? null })
      continue
    }
    if (record.type === 'assistant.message') {
      if (data.agentId || record.agentId || data.parentToolCallId) continue
      const content = typeof data.content === 'string' ? data.content.trim() : ''
      if (!content) continue
      messages.push({ role: 'assistant', text: content.slice(0, 6000), ts: record.timestamp ?? null })
    }
  }
  return { id: sessionId, cwd, title, messages }
}

async function readText(file, limit = 12 * 1024 * 1024) {
  const info = await stat(file).catch(() => null)
  if (!info?.isFile() || info.size > limit) return ''
  const handle = await open(file, 'r')
  try { return await handle.readFile({ encoding: 'utf8' }) } finally { await handle.close() }
}

async function workspaceMeta(dir) {
  const raw = await readText(join(dir, 'workspace.yaml'), 128 * 1024)
  if (!raw) return {}
  const fields = {}
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z0-9_-]+)\s*:\s*(.*?)\s*$/)
    if (!match) continue
    const value = match[2].replace(/^['"]|['"]$/g, '').trim()
    if (value) fields[match[1]] = value
  }
  return { cwd: fields.cwd || '', name: fields.name || fields.title || '' }
}

export async function copilotSessions(root = copilotRoot(), limit = 60) {
  const store = copilotSessionStateRoot(root)
  let dirs = []
  try { dirs = await readdir(store, { withFileTypes: true }) } catch { return [] }
  const rows = []
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue
    const folder = join(store, dir.name)
    const file = join(folder, 'events.jsonl')
    const info = await stat(file).catch(() => null)
    if (info?.isFile()) rows.push({ id: dir.name, folder, file, mtimeMs: info.mtimeMs, size: info.size })
  }
  rows.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const items = []
  for (const row of rows) {
    if (items.length >= limit) break
    try {
      const raw = await readText(row.file)
      if (!raw) continue
      const parsed = parseCopilotEvents(raw)
      const meta = await workspaceMeta(row.folder)
      const title = meta.name || parsed.title
      const id = row.id || parsed.id
      if (!id || !title) continue
      const cwd = parsed.cwd || meta.cwd || ''
      items.push({
        id,
        path: row.file,
        title,
        cwd,
        project: basename(cwd || ''),
        updatedAt: row.mtimeMs,
        size: row.size,
        named: Boolean(meta.name),
      })
    } catch { /* skip unreadable session */ }
  }
  return items
}

export async function copilotMessages(file, root = copilotRoot()) {
  const target = resolve(String(file || ''))
  const rel = relative(resolve(root), target)
  if (!rel || rel.startsWith('..') || rel.includes(':')) throw new Error('session path is outside the known store')
  const raw = await readText(target)
  if (!raw) throw new Error('会话文件不存在或过大')
  const parsed = parseCopilotEvents(raw)
  const meta = await workspaceMeta(resolve(target, '..'))
  return { path: target, title: meta.name || parsed.title || '', messages: parsed.messages.slice(-400) }
}
