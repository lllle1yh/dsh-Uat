import React, { useEffect, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Check, Pencil, Plus, Search, Trash2 } from 'lucide-react'

function AgentForm({ workspace, row, back }) {
  const [form, setForm] = useState(() => ({
    id: row.id, label: row.label || '', command: row.command || '',
    args: row.args?.join(' ') || '', resume: row.resume?.join(' ') || '', homepage: row.homepage || '',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try { await workspace.saveAgent(form); back(true) }
    catch (e) { setError(e.message); setBusy(false) }
  }
  const field = (key, name, hint, required = false) => <label>{name}
    <input required={required} disabled={busy} value={form[key]} autoFocus={key === 'label'}
      placeholder={hint} onChange={event => setForm({ ...form, [key]:event.target.value })}/>
  </label>
  return <form className="ah-agent-form ah-app-scroll" onSubmit={submit}>
    <button type="button" disabled={busy} onClick={() => back(false)}><ArrowLeft size={15}/>返回列表</button>
    {field('label','名称','My Agent',true)}
    {field('command','命令或程序路径','my-agent',true)}
    {field('args','启动参数','--model demo')}
    {field('resume','续聊参数','--resume {id}')}
    {field('homepage','官网','https://')}
    {error && <span role="alert">{error}</span>}
    <button type="submit" className="ah-catalog-primary" disabled={busy || !form.command.trim() || !form.label.trim()}>
      <Check size={15}/>{busy ? '保存中…' : row.id ? '保存修改' : '添加智能体'}
    </button>
  </form>
}

export function AgentCatalog({ workspace, items, busy, Row }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  useEffect(() => { void workspace.refresh() }, [workspace])
  const [query,setQuery] = useState('')
  const [filter,setFilter] = useState('all')
  const [edit,setEdit] = useState(null)
  const [expanded,setExpanded] = useState(workspace.apps.snapshot().focus)
  const [removing,setRemoving] = useState('')
  const [error,setError] = useState('')
  const custom = state.agentList.filter(agent => agent.custom).map(agent => ({
    ...agent, name:agent.label, installed:agent.available, kind:'cli', path:agent.location,
    source:'自定义', officialUrl:agent.homepage, reason:agent.available ? '' : '未找到命令，请检查路径',
  }))
  const all = [...items.map(item => {
    const meta = state.agentList.find(a => a.id === item.id)
    if (meta?.available && !item.installed) {
      return { ...item, command:meta.command, installed:true, path:meta.location, canInstall:false, canUpdate:false }
    }
    return { ...item, command:meta?.command }
  }), ...custom]
  const filters = { all: '全部', local: '已安装', more: '可安装', custom: '自定义' }
  const matching = all.filter(item => {
    const match = { all:true, local:item.installed, more:!item.installed && item.canInstall, custom:item.custom }
    return match[filter] && [item.name,item.id,item.command,item.path].some(s => s?.toLowerCase().includes(query.trim().toLowerCase()))
  })
  async function remove(row) {
    if (removing !== row.id) { setRemoving(row.id); return }
    try { await workspace.deleteAgent(row.id); setRemoving('') }
    catch (e) { setError(e.message) }
  }
  if (edit) return <AgentForm workspace={workspace} row={edit} back={saved => {
    if (saved) { setFilter('custom'); setQuery('') }
    setEdit(null)
  }}/>
  return <>
    <div className="ah-catalog-tools">
      <label><Search size={15}/><input type="search" aria-label="搜索智能体" placeholder="搜索智能体或命令" value={query}
        onChange={e => setQuery(e.target.value)}/></label>
      <button className="ah-catalog-primary" disabled={!state.agentApi} title={state.agentApi ? "添加自定义智能体" : "请刷新或升级插件宿主"} onClick={() => setEdit({})}><Plus size={15}/>自定义</button>
    </div>
    <div className="ah-catalog-tabs" role="group" aria-label="筛选智能体">
      {Object.entries(filters).map(([key,name]) => <button key={key} aria-pressed={key===filter}
        onClick={() => { setFilter(key); setRemoving('') }}>{name}</button>)}
    </div>
    {error && <div className="ah-app-feedback" role="alert">{error}</div>}
    <div className="ah-app-scroll">
      {[['本机智能体',r => r.installed],['热门智能体',r => !r.installed && !r.custom],['命令不可用',r => r.custom && !r.installed]].map(([name,test]) => {
        const rows = matching.filter(test)
        return rows.length ? <section key={name}>
          <h3>{name} · {rows.length}</h3>
          {rows.map(row => <Row key={row.id} item={row} workspace={workspace} busy={busy}
            expanded={expanded===row.id} toggle={() => setExpanded(row.id===expanded ? '' : row.id)}
            customActions={row.custom && <>
              {state.agentEdit && <button title="编辑" aria-label={'编辑 '+row.name} onClick={() => setEdit(row)}><Pencil size={14}/></button>}
              <button title="移除" aria-label={'移除 '+row.name} onClick={() => remove(row)}>
                {removing===row.id ? '确认移除' : <Trash2 size={14}/>}
              </button>
            </>}/>)}
        </section> : null
      })}
      {!matching.length && !busy && <p className="ah-catalog-empty">{query ? '没有匹配的智能体' : '暂无智能体'}</p>}
    </div>
  </>
}
