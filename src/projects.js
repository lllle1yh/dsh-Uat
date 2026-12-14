export const keyOf = path => {
  const value = String(path || '').trim()
  return /^[a-z]:[\\/]|^\\\\/i.test(value)
    ? value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    : value.replace(/\/+$/, '') || value
}

export function readProjects(raw) {
  const keys = list => Array.isArray(list)
    ? [...new Set(list.filter(value => typeof value === 'string').map(keyOf))]
    : []
  let data
  try { data = JSON.parse(raw) } catch { /* start with collapsed groups */ }
  return { order: keys(data?.order), expanded: keys(data?.expanded) }
}

export function moveProject(order, history, from, to, after) {
  const full = [...new Set([...order, ...history.map(item => keyOf(item.cwd))])]
  if (from === to || !full.includes(from) || !full.includes(to)) return order
  full.splice(full.indexOf(from), 1)
  full.splice(full.indexOf(to) + Number(after), 0, from)
  return full
}

export function recentGroups(items, { query, provider, cwd, local, named }, order) {
  const needle = query.trim().toLowerCase()
  const current = keyOf(cwd)
  const groups = new Map()
  for (const item of items) {
    const key = keyOf(item.cwd)
    if (provider && item.agent !== provider || named && !item.named || local && key !== current) continue
    if (needle && !(item.title + ' ' + item.cwd + ' ' + item.project).toLowerCase().includes(needle)) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  const rank = new Map(order.map((key, index) => [key, index]))
  return [...groups].sort(([a], [b]) => (rank.get(a) ?? rank.size) - (rank.get(b) ?? rank.size))
}
