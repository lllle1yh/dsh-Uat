import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAppLibrary } from '../src/app-library.js'

const app = 'D:\\Tools\\Example App.exe'
const image = 'data:image/png;base64,fixture'
const from = paths => ({ rows: paths.map(path => ({ path, name: '示例', source: '开始菜单' })) })

async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'hangar-library-'))
  const newLib = () => createAppLibrary({
    directory, windows: true, discover: async () => from([]), choose: async () => app,
    inspect: async () => true,
    extract: async rows => Object.fromEntries(rows.map(row => [row.id, image])),
    ...options,
  })
  const lib = newLib()
  t.after(async () => {
    await lib.dispose()
    await rm(directory, { recursive: true, force: true })
  })
  return { lib, directory, newLib }
}

test('application scans coalesce, use normalized paths, and skip command-line tools and uninstallers', async t => {
  let scans = 0, images = 0
  const { lib } = await fixture(t, {
    discover: async () => {
      scans++
      return from([app, 'd:/tools/EXAMPLE APP.EXE', 'D:/Tools/cmd.exe', 'D:/Trash/Unins000.exe',
        'C:/Windows/pwsh.exe', 'E:/com/script.cmd', 'C:/example.exe --flags', '//host/share/a.exe',
        'D:/terminal.exe', 'D:/Other/Example App.exe'])
    },
    inspect: async path => !path.endsWith('terminal.exe'),
    extract: async rows => { images++; return Object.fromEntries(rows.map(row => [row.id, image])) },
  })
  const [one, two] = await Promise.all([lib.list(), lib.list()])
  assert.deepEqual(one.items, two.items)
  assert.equal(one.items.length, 2)
  assert.equal(scans, 1)
  const id = one.items.find(i => i.path === app).id
  assert.match(id, /^app:[a-f0-9]{64}$/)
  assert.equal(await lib.resolve(id), app)
  assert.equal(await lib.resolve(app), null)
  const first = await lib.icons([id, id, 'unknown'])
  assert.equal(first[id], image)
  assert.deepEqual(first, await lib.icons([id]))
  assert.equal(images, 1)
  await lib.list({ refresh: true })
  assert.equal(scans, 2)
  await assert.rejects(lib.forget(id), /手动导入/)
})

test('picker result alone controls persisted paths; missing programs cannot be resolved and remain removable', async t => {
  let picked = null, exists = true
  const { lib, directory, newLib } = await fixture(t, { choose: async () => picked, inspect: async () => exists })
  assert.equal(await lib.pick(app), null)
  picked = 'C:/Tools/Node.exe'
  await assert.rejects(lib.pick(), /桌面程序/)
  picked = app
  const row = await lib.pick('C:/ignored.exe')
  assert.equal(row.path, app)
  assert.equal(row.icon, image)
  assert.equal(row.manual, true)
  assert.equal((await lib.pick()).id, row.id)
  assert.deepEqual(JSON.parse(await readFile(join(directory, 'library-v1.json'), 'utf8')), [app])
  const restored = newLib()
  t.after(() => restored.dispose())
  assert.equal(await restored.resolve(row.id), app)
  exists = false
  assert.equal(await restored.resolve(row.id), null)
  assert.equal((await restored.list({ refresh:true })).items[0].available, false)
  await restored.forget(row.id)
  assert.deepEqual((await restored.list()).items, [])
})

test('partial failure preserves cached entries and malformed manual lists are never overwritten', async t => {
  let fail = false
  const { lib, directory } = await fixture(t, {
    discover: async () => { if (fail) throw Error('access denied'); return from([app]) },
  })
  const file = join(directory, 'library-v1.json')
  await writeFile(file, '{')
  const initial = await lib.list()
  assert.match(initial.warning, /手动导入/)
  assert.equal(initial.items.length, 1)
  await assert.rejects(lib.pick(), /手动导入/)
  assert.equal(await readFile(file, 'utf8'), '{')
  await writeFile(file, '[]')
  fail = true
  const after = await lib.list({ refresh: true })
  assert.match(after.warning, /扫描/)
  assert.equal(after.items[0].path, app)
})

test('only one file picker at a time and disposal stops new discovery', async t => {
  const pending = Promise.withResolvers()
  let openings = 0
  const { lib } = await fixture(t, { choose: () => { openings++; return pending.promise } })
  const first = lib.pick(), second = lib.pick()
  assert.equal(openings, 1)
  pending.resolve(null)
  assert.equal(await first, null)
  assert.equal(await second, null)
  await lib.dispose()
  await assert.rejects(lib.list(), /关闭/)
})
