import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, Copy, Eye, EyeOff, KeyRound, Pencil, Plus, RefreshCw, Search, Star, Trash2, X } from 'lucide-react'
import { Brand, labels } from './brand.jsx'

const preset = {
  codex: { name: 'OpenAI', endpoint: 'https://api.openai.com/v1' },
  claude: { name: 'Anthropic', endpoint: 'https://api.anthropic.com', auth: 'api-key' },
  opencode: { name: 'OpenAI 兼容', endpoint: 'https://api.openai.com/v1' },
  pi: { name: 'OpenAI 兼容', endpoint: 'https://api.openai.com/v1' },
  qwen: { name: 'OpenAI 兼容', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
}
const presetOptions = {
  claude: [
    { id: 'custom', name: '自定义' },
    { id: 'official', name: 'Anthropic', endpoint: 'https://api.anthropic.com', auth: 'api-key' },
    { id: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com/anthropic', auth: 'bearer' },
    { id: 'kimi', name: 'Kimi Code', endpoint: 'https://api.moonshot.cn/anthropic', auth: 'bearer' },
    { id: 'zhipu', name: '智谱 GLM', endpoint: 'https://open.bigmodel.cn/api/anthropic', auth: 'bearer' },
    { id: 'local', name: '本地网关', endpoint: 'http://127.0.0.1:8080', auth: 'bearer' },
  ],
  codex: [
    { id: 'custom', name: '自定义' },
    { id: 'official', name: 'OpenAI', endpoint: 'https://api.openai.com/v1', auth: 'bearer' },
    { id: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com/v1', auth: 'bearer' },
    { id: 'kimi', name: 'Kimi Code', endpoint: 'https://api.moonshot.cn/v1', auth: 'bearer' },
    { id: 'zhipu', name: '智谱 GLM', endpoint: 'https://open.bigmodel.cn/api/paas/v4', auth: 'bearer' },
    { id: 'qwen', name: 'Qwen Code', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', auth: 'bearer' },
    { id: 'local', name: '本地网关', endpoint: 'http://127.0.0.1:8080/v1', auth: 'bearer' },
  ],
  opencode: [
    { id: 'custom', name: '自定义' },
    { id: 'official', name: 'OpenAI', endpoint: 'https://api.openai.com/v1', auth: 'bearer' },
    { id: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com/v1', auth: 'bearer' },
    { id: 'kimi', name: 'Kimi Code', endpoint: 'https://api.moonshot.cn/v1', auth: 'bearer' },
    { id: 'zhipu', name: '智谱 GLM', endpoint: 'https://open.bigmodel.cn/api/paas/v4', auth: 'bearer' },
    { id: 'qwen', name: 'Qwen Code', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', auth: 'bearer' },
    { id: 'local', name: '本地网关', endpoint: 'http://127.0.0.1:8080/v1', auth: 'bearer' },
  ],
  pi: [
    { id: 'custom', name: '自定义' },
    { id: 'official', name: 'OpenAI', endpoint: 'https://api.openai.com/v1', auth: 'bearer' },
    { id: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com/v1', auth: 'bearer' },
    { id: 'kimi', name: 'Kimi Code', endpoint: 'https://api.moonshot.cn/v1', auth: 'bearer' },
    { id: 'zhipu', name: '智谱 GLM', endpoint: 'https://open.bigmodel.cn/api/paas/v4', auth: 'bearer' },
    { id: 'qwen', name: 'Qwen Code', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', auth: 'bearer' },
    { id: 'local', name: '本地网关', endpoint: 'http://127.0.0.1:8080/v1', auth: 'bearer' },
  ],
  qwen: [
    { id: 'custom', name: '自定义' },
    { id: 'official', name: 'OpenAI', endpoint: 'https://api.openai.com/v1', auth: 'bearer' },
    { id: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com/v1', auth: 'bearer' },
    { id: 'kimi', name: 'Kimi Code', endpoint: 'https://api.moonshot.cn/v1', auth: 'bearer' },
    { id: 'zhipu', name: '智谱 GLM', endpoint: 'https://open.bigmodel.cn/api/paas/v4', auth: 'bearer' },
    { id: 'qwen', name: 'Qwen Code', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', auth: 'bearer' },
    { id: 'local', name: '本地网关', endpoint: 'http://127.0.0.1:8080/v1', auth: 'bearer' },
  ],
}
const modelPattern = '[a-zA-Z0-9._:\\/\\-]{1,160}'
const starsKey = 'dsh-uat:provider-stars-v1'
const legacyStarsKey = ['dsh', ['agent', 'hangar'].join('-')].join('-') + ':provider-stars-v1'

function readStars() {
  try {
    const raw = localStorage.getItem(starsKey) ?? localStorage.getItem(legacyStarsKey)
    const ids = JSON.parse(raw || '[]')
    return new Set(ids.filter(id => typeof id === 'string'))
  } catch { return new Set() }
}

function IconButton({ label, icon: Icon, ...rest }) {
  return <button type="button" className="ah-provider-icon" aria-label={label} title={label} {...rest}>
    <Icon size={15} fill={rest['aria-pressed'] ? 'currentColor' : 'none'}/>
  </button>
}

export function ProviderDialog({ workspace }) {
  const agent = useSyncExternalStore(workspace.subscribe, () => workspace.snapshot().providerDialog)
  return agent ? <Manager key={agent} agent={agent} workspace={workspace}/> : null
}

function Editor({ workspace, agent, draft, pending, onSave, onCancel }) {
  const claude = agent === 'claude'
  const opencode = agent === 'opencode' || agent === 'pi' || agent === 'qwen'
  const [shown, setShown] = useState(false)
  const [values, setValues] = useState(draft)
  const [template, setTemplate] = useState('')
  const [models, setModels] = useState([])
  const [fetching, setFetching] = useState(false)
  const [fetchNote, setFetchNote] = useState(null)
  const keyRef = useRef(null)
  const listId = 'ah-provider-models-' + agent
  const needsKey = !draft.id || draft.endpoint !== values.endpoint?.trim()
  function field(name) {
    return { name, value: values[name] || '', onChange: e => setValues({ ...values, [name]: e.target.value }) }
  }
  function applyTemplate(id) {
    setTemplate(id)
    setShown(false)
    setModels([])
    setFetchNote(null)
    const item = presetOptions[agent].find(entry => entry.id === id)
    if (!item) return
    if (id === 'custom') {
      setValues({ ...values, name: '', endpoint: '', model: '', auth: values.auth || 'bearer' })
      return
    }
    setValues({ ...values, name: item.name, endpoint: item.endpoint, model: '', auth: item.auth || 'bearer' })
  }
  function updateEndpoint(endpoint) {
    setValues({ ...values, endpoint })
    setModels([])
    setFetchNote(null)
  }
  async function fetchModels() {
    if (fetching) return
    setFetching(true)
    setFetchNote(null)
    try {
      const result = await workspace.providerModels({
        agent, id: draft.id, endpoint: values.endpoint?.trim(), auth: values.auth || 'bearer',
        apiKey: keyRef.current?.value || '',
      })
      const list = Array.isArray(result?.models) ? result.models : []
      setModels(list)
      if (!values.model && list[0]) setValues(current => ({ ...current, model: list[0] }))
      const missing = values.model && list.length && !list.includes(values.model)
      setFetchNote({ text: '连接成功，获取到 ' + list.length + ' 个模型' + (missing ? '（当前填写的模型不在列表中）' : '') })
    } catch (error) {
      setFetchNote({ text: /unknown method/i.test(error?.message || '') ? '宿主尚未更新，请刷新或重启 DSH 后重试' : String(error?.message || error), error: true })
    } finally {
      setFetching(false)
    }
  }
  function submit(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    onSave({ ...fields, agent, id: draft.id })
  }
  return <form onSubmit={submit} autoComplete="off">
    {!draft.id && <div className="ah-provider-preset" role="group" aria-label="配置模板">
      <span className="ah-provider-caption">模板</span>
      {presetOptions[agent].map(item =>
        <button type="button" key={item.id} aria-pressed={template === item.id} disabled={pending}
          onClick={() => applyTemplate(item.id)}>{item.name}</button>)}
    </div>}
    {draft.copy && <p>已复制非敏感配置，请填写新密钥。</p>}
    <label>名称<input autoFocus required maxLength={64} {...field('name')} placeholder="例如：工作账号"/></label>
    <label>接口地址<input type="url" required maxLength={500} value={values.endpoint || ''} onChange={e => updateEndpoint(e.target.value)} placeholder={preset[agent].endpoint}/></label>
    <p>{claude ? 'Anthropic Messages 根地址，不含 /v1/messages。' : opencode ? 'OpenAI 兼容接口根地址，通常以 /v1 结尾。' : 'OpenAI Responses 根地址，通常以 /v1 结尾，不含 /responses。'}</p>
    <div className="ah-provider-pair">
      <label>模型 ID
        <span className="ah-provider-model-field">
          <input required pattern={modelPattern} list={listId} {...field('model')} placeholder="填写或获取模型 ID"/>
          <button type="button" className={'ah-provider-fetch' + (fetching ? ' ah-refreshing' : '')}
            disabled={fetching || pending || !values.endpoint?.trim()} onClick={fetchModels}
            title="使用当前接口地址和密钥获取模型列表">
            <RefreshCw size={13}/>{fetching ? '获取中…' : '获取模型'}
          </button>
        </span>
      </label>
      {claude ? <label>鉴权方式<select name="auth" value={values.auth || 'bearer'} onChange={e => setValues({ ...values, auth: e.target.value })}>
        <option value="bearer">Bearer Token</option><option value="api-key">Anthropic API Key</option>
      </select></label> : opencode ? null : <label>推理强度<select {...field('effort')}>
        <option value="">沿用 Codex 设置</option>
        {['minimal', 'low', 'medium', 'high', 'xhigh'].map(level => <option key={level}>{level}</option>)}
      </select></label>}
    </div>
    <datalist id={listId}>{models.map(id => <option key={id} value={id}/>)}</datalist>
    {fetchNote && <p className="ah-provider-fetch-note" role={fetchNote.error ? 'alert' : 'status'}>{fetchNote.text}</p>}
    <div className="ah-provider-key">
      <label style={{ flex: 1, minWidth: 0 }}>API Key
        <input ref={keyRef} key={template} type={shown ? 'text' : 'password'} autoComplete="new-password" name="apiKey" required={needsKey}
          maxLength={8192} spellCheck={false} placeholder={needsKey ? '填写密钥，不含 Bearer 前缀' : '留空保留原密钥，或填写新密钥获取模型'}/>
      </label>
      <IconButton label={shown ? '隐藏输入' : '显示输入'} icon={shown ? EyeOff : Eye} onClick={() => setShown(!shown)}/>
    </div>
    {claude && <details open={!!(draft.haiku || draft.sonnet || draft.opus) || undefined}>
      <summary>Claude 模型映射（可选）</summary>
      {['Sonnet', 'Opus', 'Haiku'].map(alias => <label key={alias}>{alias}
        <input {...field(alias.toLowerCase())} list={listId} pattern={modelPattern} placeholder="留空沿用原有映射"/>
      </label>)}
    </details>}
    <p>{draft.id && needsKey ? '接口地址已更改，需重新填写密钥。' : '密钥由当前 Windows 用户加密保存。'}</p>
    <footer><button type="button" disabled={pending} onClick={onCancel}>取消</button>
      <button className="ah-primary" type="submit" disabled={pending}>{pending ? '保存中…' : '保存并使用'}</button></footer>
  </form>
}

function Manager({ workspace, agent }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const ref = useRef(null)
  const [edit, setEdit] = useState(null)
  const [remove, setRemove] = useState(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [stars, setStars] = useState(readStars)
  const [checkingId, setCheckingId] = useState('')
  const [modelNote, setModelNote] = useState(null)
  const selected = state.choices[agent] || ''
  const rows = state.profiles.filter(profile => profile.agent === agent)
  const needle = query.trim().toLowerCase()
  const matches = rows.filter(row => (!needle || [row.name, row.model, row.endpoint].some(text => text?.toLowerCase().includes(needle))) &&
    (filter === 'all' || filter === 'favorites' && stars.has(row.id) || filter === 'local' && row.local || filter === 'switch' && !row.local))
  const rank = row => row.id === selected ? 3 : stars.has(row.id) ? 2 : row.current ? 1 : 0
  matches.sort((a, b) => rank(b) - rank(a))
  const close = () => workspace.manageProviders(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  function reset() { setError(''); setEdit(null); setRemove(null); setModelNote(null) }
  async function checkModels(row) {
    if (checkingId || pending) return
    setCheckingId(row.id)
    setModelNote(null)
    try {
      const result = await workspace.providerModels({ agent, id: row.id })
      const models = Array.isArray(result?.models) ? result.models : []
      const preview = models.slice(0, 3).join('、') + (models.length > 3 ? ' 等' : '')
      const latency = Number.isFinite(result?.latencyMs) ? ' · ' + result.latencyMs + ' ms' : ''
      setModelNote({ id: row.id, text: (result?.cached ? '已从缓存读取' : '连接成功' + latency) + ' · ' + models.length + ' 个模型：' + preview })
    } catch (err) {
      setModelNote({ id: row.id, text: /unknown method/i.test(err?.message || '') ? '宿主尚未更新，请刷新或重启 DSH 后重试' : String(err?.message || err), error: true })
    } finally {
      setCheckingId('')
    }
  }
  function toggleStar(id) {
    const next = new Set(stars)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setStars(next)
    try { localStorage.setItem(starsKey, JSON.stringify([...next])) } catch { /* session only */ }
  }
  async function perform(action) {
    if (pending) return
    setPending(true)
    setError('')
    try { await action() }
    catch (err) { setError(/unknown method/i.test(err.message) ? '请刷新服务商模块后重试。' : err.message) }
    finally { setPending(false) }
  }
  function choose(row) {
    workspace.chooseProfile(agent, row?.id || '')
    close()
  }
  function duplicate({ name, endpoint, model, auth, effort, sonnet, opus, haiku }) {
    reset()
    setEdit({ name: name.slice(0, 59) + ' 副本', endpoint, model, auth, effort, sonnet, opus, haiku, copy: true })
  }
  function renderRow(row) {
    const isDefault = selected === row.id
    const detail = [row.model, row.endpoint, row.current ? 'CC Switch 当前' : ''].filter(Boolean).join(' · ')
    const star = stars.has(row.id)
    return <div key={row.id}>
      <div className="ah-provider-item" data-selected={isDefault}>
      <IconButton label={(star ? '取消收藏 ' : '收藏 ') + row.name} aria-pressed={star} icon={Star} onClick={() => toggleStar(row.id)}/>
      <button className="ah-provider-choose" disabled={!row.available || pending} aria-pressed={isDefault}
        title={row.available ? '设为默认 · ' + row.name : '需在 CC Switch 启用并选择「使用原有登录」'} onClick={() => choose(row)}>
        <span className="ah-provider-info"><strong className="ah-cut">{row.name}</strong>
          {detail && <small className="ah-cut" title={detail}>{detail}</small>}
        </span>
        {!row.available ? <em>需代理或登录</em> : isDefault ? <><Check size={14}/><em>默认</em></> : <em>设为默认</em>}
      </button>
      {state.canSave && row.available && <IconButton icon={Copy} label={'复制配置 ' + row.name} disabled={pending} onClick={() => duplicate(row)}/>}
      <IconButton icon={RefreshCw} label={'测试连接并获取模型 · ' + row.name} disabled={pending || checkingId === row.id || !row.available}
        onClick={() => { void checkModels(row) }}/>
      {row.local && <>
        <IconButton icon={Pencil} label={'编辑 ' + row.name} disabled={pending} onClick={() => { reset(); setEdit(row) }}/>
        <IconButton icon={Trash2} label={'删除 ' + row.name} disabled={pending} onClick={() => { reset(); setRemove(row) }}/>
      </>}
      </div>
      {modelNote?.id === row.id && <p className="ah-provider-model-note" role={modelNote.error ? 'alert' : 'status'}>{modelNote.text}</p>}
    </div>
  }
  const heading = edit ? edit.id ? '编辑服务商' : edit.copy ? '复制配置' : '添加服务商' : remove ? '删除服务商' : '管理服务商'
  return <dialog ref={ref} className="ah-providers ah-manager" aria-labelledby="ah-provider-title" onCancel={e => {
    e.preventDefault()
    if (!pending) edit || remove ? reset() : close()
  }}>
    <header className="ah-provider-heading"><Brand agent={agent} size={25}/><strong id="ah-provider-title">{labels[agent]} · {heading}</strong>
      <IconButton label="关闭服务商管理" disabled={pending} onClick={close} icon={X}/>
    </header>
    {edit ? <Editor workspace={workspace} agent={agent} draft={edit} pending={pending} onCancel={reset}
      onSave={values => perform(async () => { await workspace.updateProvider(values); close() })}/>
    : remove ? <>
      <p>从本机删除「{remove.name}」？{selected === remove.id ? '将改用原有登录。' : ''}已启动的终端会继续运行。</p>
      <footer><button disabled={pending} onClick={reset}>取消</button>
        <button disabled={pending} className="ah-provider-delete" onClick={() => perform(async () => {
          await workspace.updateProvider({ agent, id: remove.id }, true)
          if (stars.has(remove.id)) toggleStar(remove.id)
          reset()
        })}>确认删除</button></footer>
    </> : <>
      <div className="ah-provider-toolbar">
        <label className="ah-provider-search"><Search size={15}/><input type="search" aria-label="搜索服务商"
          value={query} placeholder="搜索名称、模型或地址" onChange={e => setQuery(e.target.value)}/></label>
        <IconButton icon={RefreshCw} label="刷新配置" disabled={state.loadingProfiles || pending}
          onClick={() => { setError(''); void workspace.refreshProfiles() }}/>
        <button className="ah-primary" disabled={pending || !state.canSave} onClick={() => { reset(); setEdit({}) }}>
          <Plus size={14}/>添加服务商</button>
      </div>
      <div className="ah-provider-filter" role="group" aria-label="配置来源">
        {[['all', '全部'], ['local', '本地配置'], ['switch', 'CC Switch'], ['favorites', '收藏']].map(([key, label]) =>
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
      </div>
      <div className="ah-provider-item ah-provider-native" data-selected={!selected}>
        <button className="ah-provider-choose" disabled={pending} aria-pressed={!selected} onClick={() => choose(null)}>
          <KeyRound size={15}/><span className="ah-provider-info">使用原有登录</span>
          {!selected && <Check size={14}/>}<em>{selected ? '恢复默认' : '默认'}</em>
        </button>
      </div>
      {selected && !state.loadingProfiles && !rows.some(row => row.id === selected && row.available) &&
        <p role="alert">默认配置不可用，请重新选择。</p>}
      <div className="ah-provider-list">
        {[true, false].map(local => {
          const group = matches.filter(row => !!row.local === local)
          return group.length ? <section key={String(local)}><h3>{local ? '本地配置' : 'CC Switch'} · {group.length}</h3>
            {group.map(renderRow)}</section> : null
        })}
        {!matches.length && <p role="status" className="ah-provider-empty">{state.loadingProfiles ? '正在读取…' : needle ? '没有匹配的服务商'
          : filter === 'favorites' ? '暂无收藏' : filter === 'switch' ? '没有可导入的 CC Switch 配置' : '暂无配置，可直接添加服务商。'}</p>}
      </div>
      <div className="ah-provider-notes">
        <span className="ah-provider-caption">默认选择用于之后新建和续聊的 {labels[agent]} 终端。</span>
      </div>
      {state.profileError && <p role="alert">{state.profileError}</p>}
    </>}
    {error && <p className="ah-provider-error" role="alert">{error}</p>}
  </dialog>
}
