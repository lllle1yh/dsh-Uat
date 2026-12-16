/**
 * Amp thread reader for the local thread cache. Current Amp versions sync
 * threads to ampcode.com; older/local-first installs keep one JSON document
 * per thread at `~/.local/share/amp/threads/<T-...>.json`.
 */

import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'

export function ampThreadsRoot() {
  if (process.env.AMP_THREADS_DIR) return process.env.AMP_THREADS_DIR
  const base = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  return join(base, 'amp', 'threads')
}

function collectText(value) {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return value && typeof value === 'object' && typeof value.text === 'string' ? value.text : ''
  return value.map(part => {
    if (typeof part === 'string') return part
    if (!part || typeof part !== 'object') return ''
    if (typeof part.text === 'string' && (part.type === undefined || part.type === 'text' || part.type === 'input_text' || part.type === 'output_text')) return part.text
    if (typeof part.content === 'string') return part.content
    if (Array.isArray(part.content)) return collectText(part.content)
    return ''
  }).filter(Boolean).join('\n')
}

export function parseAmpThread(raw) {
  let doc
  try { doc = JSON.parse(String(raw)) } catch { return { id: '', cwd: '', title: '', messages: [] } }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { id: '', cwd: '', title: '', messages: [] }
  const messages = []
  for (const entry of Array.isArray(doc.messages) ? doc.messages : []) {
    if (!entry || typeof entry !== 'object') continue
    const role = entry.role === 'user' || entry.type === 'user' ? 'user' : entry.role === 'assistant' || entry.type === 'assistant' ? 'assistant' : ''
    if (!role) continue
    if (entry.agentId || entry.subagent || entry.isSidechain) continue
    const text = collectText(entry.content ?? entry.parts ?? entry.text ?? entry.message?.content).trim()
    if (!text) continue
    messages.push({ role, text: text.slice(0, 6000), ts: entry.timestamp ?? entry.createdAt ?? null })
  }
  const env = doc.env && typeof doc.env === 'object' ? doc.env : {}
  const cwd = typeof doc.cwd === 'string' ? doc.cwd
    : typeof env.cwd === 'string' ? env.cwd
    : typeof env.workingDirectory === 'string' ? env.workingDirectory
    : typeof doc.workspace === 'string' ? doc.workspace : ''
  const firstUser = messages.find(message => message.role === 'user')?.text?.replace(/\s+/g, ' ').slice(0, 140) || ''
  const title = typeof doc.title === 'string' && doc.title.trim() ? doc.title.trim() : firstUser
  return { id: typeof doc.id === 'string' ? doc.id : '', cwd, title, messages }
}

async function readText(file, limit = 12 * 1024 * 1024) {
  const info = await stat(file).catch(() => null)
  if (!info?.isFile() || info.size > limit) return ''
  const handle = await open(file, 'r')
  try { return await handle.readFile({ encoding: 'utf8' }) } finally { await handle.close() }
}

export async function ampSessions(root = ampThreadsRoot(), limit = 60) {
  let entries = []
  try { entries = await readdir(root, { withFileTypes: true }) } catch { return [] }
  const rows = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    const file = join(root, entry.name)
    const info = await stat(file).catch(() => null)
    if (info?.isFile()) rows.push({ file, mtimeMs: info.mtimeMs, size: info.size })
  }
  rows.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const items = []
  for (const row of rows) {
    if (items.length >= limit) break
    try {
      const raw = await readText(row.file)
      if (!raw) continue
      const parsed = parseAmpThread(raw)
      const id = parsed.id || basename(row.file, '.json')
      if (!id || !parsed.title) continue
      items.push({
        id,
        path: row.file,
        title: parsed.title,
        cwd: parsed.cwd,
        project: basename(parsed.cwd || ''),
        updatedAt: row.mtimeMs,
        size: row.size,
        named: parsed.title !== (parsed.messages.find(message => message.role === 'user')?.text?.replace(/\s+/g, ' ').slice(0, 140) || ''),
      })
    } catch { /* skip unreadable thread */ }
  }
  return items
}

export async function ampMessages(file, root = ampThreadsRoot()) {
  const target = resolve(String(file || ''))
  const rel = relative(resolve(root), target)
  if (!rel || rel.startsWith('..') || rel.includes(':')) throw new Error('session path is outside the known store')
  const raw = await readText(target)
  if (!raw) throw new Error('会话文件不存在或过大')
  const parsed = parseAmpThread(raw)
  return { path: target, title: parsed.messages.find(message => message.role === 'user')?.text ?? '', messages: parsed.messages.slice(-400) }
}
