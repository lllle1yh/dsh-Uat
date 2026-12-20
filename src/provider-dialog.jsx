import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, Copy, Eye, EyeOff, KeyRound, Pencil, Plus, RefreshCw, Search, Star, Trash2, Wallet, X } from 'lucide-react'
import { Brand, labels } from './brand.jsx'
import { localizeMessage } from './i18n.js'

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
const presetName = (item, en) => item.id === 'custom' ? (en ? 'Custom' : item.name)
  : item.id === 'local' ? (en ? 'Local gateway' : item.name)
  : item.id === 'zhipu' ? (en ? 'Zhipu GLM' : item.name) : item.name
const protocolOptions = ['openai-chat', 'openai-responses', 'anthropic']
const defaultProtocol = agent => agent === 'claude' ? 'anthropic' : agent === 'codex' ? 'openai-responses' : 'openai-chat'
const protocolLabels = {
  'anthropic': ['Anthropic Messages', 'Anthropic Messages'],
  'openai-chat': ['OpenAI 兼容（Chat Completions）', 'OpenAI compatible (Chat Completions)'],
  'openai-responses': ['OpenAI Responses', 'OpenAI Responses'],
}
const modelPattern = '[a-zA-Z0-9._:\\/\\-]{1,160}'
const starsKey = 'dsh-uat:provider-stars-v1'
const legacyStarsKey = ['dsh', ['agent', 'hangar'].join('-')].join('-') + ':provider-stars-v1'
const modelStarsKey = 'dsh-uat:model-favorites-v1'
const legacyModelStarsKey = ['dsh', ['agent', 'hangar'].join('-')].join('-') + ':model-favorites-v1'

function readStars() {
  try {
    const raw = localStorage.getItem(starsKey) ?? localStorage.getItem(legacyStarsKey)
    const ids = JSON.parse(raw || '[]')
    return new Set(ids.filter(id => typeof id === 'string'))
  } catch { return new Set() }
}

function readModelStars() {
  try {
    const raw = localStorage.getItem(modelStarsKey) ?? localStorage.getItem(legacyModelStarsKey)
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch { return {} }
}

function saveModelStars(value) {
  try { localStorage.setItem(modelStarsKey, JSON.stringify(value)) } catch { /* session only */ }
}

function modelKey(agent, endpoint) {
  return agent + '|' + String(endpoint || '').trim().replace(/\/+$/, '').toLowerCase()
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

function Editor({ workspace, agent, draft, pending, onSave, onCancel, lang }) {
  const en = lang === 'en'
  const t = (zh, text) => en ? text : zh
  const claude = agent === 'claude'
  const opencode = agent === 'opencode' || agent === 'pi' || agent === 'qwen'
  const [shown, setShown] = useState(false)
  const [values, setValues] = useState(draft)
  const [template, setTemplate] = useState('')
  const [models, setModels] = useState([])
  const [fetching, setFetching] = useState(false)
  const [fetchNote, setFetchNote] = useState(null)
  const [modelStars, setModelStars] = useState(readModelStars)
  const keyRef = useRef(null)
  const listId = 'ah-provider-models-' + agent
  const protocol = protocolOptions.includes(values.protocol) ? values.protocol : defaultProtocol(agent)
  const anthropic = protocol === 'anthropic'
  const currentModelKey = modelKey(agent, values.endpoint)
  const endpointHost = (() => { try { return new URL(values.endpoint || '').hostname.toLowerCase() } catch { return '' } })()
  const insecureHttp = /^http:/i.test(values.endpoint?.trim() || '') && !['localhost', '127.0.0.1', '::1'].includes(endpointHost)
  const favoriteModels = Array.isArray(modelStars[currentModelKey]) ? modelStars[currentModelKey] : []
  function toggleModelStar(id) {
    if (!id) return
    setModelStars(current => {
      const list = Array.isArray(current[currentModelKey]) ? current[currentModelKey] : []
      const nextList = list.includes(id) ? list.filter(item => item !== id) : [id, ...list].slice(0, 40)
      const next = { ...current, [currentModelKey]: nextList }
      saveModelStars(next)
      return next
    })
  }
  const needsKey = !draft.id || draft.needsKey === true || draft.endpoint !== values.endpoint?.trim()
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
      setValues({ ...values, name: '', endpoint: '', model: '', auth: values.auth || 'bearer', protocol: values.protocol || defaultProtocol(agent) })
      return
    }
    setValues({ ...values, name: presetName(item, en), endpoint: item.endpoint, model: '', auth: item.auth || 'bearer', protocol: defaultProtocol(agent) })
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
        protocol, apiKey: keyRef.current?.value || '',
      })
      const list = Array.isArray(result?.models) ? result.models : []
      setModels(list)
      if (!values.model && list[0]) setValues(current => ({ ...current, model: list[0] }))
      const missing = values.model && list.length && !list.includes(values.model)
      setFetchNote({ text: t('连接成功，获取到 ' + list.length + ' 个模型', 'Connected, fetched ' + list.length + ' models') + (missing ? t('（当前填写的模型不在列表中）', ' (current model is not in the list)') : '') })
    } catch (error) {
      setFetchNote({ text: /unknown method/i.test(error?.message || '') ? t('宿主尚未更新，请刷新或重启 DSH 后重试', 'Host is outdated, refresh or restart DSH') : localizeMessage(String(error?.message || error)), error: true })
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
    {!draft.id && <div className="ah-provider-preset" role="group" aria-label={t('配置模板', 'Provider templates')}>
      <span className="ah-provider-caption">{t('模板', 'Template')}</span>
      {presetOptions[agent].map(item =>
        <button type="button" key={item.id} aria-pressed={template === item.id} disabled={pending}
          onClick={() => applyTemplate(item.id)}>{presetName(item, en)}</button>)}
    </div>}
    {draft.copy && <p>{t('已复制非敏感配置，请填写新密钥。', 'Copied non-sensitive fields; enter a new API key.')}</p>}
    <label>{t('名称', 'Name')}<input autoFocus required maxLength={64} {...field('name')} placeholder={t('例如：工作账号', 'e.g. Work account')}/></label>
    <label>{t('接口协议', 'Interface protocol')}
      <select name="protocol" value={protocol} onChange={e => setValues({ ...values, protocol: e.target.value })}>
        {protocolOptions.map(id => <option key={id} value={id}>{t(protocolLabels[id][0], protocolLabels[id][1])}</option>)}
      </select>
    </label>
    <label>{t('接口地址', 'Endpoint')}<input type="url" required maxLength={500} value={values.endpoint || ''} onChange={e => updateEndpoint(e.target.value)} placeholder={preset[agent].endpoint}/></label>
    <p>{protocol === 'anthropic' ? t('Anthropic Messages 根地址，不含 /v1/messages。', 'Anthropic Messages root URL, without /v1/messages.') : protocol === 'openai-responses' ? t('OpenAI Responses 根地址，通常以 /v1 结尾，不含 /responses。', 'OpenAI Responses root URL, usually ending in /v1, without /responses.') : t('OpenAI 兼容接口根地址，通常以 /v1 结尾（Chat Completions）。', 'OpenAI-compatible root URL, usually ending in /v1 (Chat Completions).')}</p>
    {insecureHttp && <p className="ah-provider-warn" role="status">{t('当前使用 HTTP 明文连接，API Key 会以明文传输，建议改用 HTTPS。', 'This endpoint uses plain HTTP; your API key will be sent unencrypted. HTTPS is recommended.')}</p>}
    <div className="ah-provider-pair">
      <label>{t('模型 ID', 'Model ID')}
        <span className="ah-provider-model-field">
          <input required pattern={modelPattern} list={listId} {...field('model')} placeholder={t('填写或获取模型 ID', 'Enter or fetch a model ID')}/>
          <button type="button" className={'ah-provider-fetch' + (fetching ? ' ah-refreshing' : '')}
            disabled={fetching || pending || !values.endpoint?.trim()} onClick={fetchModels}
            title={t('使用当前接口地址和密钥获取模型列表', 'Fetch models using the current endpoint and key')}>
            <RefreshCw size={13}/>{fetching ? t('获取中…', 'Fetching…') : t('获取模型', 'Fetch models')}
          </button>
        </span>
      </label>
      {anthropic ? <label>{t('鉴权方式', 'Auth type')}<select name="auth" value={values.auth || 'bearer'} onChange={e => setValues({ ...values, auth: e.target.value })}>
        <option value="bearer">Bearer Token</option><option value="api-key">Anthropic API Key</option>
      </select></label> : agent === 'codex' ? <label>{t('推理强度', 'Reasoning effort')}<select {...field('effort')}>
        <option value="">{t('沿用 Codex 设置', 'Use Codex setting')}</option>
        {['minimal', 'low', 'medium', 'high', 'xhigh'].map(level => <option key={level}>{level}</option>)}
      </select></label> : null}
    </div>
    <datalist id={listId}>{models.map(id => <option key={id} value={id}/>)}</datalist>
    {(models.length > 0 || favoriteModels.length > 0) && <div className="ah-model-picker">
      <div className="ah-model-picker-head"><span>{t('模型收藏与常用', 'Favorite & recent models')}</span><small>{t('点击模型使用，点星标收藏', 'Click to use, star to favorite')}</small></div>
      <div className="ah-model-chips">
        {favoriteModels.map(id => <span className="ah-model-chip" key={'fav-' + id} data-favorite="true" data-selected={values.model === id || undefined}>
          <button type="button" onClick={() => setValues(current => ({ ...current, model: id }))}>{id}</button>
          <button type="button" className="ah-model-star" aria-pressed="true" aria-label={t('取消收藏 ', 'Unstar ') + id} onClick={() => toggleModelStar(id)}><Star size={11} fill="currentColor"/></button>
        </span>)}
        {models.filter(id => !favoriteModels.includes(id)).slice(0, 120).map(id => <span className="ah-model-chip" key={id} data-selected={values.model === id || undefined}>
          <button type="button" onClick={() => setValues(current => ({ ...current, model: id }))}>{id}</button>
          <button type="button" className="ah-model-star" aria-pressed="false" aria-label={t('收藏 ', 'Star ') + id} onClick={() => toggleModelStar(id)}><Star size={11}/></button>
        </span>)}
      </div>
    </div>}
    {fetchNote && <p className="ah-provider-fetch-note" role={fetchNote.error ? 'alert' : 'status'}>{fetchNote.text}</p>}
    <div className="ah-provider-key">
      <label style={{ flex: 1, minWidth: 0 }}>API Key
        <input ref={keyRef} key={template} type={shown ? 'text' : 'password'} autoComplete="new-password" name="apiKey" required={needsKey}
          maxLength={8192} spellCheck={false} placeholder={needsKey ? t('填写密钥，不含 Bearer 前缀', 'Enter API key without Bearer prefix') : t('留空保留原密钥，或填写新密钥获取模型', 'Leave blank to keep the saved key, or enter a new key')}/>
      </label>
      <IconButton label={shown ? t('隐藏输入', 'Hide') : t('显示输入', 'Show')} icon={shown ? EyeOff : Eye} onClick={() => setShown(!shown)}/>
    </div>
    {claude && <details open={!!(draft.haiku || draft.sonnet || draft.opus) || undefined}>
      <summary>{t('Claude 模型映射（可选）', 'Claude model aliases (optional)')}</summary>
      {['Sonnet', 'Opus', 'Haiku'].map(alias => <label key={alias}>{alias}
        <input {...field(alias.toLowerCase())} list={listId} pattern={modelPattern} placeholder={t('留空沿用原有映射', 'Leave blank to keep existing mapping')}/>
      </label>)}
    </details>}
    <p>{draft.id && needsKey ? t('接口地址已更改，需重新填写密钥。', 'Endpoint changed; re-enter the API key.') : t('密钥由当前 Windows 用户加密保存。', 'API keys are encrypted for the current Windows user.')}</p>
    <footer><button type="button" disabled={pending} onClick={onCancel}>{t('取消', 'Cancel')}</button>
      <button className="ah-primary" type="submit" disabled={pending}>{pending ? t('保存中…', 'Saving…') : t('保存并使用', 'Save and use')}</button></footer>
  </form>
}

function Manager({ workspace, agent }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const en = state.language === 'en'
  const t = (zh, text) => en ? text : zh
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
  const [balanceNotes, setBalanceNotes] = useState({})
  const selected = state.choices[agent] || ''
  const rows = state.profiles.filter(profile => profile.agent === agent)
  const switchRows = rows.filter(profile => !profile.local)
  const switchCurrent = switchRows.find(profile => profile.current)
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
  function reset() { setError(''); setEdit(null); setRemove(null); setModelNote(null); setBalanceNotes({}) }
  async function checkModels(row) {
    if (checkingId || pending) return
    setCheckingId(row.id)
    setModelNote(null)
    try {
      const result = await workspace.providerModels({ agent, id: row.id })
      const models = Array.isArray(result?.models) ? result.models : []
      const preview = models.slice(0, 3).join(', ') + (models.length > 3 ? t(' 等', ' and more') : '')
      const latency = Number.isFinite(result?.latencyMs) ? ' · ' + result.latencyMs + ' ms' : ''
      setModelNote({ id: row.id, text: (result?.cached ? t('已从缓存读取', 'Loaded from cache') : t('连接成功', 'Connected') + latency) + ' · ' + models.length + t(' 个模型：', ' models: ') + preview })
    } catch (err) {
      let recommend = null
      try {
        const probed = await workspace.providerProbe({ agent })
        const best = (probed?.items || []).filter(item => item.ok && item.id !== row.id).sort((a, b) => a.latencyMs - b.latencyMs)[0]
        if (best) recommend = { id: best.id, name: best.name, latencyMs: best.latencyMs }
      } catch { /* probe unavailable */ }
      setModelNote({ id: row.id, text: /unknown method/i.test(err?.message || '') ? t('宿主尚未更新，请刷新或重启 DSH 后重试', 'Host is outdated, refresh or restart DSH') : localizeMessage(String(err?.message || err)), error: true, recommend })
    } finally {
      setCheckingId('')
    }
  }
  async function checkBalance(row) {
    if (pending) return
    setBalanceNotes(current => ({ ...current, [row.id]: { loading: true, text: '' } }))
    try {
      const result = await workspace.providerBalance({ agent, id: row.id })
      const text = result?.supported
        ? new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(result.balance) + ' ' + (result.currency || '') + (result.detail ? ' · ' + result.detail : '')
        : (localizeMessage(result?.message) || t('该服务商不支持余额查询', 'Balance query not supported for this provider'))
      setBalanceNotes(current => ({ ...current, [row.id]: { text, supported: result?.supported } }))
    } catch (err) {
      setBalanceNotes(current => ({ ...current, [row.id]: { text: localizeMessage(String(err?.message || err)), error: true } }))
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
    catch (err) { setError(/unknown method/i.test(err.message) ? t('请刷新服务商模块后重试。', 'Refresh the provider module and try again.') : localizeMessage(err.message)) }
    finally { setPending(false) }
  }
  function choose(row) {
    workspace.chooseProfile(agent, row?.id || '')
    close()
  }
  function duplicate({ name, endpoint, model, auth, effort, sonnet, opus, haiku, protocol }) {
    reset()
    setEdit({ name: name.slice(0, 59) + t(' 副本', ' copy'), endpoint, model, auth, effort, sonnet, opus, haiku, protocol, copy: true })
  }
  function renderRow(row) {
    const isDefault = selected === row.id
    const protocol = protocolOptions.includes(row.protocol) ? row.protocol : defaultProtocol(agent)
    const detail = [row.model, t(protocolLabels[protocol][0], protocolLabels[protocol][1]), row.endpoint, row.current ? t('CC Switch 当前', 'CC Switch current') : ''].filter(Boolean).join(' · ')
    const star = stars.has(row.id)
    return <div key={row.id}>
      <div className="ah-provider-item" data-selected={isDefault}>
      <IconButton label={(star ? t('取消收藏 ', 'Unstar ') : t('收藏 ', 'Star ')) + row.name} aria-pressed={star} icon={Star} onClick={() => toggleStar(row.id)}/>
      <button className="ah-provider-choose" disabled={!row.available || pending} aria-pressed={isDefault}
        title={row.available ? t('设为默认 · ', 'Set as default · ') + row.name : row.needsKey ? t('该配置从备份导入，请点击编辑重新填写 API Key', 'Imported from backup; edit to re-enter the API key') : t('需在 CC Switch 启用并选择「使用原有登录」', 'Enable it in CC Switch and select Use existing login')} onClick={() => choose(row)}>
        <span className="ah-provider-info"><strong className="ah-cut">{row.name}</strong>
          {detail && <small className="ah-cut" title={detail}>{detail}</small>}
        </span>
        {!row.available ? <em>{row.needsKey ? t('需重填密钥', 'Key required') : t('需代理或登录', 'Proxy/login required')}</em> : isDefault ? <><Check size={14}/><em>{t('默认', 'Default')}</em></> : <em>{t('设为默认', 'Set default')}</em>}
      </button>
      {state.canSave && row.available && <IconButton icon={Copy} label={t('复制配置 ', 'Duplicate ') + row.name} disabled={pending} onClick={() => duplicate(row)}/>}
      <IconButton icon={RefreshCw} label={t('测试连接并获取模型 · ', 'Test connection & fetch models · ') + row.name} disabled={pending || checkingId === row.id || !row.available}
        onClick={() => { void checkModels(row) }}/>
      {row.available && <IconButton icon={Wallet} label={t('查询 API 余额 · ', 'Check API balance · ') + row.name} disabled={pending || balanceNotes[row.id]?.loading}
        onClick={() => { void checkBalance(row) }}/>}
      {row.local && <>
        <IconButton icon={Pencil} label={t('编辑 ', 'Edit ') + row.name} disabled={pending} onClick={() => { reset(); setEdit(row) }}/>
        <IconButton icon={Trash2} label={t('删除 ', 'Delete ') + row.name} disabled={pending} onClick={() => { reset(); setRemove(row) }}/>
      </>}
      </div>
      {modelNote?.id === row.id && <p className="ah-provider-model-note" role={modelNote.error ? 'alert' : 'status'}>{modelNote.text}
        {modelNote.recommend && <button type="button" className="ah-provider-recommend" onClick={() => {
          workspace.chooseProfile(agent, modelNote.recommend.id)
          setModelNote({ id: row.id, text: t('已切换默认服务商到 ', 'Switched default provider to ') + modelNote.recommend.name + (modelNote.recommend.latencyMs ? ' (' + modelNote.recommend.latencyMs + ' ms)' : '') })
        }}>{t('推荐备用：', 'Recommended fallback: ')}{modelNote.recommend.name}{modelNote.recommend.latencyMs ? ' · ' + modelNote.recommend.latencyMs + ' ms' : ''}{t(' · 切换为默认', ' · Use as default')}</button>}
      </p>}
      {balanceNotes[row.id] && <p className="ah-provider-model-note" role={balanceNotes[row.id].error ? 'alert' : 'status'}>
        {balanceNotes[row.id].loading ? t('正在查询余额…', 'Checking balance…') : balanceNotes[row.id].text}
      </p>}
    </div>
  }
  const heading = edit ? edit.id ? t('编辑服务商', 'Edit provider') : edit.copy ? t('复制配置', 'Duplicate provider') : t('添加服务商', 'Add provider') : remove ? t('删除服务商', 'Delete provider') : t('管理服务商', 'Manage providers')
  return <dialog ref={ref} className="ah-providers ah-manager" aria-labelledby="ah-provider-title" onCancel={e => {
    e.preventDefault()
    if (!pending) edit || remove ? reset() : close()
  }}>
    <header className="ah-provider-heading"><Brand agent={agent} size={25}/><strong id="ah-provider-title">{labels[agent]} · {heading}</strong>
      <IconButton label={t('关闭服务商管理', 'Close provider manager')} disabled={pending} onClick={close} icon={X}/>
    </header>
    {edit ? <Editor workspace={workspace} agent={agent} draft={edit} pending={pending} onCancel={reset} lang={en ? 'en' : 'zh'}
      onSave={values => perform(async () => { await workspace.updateProvider(values); close() })}/>
    : remove ? <>
      <p>{t('从本机删除「' + remove.name + '」？', 'Delete "' + remove.name + '" from this machine? ')}{selected === remove.id ? t('将改用原有登录。', 'Existing login will be used instead.') : ''}{t('已启动的终端会继续运行。', ' Running terminals continue unaffected.')}</p>
      <footer><button disabled={pending} onClick={reset}>{t('取消', 'Cancel')}</button>
        <button disabled={pending} className="ah-provider-delete" onClick={() => perform(async () => {
          await workspace.updateProvider({ agent, id: remove.id }, true)
          if (stars.has(remove.id)) toggleStar(remove.id)
          reset()
        })}>{t('确认删除', 'Confirm delete')}</button></footer>
    </> : <>
      <div className="ah-provider-toolbar">
        <label className="ah-provider-search"><Search size={15}/><input type="search" aria-label={t('搜索服务商', 'Search providers')}
          value={query} placeholder={t('搜索名称、模型或地址', 'Search name, model or URL')} onChange={e => setQuery(e.target.value)}/></label>
        <IconButton icon={RefreshCw} label={t('刷新配置', 'Refresh profiles')} disabled={state.loadingProfiles || pending}
          onClick={() => { setError(''); void workspace.refreshProfiles() }}/>
        <button className="ah-primary" disabled={pending || !state.canSave} onClick={() => { reset(); setEdit({}) }}>
          <Plus size={14}/>{t('添加服务商', 'Add provider')}</button>
      </div>
      <div className="ah-provider-filter" role="group" aria-label={t('配置来源', 'Profile source')}>
        {[['all', t('全部', 'All')], ['local', t('本地配置', 'Local')], ['switch', 'CC Switch'], ['favorites', t('收藏', 'Starred')]].map(([key, label]) =>
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
      </div>
      <div className="ah-provider-switch-note" data-found={switchRows.length > 0 || undefined}>
        {switchRows.length > 0
          ? t('已检测到本机 CC Switch：' + switchRows.length + ' 个配置' + (switchCurrent ? '，当前使用「' + switchCurrent.name + '」' : '') + '。选择「跟随当前配置」即可跟随 CC Switch 切换；无需在插件里重复添加，以下列表中的 CC Switch 配置可单独测试或指定给某个项目。',
            'Detected local CC Switch: ' + switchRows.length + ' profile(s)' + (switchCurrent ? ', currently "' + switchCurrent.name + '"' : '') + '. "Follow current config" tracks CC Switch automatically; CC Switch profiles below can be tested or bound to a project.')
          : t('未检测到本机 CC Switch 配置。可以继续使用 CLI 原有登录，或在下方添加插件本地服务商配置。',
            'No local CC Switch profiles detected. Use the CLI existing login, or add a local provider profile below.')}
      </div>
      <div className="ah-provider-item ah-provider-native" data-selected={!selected}>
        <button className="ah-provider-choose" disabled={pending} aria-pressed={!selected} onClick={() => choose(null)}>
          <KeyRound size={15}/><span className="ah-provider-info">
            <strong>{switchRows.length ? t('跟随当前配置', 'Follow current config') : t('使用原有登录', 'Use existing login')}</strong>
            {switchRows.length > 0 && <small>{switchCurrent ? 'CC Switch · ' + switchCurrent.name : t('跟随 CLI 当前配置（CC Switch 未选择配置）', 'Follow CLI config (no CC Switch profile selected)')}</small>}
          </span>
          {!selected && <Check size={14}/>}<em>{selected ? t('恢复默认', 'Reset to default') : t('默认', 'Default')}</em>
        </button>
      </div>
      {selected && !state.loadingProfiles && !rows.some(row => row.id === selected && row.available) &&
        <p role="alert">{t('默认配置不可用，请重新选择。', 'The default profile is unavailable; choose another.')}</p>}
      <div className="ah-provider-list">
        {[true, false].map(local => {
          const group = matches.filter(row => !!row.local === local)
          return group.length ? <section key={String(local)}><h3>{local ? t('本地配置', 'Local profiles') : 'CC Switch'} · {group.length}</h3>
            {group.map(renderRow)}</section> : null
        })}
        {!matches.length && <p role="status" className="ah-provider-empty">{state.loadingProfiles ? t('正在读取…', 'Loading…') : needle ? t('没有匹配的服务商', 'No matching providers')
          : filter === 'favorites' ? t('暂无收藏', 'No starred providers') : filter === 'switch' ? t('未检测到本机 CC Switch 配置', 'No local CC Switch profiles found') : t('暂无配置，可直接添加服务商。', 'No profiles yet. Add one to get started.')}</p>}
      </div>
      <div className="ah-provider-notes">
        <span className="ah-provider-caption">{t('默认选择用于之后新建和续聊的 ' + labels[agent] + ' 终端。', 'The default profile is used for new and resumed ' + labels[agent] + ' terminals.')}</span>
      </div>
      {state.profileError && <p role="alert">{localizeMessage(state.profileError)}</p>}
    </>}
    {error && <p className="ah-provider-error" role="alert">{error}</p>}
  </dialog>
}
