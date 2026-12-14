import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '../src/canvas-model.js'

const app = { id:'app:' + 'a'.repeat(64), name:'Notebook', source:'开始菜单', path:'C:/Tools/Notebook.exe', available:true }

test('order and an intentionally empty canvas survive reload; no path saved, no launch on changes', async () => {
  let saved = null
  const requests = []
  const create = () => createCanvas({
    request: async name => { requests.push(name); return {items:[app,app,{...app,id:'app:'+'b'.repeat(64),available:false}]} },
    read:()=>saved, save:(_,value)=>{saved=value},
  })
  const canvas = create()
  assert.equal(canvas.snapshot().pins.length,3)
  await canvas.load()
  assert.equal(canvas.snapshot().items.length,2)
  canvas.pin(app)
  canvas.pin(app)
  canvas.pin(canvas.snapshot().items[1])
  canvas.move(app.id,'codex-desktop')
  assert.deepEqual(create().snapshot().pins.map(i=>i.id),[app.id,'codex-desktop','doubao','cc-switch'])
  assert.equal(saved.includes('Tools'),false)
  for (const item of canvas.snapshot().pins) canvas.unpin(item.id)
  assert.deepEqual(create().snapshot().pins,[])
  assert.deepEqual(requests,['appLibrary'])
})

test('cancelled imports do not change pins; removed manual entries do not uninstall software', async () => {
  const calls = []
  let selection = null
  const canvas = createCanvas({ read:()=> '[]',save(){}, request:async (name,args) => {
    calls.push([name,args])
    if(name==='appImport') return selection
    if(name==='appForget') return {removed:true}
    throw Error('unexpected request')
  }})
  await canvas.pick()
  assert.deepEqual(canvas.snapshot().pins,[])
  selection = {...app, manual:true}
  await canvas.pick()
  assert.equal(canvas.snapshot().pins[0].id,app.id)
  await canvas.forget(app.id)
  assert.deepEqual(canvas.snapshot().pins,[])
  assert.deepEqual(calls.at(-1),['appForget',{id:app.id}])
})

test('restored pins reject malformed IDs and failed refresh preserves previous catalog', async () => {
  let fail = false
  const canvas = createCanvas({read:()=>JSON.stringify([{id:'cmd',name:'bad'},app,app]),save(){},request:async () => {
    if(fail) throw new Error('无法读取')
    return {items:[app]}
  }})
  assert.deepEqual(canvas.snapshot().pins,[{id:app.id,name:app.name}])
  await canvas.load()
  fail = true
  await canvas.load(true)
  assert.equal(canvas.snapshot().items[0].id,app.id)
  assert.match(canvas.snapshot().error,/无法读取/)
})
