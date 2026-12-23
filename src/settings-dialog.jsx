import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Activity, Bug, Check, Database, Download, Info, Languages, Lightbulb, Pencil, Play, Plus, RefreshCw, Settings, ShieldAlert, Star, Terminal, Trash2, TrendingUp, Upload, X } from 'lucide-react'
import { Brand, labels } from './brand.jsx'
import { localizeMessage } from './i18n.js'

const agentOrder = ['claude', 'codex', 'opencode', 'kimi', 'zcode', 'pi', 'qwen', 'copilot', 'amp', 'doubao']
const launchTemplates = {
  claude: [
    { name: '计划模式', en: 'Plan mode', args: '--permission-mode plan', env: '', dangerous: false },
    { name: '跳过权限确认', en: 'Skip permissions', args: '--dangerously-skip-permissions', env: '', dangerous: true },
  ],
  codex: [
    { name: '只读沙盒', en: 'Read-only sandbox', args: '--sandbox read-only', env: '', dangerous: false },
    { name: '完全自动', en: 'Full auto', args: '--full-auto', env: '', dangerous: true },
  ],
}

function downloadText(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type: type + ';charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function GeneralTab({ workspace, state, t }) {
  const settings = state.settings
  async function toggleNotifications(checked) {
    if (checked && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try { await Notification.requestPermission() } catch { /* ignore */ }
    }
    workspace.setSettings({ notifications: checked })
  }
  return <div className="ah-settings-pane">
    <section className="ah-settings-section">
      <h4>{t('外观与语言', 'Appearance & Language')}</h4>
      <label className="ah-set-row"><span><Languages size={15}/>{t('界面语言', 'Interface language')}</span>
        <select value={state.language} onChange={event => workspace.setLanguage(event.target.value)}>
          <option value="zh">简体中文</option>
          <option value="en">English</option>
        </select>
      </label>
      <label className="ah-set-row"><span><Terminal size={15}/>{t('终端字号', 'Terminal font size')}</span>
        <span className="ah-set-inline"><input type="range" min="9" max="22" step="1" value={state.font}
          onChange={event => workspace.setFont(Number(event.target.value))}/><b>{state.font}px</b></span>
      </label>
    </section>
    <section className="ah-settings-section">
      <h4>{t('行为', 'Behavior')}</h4>
      <label className="ah-set-check"><input type="checkbox" checked={settings.notifications}
        onChange={event => { void toggleNotifications(event.target.checked) }}/>
        <span><b>{t('后台任务系统通知', 'System notifications for background tasks')}</b>
          <small>{t('后台终端退出或响铃时发送 Windows 系统通知，点击可切回标签。', 'Notify when a background terminal exits or rings; click to focus the tab.')}</small></span>
      </label>
      <label className="ah-set-check"><input type="checkbox" checked={settings.closeConfirm}
        onChange={event => workspace.setSettings({ closeConfirm: event.target.checked })}/>
        <span><b>{t('关闭运行中的终端时确认', 'Confirm before closing a running terminal')}</b>
          <small>{t('关闭后仍可在启动页的「上次打开」中重新打开。', 'Closed tabs remain available under "Recently opened" on the launcher page.')}</small></span>
      </label>
      <label className="ah-set-row"><span>{t('回收站保留天数', 'Trash retention (days)')}</span>
        <input className="ah-set-number" type="number" min="0" max="365" value={settings.trashDays}
          onChange={event => workspace.setSettings({ trashDays: Number(event.target.value) })}/>
      </label>
    </section>
  </div>
}

function LaunchTab({ workspace, state, t }) {
  const defaults = (state.agentList?.length ? state.agentList.map(item => item.id) : agentOrder)
  const options = [...new Set([...defaults.filter(id => agentOrder.includes(id) || state.launchConfigs?.[id]), ...Object.keys(state.launchConfigs || {})])]
  const [agent, setAgent] = useState(state.filters.provider || options[0] || 'claude')
  const entry = state.launchConfigs?.[agent] || { activeId: '', presets: [] }
  const [editing, setEditing] = useState(null)
  const [setActive, setSetActive] = useState(false)
  function startEdit(input = {}) {
    setEditing({ id: input.id || '', name: input.name || '', args: input.args || '', env: input.env || '', dangerous: input.dangerous === true })
    setSetActive(!input.id)
  }
  function save() {
    if (!editing || !editing.name.trim()) return
    workspace.saveLaunchPreset(agent, { ...editing, active: setSetActive })
    setEditing(null)
  }
  function useTemplate(item) {
    setEditing({ id: '', name: t(item.name, item.en), args: item.args, env: item.env, dangerous: item.dangerous })
    setSetActive(true)
  }
  return <div className="ah-settings-pane">
    <section className="ah-settings-section">
      <h4>{t('智能体启动配置', 'Agent launch presets')}</h4>
      <p className="ah-settings-hint">{t('为每个 CLI 保存多套启动参数和环境变量，启动终端时可在启动页切换当前预设。预设只影响之后新启动的终端。', 'Save launch arguments and environment variables per CLI. Switch the active preset on the launcher page; changes apply to newly started terminals only.')}</p>
      <label className="ah-set-row"><span>{t('智能体', 'Agent')}</span>
        <select value={agent} onChange={event => { setAgent(event.target.value); setEditing(null) }}>
          {options.map(id => <option key={id} value={id}>{labels[id] || id}</option>)}
        </select>
      </label>
      <div className="ah-launch-presets">
        <div className="ah-preset-row" data-active={!entry.activeId || undefined}>
          <span className="ah-preset-name"><Brand agent={agent} size={18}/>{t('默认启动', 'Default launch')}</span>
          <span className="ah-preset-meta">{t('不追加参数', 'No extra arguments')}</span>
          {entry.activeId ? <button type="button" className="ah-link" onClick={() => workspace.setActivePreset(agent, '')}>{t('设为当前', 'Use')}</button>
            : <em><Check size={13}/>{t('当前', 'Active')}</em>}
        </div>
        {entry.presets.map(preset => <div key={preset.id} className="ah-preset-row" data-active={entry.activeId === preset.id || undefined}>
          <span className="ah-preset-name"><Terminal size={15}/>{preset.name}
            {preset.dangerous && <b className="ah-danger-badge"><ShieldAlert size={12}/>{t('危险', 'Danger')}</b>}</span>
          <span className="ah-preset-meta ah-cut" title={preset.args}>{preset.args || '—'}{preset.env ? ' · ' + preset.env.split(/\r?\n/).filter(Boolean).length + ' env' : ''}</span>
          <span className="ah-preset-actions">
            {entry.activeId === preset.id ? <em><Check size={13}/>{t('当前', 'Active')}</em>
              : <button type="button" className="ah-link" onClick={() => workspace.setActivePreset(agent, preset.id)}>{t('设为当前', 'Use')}</button>}
            <button type="button" className="ah-provider-icon" title={t('编辑预设', 'Edit preset')} onClick={() => startEdit(preset)}><Pencil size={14}/></button>
            <button type="button" className="ah-provider-icon" title={t('删除预设', 'Delete preset')} onClick={() => workspace.deleteLaunchPreset(agent, preset.id)}><Trash2 size={14}/></button>
          </span>
        </div>)}
      </div>
      {!editing && <div className="ah-preset-add">
        <button type="button" className="ah-primary" onClick={() => startEdit()}><Plus size={14}/>{t('新建预设', 'New preset')}</button>
        {(launchTemplates[agent] || []).map(item => <button type="button" key={item.name} className="ah-link" onClick={() => useTemplate(item)}>
          {t('模板：', 'Template: ')}{t(item.name, item.en)}</button>)}
      </div>}
      {editing && <div className="ah-preset-editor">
        <h5>{editing.id ? t('编辑启动预设', 'Edit launch preset') : t('新建启动预设', 'New launch preset')} · {labels[agent] || agent}</h5>
        <label>{t('名称', 'Name')}<input autoFocus maxLength={60} value={editing.name}
          onChange={event => setEditing({ ...editing, name: event.target.value })} placeholder={t('例如：计划模式', 'e.g. Plan mode')}/></label>
        <label>{t('附加参数', 'Extra arguments')}<input maxLength={2000} value={editing.args}
          onChange={event => setEditing({ ...editing, args: event.target.value, dangerous: editing.dangerous || /dangerously|full-auto|yolo|bypass/i.test(event.target.value) })}
          placeholder={t('追加到 CLI 启动命令末尾，例如 --model xxx', 'Appended to CLI argv, e.g. --model xxx')}/></label>
        <label>{t('环境变量', 'Environment variables')}<textarea rows={3} maxLength={4000} value={editing.env}
          onChange={event => setEditing({ ...editing, env: event.target.value })} placeholder={'KEY=VALUE\nANOTHER_KEY=value'}/></label>
        <label className="ah-set-check"><input type="checkbox" checked={editing.dangerous}
          onChange={event => setEditing({ ...editing, dangerous: event.target.checked })}/>
          <span><b>{t('标记为危险预设', 'Mark as dangerous preset')}</b>
            <small>{t('会跳过确认、自动执行命令或放开权限的预设建议标记，启动前会醒目标识。', 'Use for presets that skip confirmations or expand permissions.')}</small></span></label>
        <label className="ah-set-check"><input type="checkbox" checked={setActive}
          onChange={event => setSetActive(event.target.checked)}/><span>{t('保存后设为当前预设', 'Set as active preset after saving')}</span></label>
        <div className="ah-preset-editor-actions"><button type="button" onClick={() => setEditing(null)}>{t('取消', 'Cancel')}</button>
          <button type="button" className="ah-primary" disabled={!editing.name.trim()} onClick={save}>{t('保存预设', 'Save preset')}</button></div>
      </div>}
    </section>
  </div>
}

function ProvidersTab({ workspace, state, t }) {
  const [native, setNative] = useState({ loading: true, items: [] })
  const [probeAgent, setProbeAgent] = useState('')
  const [probing, setProbing] = useState(false)
  const [probe, setProbe] = useState(null)
  const [balances, setBalances] = useState({})
  const [bindAgent, setBindAgent] = useState('claude')
  const [bindProfile, setBindProfile] = useState('')
  const supported = ['claude', 'codex', 'opencode', 'pi', 'qwen']
  const bindings = Object.entries(state.projectProfiles || {}).map(([key, id]) => {
    const [agent, ...rest] = key.split('|')
    const profile = state.profiles.find(item => item.id === id)
    return { key, agent, path: rest.join('|'), id, name: profile?.name || id }
  })
  const bindOptions = state.profiles.filter(profile => profile.agent === bindAgent && profile.available)
  async function loadNative() {
    setNative(current => ({ ...current, loading: true }))
    try { const result = await workspace.nativeAuth(); setNative({ loading: false, items: result.items || [] }) }
    catch (error) { setNative({ loading: false, items: [], error: localizeMessage(String(error?.message || error)) }) }
  }
  useEffect(() => { void loadNative() }, [])
  async function runProbe() {
    setProbing(true); setProbe(null)
    try { setProbe(await workspace.providerProbe(probeAgent ? { agent: probeAgent } : {})) }
    catch (error) { setProbe({ items: [], error: localizeMessage(String(error?.message || error)) }) }
    finally { setProbing(false) }
  }
  async function checkBalance(row) {
    setBalances(current => ({ ...current, [row.id]: { loading: true } }))
    try {
      const result = await workspace.providerBalance({ agent: row.agent, id: row.id })
      const text = result.supported ? new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(result.balance) + ' ' + (result.currency || '')
        : (localizeMessage(result.message) || t('该服务商不支持余额查询', 'Balance query not supported'))
      setBalances(current => ({ ...current, [row.id]: { text, supported: result.supported } }))
    } catch (error) {
      setBalances(current => ({ ...current, [row.id]: { error: localizeMessage(String(error?.message || error)) } }))
    }
  }
  const balanceProfiles = state.profiles.filter(row => row.available)
  const probeAgents = [...new Set((probe?.items || []).map(item => item.agent))]
  function recommendation(agent) {
    const rows = (probe?.items || []).filter(item => item.agent === agent)
    const selected = state.choices[agent] || ''
    const currentRow = rows.find(item => item.id === selected)
    if (!selected || !currentRow || currentRow.ok) return null
    return rows.filter(item => item.ok).sort((a, b) => a.latencyMs - b.latencyMs)[0] || null
  }
  return <div className="ah-settings-pane">
    <section className="ah-settings-section">
      <div className="ah-settings-heading"><h4><ShieldAlert size={15}/>{t('原生登录状态', 'Native login status')}</h4>
        <button type="button" className="ah-link" disabled={native.loading} onClick={() => void loadNative()}><RefreshCw size={13} className={native.loading ? 'ah-rotating' : ''}/>{t('刷新', 'Refresh')}</button></div>
      <div className="ah-native-grid">
        {native.items.map(item => <div className="ah-native-card" key={item.agent} data-on={item.loggedIn || undefined}>
          <Brand agent={item.agent} size={24}/>
          <div><strong>{labels[item.agent] || item.agent}</strong>
            <small>{localizeMessage(item.detail) || (item.loggedIn ? t('已检测到原生登录', 'Native login detected') : t('未检测到原生登录凭据', 'No native credentials detected'))}</small>
            <small>{[localizeMessage(item.source), item.plan].filter(Boolean).join(' · ') || (native.loading ? t('检测中…', 'Checking…') : '')}</small>
          </div>
          <em data-on={item.loggedIn || undefined}>{item.loggedIn ? t('已登录', 'Logged in') : t('未登录', 'Not logged in')}</em>
        </div>)}
        {native.error && <p role="alert">{native.error}</p>}
      </div>
    </section>

    <section className="ah-settings-section">
      <h4><Activity size={15}/>{t('服务商延迟与可用性检测', 'Provider latency & availability')}</h4>
      <div className="ah-settings-inline">
        <select aria-label={t('选择检测范围', 'Probe scope')} value={probeAgent} onChange={event => setProbeAgent(event.target.value)}>
          <option value="">{t('全部服务商', 'All providers')}</option>
          {supported.map(agent => <option key={agent} value={agent}>{labels[agent] || agent}</option>)}
        </select>
        <button type="button" className="ah-primary" disabled={probing} onClick={() => void runProbe()}>
          <Activity size={14}/>{probing ? t('检测中…', 'Checking…') : t('开始检测', 'Run probe')}</button>
      </div>
      {probe?.error && <p role="alert">{probe.error}</p>}
      {probe && !probe.error && !probe.items.length && <p className="ah-settings-hint">{t('没有可检测的服务商配置。', 'No provider configurations to probe.')}</p>}
      {probeAgents.map(agent => {
        const rows = probe.items.filter(item => item.agent === agent).sort((a, b) => Number(b.ok) - Number(a.ok) || (a.latencyMs || 99999) - (b.latencyMs || 99999))
        const fallback = recommendation(agent)
        return <div className="ah-probe-group" key={agent}>
          <h5><Brand agent={agent} size={17}/>{labels[agent] || agent}</h5>
          {fallback && <div className="ah-probe-fallback" role="status">
            <span>{t('默认服务商检测失败，推荐备用：', 'Active provider failed; recommended fallback: ')}<b>{fallback.name}</b>{fallback.latencyMs ? ' · ' + fallback.latencyMs + ' ms' : ''}</span>
            <button type="button" className="ah-primary" onClick={() => workspace.chooseProfile(agent, fallback.id)}>{t('切换为默认', 'Use as default')}</button>
          </div>}
          {rows.map(row => <div className="ah-probe-row" key={row.id} data-ok={row.ok || undefined}>
            <span className="ah-cut">{row.name}{row.id === state.choices[agent] ? ' · ' + t('当前默认', 'active') : ''}<small className="ah-probe-source">{row.local ? t('本地配置', 'Local') : 'CC Switch'}</small></span>
            <em>{row.ok ? (row.latencyMs + ' ms · ' + row.models + t(' 个模型', ' models') + (row.cached ? ' · ' + t('缓存', 'cached') : '')) : localizeMessage(row.error)}</em>
          </div>)}
        </div>
      })}
    </section>

    <section className="ah-settings-section">
      <h4><Database size={15}/>{t('API 余额查询', 'API balance')}</h4>
      <p className="ah-settings-hint">{t('同时支持本机 CC Switch 配置和插件本地配置；支持 DeepSeek、Moonshot/Kimi、OpenRouter、SiliconFlow 等公开余额接口，其余服务商无法查询。', 'Works with both local CC Switch profiles and plugin profiles. Queries public balance endpoints such as DeepSeek, Moonshot/Kimi, OpenRouter and SiliconFlow.')}</p>
      {!balanceProfiles.length && <p className="ah-settings-hint">{t('暂无可查询的服务商配置（CC Switch 与本地配置都会显示在这里）。', 'No provider profiles available (both CC Switch and local profiles appear here).')}</p>}
      {balanceProfiles.map(row => {
        const stateRow = balances[row.id]
        return <div className="ah-balance-row" key={row.agent + row.id}>
          <span className="ah-cut"><Brand agent={row.agent} size={16}/>{row.name}<small>{labels[row.agent] || row.agent} · {row.local ? t('本地配置', 'Local') : 'CC Switch'}</small></span>
          {stateRow?.text && <em>{stateRow.text}</em>}
          {stateRow?.error && <em className="ah-error-text">{stateRow.error}</em>}
          <button type="button" className="ah-link" disabled={stateRow?.loading} onClick={() => void checkBalance(row)}>{stateRow?.loading ? t('查询中…', 'Checking…') : t('查询余额', 'Check balance')}</button>
        </div>
      })}
    </section>

    <section className="ah-settings-section">
      <h4><Star size={15}/>{t('项目服务商绑定', 'Per-project provider binding')}</h4>
      <p className="ah-settings-hint">{t('为不同项目固定使用不同服务商；打开该项目中的智能体会话时优先使用绑定配置。可选 CC Switch 配置或本地配置。', 'Bind a project to a specific provider; new terminals opened in that project prefer the bound profile. Includes CC Switch and local profiles.')}</p>
      <div className="ah-settings-inline">
        <select aria-label={t('绑定智能体', 'Agent')} value={bindAgent} onChange={event => { setBindAgent(event.target.value); setBindProfile('') }}>
          {supported.map(agent => <option key={agent} value={agent}>{labels[agent] || agent}</option>)}
        </select>
        <select aria-label={t('绑定服务商', 'Provider')} value={bindProfile} onChange={event => setBindProfile(event.target.value)}>
          <option value="">{t('选择服务商配置…', 'Select provider profile…')}</option>
          {bindOptions.map(profile => <option key={profile.id} value={profile.id}>{profile.name}{profile.model ? ' · ' + profile.model : ''}</option>)}
        </select>
        <button type="button" className="ah-primary" disabled={!state.cwd || !bindProfile}
          onClick={() => { workspace.bindProjectProfile(bindAgent, state.cwd, bindProfile); setBindProfile('') }}>{t('绑定当前项目', 'Bind current project')}</button>
      </div>
      <div className="ah-binding-current">{t('当前项目：', 'Current project: ')}{state.cwd || t('未选择', 'none')}</div>
      {bindings.map(item => <div className="ah-binding-row" key={item.key}>
        <Brand agent={item.agent} size={16}/>
        <span className="ah-cut" title={item.path}>{labels[item.agent] || item.agent} · {item.path}</span>
        <em className="ah-cut" title={item.name}>{item.name}</em>
        <button type="button" className="ah-provider-icon" title={t('取消绑定', 'Remove binding')} onClick={() => workspace.bindProjectProfile(item.agent, item.path, '')}><X size={14}/></button>
      </div>)}
    </section>
  </div>
}

function DataTab({ workspace, t }) {
  const [note, setNote] = useState(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)
  async function exportConfig() {
    setBusy(true); setNote(null)
    try {
      const config = await workspace.exportConfig()
      downloadText('dsh-uat-config.json', JSON.stringify(config, null, 2))
      setNote({ text: t('已导出配置（默认不包含 API Key 等密钥）。', 'Configuration exported (API keys and secrets are excluded).') })
    } catch (error) { setNote({ text: localizeMessage(String(error?.message || error)), error: true }) }
    finally { setBusy(false) }
  }
  async function importConfig(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true); setNote(null)
    try {
      const parsed = JSON.parse(await file.text())
      const result = await workspace.importConfig(parsed)
      setNote({ text: t('已导入 ' + result.applied + ' 项设置，' + result.imported + ' 个服务商配置（导入的服务商需重新填写 API Key）。', 'Imported ' + result.applied + ' settings and ' + result.imported + ' provider profiles (re-enter API keys for imported providers).') })
    } catch (error) { setNote({ text: localizeMessage(String(error?.message || error)), error: true }) }
    finally { setBusy(false) }
  }
  return <div className="ah-settings-pane">
    <section className="ah-settings-section">
      <h4><Database size={15}/>{t('配置导入导出', 'Import / export configuration')}</h4>
      <p className="ah-settings-hint">{t('导出内容包含界面偏好、启动预设、项目绑定、收藏和服务商配置元数据；默认不包含 API Key 或令牌。导入后，本地服务商需要重新填写 API Key。', 'The export contains preferences, launch presets, project bindings, favorites and provider metadata, but never API keys or tokens. Imported local providers require re-entering their API key.')}</p>
      <div className="ah-settings-inline">
        <button type="button" className="ah-primary" disabled={busy} onClick={() => void exportConfig()}><Download size={14}/>{t('导出配置（不含密钥）', 'Export config (no secrets)')}</button>
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}><Upload size={14}/>{t('导入配置', 'Import config')}</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={event => void importConfig(event)}/>
      </div>
      {note && <p role={note.error ? 'alert' : 'status'}>{note.text}</p>}
    </section>
  </div>
}

function UsageTab({ workspace, t }) {
  const [days, setDays] = useState(30)
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function load(refresh = false) {
    setBusy(true); setError('')
    try { setData(await workspace.usageStats({ days, refresh })) }
    catch (err) { setError(/unknown method/i.test(err?.message || '') ? t('宿主尚未更新，请重启 DSH 后重试', 'Host is outdated, restart DSH and retry') : localizeMessage(String(err?.message || err))) }
    finally { setBusy(false) }
  }
  useEffect(() => { void load(false) }, [days])
  const fmt = value => new Intl.NumberFormat().format(Number(value) || 0)
  const cost = data?.estimatedCostUSD != null ? '$' + Number(data.estimatedCostUSD).toFixed(2) : '—'
  return <div className="ah-settings-pane">
    <section className="ah-settings-section">
      <div className="ah-settings-heading"><h4><TrendingUp size={15}/>{t('Token 消耗统计与费用估算', 'Token usage & cost estimate')}</h4>
        <span className="ah-settings-inline">
          <select value={days} onChange={event => setDays(Number(event.target.value))} aria-label={t('统计周期', 'Time range')}>
            <option value={7}>{t('近 7 天', 'Last 7 days')}</option>
            <option value={30}>{t('近 30 天', 'Last 30 days')}</option>
            <option value={90}>{t('近 90 天', 'Last 90 days')}</option>
          </select>
          <button type="button" className="ah-link" disabled={busy} onClick={() => void load(true)}><RefreshCw size={13} className={busy ? 'ah-rotating' : ''}/>{t('刷新', 'Refresh')}</button>
        </span></div>
      <p className="ah-settings-hint">{t('读取本机 Claude Code 与 Codex 会话记录中的 token 用量；费用按常见公开模型单价估算，仅供参考。', 'Reads token usage from local Claude Code and Codex transcripts. Cost is estimated from common public model prices and is for reference only.')}</p>
      {error && <p role="alert">{error}</p>}
      {data && <>
        <div className="ah-usage-cards">
          <div><small>{t('总 Token', 'Total tokens')}</small><strong>{fmt(data.totalTokens)}</strong></div>
          <div><small>{t('输入', 'Input')}</small><strong>{fmt(data.inputTokens)}</strong></div>
          <div><small>{t('输出', 'Output')}</small><strong>{fmt(data.outputTokens)}</strong></div>
          <div><small>{t('缓存读取', 'Cache read')}</small><strong>{fmt(data.cacheReadTokens)}</strong></div>
          <div><small>{t('预估费用', 'Estimated cost')}</small><strong>{cost}</strong></div>
          <div><small>{t('会话数', 'Sessions')}</small><strong>{fmt(data.sessions)}</strong></div>
        </div>
        {data.byModel?.length ? <div className="ah-usage-table">
          <div className="ah-usage-row ah-usage-head"><span>{t('模型', 'Model')}</span><span>{t('输入', 'Input')}</span><span>{t('输出', 'Output')}</span><span>{t('缓存读取', 'Cache')}</span><span>{t('预估费用', 'Cost')}</span></div>
          {data.byModel.map(row => <div className="ah-usage-row" key={row.model}>
            <span className="ah-cut" title={row.model}>{row.model}</span>
            <span>{fmt(row.input)}</span><span>{fmt(row.output)}</span><span>{fmt(row.cacheRead)}</span>
            <span>{row.costUSD != null ? '$' + Number(row.costUSD).toFixed(2) : '—'}</span>
          </div>)}
        </div> : <p className="ah-settings-hint">{t('该时间范围内没有找到可统计的会话用量。', 'No usage found in this time range.')}</p>}
      </>}
    </section>
  </div>
}

function AboutTab({ workspace, t }) {
  const [info, setInfo] = useState(() => workspace.snapshot().pluginUpdateInfo || null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  async function check(force) {
    setBusy(true)
    try {
      const result = await workspace.checkPluginUpdate(force)
      setInfo(result || workspace.snapshot().pluginUpdateInfo || { error: t('检查更新失败', 'Update check failed') })
    } catch (error) { setInfo({ error: localizeMessage(String(error?.message || error)) }) }
    finally { setBusy(false) }
  }
  useEffect(() => { void check(true) }, [])
  const command = info?.command || 'dsh plugin --profile web update dsh-uat'
  const version = info?.current || ''
  const issueLink = (title, body) => 'https://github.com/lllle1yh/dsh-Uat/issues/new?title=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(body)
  const bugLink = issueLink('[Bug] ', '### ' + t('问题描述', 'What happened') + '\n\n\n### ' + t('复现步骤', 'Steps to reproduce') + '\n\n\n### ' + t('环境', 'Environment') + '\n- dsh-Uat: ' + (version ? 'v' + version : '') + '\n- DSH:\n- OS: Windows\n')
  const featureLink = issueLink('[Feature] ', '### ' + t('想要的功能', 'Feature') + '\n\n\n### ' + t('使用场景', 'Use case') + '\n\n')
  return <div className="ah-settings-pane">
    <section className="ah-settings-section">
      <h4><Info size={15}/>{t('关于 dsh-Uat', 'About dsh-Uat')}</h4>
      <div className="ah-about-line"><strong>dsh-Uat</strong>
        {info?.current && <span>v{info.current}</span>}
        {info?.updateAvailable && <b className="ah-danger-badge">{t('发现新版本 v', 'Update available v')}{info.latest}</b>}
        <button type="button" className="ah-link" disabled={busy} onClick={() => void check(true)}><RefreshCw size={13} className={busy ? 'ah-rotating' : ''}/>{t('检查更新', 'Check for updates')}</button>
      </div>
      {info?.error && <p role="status">{localizeMessage(info.error)}</p>}
      {info?.updateAvailable && <div className="ah-plugin-banner"><span>{t('发现新版本：v', 'New version: v')}{info.current} → <strong>v{info.latest}</strong></span>
        <code>{command}</code>
        <button type="button" className="ah-link" onClick={() => { try { void navigator.clipboard?.writeText(command).then(() => setCopied(true)).catch(() => {}) } catch { /* ignore */ } }}>{copied ? t('已复制', 'Copied') : t('复制命令', 'Copy command')}</button>
      </div>}
      <div className="ah-star-card">
        <div>
          <strong>{t('喜欢 dsh-Uat？', 'Enjoying dsh-Uat?')}</strong>
          <span>{t('如果它帮你更方便地管理智能体会话，欢迎到 GitHub 点个 Star 支持一下。', 'If it helps manage your agent sessions inside DSH, consider giving it a Star on GitHub.')}</span>
        </div>
        <a className="ah-star-button" href="https://github.com/lllle1yh/dsh-Uat" target="_blank" rel="noreferrer">
          <Star size={14} fill="currentColor"/>{t('在 GitHub 点 Star', 'Star on GitHub')}
        </a>
      </div>
      <div className="ah-feedback-card">
        <div>
          <strong>{t('问题反馈与功能建议', 'Feedback & feature requests')}</strong>
          <span>{t('遇到问题或有新的想法，可以在 GitHub 提交 Issue，方便跟踪和回复。', 'Found a bug or have an idea? Open an issue on GitHub so it can be tracked and answered.')}</span>
        </div>
        <div className="ah-feedback-actions">
          <a className="ah-feedback-button" href={bugLink} target="_blank" rel="noreferrer"><Bug size={14}/>{t('提交问题', 'Report a bug')}</a>
          <a className="ah-feedback-button" href={featureLink} target="_blank" rel="noreferrer"><Lightbulb size={14}/>{t('功能建议', 'Feature request')}</a>
          <a className="ah-feedback-link" href="https://github.com/lllle1yh/dsh-Uat/issues" target="_blank" rel="noreferrer">{t('查看问题列表', 'View issues')}</a>
        </div>
      </div>
      <p className="ah-settings-hint">{t('dsh-Uat 是 DeepSeek Harness 插件，将本机 CLI 智能体接入 DSH 会话页。插件不会代理模型请求，也不修改 CLI 历史或全局配置。', 'dsh-Uat is a DeepSeek Harness plugin that embeds local CLI agents into DSH conversation tabs. It never proxies model requests or modifies CLI history or global configs.')}</p>
      <div className="ah-about-links">
        <a href="https://github.com/lllle1yh/dsh-Uat" target="_blank" rel="noreferrer">GitHub</a>
        <a href="https://www.npmjs.com/package/dsh-uat" target="_blank" rel="noreferrer">npm</a>
        <a href="https://github.com/lllle1yh/dsh-Uat/releases" target="_blank" rel="noreferrer">Releases</a>
        <a href="https://github.com/lllle1yh/dsh-Uat/issues" target="_blank" rel="noreferrer">Issues</a>
      </div>
    </section>
  </div>
}

export function SettingsDialog({ workspace, onClose }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const lang = state.language === 'en' ? 'en' : 'zh'
  const t = (zh, en) => lang === 'en' ? en : zh
  const [tab, setTab] = useState('general')
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const tabs = [
    ['general', Settings, t('通用', 'General')],
    ['launch', Play, t('启动配置', 'Launch')],
    ['providers', Activity, t('服务商', 'Providers')],
    ['usage', TrendingUp, t('用量', 'Usage')],
    ['data', Database, t('数据', 'Data')],
    ['about', Info, t('关于', 'About')],
  ]
  return <dialog ref={ref} className="ah-providers ah-settings" aria-labelledby="ah-settings-title" onCancel={event => { event.preventDefault(); onClose() }}>
    <header className="ah-provider-heading">
      <Settings size={19}/><strong id="ah-settings-title">{t('设置', 'Settings')}</strong>
      {state.pluginUpdateInfo?.current && <span className="ah-settings-version">v{state.pluginUpdateInfo.current}</span>}
      <span className="ah-settings-space"/>
      <button type="button" className="ah-provider-icon" title={t('关闭设置', 'Close settings')} aria-label={t('关闭设置', 'Close settings')} onClick={onClose}><X size={17}/></button>
    </header>
    <div className="ah-settings-tabs" role="tablist">
      {tabs.map(([id, Icon, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id} data-active={tab === id || undefined}
        onClick={() => setTab(id)}><Icon size={14}/>{label}
        {id === 'about' && state.pluginUpdateInfo?.updateAvailable && <i className="ah-red-dot ah-red-dot-btn" title={t('发现插件新版本', 'Plugin update available')} aria-label={t('发现插件新版本', 'Plugin update available')}/>}
      </button>)}
    </div>
    <div className="ah-settings-body">
      {tab === 'general' && <GeneralTab workspace={workspace} state={state} t={t}/>}
      {tab === 'launch' && <LaunchTab workspace={workspace} state={state} t={t}/>}
      {tab === 'providers' && <ProvidersTab workspace={workspace} state={state} t={t}/>}
      {tab === 'usage' && <UsageTab workspace={workspace} t={t}/>}
      {tab === 'data' && <DataTab workspace={workspace} t={t}/>}
      {tab === 'about' && <AboutTab workspace={workspace} t={t}/>}
    </div>
  </dialog>
}
