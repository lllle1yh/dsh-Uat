import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'

test('migrateSession moves a Claude Code transcript and companion folder to a new project', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-migrate-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  const cleanup = []
  t.after(async () => {
    while (cleanup.length) await cleanup.pop()?.()
    mock.mock.restore(); syncBuiltinESMExports()
    await rm(dir, { recursive: true, force: true })
  })
  const { apply } = await import('../index.js?migrate')
  let route
  apply({ effect(setup) { cleanup.push(setup()) }, webServer: { register(value) { route = value } }, subprocess: {} })
  function call(method, args = {}) {
    return new Promise((resolve, reject) => {
      const req = Readable.from([Buffer.from(JSON.stringify({ method, args }))])
      const res = Object.assign(new EventEmitter(), { writeHead() {}, end(body) {
        const reply = JSON.parse(body)
        if (reply.ok) resolve(reply.result); else reject(new Error(reply.error))
      } })
      route.handler(req, res)
    })
  }
  const oldCwd = join(dir, 'OldProject')
  const targetCwd = join(dir, '新项目')
  const oldKey = oldCwd.replace(/[\\/]+$/, '').replace(/[^a-zA-Z0-9]/g, '-')
  const targetKey = targetCwd.replace(/[\\/]+$/, '').replace(/[^a-zA-Z0-9]/g, '-')
  const id = '11111111-1111-4111-8111-111111111111'
  const oldDir = join(dir, '.claude', 'projects', oldKey)
  await mkdir(join(oldDir, id, 'subagents'), { recursive: true })
  const oldFile = join(oldDir, id + '.jsonl')
  await writeFile(oldFile, [
    JSON.stringify({ type: 'system', cwd: oldCwd }),
    JSON.stringify({ type: 'user', cwd: oldCwd, message: { role: 'user', content: 'Migrate me' } }),
    JSON.stringify({ type: 'assistant', cwd: oldCwd, message: { content: 'ok' } }),
  ].join('\n'))
  await writeFile(join(oldDir, id, 'subagents', 'agent.jsonl'), JSON.stringify({ cwd: oldCwd }) + '\n')
  const result = await call('migrateSession', { agent: 'claude', path: oldFile, id, cwd: oldCwd, targetCwd })
  assert.equal(result.migrated, true)
  assert.equal(result.to, targetCwd)
  const newFile = join(dir, '.claude', 'projects', targetKey, id + '.jsonl')
  const raw = await readFile(newFile, 'utf8')
  assert.doesNotMatch(raw, /Desktop\\\\OldProject/i)
  assert.ok(raw.includes(JSON.stringify(targetCwd).slice(1, -1)))
  assert.equal(await stat(oldFile).then(() => true, () => false), false)
  assert.ok(await stat(join(dir, '.claude', 'projects', targetKey, id, 'subagents', 'agent.jsonl')))
  const listed = await call('sessions', { agent: 'claude' })
  const item = listed.items.find(entry => entry.id === id)
  assert.equal(item?.cwd, targetCwd)
  await assert.rejects(call('migrateSession', { agent: 'claude', path: oldFile, targetCwd }), /不存在|删除/)
})
