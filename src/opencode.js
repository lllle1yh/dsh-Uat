/**
 * OpenCode session reader. OpenCode keeps its sessions in a local SQLite
 * database (`opencode.db`), not in JSONL files, so this module owns its own
 * read-only queries. Every failure degrades to an empty result.
 */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

function databasePath() {
  const base = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  return join(base, 'opencode', 'opencode.db')
}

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
