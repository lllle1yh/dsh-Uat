const defaults = [
  { id:'codex-desktop', name:'Codex 桌面端' },
  { id:'doubao', name:'豆包电脑版' },
  { id:'cc-switch', name:'CC Switch' },
]
const builtins = new Map(defaults.map(item => [item.id, item]))
const custom = id => typeof id === 'string' && /^app:[0-9a-f]{64}$/.test(id)
const key = 'canvas-v1'

function savedPins(raw) {
  try {
    const rows = JSON.parse(raw)
    const result = new Map()
    for (const item of rows) {
      if (!item || !item.name || typeof item.name !== 'string') continue
      if (builtins.has(item.id)) result.set(item.id, builtins.get(item.id))
      else if (custom(item.id)) result.set(item.id, { id:item.id, name:item.name.slice(0,160) })
    }
    return [...result.values()]
  } catch { return defaults }
}

function normalized(item) {
  const filename = item.path?.split(/[\\/]/).at(-1)?.toLowerCase()
  let id
  if (item.manual) return item
  if (filename === 'doubao.exe') id = 'doubao'
  if (filename === 'cc-switch.exe') id = 'cc-switch'
  if (filename === 'chatgpt.exe' && /[\\/]OpenAI\.Codex_/i.test(item.path)) id = 'codex-desktop'
  return id ? { ...item, libraryId:item.id, ...builtins.get(id) } : item
}

export function createCanvas({request,read,save}) {
  const listeners = new Set()
  let closed = false, expires = 0, generation = 0
  let state = { pins: savedPins(read(key)), items:[], busy:false, picking:false, error:'', ready:false }
  function patch(change) {
    if (closed) return
    state = { ...state, ...change }
    if (change.pins) save(key, JSON.stringify(change.pins.map(({id,name}) => ({id,name}))))
    for (const cb of listeners) cb()
  }
  function pin(item) {
    if (!item || item.available === false || (!builtins.has(item.id) && !custom(item.id))) return
    if (state.pins.some(p => p.id === item.id)) return
    patch({ pins: [...state.pins,{id:item.id,name:item.name}] })
  }
  async function load(refresh = false) {
    if (closed || state.busy || state.picking || !refresh && Date.now() < expires) return
    const token = ++generation
    patch({busy:true,error:''})
    try {
      const result = await request('appLibrary',{ refresh })
      if (token !== generation || closed) return
      const rows = new Map()
      for (const entry of result.items) {
        const item = normalized(entry)
        if (!rows.has(item.id) || item.available) rows.set(item.id,item)
      }
      expires = Date.now() + 120000
      patch({ items:[...rows.values()], ready:true, busy:false, error:result.warning || '' })
    } catch (e) {
      patch({busy:false,error:/unknown method/i.test(e.message) ? '本机应用库尚未加载，请刷新' : e.message})
    }
  }
  return {
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    snapshot: () => state,
    pin, load,
    unpin(id) { patch({ pins: state.pins.filter(p => p.id !== id) }) },
    move(from, to) {
      const pins = state.pins.slice()
      const i = pins.findIndex(p => p.id === from)
      const j = pins.findIndex(p => p.id === to)
      if (i < 0 || j < 0 || i === j) return
      pins.splice(j,0,...pins.splice(i,1))
      patch({pins})
    },
    async pick() {
      if (state.picking || state.busy || closed) return
      patch({picking:true,error:''})
      try {
        const row = await request('appImport')
        if (!row || closed) return
        const item = normalized(row)
        patch({items:[item,...state.items.filter(p => p.id !== item.id)]})
        pin(item)
        return item
      } catch(e) { patch({error:e.message}) }
      finally { patch({picking:false}) }
    },
    async forget(id) {
      const target = state.items.find(p=>p.id===id && p.manual)
      if (!target || state.picking || state.busy) return
      patch({picking:true,error:''})
      try {
        const result = await request('appForget',{id})
        if (!result?.removed) throw Error('导入记录未移除，请刷新')
        patch({pins:state.pins.filter(p=>p.id!==id),items:state.items.filter(p=>p.id!==id)})
        expires = 0
      } catch(e) { patch({error:e.message}) }
      finally { patch({picking:false}) }
    },
    invalidate() { expires = 0 },
    dispose() { closed=true; listeners.clear() },
  }
}
