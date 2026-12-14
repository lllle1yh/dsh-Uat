const flags = ['pinned', 'unread', 'archived']

export function sessionIdentity(item, tab = false) {
  const id = tab ? item.resumeId : item.id
  return {
    id: id || null,
    key: id ? item.agent + ':' + id : 'tab:' + item.id,
  }
}

function clean(value) {
  const result = {}
  if (typeof value?.title === 'string' && value.title.trim()) result.title = value.title.trim().slice(0, 160)
  for (const key of flags) if (value?.[key] === true) result[key] = true
  return result
}

export function readFlags(raw) {
  try {
    const entries = JSON.parse(raw)
    return Object.fromEntries(Object.entries(entries).filter(([key]) => /^(codex|claude|opencode):[A-Za-z0-9_-]{1,150}$/.test(key))
      .map(([key, value]) => [key, clean(value)]))
  } catch { return {} }
}

export function updateFlags(all, key, changes) {
  const next = { ...all }
  const value = clean({ ...all[key], ...changes })
  if (Object.keys(value).length) next[key] = value
  else delete next[key]
  return next
}

export function projectHistory(source, all) {
  const history = [], archived = []
  for (const item of source) {
    const meta = all[sessionIdentity(item).key]
    const row = meta?.title ? { ...item, title: meta.title, named: true } : item
    if (meta?.archived) archived.push(row)
    else history.push(row)
  }
  history.sort((a, b) => Number(!!all[sessionIdentity(b).key]?.pinned) - Number(!!all[sessionIdentity(a).key]?.pinned))
  return { history, archived }
}

export function sessionRows(items, tabs, all) {
  const active = new Set(tabs.filter(tab => tab.resumeId).map(tab => sessionIdentity(tab, true).key))
  const rows = []
  function add(item, tab) {
    const { key } = sessionIdentity(item, tab)
    if (!tab && active.has(key)) return
    const flags = all[key] || {}
    rows.push({ item, tab, key, flags })
  }
  for (const tab of tabs) add(tab, true)
  for (const item of items) add(item, false)
  rows.sort((a, b) => Number(!!b.flags.pinned) - Number(!!a.flags.pinned))
  return { visible: rows.filter(row => !row.flags.archived), archived: rows.filter(row => row.flags.archived) }
}
