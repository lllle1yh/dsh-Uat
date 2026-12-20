import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, ChevronRight, Folder, FolderOpen, GripVertical, History, Pencil, Plus, RefreshCw, Search, Settings, ShieldAlert, Star, X } from 'lucide-react'
import { Brand, labels } from './brand.jsx'
import { basename } from './workspace.js'
import { keyOf, recentGroups } from './projects.js'

const fallbackAgents = [
  { id: 'claude', label: 'Claude Code', sessions: true, installable: true },
  { id: 'codex', label: 'Codex', sessions: true, installable: true },
]

import { sessionTrigger } from './session-menu.jsx'
import { TrashDialog } from './trash-dialog.jsx'
import { SettingsDialog } from './settings-dialog.jsx'
import { localizeMessage } from './i18n.js'

export function Tool({ icon: Icon, label, className = '', ...props }) {
  return <button type="button" className={'ah-tool ' + className} title={label} aria-label={label} {...props}><Icon size={16}/></button>
}

function age(time, lang = 'zh') {
  const minutes = Math.floor((Date.now() - time) / 60000)
  const en = lang === 'en'
  if (minutes < 1) return en ? 'just now' : '刚刚'
  if (minutes < 60) return en ? minutes + 'm ago' : minutes + ' 分钟前'
  if (minutes < 1440) return en ? Math.floor(minutes / 60) + 'h ago' : Math.floor(minutes / 60) + ' 小时前'
  if (minutes < 43200) return en ? Math.floor(minutes / 1440) + 'd ago' : Math.floor(minutes / 1440) + ' 天前'
  return new Date(time).toLocaleDateString(en ? 'en-US' : 'zh-CN', { month: 'short', day: 'numeric' })
}

function ProjectPicker({ workspace, cwd, projects = [], lang = 'zh' }) {
  const en = lang === 'en'
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  function edit() { setDraft(cwd); setEditing(true) }
  async function pick() {
    const picker = window.__DSH_DIRECTORY_PICKER__
    const { provider } = workspace.snapshot().filters
    setError('')
    try {
      const value = picker?.pick ? await picker.pick() : await workspace.ctx.uiWorkspace.pickDirectory()
      if (typeof value === 'string' && value.trim()) { workspace.project(value, provider); setEditing(false) }
    } catch {
      edit()
      setError(en ? 'Directory picker unavailable; enter a path manually' : '目录选择器不可用，请输入路径')
    }
  }
  return <div className="ah-project">
    {editing ? <form className="ah-path-edit" onSubmit={event => {
      event.preventDefault()
      if (draft.trim()) { workspace.project(draft); setEditing(false); setError('') }
    }}>
      <input autoFocus aria-label={en ? 'Project path' : '项目路径'} placeholder={en ? 'Project path' : '项目路径'} value={draft} onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); setError('') } }}/>
      <button className="ah-tool" type="submit" aria-label={en ? 'Apply path' : '应用路径'} disabled={!draft.trim()}><Check size={16}/></button>
      <Tool icon={X} label={en ? 'Cancel editing' : '取消修改'} onClick={() => { setEditing(false); setError('') }}/>
    </form> : <>
      <button className="ah-project-name" title={cwd || (en ? 'Choose project folder' : '选择项目目录')} onClick={pick}>
        <FolderOpen size={21} /><span className="ah-cut">{basename(cwd) || (en ? 'Choose project folder' : '选择项目目录')}</span><ChevronDown size={16}/>
      </button>
      <button className="ah-path" title={en ? 'Edit project path' : '编辑项目路径'} onClick={edit}>
        <span className="ah-cut" dir="ltr">{cwd || (en ? 'Enter directory path' : '输入目录路径')}</span><Pencil size={12}/>
      </button>
      <select className="ah-project-select" aria-label={en ? 'Select project' : '选择项目'} title={en ? 'Choose from known projects' : '从已知项目中选择'}
        value={cwd || ''} onChange={event => { if (event.target.value) workspace.project(event.target.value) }}>
        {!cwd && <option value="">{en ? 'Select project…' : '选择项目…'}</option>}
        {projects.map(path => <option key={path} value={path}>{basename(path) || path} · {path}</option>)}
      </select>
    </>}
    {error && <div role="alert">{error}</div>}
  </div>
}

function Group({ items, selected, workspace, onOpen, agents, searching, duplicate, sort, expanded, selecting, picked, toggle, lang = 'zh', labels: agentLabels }) {
  const en = lang === 'en'
  const tipLabels = agentLabels || labels
  const [showAll, setShowAll] = useState(false)
  const { cwd, project } = items[0]
  const key = keyOf(cwd)
  const visible = searching || showAll ? items : items.slice(0, selected ? 6 : 3)
  const name = duplicate ? cwd : basename(cwd) || project || (en ? 'Unassigned project' : '未关联项目')
  const summary = <><Folder size={15}/><span className="ah-cut">{name}</span><span className="ah-count">{items.length}</span></>
  return <section className="ah-group" {...sort?.target}>
    <div className="ah-group-top">
      {searching ? <span className="ah-match-project" title={cwd}>{summary}</span> : <>
        <Tool icon={GripVertical} className="ah-grip" label={(en ? 'Move project ' : '移动项目 ') + name} {...sort.handle}/>
        <button className="ah-group-toggle" aria-expanded={expanded} title={cwd} onClick={() => workspace.toggleGroup(key)}>
          {expanded ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}{summary}
        </button>
      </>}
      {selected ? <span className="ah-current">{en ? 'Current project' : '当前项目'}</span> : cwd &&
        <Tool icon={FolderOpen} label={(en ? 'Switch to ' : '切换到 ') + cwd} onClick={() => workspace.project(cwd)}/>}
    </div>
    {(searching || expanded) && visible.map(item => {
      const available = agents[item.agent] !== false && item.cwd
      const tip = !item.cwd ? (en ? 'Missing original working directory' : '缺少原始工作目录') : !available ? (tipLabels[item.agent] || item.agent) + (en ? ' not installed' : ' 未安装') : (tipLabels[item.agent] || item.agent) + ' · ' + item.title
      const key = item.agent + ':' + item.id
      const checked = selecting && picked.has(key)
      return <button className="ah-record" key={key} title={tip} aria-label={(tipLabels[item.agent] || item.agent) + ' · ' + item.title}
        disabled={!selecting && !available} aria-pressed={selecting ? checked : undefined} data-selected={checked || undefined}
        {...(selecting ? {} : sessionTrigger(workspace, item))}
        onClick={() => selecting ? toggle(item) : onOpen({ ...item, resumeId: item.id })}>
        {selecting && <span className="ah-check" data-checked={checked || undefined} aria-hidden="true">{checked ? '✓' : ''}</span>}
        <Brand agent={item.agent} size={21}/><span className="ah-cut">{item.title}</span>
        <span className="ah-agent-label">{tipLabels[item.agent] || item.agent}</span><time>{age(item.updatedAt, lang)}</time>
        {!selecting && <ArrowUpRight size={15} className="ah-enter"/>}
      </button>
    })}
    {expanded && items.length > visible.length &&
      <button className="ah-more" onClick={() => setShowAll(true)}>{en ? (items.length - visible.length) + ' more sessions' : '另有 ' + (items.length - visible.length) + ' 条会话'} <ChevronDown size={13}/></button>}
  </section>
}

function PresetPicker({ agent, workspace, state }) {
  const entry = state.launchConfigs?.[agent]
  const presets = entry?.presets || []
  if (!presets.length) return null
  const activeId = entry.activeId || ''
  const active = presets.find(item => item.id === activeId)
  const lang = state.language === 'en'
  return <div className="ah-profile ah-preset-pick" data-danger={active?.dangerous || undefined}>
    <span>{lang ? 'Preset' : '启动预设'}{active?.dangerous && <ShieldAlert size={11}/>}</span>
    <select aria-label={labels[agent] + (lang ? ' launch preset' : ' 启动预设')} value={activeId}
      title={active?.dangerous ? (lang ? 'Warning: this preset may skip confirmations or expand permissions.' : '注意：该预设可能跳过确认或放开权限') : (lang ? 'Extra arguments and environment variables for new terminals' : '新启动终端追加的参数和环境变量')}
      onChange={event => workspace.setActivePreset(agent, event.target.value)}>
      <option value="">{lang ? 'Default' : '默认启动'}</option>
      {presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}{preset.dangerous ? (lang ? ' · Dangerous' : ' · 危险') : ''}</option>)}
    </select>
  </div>
}

function ProfilePicker({ agent, workspace, state, cwd }) {
  const profiles = state.profiles.filter(p => p.agent === agent)
  const bound = workspace.projectProfileId?.(agent, cwd) || ''
  const selected = workspace.effectiveProfileId ? workspace.effectiveProfileId(agent, cwd) : (state.choices[agent] || '')
  const switchRows = profiles.filter(profile => !profile.local)
  const switchCurrent = switchRows.find(profile => profile.current)
  const stale = selected && !profiles.some(p => p.id === selected && p.available)
  const lang = state.language === 'en'
  return <div className="ah-profile">
    <span>{lang ? 'Provider' : '服务商'}{bound && <em className="ah-bound-tag" title={lang ? 'Bound to the current project' : '已绑定当前项目'}>{lang ? 'project' : '项目绑定'}</em>}</span>
    <select aria-label={labels[agent] + (lang ? ' provider' : ' 服务商')} value={selected}
      title={lang ? 'Use existing login keeps CLI config. Provider changes apply to terminals started afterwards.' : '使用原有登录会沿用 CLI 自身配置。选择服务商只影响之后打开的终端。'} disabled={state.loadingProfiles}
      onChange={event => { const id = event.target.value; if (bound) workspace.bindProjectProfile(agent, cwd, id); else workspace.chooseProfile(agent, id) }}>
      <option value="">{switchRows.length ? (lang ? 'Follow current config' : '跟随当前配置') : (lang ? 'Use existing login' : '使用原有登录')}{switchCurrent ? ' · CC Switch: ' + switchCurrent.name : ''}</option>
      {stale && <option value={selected} disabled>{lang ? 'Unavailable, please reselect' : '配置不可用，请重选'}</option>}
      {[true, false].map(local => {
        const rows = profiles.filter(p => !!p.local === local && (!stale || p.id !== selected))
        return rows.length ? <optgroup key={String(local)} label={local ? (lang ? 'Local profiles' : '本地配置') : 'CC Switch'}>
          {rows.map(p => <option value={p.id} key={p.id} disabled={!p.available || p.needsKey}>
            {p.name}{p.current ? (lang ? ' · current' : ' · 当前') : ''}{p.needsKey ? (lang ? ' · API key required' : ' · 需重填密钥') : !p.available ? (lang ? ' · proxy/login required' : ' · 不支持直连') : ''}
          </option>)}
        </optgroup> : null
      })}
    </select>
    <button type="button" className="ah-manage" onClick={() => workspace.manageProviders(agent)}>{lang ? 'Providers' : '管理服务商'}</button>
    <Tool icon={RefreshCw} label={(lang ? 'Refresh ' : '刷新 ') + labels[agent] + (lang ? ' profiles' : ' 配置')} disabled={state.loadingProfiles}
      className={state.loadingProfiles ? 'ah-refreshing' : ''} onClick={() => workspace.refreshProfiles()}/>
  </div>
}

function highlightText(text, terms) {
  if (!text || !terms.length) return text
  const escaped = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean)
  if (!escaped.length) return text
  const parts = String(text).split(new RegExp('(' + escaped.join('|') + ')', 'gi'))
  if (parts.length === 1) return text
  return parts.map((part, index) => index % 2 === 1 ? <mark key={index}>{part}</mark> : part)
}

export function Launcher({ workspace, state, open, drawer }) {
  const lang = state.language === 'en' ? 'en' : 'zh'
  const en = lang === 'en'
  const t = (zh, text) => en ? text : zh
  const { cwd, agents, history, errors, previous, busy } = state
  const updateAvailable = !!state.pluginUpdateInfo?.updateAvailable
  const agentList = state.agentList?.length ? state.agentList : fallbackAgents
  const { query, local, named, provider } = state.filters
  const search = useRef(null)
  const drag = useRef(null)
  const [drop, setDrop] = useState(null)
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState(() => new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [batchBusy, setBatchBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [contentSearch, setContentSearch] = useState({ query: '', loading: false, items: [], total: 0, truncated: false, error: '' })
  const [trashOpen, setTrashOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const searchSeq = useRef(0)
  useEffect(() => {
    const text = query.trim()
    const seq = ++searchSeq.current
    if (!text) {
      setContentSearch({ query: '', loading: false, items: [], total: 0, truncated: false, error: '' })
      return
    }
    setContentSearch(current => ({ ...current, query: text, loading: true, error: '' }))
    const timer = setTimeout(async () => {
      try {
        const result = await workspace.searchSessions(text, 40)
        if (seq !== searchSeq.current) return
        setContentSearch({ query: text, loading: false, items: Array.isArray(result.items) ? result.items : [],
          total: Number(result.total) || 0, truncated: Boolean(result.truncated), error: '' })
      } catch (error) {
        if (seq !== searchSeq.current) return
        setContentSearch({ query: text, loading: false, items: [], total: 0, truncated: false,
          error: /unknown method/i.test(error?.message || '') ? t('宿主尚未更新，请刷新或重启 DSH 后重试', 'Host is outdated; refresh or restart DSH and retry') : localizeMessage(String(error?.message || error), lang) })
      }
    }, 320)
    return () => clearTimeout(timer)
  }, [query, workspace])
  function exitSelect() { setSelecting(false); setPicked(new Set()); setConfirmDelete(false) }
  function toggleItem(item) {
    const key = item.agent + ':' + item.id
    setPicked(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
    setConfirmDelete(false)
  }
  function runBatch(changes) {
    if (!picked.size) return
    workspace.batchSessions([...picked], changes)
    setNotice(t('已处理 ' + picked.size + ' 条会话', 'Updated ' + picked.size + ' session(s)'))
    exitSelect()
  }
  async function runDelete() {
    if (!picked.size || batchBusy) return
    setBatchBusy(true)
    try {
      const items = history.filter(item => picked.has(item.agent + ':' + item.id))
      const result = await workspace.deleteSessions(items)
      if (result.errors?.length) setNotice(result.errors.join(t('；', '; ')))
      else { setNotice(t('已删除 ' + result.deleted + ' 条会话', 'Deleted ' + result.deleted + ' session(s)')); exitSelect() }
    } finally { setBatchBusy(false); setConfirmDelete(false) }
  }
  const available = agentList.filter(agent => agent.available !== false)
  const knownProjects = useMemo(() => {
    const seen = new Set()
    const list = []
    if (cwd) { seen.add(cwd); list.push(cwd) }
    for (const item of history) {
      if (!item.cwd || seen.has(item.cwd)) continue
      seen.add(item.cwd)
      list.push(item.cwd)
    }
    return list
  }, [history, cwd])
  const { order, expanded } = state.projects
  const groups = useMemo(() => recentGroups(history, { query, provider, cwd, local, named }, order),
    [history, query, provider, cwd, local, named, order])
  const names = groups.map(([,items]) => basename(items[0].cwd))
  const searching = Boolean(query.trim())
  const previousTabs = previous.filter(tab => !provider || tab.agent === provider)
  function endDrag() { drag.current = null; setDrop(null) }
  function sortProps(key, index) {
    function destination(event) {
      const rect = event.currentTarget.getBoundingClientRect()
      return event.clientY >= rect.top + rect.height / 2
    }
    return {
      handle: {
        draggable: true, disabled: groups.length < 2,
        onDragStart(event) {
          drag.current = key
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('application/x-dsh-uat-project', 'move')
          event.dataTransfer.setDragImage(event.currentTarget.parentElement, 12, 16)
        },
        onDragEnd: endDrag,
        onKeyDown(event) {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          event.stopPropagation()
          const after = event.key === 'ArrowDown'
          const target = groups[index + (after ? 1 : -1)]
          if (!target) return
          const grip = event.currentTarget
          workspace.moveGroup(key, target[0], after)
          requestAnimationFrame(() => {
            if (grip.isConnected) { grip.focus(); grip.scrollIntoView({ block: 'nearest' }) }
          })
        },
      },
      target: {
        'data-drop': drop?.key === key ? (drop.after ? 'after' : 'before') : undefined,
        onDragOver(event) {
          if (drag.current === null) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          if (drag.current === key) return setDrop(null)
          const after = destination(event)
          if (drop?.key !== key || drop.after !== after) setDrop({ key, after })
        },
        onDragLeave(event) {
          if (!event.currentTarget.contains(event.relatedTarget)) setDrop(null)
        },
        onDrop(event) {
          if (drag.current === null) return
          event.preventDefault()
          workspace.moveGroup(drag.current, key, destination(event))
          endDrag()
        },
      },
    }
  }
  function navigateResults(event) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.altKey || event.metaKey || event.ctrlKey) return
    const input = search.current
    const inSearch = event.target === input
    if (!inSearch && !event.target.matches('.ah-group .ah-record')) return
    if (event.key === 'Escape' && query) {
      event.stopPropagation()
      workspace.filter({ query: '' })
      input.focus()
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) return
    if (event.key === 'Enter' && (!inSearch || !searching || event.repeat)) return
    // Only navigate visible, enabled results, in the same order as the project groups.
    const rows = [...event.currentTarget.querySelectorAll('.ah-group .ah-record:enabled')]
    if (!rows.length) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Enter') return rows[0].click()
    const index = rows.indexOf(event.target)
    const next = event.key === 'ArrowDown' ? index + 1 : (inSearch ? rows.length - 1 : index - 1)
    const target = rows[next] || input
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'nearest' })
  }
  return <div className={'ah-launcher' + (drawer ? ' ah-drawer' : '')} onKeyDown={navigateResults}>
    <ProjectPicker key={provider} workspace={workspace} cwd={cwd} projects={knownProjects} lang={lang}/>
    <div className="ah-agent-heading"><strong>{t('智能体', 'Agents')}{updateAvailable && <i className="ah-red-dot" title={t('发现插件新版本', 'Plugin update available')} aria-label={t('发现插件新版本', 'Plugin update available')}/>}</strong><span>{available.length}</span>
      <span className="ah-agent-tools">
        <button className="ah-link" type="button" title={t('打开设置', 'Open settings')} onClick={() => setSettingsOpen(true)}><Settings size={14}/>{t('设置', 'Settings')}{updateAvailable && <i className="ah-red-dot ah-red-dot-btn" title={t('发现插件新版本', 'Plugin update available')}/>}</button>
        <button className="ah-link" type="button" onClick={() => workspace.apps.agents()}><Plus size={15}/>{t('管理智能体', 'Manage agents')}</button>
      </span>
    </div>
    {!available.length && <button className="ah-command" type="button" onClick={() => workspace.apps.agents()}>{t('安装或添加智能体', 'Install or add an agent')}</button>}
    <div className="ah-launch-buttons">
      {(provider ? [provider] : available.map(item => item.id)).map(agent => {
        const meta = agentList.find(item => item.id === agent)
        const missing = agents[agent] === false || (meta && meta.available === false)
        const installable = meta?.installable !== false
        return <div key={agent} className="ah-start">
          <button className="ah-launch" disabled={(!cwd && !missing) || (missing && !installable)}
          onClick={() => missing ? installable && workspace.apps.show(agent) : open({ agent, cwd })}
          title={missing ? (installable ? t('在应用中心安装 ', 'Install in App Center: ') + (labels[agent] || agent) : t('未找到命令：', 'Command not found: ') + (labels[agent] || agent)) : !cwd ? t('请先选择项目目录', 'Choose a project folder first') : t('新建 ', 'New ') + (labels[agent] || agent) + t(' 会话', ' session')}>
          <Brand agent={agent} size={drawer ? 24 : 34}/><span className="ah-cut">{labels[agent] || agent}</span>
          {missing ? <small>{installable ? t('去安装', 'Install') : t('未安装', 'Not installed')}</small> : <Plus size={17}/>}
          </button>
          {['claude', 'codex', 'opencode', 'pi', 'qwen'].includes(agent) && <ProfilePicker agent={agent} workspace={workspace} state={state} cwd={cwd}/>}
          <PresetPicker agent={agent} workspace={workspace} state={state}/>
        </div>
      })}
    </div>
    {state.profileError && <div className="ah-profile-error" role="alert">{localizeMessage(state.profileError)}</div>}
    {previousTabs.length > 0 && <div className="ah-previous">
      <div className="ah-section"><History size={15}/>{t('上次打开', 'Recently opened')}<span className="ah-space"/>
      <Tool label={t('清除上次打开列表', 'Clear recently opened')} icon={X} onClick={() => workspace.forget(provider)}/></div>
      {previousTabs.map((item, i) => <button className="ah-record" key={i} disabled={agents[item.agent] === false}
        title={item.cwd} onClick={() => open(item, null, item)}>
        <Brand agent={item.agent}/><span className="ah-cut">{item.title}</span>
        <time>{item.resumeId ? t('续聊', 'Resume') : t('重新启动', 'Restart')}</time><ArrowUpRight size={14}/>
      </button>)}
    </div>}
    <div className="ah-section">{t('最近会话', 'Recent sessions')}<span className="ah-space"/>
      <button type="button" className="ah-link" onClick={() => setTrashOpen(true)}>{t('回收站', 'Trash')}</button>
      {history.length > 0 && <button type="button" className="ah-link" onClick={() => selecting ? exitSelect() : setSelecting(true)}>{selecting ? t('完成', 'Done') : t('多选', 'Select')}</button>}
      <Tool icon={RefreshCw} label={t('刷新会话', 'Refresh sessions')} disabled={busy} className={busy ? 'ah-refreshing' : ''} onClick={() => workspace.refresh(true)}/>
    </div>
    {selecting && <div className="ah-batch-bar">
      <span>{t('已选 ' + picked.size + ' 项', picked.size + ' selected')}</span><span className="ah-space"/>
      <button type="button" className="ah-link" disabled={!picked.size || batchBusy} onClick={() => runBatch({ archived: true })}>{t('归档', 'Archive')}</button>
      <button type="button" className="ah-link" disabled={!picked.size || batchBusy} onClick={() => runBatch({ pinned: true })}>{t('置顶', 'Pin')}</button>
      <button type="button" className="ah-link ah-danger-link" disabled={!picked.size || batchBusy}
        onClick={() => confirmDelete ? void runDelete() : setConfirmDelete(true)}>{confirmDelete ? t('确认删除 ' + picked.size + ' 项', 'Confirm delete ' + picked.size) : t('删除', 'Delete')}</button>
      {confirmDelete && <button type="button" className="ah-link" onClick={() => setConfirmDelete(false)}>{t('取消', 'Cancel')}</button>}
    </div>}
    {notice && <div className="ah-batch-note" role="status">{notice}</div>}
    <div className="ah-filters">
      <select className="ah-filter-agent" aria-label={t('按智能体筛选会话', 'Filter sessions by agent')} title={t('按智能体筛选下方会话', 'Filter sessions below by agent')}
        value={provider} onChange={event => workspace.setProviderFilter(event.target.value)}>
        <option value="">{t('全部智能体', 'All agents')}</option>
        {available.map(item => <option key={item.id} value={item.id}>{labels[item.id] || item.label || item.id}</option>)}
        {provider && !available.some(item => item.id === provider) && <option value={provider}>{labels[provider] || provider}</option>}
      </select>
      <div className="ah-query"><Search size={15}/>
        <input ref={search} type="text" aria-label={t('搜索会话或项目', 'Search sessions or projects')} placeholder={t('搜索会话、项目或对话内容', 'Search sessions, projects or messages')} value={query}
          onChange={e => workspace.filter({ query: e.target.value })}/>
        {query && <Tool icon={X} label={t('清空搜索', 'Clear search')} onClick={() => { workspace.filter({ query: '' }); search.current.focus() }}/>}
      </div>
      <div className="ah-toggles">
        <Tool label={t('仅当前项目', 'Current project only')} icon={Folder} aria-pressed={local} disabled={!cwd} onClick={() => workspace.filter({ local: !local })}/>
        <Tool label={t('仅已命名会话', 'Named sessions only')} icon={Star} aria-pressed={named} onClick={() => workspace.filter({ named: !named })}/>
      </div>
    </div>
    {errors.map((error, i) => <div className="ah-error" key={i} role="alert">{localizeMessage(error)}</div>)}
    {query.trim() && <section className="ah-search-results" aria-label={t('对话内容匹配', 'Message matches')}>
      <div className="ah-search-head"><Search size={14}/><strong>{t('对话内容匹配', 'Message matches')}</strong>
        <span>{contentSearch.loading ? t('搜索中…', 'Searching…') : contentSearch.error ? '' : contentSearch.total > 0 ? contentSearch.total + t(' 条', ' matches') + (contentSearch.truncated ? t('（显示前 ' + contentSearch.items.length + ' 条）', ' (showing first ' + contentSearch.items.length + ')') : '') : t('无匹配', 'No matches')}</span>
      </div>
      {contentSearch.error && <div className="ah-search-error" role="alert">{contentSearch.error}</div>}
      {contentSearch.items.map(item => {
        const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
        return <button type="button" className="ah-record ah-search-item" key={item.agent + ':' + item.id}
          title={item.agent + ' · ' + item.title + '\n' + item.cwd}
          onClick={() => open({ agent: item.agent, cwd: item.cwd, title: item.title, resumeId: item.id })}>
          <Brand agent={item.agent} size={21}/>
          <span className="ah-search-body">
            <span className="ah-search-title"><span className="ah-cut">{highlightText(item.title, terms)}</span><em>{labels[item.agent] || item.agent}</em></span>
            <small className="ah-search-snippet">{highlightText(item.snippet || '', terms)}</small>
          </span>
          <span className="ah-search-meta">{item.matches ? item.matches + t(' 处', ' hits') : ''}{item.updatedAt ? <time>{age(item.updatedAt, lang)}</time> : null}</span>
          <ArrowUpRight size={15} className="ah-enter"/>
        </button>
      })}
    </section>}
    {groups.map(([key, items], i) => <Group key={key} items={items} agents={agents} selected={key === keyOf(cwd)}
      expanded={expanded.includes(key)} sort={searching ? null : sortProps(key, i)}
      searching={searching} workspace={workspace} onOpen={open} duplicate={names.indexOf(names[i]) !== names.lastIndexOf(names[i])}
      selecting={selecting} picked={picked} toggle={toggleItem} lang={lang}/>)}
    {!groups.length && <div role="status" className="ah-empty">{busy ? t('正在读取会话…', 'Loading sessions…') : query || named || local ? t('没有符合条件的会话', 'No matching sessions') : errors.length ? t('会话加载失败', 'Failed to load sessions') : t('暂无本地会话', 'No local sessions')}
      {!busy && (query || named || local) && <button className="ah-link" onClick={() => workspace.filter()}>{t('清除筛选', 'Clear filters')}</button>}
    </div>}
    {trashOpen && <TrashDialog workspace={workspace} onClose={() => setTrashOpen(false)} lang={lang}/>}
    {settingsOpen && <SettingsDialog workspace={workspace} onClose={() => setSettingsOpen(false)}/>}
  </div>
}
