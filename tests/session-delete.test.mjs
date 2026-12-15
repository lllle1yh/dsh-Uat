import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { mkdir, mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises'

test('deleteSession moves a local session file to the plugin trash and rejects other paths', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'a2hub-delete-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  let cleanup = []
  t.after(async () => {
    while (cleanup.length) await cleanup.pop()?.()
    cleanup = []
    mock.mock.restore()
    syncBuiltinESMExports()
    await rm(dir, { recursive: true, force: true })
  })
  const { apply } = await import('../index.js?delete')
  let route
  apply({
    effect(setup) { cleanup.push(setup()) },
    webServer: { register(value) { route = value } },
    subprocess: {},
  })
  function call(method, args = {}) {
    return new Promise((resolve, reject) => {
      const req = Readable.from([Buffer.from(JSON.stringify({ method, args }))])
      const res = Object.assign(new EventEmitter(), {
        writeHead() {},
        end(body) {
          const reply = JSON.parse(body)
          if (reply.ok) resolve(reply.result)
          else reject(new Error(reply.error))
        },
      })
      route.handler(req, res)
    })
  }
  const sessionDir = join(dir, '.claude', 'projects', 'demo')
  await mkdir(sessionDir, { recursive: true })
  const file = join(sessionDir, 'thread.jsonl')
  await writeFile(file, '{"type":"user","message":{"content":"hello"}}\n')
  await assert.rejects(call('deleteSession', { agent: 'opencode', path: file }), /仅支持/)
  await assert.rejects(call('deleteSession', { agent: 'claude', path: join(dir, 'outside.jsonl') }), /路径无效/)
  await assert.rejects(call('deleteSession', { agent: 'claude', path: join(sessionDir, '..', '..', 'outside.jsonl') }), /路径无效|不存在/)
  const result = await call('deleteSession', { agent: 'claude', path: file })
  assert.equal(result.deleted, true)
  await assert.rejects(stat(file))
  const trash = join(dir, '.dsh', 'agent-hangar', 'trash')
  const names = (await import('node:fs/promises')).readdir(trash)
  const entries = await names
  assert.equal(entries.length, 1)
  assert.match(entries[0], /^claude-.*-thread\.jsonl$/)
  assert.equal(await readFile(join(trash, entries[0]), 'utf8'), '{"type":"user","message":{"content":"hello"}}\n')
})
