/**
 * Pi Coding Agent session reader. Sessions are JSONL trees stored under
 * `~/.pi/agent/sessions/--<encoded-cwd>--/<timestamp>_<uuid>.jsonl`.
 */

import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'

export function piRoot() {
  return join(homedir(), '.pi', 'agent', 'sessions')
}

function collectText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(part => part && part.type === 'text' && typeof part.text === 'string')
    .map(part => part.text)
    .join('\n')
}

export function parsePiSession(raw) {
  let header = null
  let name = ''
  let firstUser = ''
  const messages = []
  for (const line of String(raw).split(/\r?\n/)) {
    if (!line || line[0] !== '{') continue
    let entry
    try { entry = JSON.parse(line) } catch { continue }
    if (!entry) continue
    if (!header && entry.type === 'session' && typeof entry.id === 'string') header = entry
    if (entry.type === 'session_info' && typeof entry.name === 'string' && entry.name.trim()) name = entry.name.trim()
    if (entry.type !== 'message' || !entry.message) continue
    const { role } = entry.message
    if (role !== 'user' && role !== 'assistant') continue
    const text = collectText(entry.message.content).trim()
    if (!text) continue
    if (role === 'user' && !firstUser) firstUser = text.replace(/\s+/g, ' ').slice(0, 140)
    messages.push({ role, text: text.slice(0, 6000), ts: entry.message.timestamp ?? entry.timestamp ?? null })
  }
  return {
    id: header?.id ? String(header.id) : '',
    cwd: typeof header?.cwd === 'string' ? header.cwd : '',
    title: name || firstUser,
    messages,
  }
}

async function readFileText(file, limit = 12 * 1024 * 1024) {
  const info = await stat(file)
  if (!info.isFile() || info.size > limit) return ''
  const handle = await open(file, 'r')
  try {
    return await handle.readFile({ encoding: 'utf8' })
  } finally {
    await handle.close()
  }
}

export async function piSessions(root = piRoot(), limit = 60) {
  const files = []
  let dirs = []
  try { dirs = await readdir(root, { withFileTypes: true }) } catch { return [] }
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue
    const folder = join(root, dir.name)
    let entries = []
    try { entries = await readdir(folder, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) files.push(join(folder, entry.name))
    }
  }
  const stats = []
  for (const file of files) {
    const info = await stat(file).catch(() => null)
    if (info?.isFile()) stats.push({ file, mtimeMs: info.mtimeMs, size: info.size })
  }
  stats.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const items = []
  for (const entry of stats) {
    if (items.length >= limit) break
    try {
      const raw = await readFileText(entry.file)
      const parsed = parsePiSession(raw)
      if (!parsed.id || !parsed.title) continue
      items.push({
        id: parsed.id,
        path: entry.file,
        title: parsed.title,
        cwd: parsed.cwd,
        project: basename(parsed.cwd || ''),
        updatedAt: entry.mtimeMs,
        size: entry.size,
        named: parsed.title !== parsed.messages.find(message => message.role === 'user')?.text?.replace(/\s+/g, ' ').slice(0, 140),
      })
    } catch { /* skip unreadable session */ }
  }
  return items
}

export async function piMessages(file, root = piRoot()) {
  const target = resolve(String(file || ''))
  const rel = relative(resolve(root), target)
  if (!rel || rel.startsWith('..') || rel.includes(':')) throw new Error('session path is outside the known store')
  const raw = await readFileText(target)
  if (!raw) throw new Error('会话文件不存在或过大')
  const parsed = parsePiSession(raw)
  return { path: target, title: parsed.messages.find(message => message.role === 'user')?.text ?? '', messages: parsed.messages.slice(-400) }
}
