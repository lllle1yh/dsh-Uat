import test from 'node:test'
import assert from 'node:assert/strict'
import { createAppCenter } from '../src/app-center.js'

function center(t, request) {
  const saved = new Map()
  const app = createAppCenter({ request, read: k => saved.get(k), save: (k, v) => saved.set(k, v), onChanged() {} })
  t.after(() => app.dispose())
  return app
}

test('no software methods sent to older hosts; retry and recover on host update', async t => {
  let api = 0
  const calls = []
  const app = center(t, async method => {
    calls.push(method)
    if (method === 'agents') return { softwareApi: api }
    if (method === 'softwareStatus') return null
    return { items: [{ id: 'codex' }] }
  })
  await app.load()
  assert.deepEqual(calls, ['agents'])
  assert.match(app.snapshot().error, /尚未加载/)
  api = 1
  await app.load()
  assert.equal(app.snapshot().items[0].id, 'codex')
  assert.equal(app.snapshot().error, '')
})

test('duplicate clicks cannot submit another install; closing does not cancel an active install', async t => {
  const calls = []
  const held = Promise.withResolvers()
  const app = center(t, async (method, args) => {
    calls.push([method, args])
    if (method === 'agents') return { softwareApi: 1 }
    if (method === 'softwareStatus') return null
    if (method === 'softwareList') return { items: [] }
    if (method === 'softwareStart') return held.promise
    return { id: 'codex', action:'install', status:'cancelled' }
  })
  await app.load()
  const first = app.invoke('install', 'codex', 'D:/My Apps')
  await app.invoke('install', 'codex')
  held.resolve({ id: 'codex', action: 'install', status: 'running' })
  await first
  app.hide()
  assert.equal(app.snapshot().job.status, 'running')
  assert.deepEqual(calls.filter(([m]) => m === 'softwareStart'), [
    ['softwareStart', { id:'codex', action:'install', location:'D:/My Apps' }],
  ])
  await app.invoke('cancel')
  assert.equal(app.snapshot().job.status, 'cancelled')
})
