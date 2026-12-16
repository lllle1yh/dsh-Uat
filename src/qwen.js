/** Qwen Code session reader. */
import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'

export function qwenRoot() {
  return process.env.QWEN_RUNTIME_DIR || process.env.QWEN_HOME || join(homedir(), '.qwen')
}

function textOf(value) {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map(part => {
    if (typeof part === 'string') return part
    if (!part || typeof part !== 'object') return ''
    if (typeof part.text === 'string') return part.text
    if (typeof part.content === 'string') return part.content
    return ''
  }).filter(Boolean).join('\n')
}

export function parseQwenTranscript(raw) {
  let title = ''
  let cwd = ''
  let sessionId = ''
  const messages = []
  for (const line of String(raw).split(/\r?\n/)) {
    if (!line || line[0] !== '{') continue
    let record
    try { record = JSON.parse(line) } catch { continue }
    if (!record || record.isSidechain) continue
    if (!cwd && typeof record.cwd === 'string') cwd = record.cwd
    if (!sessionId && typeof record.sessionId === 'string') sessionId = record.sessionId
    const message = record.message
    if (!message || typeof message !== 'object') continue
    const role = record.type === 'user' || record.type === 'assistant' ? record.type : message.role
    if (role !== 'user' && role !== 'assistant') continue
    const text = (textOf(message.parts) || textOf(message.content)).trim()
    if (!text) continue
    if (role === 'user' && !title) title = text.replace(/\s+/g, ' ').slice(0, 140)
    messages.push({ role, text: text.slice(0, 6000), ts: record.timestamp ?? message.timestamp ?? null })
  }
  return { id: sessionId, cwd, title, messages }
}

async function readText(file, limit = 12 * 1024 * 1024) {
  const info = await stat(file).catch(() => null)
  if (!info?.isFile() || info.size > limit) return ''
  const handle = await open(file, 'r')
  try { return await handle.readFile({ encoding: 'utf8' }) } finally { await handle.close() }
}

export async function qwenSessions(root = qwenRoot(), limit = 60) {
  const projects = join(root, 'projects')
  let dirs = []
  try { dirs = await readdir(projects, { withFileTypes: true }) } catch { return [] }
  const files = []
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue
    const chats = join(projects, dir.name, 'chats')
    let entries = []
    try { entries = await readdir(chats, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.jsonl') && !entry.name.endsWith('.ledger.jsonl')) files.push(join(chats, entry.name))
    }
  }
  const stats = []
  for (const file of files) {
    const info = await stat(file).catch(() => null)
    if (info?.isFile()) stats.push({ file, mtimeMs: info.mtimeMs, size: info.size })
  }
  stats.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const items = []
  for (const row of stats) {
    if (items.length >= limit) break
    try {
      const raw = await readText(row.file)
      if (!raw) continue
      const parsed = parseQwenTranscript(raw)
      const id = parsed.id || basename(row.file, '.jsonl')
      if (!id || !parsed.title) continue
      let named = false
      let title = parsed.title
      try {
        const sidecar = JSON.parse(await readText(row.file.replace(/\.jsonl$/, '.title.json'), 64 * 1024))
        if (typeof sidecar?.displayName === 'string' && sidecar.displayName.trim()) { title = sidecar.displayName.trim(); named = true }
      } catch { /* no sidecar */ }
      items.push({
        id,
        path: row.file,
        title,
        cwd: parsed.cwd,
        project: basename(parsed.cwd || ''),
        updatedAt: row.mtimeMs,
        size: row.size,
        named,
      })
    } catch { /* skip unreadable session */ }
  }
  return items
}

export async function qwenMessages(file, root = qwenRoot()) {
  const target = resolve(String(file || ''))
  const rel = relative(resolve(root), target)
  if (!rel || rel.startsWith('..') || rel.includes(':')) throw new Error('session path is outside the known store')
  const raw = await readText(target)
  if (!raw) throw new Error('会话文件不存在或过大')
  const parsed = parseQwenTranscript(raw)
  return { path: target, title: parsed.title, messages: parsed.messages.slice(-400) }
}
