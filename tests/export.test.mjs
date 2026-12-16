import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'

test('exportSession streams transcripts larger than the normal open limit', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-export-'))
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
  const { apply } = await import('../index.js?export')
  let route
  apply({ effect(setup) { cleanup.push(setup()) }, webServer: { register(value) { route = value } }, subprocess: {} })
  function call(method, args = {}) {
    return new Promise((resolve, reject) => {
      const req = Readable.from([Buffer.from(JSON.stringify({ method, args }))])
      const res = Object.assign(new EventEmitter(), {
        writeHead() {}, end(body) {
          const reply = JSON.parse(body)
          if (reply.ok) resolve(reply.result)
          else reject(new Error(reply.error))
        },
      })
      route.handler(req, res)
    })
  }
  const folder = join(dir, '.claude', 'projects', 'demo')
  await mkdir(folder, { recursive: true })
  const file = join(folder, 'large.jsonl')
  const filler = 'x'.repeat(220 * 1024)
  const lines = [{ type: 'user', cwd: dir, message: { content: 'Large session prompt' } }]
  for (let i = 0; i < 60; i++) lines.push({ type: 'assistant', message: { content: 'Reply ' + i + ' ' + filler } })
  await writeFile(file, lines.map(line => JSON.stringify(line)).join('\n'))
  const exported = await call('exportSession', { agent: 'claude', path: file })
  assert.equal(exported.title, 'Large session prompt')
  assert.equal(exported.messages.length, 61)
  await assert.rejects(call('session', { agent: 'claude', path: file }), /too large/)
})
