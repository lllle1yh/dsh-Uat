import test from 'node:test'
import assert from 'node:assert/strict'
import { checkPluginUpdate, isNewerVersion } from '../src/plugin-update.js'

test('plugin update version comparison handles major/minor/patch and prerelease', () => {
  assert.equal(isNewerVersion('0.1.0', '0.1.1'), true)
  assert.equal(isNewerVersion('0.1.0', '0.2.0'), true)
  assert.equal(isNewerVersion('0.1.0', '0.1.0'), false)
  assert.equal(isNewerVersion('1.0.0', '0.9.9'), false)
  assert.equal(isNewerVersion('0.1.0', '0.1.1-beta.1'), true)
  assert.equal(isNewerVersion('0.1.0-beta.1', '0.1.0'), true)
})

test('plugin update check reads latest npm version and falls back to mirror', async () => {
  const seen = []
  const ok = await checkPluginUpdate({
    current: '0.1.0',
    request: async url => {
      seen.push(url)
      return { ok: true, status: 200, json: async () => ({ version: '0.1.2' }) }
    },
  })
  assert.equal(ok.latest, '0.1.2')
  assert.equal(ok.updateAvailable, true)
  assert.equal(ok.error, '')
  assert.match(seen[0], /^https:\/\/registry\.npmjs\.org\/dsh-uat\/latest$/)
  assert.equal(ok.command, 'dsh plugin --profile web update dsh-uat')

  const fallback = await checkPluginUpdate({
    current: '0.1.0',
    request: async url => {
      if (url.startsWith('https://registry.npmjs.org/')) throw new Error('offline')
      return { ok: true, status: 200, json: async () => ({ version: '0.1.0' }) }
    },
  })
  assert.equal(fallback.latest, '0.1.0')
  assert.equal(fallback.updateAvailable, false)

  const failed = await checkPluginUpdate({
    current: '0.1.0',
    request: async () => { const error = new Error('offline'); error.cause = { code: 'ENOTFOUND' }; throw error },
  })
  assert.equal(failed.latest, null)
  assert.match(failed.error, /无法连接 npm 源/)
})
