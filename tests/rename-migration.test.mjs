import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'

test('legacy data directory and install markers migrate to the dsh-uat folder', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-migrate-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  t.after(async () => {
    mock.mock.restore()
    syncBuiltinESMExports()
    await rm(dir, { recursive: true, force: true })
  })
  const legacy = join(dir, '.dsh', ['agent', 'hangar'].join('-'))
  const marker = join(legacy, 'codex-install-v1.json')
  await mkdir(join(legacy, 'tools', 'codex'), { recursive: true })
  const oldDir = join(legacy, 'tools', 'codex')
  await writeFile(marker, JSON.stringify({ dir: oldDir }))
  const { apply } = await import('../index.js?migration')
  const cleanup = []
  apply({ effect(setup) { cleanup.push(setup()) }, webServer: { register() {} }, subprocess: {} })
  t.after(async () => { while (cleanup.length) await cleanup.pop()?.() })
  const current = join(dir, '.dsh', 'dsh-uat')
  assert.equal((await stat(current)).isDirectory(), true)
  const data = JSON.parse(await readFile(join(current, 'codex-install-v1.json'), 'utf8'))
  assert.equal(data.dir, join(current, 'tools', 'codex'))
})
