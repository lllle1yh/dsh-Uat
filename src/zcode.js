/** ZCode session reader (SQLite, same session/message/part schema as OpenCode). */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { sessionsFromSqlite, messagesFromSqlite } from './opencode.js'

export function zcodeDatabasePath() {
  return process.env.ZCODE_SESSION_DB_PATH || join(homedir(), '.zcode', 'cli', 'db', 'db.sqlite')
}

export function zcodeSessions(limit = 200) {
  const path = zcodeDatabasePath()
  return existsSync(path) ? sessionsFromSqlite(path, limit) : []
}

export function zcodeMessages(sessionId) {
  const path = zcodeDatabasePath()
  if (!existsSync(path)) return []
  return messagesFromSqlite(path, sessionId)
}
