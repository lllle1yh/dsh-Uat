import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { mkdtemp, readFile, rm } from 'node:fs/promises'

test('pasted images are validated and stored in the plugin data folder', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'a2hub-image-'))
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
  const { apply } = await import('../index.js?images')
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
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const saved = await call('saveImage', { data: 'data:image/png;base64,' + png })
  assert.ok(saved.path.startsWith(join(dir, '.dsh', 'agent-hangar', 'images')))
  assert.match(saved.path, /paste-.+\.png$/)
  const bytes = await readFile(saved.path)
  assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG')
  assert.equal(bytes.length, Buffer.from(png, 'base64').length)
  assert.equal(saved.size, bytes.length)
  assert.equal((await call('agents')).imageApi, 1)

  await assert.rejects(call('saveImage', { data: 'data:image/png;base64,' + Buffer.from('not an image').toString('base64') }), /格式/)
  await assert.rejects(call('saveImage', { data: 'data:text/plain;base64,aGk=' }), /仅支持/)
  await assert.rejects(call('saveImage', {}), /仅支持/)
  await assert.rejects(call('saveImage', { data: 'data:image/gif;base64,' + Buffer.alloc(16 * 1024 * 1024).toString('base64') }), /20 MB|格式/)
})
