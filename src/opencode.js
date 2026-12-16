/**
 * OpenCode session reader. OpenCode keeps its sessions in a local SQLite
 * database (`opencode.db`), not in JSONL files, so this module owns its own
 * read-only queries. Every failure degrades to an empty result.
 */

import { existsSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

export function opencodeDatabasePath() {
  const base = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  return join(base, 'opencode', 'opencode.db')
}
const databasePath = opencodeDatabasePath

function openDatabase(path = databasePath()) {
  if (!existsSync(path)) return null
  try {
    return new DatabaseSync(path, { readOnly: true })
  } catch {
    return null
  }
}

/** Primary sessions, newest first, in the same shape as the JSONL agents. */
export function sessionsFromSqlite(path, limit = 200) {
  const db = openDatabase(path)
  if (!db) return []
  try {
    const rows = db
      .prepare('SELECT id, title, directory, time_updated FROM session WHERE parent_id IS NULL ORDER BY time_updated DESC LIMIT ?')
      .all(limit)
    return rows
      .filter((row) => row && row.id && row.title)
      .map((row) => ({
        id: String(row.id),
        path: String(row.id),
        title: String(row.title),
        cwd: row.directory ? String(row.directory) : '',
        project: basename(row.directory || ''),
        updatedAt: Number(row.time_updated) || 0,
        size: 0,
        named: true,
      }))
  } catch {
    return []
  } finally {
    try {
      db.close()
    } catch {
      /* already closed */
    }
  }
}

function parseJson(value) {
  if (typeof value !== 'string') return value && typeof value === 'object' ? value : null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/** Message transcript for one OpenCode session; text parts only. */
export function messagesFromSqlite(path, sessionId) {
  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,160}$/.test(sessionId)) {
    throw new Error('会话 ID 无效')
  }
  const db = openDatabase(path)
  if (!db) return []
  try {
    const rows = db
      .prepare(
        'SELECT m.id AS message_id, m.data AS message, m.time_created AS created, p.data AS part ' +
          'FROM message m LEFT JOIN part p ON p.message_id = m.id ' +
          'WHERE m.session_id = ? ORDER BY m.time_created, p.time_created LIMIT 4000',
      )
      .all(sessionId)
    const messages = []
    let current = null
    for (const row of rows) {
      const message = parseJson(row.message)
      if (!message) continue
      if (!current || current.key !== row.message_id) {
        current = {
          key: row.message_id,
          role: message.role === 'user' ? 'user' : 'assistant',
          text: [],
          ts: Number(row.created) || null,
        }
        messages.push(current)
      }
      const part = parseJson(row.part)
      if (part && part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
        current.text.push(part.text.trim())
      }
    }
    return messages
      .map((message) => ({ role: message.role, text: message.text.join('\n').slice(0, 6000), ts: message.ts }))
      .filter((message) => message.text)
      .slice(-400)
  } catch {
    return []
  } finally {
    try {
      db.close()
    } catch {
      /* already closed */
    }
  }
}

export const opencodeSessions = (limit = 200) => sessionsFromSqlite(databasePath(), limit)
export const opencodeMessages = sessionId => messagesFromSqlite(databasePath(), sessionId)


/** Delete one session and its messages/parts from a SQLite store, keeping a backup copy. */
export async function deleteSqliteSession(path, sessionId, agent = 'opencode') {
  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,160}$/.test(sessionId)) throw new Error('会话 ID 无效')
  if (!existsSync(path)) throw new Error('会话数据库不存在')
  let db
  try {
    db = new DatabaseSync(path, { readOnly: true })
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => String(row.name)))
    if (!tables.has('session') || !tables.has('message') || !tables.has('part')) throw new Error('会话存储格式不支持删除')
    if (!db.prepare('SELECT id FROM session WHERE id = ?').get(sessionId)) throw new Error('会话不存在或已删除')
  } catch (error) {
    if (/不支持删除|会话不存在/.test(error.message)) throw error
    throw new Error('无法读取会话数据库：' + error.message)
  } finally {
    try { db?.close() } catch { /* already closed */ }
  }
  const trash = join(homedir(), '.dsh', 'dsh-uat', 'trash')
  await mkdir(trash, { recursive: true, mode: 0o700 })
  const backup = join(trash, `${agent}-${Date.now()}-${randomUUID().slice(0, 8)}-db.sqlite`)
  try {
    await copyFile(path, backup)
    for (const suffix of ['-wal', '-shm']) await copyFile(path + suffix, backup + suffix).catch(() => {})
  } catch {
    throw new Error('无法备份会话数据库，已取消删除')
  }
  let writer
  try {
    writer = new DatabaseSync(path)
    writer.exec('BEGIN IMMEDIATE')
    try {
      writer.prepare('DELETE FROM part WHERE message_id IN (SELECT id FROM message WHERE session_id = ?)').run(sessionId)
      writer.prepare('DELETE FROM message WHERE session_id = ?').run(sessionId)
      writer.prepare('DELETE FROM session WHERE id = ?').run(sessionId)
      writer.exec('COMMIT')
    } catch (error) {
      try { writer.exec('ROLLBACK') } catch { /* rollback failed */ }
      throw error
    }
  } catch (error) {
    const busy = /locked|busy/i.test(error.message || '')
    throw new Error('无法删除会话：' + (busy ? '数据库正被占用，请关闭对应 CLI 后重试' : (error.message || String(error))))
  } finally {
    try { writer?.close() } catch { /* already closed */ }
  }
  return { deleted: true }
}


/** Search text parts in a SQLite session store, newest sessions first. */
export function searchSqlite(path, terms, limit = 80) {
  if (!Array.isArray(terms) || !terms.length || !existsSync(path)) return []
  const db = openDatabase(path)
  if (!db) return []
  try {
    const escapeLike = value => String(value).toLowerCase().replace(/[\\%_]/g, '\\$&')
    const clauses = terms.map(() => "(lower(coalesce(s.title, '')) LIKE ? ESCAPE '\\' OR lower(json_extract(p.data, '$.text')) LIKE ? ESCAPE '\\')").join(' AND ')
    const params = []
    for (const term of terms) {
      const pattern = '%' + escapeLike(term) + '%'
      params.push(pattern, pattern)
    }
    const rows = db.prepare(
      'SELECT s.id AS session_id, s.title, s.directory, s.time_updated, p.data AS part ' +
      'FROM part p JOIN message m ON p.message_id = m.id JOIN session s ON m.session_id = s.id ' +
      "WHERE s.parent_id IS NULL AND json_extract(p.data, '$.type') = 'text' AND " + clauses +
      ' ORDER BY s.time_updated DESC LIMIT ?'
    ).all(...params, Math.max(1, limit) * 12)
    const sessions = new Map()
    for (const row of rows) {
      const part = parseJson(row.part)
      if (!part || typeof part.text !== 'string' || !part.text.trim()) continue
      const id = String(row.session_id)
      if (!sessions.has(id)) sessions.set(id, {
        id, title: String(row.title || ''), cwd: row.directory ? String(row.directory) : '',
        updatedAt: Number(row.time_updated) || 0, messages: [],
      })
      sessions.get(id).messages.push({ role: 'assistant', text: part.text.trim() })
      if (sessions.size >= limit && sessions.size > limit) break
    }
    return [...sessions.values()].slice(0, limit)
  } catch {
    return []
  } finally {
    try { db.close() } catch { /* already closed */ }
  }
}
