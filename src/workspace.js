import { api } from './connection.js'
import { createTerminal } from './terminal.js'
import { readProjects, moveProject } from './projects.js'
import { createAppCenter } from './app-center.js'
import { projectHistory, readFlags, sessionIdentity, updateFlags } from './session-state.js'
import { labels, updateLabels } from './agent-labels.js'
import { normalizeTheme } from './terminal-theme.js'
import { currentLanguage, localizeMessage, tr } from './i18n.js'

const profileAgents = ['claude', 'codex', 'opencode', 'pi', 'qwen']
const historyTtl = 15_000
const initialFilters = { query: '', provider: '', local: false, named: false }
export const basename = path => path?.split(/[\\/]/).filter(Boolean).pop() || path || ''
const dirKeyOf = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

const storagePrefix = 'dsh-uat:'
const legacyPrefix = ['dsh', ['agent', 'hangar'].join('-')].join('-') + ':'
function read(name) {
  try {
    const value = localStorage.getItem(storagePrefix + name)
    if (value !== null) return value
    const legacy = localStorage.getItem(legacyPrefix + name)
    if (legacy !== null) {
      localStorage.setItem(storagePrefix + name, legacy)
      return legacy
    }
    return null
  } catch { return null }
}
function save(name, value) {
  try { localStorage.setItem(storagePrefix + name, value) } catch { /* session only */ }
}
function savedChoices() {
  try {
    const saved = JSON.parse(read('choices-v1') || '{}')
    return Object.fromEntries(profileAgents.filter(a => typeof saved[a] === 'string' && saved[a]).map(a => [a, saved[a]]))
  } catch { return {} }
}
function previous() {
  try {
    return JSON.parse(read('tabs') || '[]').filter(t => typeof t?.agent === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(t.agent) &&
      typeof t.cwd === 'string' && t.cwd && typeof t.title === 'string'
      && (t.resumeId == null || typeof t.resumeId === 'string'))
  } catch { return [] }
}

function readOpenTabs() {
  try {
    const raw = JSON.parse(read('open-tabs-v1') || 'null')
    const rows = Array.isArray(raw) ? raw : Array.isArray(raw?.tabs) ? raw.tabs : []
    const tabs = rows.filter(t => t && typeof t.agent === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(t.agent) &&
      typeof t.cwd === 'string' && t.cwd && typeof t.title === 'string' &&
      (t.resumeId == null || typeof t.resumeId === 'string'))
      .slice(0, 20)
      .map(t => ({ id: typeof t.id === 'string' ? t.id : '', agent: t.agent, cwd: t.cwd,
        title: t.title || basename(t.cwd), resumeId: typeof t.resumeId === 'string' && t.resumeId ? t.resumeId : undefined }))
    return { tabs, active: typeof raw?.active === 'string' ? raw.active : null }
  } catch { return { tabs: [], active: null } }
}

function readLaunchConfigs() {
  try {
    const raw = JSON.parse(read('launch-configs-v1') || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const result = {}
    for (const agent of Object.keys(raw)) {
      if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(agent)) continue
      const entry = raw[agent]
      if (!entry || typeof entry !== 'object') continue
      const presets = (Array.isArray(entry.presets) ? entry.presets : [])
        .filter(p => p && typeof p.id === 'string' && typeof p.name === 'string')
        .slice(0, 20).map(p => ({
          id: p.id, name: p.name.slice(0, 60), args: typeof p.args === 'string' ? p.args.slice(0, 2000) : '',
          env: typeof p.env === 'string' ? p.env.slice(0, 4000) : '', dangerous: p.dangerous === true,
        }))
      result[agent] = { activeId: typeof entry.activeId === 'string' ? entry.activeId : '', presets }
    }
    return result
  } catch { return {} }
}
function readProjectProfiles() {
  try {
    const raw = JSON.parse(read('project-profiles-v1') || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(Object.entries(raw).filter(([k, v]) => typeof k === 'string' && k.includes('|') && typeof v === 'string').slice(0, 200))
  } catch { return {} }
}
function readSettings() {
  const defaults = { notifications: true, closeConfirm: true, restoreActive: true, trashDays: 30 }
  try {
    const raw = JSON.parse(read('settings-v1') || '{}')
    return {
      notifications: raw.notifications !== false,
      closeConfirm: raw.closeConfirm !== false,
      restoreActive: raw.restoreActive !== false,
      trashDays: Number.isFinite(Number(raw.trashDays)) ? Math.min(365, Math.max(0, Number(raw.trashDays))) : defaults.trashDays,
    }
  } catch { return defaults }
}

export function createWorkspace(ctx, options = {}) {
  const openView = typeof options.openView === 'function' ? options.openView : () => {}
  const openConversation = typeof options.openConversation === 'function' ? options.openConversation : () => {}
  const setShortcuts = typeof options.setShortcuts === 'function' ? options.setShortcuts : () => {}
  const storedFont = Number(read('font'))
  const listeners = new Set()
  const terminals = new Map()
  const views = new Map()
  const noticeTimers = new Map()
  const sessionWatch = new Map()
  let disposed = false
  let restoreTimer = null
  let pluginUpdateTimer = null
  const conversationSyncTimers = new Set()
  let originals = []
  const dirKey = agent => agent ? 'cwd:' + agent : 'cwd'
  let refreshPending = false
  let load = 0, freshUntil = 0, menuLoadUntil = 0
  let initialQuick = ['claude', 'codex', 'opencode']
  try {
    const parsed = JSON.parse(read('quick-agents-v1'))
    if (Array.isArray(parsed)) initialQuick = parsed.filter(id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(id)).slice(0, 12)
  } catch { /* use defaults */ }
  let state = {
    tabs: [], active: null, dshView: 'chat', overlayTarget: null, quickAgents: initialQuick, previous: previous(), cwd: read('cwd') || '',
    font: storedFont >= 9 && storedFont <= 22 ? storedFont : 14,
    terminalTheme: normalizeTheme(read('terminal-theme-v1')),
    busy: false, history: [], agents: {}, agentList: [], errors: [], filters: initialFilters,
    sessionFlags: readFlags(read('session-flags-v1')), archived: [], sessionMenu: null, migrateDialog: null, sessionFork: false,
    projects: readProjects(read('projects-v1')), menuOpen: false,
    profiles: [], choices: savedChoices(), profileError: '', loadingProfiles: false, canOpen: false, canSave: false,
    hasSwitchProfiles: false, providerReady: false, providerDialog: null,
    language: read('language-v1') === 'en' ? 'en' : 'zh',
    launchConfigs: readLaunchConfigs(),
    projectProfiles: readProjectProfiles(),
    settings: readSettings(),
    pluginUpdateInfo: null,
  }
  function patch(data) {
    if (data.choices) save('choices-v1', JSON.stringify(data.choices))
    state = { ...state, ...data }
    for (const notify of listeners) notify()
  }
  function currentConversationSurface() {
    try {
      const list = [...document.querySelectorAll('[data-conversation-content]')]
      const el = list.find(item => item.getClientRects().length > 0) || list[0] || null
      return el ? { el, session: el.getAttribute('data-conversation-session') || '' } : null
    } catch { return null }
  }
  // The native 智能体 view is the management page (project/agent launcher).
  function showAgentView() {
    patch({ dshView: 'agent', overlayTarget: currentConversationSurface() })
    const blankSwitched = leaveBlankSession()
    openView()
    if (blankSwitched) {
      const retry = () => { if (!disposed) openView() }
      setTimeout(retry, 80)
      setTimeout(retry, 380)
    }
  }
  // Terminal sessions and agent history open under the native 对话 view.
  function focusConversationView() {
    try { return openConversation() !== false } catch { return false }
  }
  function currentDshSession() {
    const surface = currentConversationSurface()
    if (surface?.session) return surface.session
    try {
      const row = document.querySelector('[data-sidebar-scrollport] [role="treeitem"][data-row-key^="session:"][aria-selected="true"]') ||
        document.querySelector('[data-sidebar-scrollport] [role="treeitem"][data-row-key^="session:"][class*="selected"]')
      return row?.getAttribute('data-row-key')?.slice('session:'.length) || ''
    } catch { return '' }
  }
  function isBlankDshSession(id) {
    try { return ctx?.sessions?.list?.getSnapshot?.()?.byId?.[id]?.blank === true } catch { return false }
  }
  function previousDshSession() {
    try {
      const current = currentDshSession()
      const rows = [...document.querySelectorAll('[data-sidebar-scrollport] [role="treeitem"][data-row-key^="session:"]')]
      const candidate = rows.find(row => {
        const id = row.getAttribute('data-row-key')?.slice('session:'.length) || ''
        return id && id !== current && row.getAttribute('aria-selected') !== 'true' && !row.getAttribute('aria-description') && !isBlankDshSession(id)
      })
      if (candidate) return candidate.getAttribute('data-row-key')?.slice('session:'.length) || ''
      // Collapsed workspaces keep their sessions out of the DOM; read the workspace snapshot as fallback.
      const snapshot = ctx?.workspaces?.list?.getSnapshot?.()
      const items = snapshot?.items || []
      const archived = new Set(snapshot?.archivedSessionIds || [])
      const candidates = []
      for (const item of items) for (const id of (item.sessionIds || [])) {
        if (!id || id === current || isBlankDshSession(id)) continue
        candidates.push(id)
      }
      return candidates.find(id => !archived.has(id)) || candidates[0] || ''
    } catch { return '' }
  }
  // A new blank DSH session hides the native view tabs. Switch to an existing
  // conversation so the top view bar and the embedded terminal shell stay intact.
  function leaveBlankSession() {
    try {
      if (document.querySelector('[data-conversation-tabs]')) return false
      const id = previousDshSession()
      if (!id) return false
      const nav = ctx?.uiWorkspace
      if (typeof nav?.openSession !== 'function') return false
      nav.openSession(id)
      return true
    } catch { return false }
  }
  function scheduleConversationRetry() {
    for (const timer of conversationSyncTimers) clearTimeout(timer)
    conversationSyncTimers.clear()
    const retry = () => {
      if (disposed) return
      leaveBlankSession()
      focusConversationView()
    }
    conversationSyncTimers.add(setTimeout(retry, 70))
    conversationSyncTimers.add(setTimeout(retry, 360))
  }
  function showConversationView() {
    if (state.dshView !== 'chat') patch({ dshView: 'chat' })
    // Leave Plugins / Settings / other main panels before focusing the conversation view.
    let switched = false
    try {
      const layout = ctx?.layout
      const snapshot = layout?.panelInfo?.getSnapshot?.()
      const panel = snapshot ? snapshot.activePanelId : undefined
      if (panel !== null && panel !== undefined) { layout?.selectPanel?.(null); switched = true }
      else if (panel === undefined && typeof layout?.selectPanel === 'function') { layout.selectPanel(null); switched = true }
    } catch { /* layout unavailable */ }
    const blankSwitched = !switched && leaveBlankSession()
    const focused = focusConversationView()
    if (switched || blankSwitched || !focused) scheduleConversationRetry()
  }
  function saveOpenTabs(tabs, active) {
    const rows = tabs.filter(tab => typeof tab.agent === 'string' && tab.cwd && typeof tab.title === 'string')
      .slice(0, 20)
      .map(({ id, agent, cwd, title, resumeId }) => ({ id, agent, cwd, title, resumeId: typeof resumeId === 'string' ? resumeId : undefined }))
    save('open-tabs-v1', JSON.stringify({ active: typeof active === 'string' ? active : null, tabs: rows }))
  }
  function persist(tabs, active, previous = state.previous) {
    const saved = [...tabs, ...previous].map(({ agent, cwd, title, resumeId }) => ({ agent, cwd, title, resumeId }))
    save('tabs', JSON.stringify(saved))
    saveOpenTabs(tabs, active)
    patch({ tabs, active, previous })
  }
  function updateProjects(changes) {
    const projects = { ...state.projects, ...changes }
    save('projects-v1', JSON.stringify(projects))
    patch({ projects })
  }
  function changeView(provider) {
    views.set(state.filters.provider, state.filters)
    const filters = views.get(provider) || { ...initialFilters, provider }
    const path = read(dirKey(provider)) ||
      state.history.find(s => s.cwd && (!provider || s.agent === provider))?.cwd || read('cwd') || ''
    return { filters, cwd: path }
  }
  function rememberProject(agent, cwd) {
    save(dirKey(agent), cwd)
    if (!state.filters.provider) save(dirKey(''), cwd)
    return !state.filters.provider || state.filters.provider === agent ? { cwd } : {}
  }
  function changeSession(key, changes) {
    const sessionFlags = updateFlags(state.sessionFlags, key, changes)
    if (!key.startsWith('tab:')) {
      const persistent = Object.entries(sessionFlags).filter(([id]) => !id.startsWith('tab:'))
      save('session-flags-v1', JSON.stringify(Object.fromEntries(persistent)))
    }
    patch({ sessionFlags, ...projectHistory(originals, sessionFlags) })
    if (changes.title) {
      const renamed = tab => sessionIdentity(tab, true).key === key ? { ...tab, title: sessionFlags[key].title } : tab
      persist(state.tabs.map(renamed), state.active, state.previous.map(renamed))
    }
  }
  function tabNotice(id, text, error = false, restored = false) {
    clearTimeout(noticeTimers.get(id))
    noticeTimers.delete(id)
    if (!terminals.has(id)) return
    if (!text) {
      patch({ tabs: state.tabs.map(t => t.id === id ? { ...t, imageNotice: null } : t) })
      return
    }
    patch({ tabs: state.tabs.map(t => t.id === id ? { ...t, imageNotice: { text, error, restored } } : t) })
    noticeTimers.set(id, setTimeout(() => {
      noticeTimers.delete(id)
      if (terminals.has(id)) patch({ tabs: state.tabs.map(t => t.id === id ? { ...t, imageNotice: null } : t) })
    }, restored ? 30000 : error ? 8000 : 3500))
  }
  function notifyTab(id, body) {
    if (!state.settings?.notifications) return
    if (id === state.active && typeof document !== 'undefined' && document.visibilityState === 'visible') return
    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
      const tab = state.tabs.find(item => item.id === id)
      if (!tab) return
      const notice = new Notification((labels[tab.agent] || tab.agent) + ' · ' + tab.title, { body: localizeMessage(body || tr('后台任务已结束', 'Background task finished')), silent: false })
      notice.onclick = () => { try { window.focus() } catch { /* ignore */ } activateTab(id) }
    } catch { /* notification unavailable */ }
  }
  function markAttention(id, reason = '') {
    if (!id || state.active === id) return
    if (!state.tabs.some(tab => tab.id === id && !tab.attention)) return
    patch({ tabs: state.tabs.map(tab => tab.id === id ? { ...tab, attention: true } : tab) })
    notifyTab(id, reason || tr('后台终端有新提醒', 'Background terminal needs attention'))
  }
  function markRead(item, tab) {
    const { key } = sessionIdentity(item, tab)
    if (state.sessionFlags[key]?.unread) changeSession(key, { unread: false })
  }
  function select(id) {
    const tab = state.tabs.find(t => t.id === id)
    if (tab) markRead(tab, true)
    const tabs = tab?.attention ? state.tabs.map(item => item.id === id ? { ...item, attention: false } : item) : state.tabs
    patch({ active: id, ...(id ? { overlayTarget: currentConversationSurface() } : {}), ...(tabs !== state.tabs ? { tabs } : {}), ...(tab && rememberProject(tab.agent, tab.cwd)) })
    saveOpenTabs(state.tabs, id)
    if (id) terminals.get(id)?.focus()
  }
  function project(cwd, provider = state.filters.provider) {
    if (cwd?.trim()) {
      save(dirKey(provider), cwd.trim())
      if (provider === state.filters.provider) patch({ cwd: cwd.trim() })
    }
  }
  function stopWatch(id) {
    const entry = sessionWatch.get(id)
    if (entry?.timer) clearTimeout(entry.timer)
    sessionWatch.delete(id)
  }
  function pokeWatch(id) {
    const entry = sessionWatch.get(id)
    if (!entry) return
    if (!state.tabs.some(tab => tab.id === id) || state.tabs.find(tab => tab.id === id)?.resumeId) return
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = setTimeout(() => entry.check(), 1500)
  }
  function watchNewSession(id, agent, cwd, startedAt, baseline) {
    const delays = [2000, 5000, 10000, 20000, 30000, 60000, 120000, 180000]
    const target = dirKeyOf(cwd)
    let step = 0
    const entry = { timer: null, check: null }
    const schedule = delay => {
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => { void entry.check() }, delay)
    }
    entry.check = async () => {
      if (disposed) return stopWatch(id)
      const currentTab = state.tabs.find(tab => tab.id === id)
      if (!currentTab) return stopWatch(id)
      if (currentTab.resumeId) return stopWatch(id)
      try {
        const { items } = await api('sessions', { agent, limit: 30 })
        if (disposed) return
        const match = (items || []).find(item => item && item.id && !baseline.has(item.id) &&
          dirKeyOf(item.cwd) === target && typeof item.updatedAt === 'number' && item.updatedAt >= startedAt - 2000)
        const current = state.tabs.find(tab => tab.id === id)
        if (match && current && !current.resumeId) {
          const nextTitle = match.title || current.title
          patch({ tabs: state.tabs.map(tab => tab.id === id ? { ...tab, resumeId: match.id, title: nextTitle } : tab) })
          persist(state.tabs, state.active)
          stopWatch(id)
          return
        }
      } catch { /* try again later */ }
      if (state.tabs.some(tab => tab.id === id) && !state.tabs.find(tab => tab.id === id)?.resumeId) {
        if (step < delays.length) schedule(delays[step++])
        else schedule(300000)
      } else stopWatch(id)
    }
    sessionWatch.set(id, entry)
    schedule(delays[step++])
  }
  function activeLaunchPreset(agent) {
    const entry = state.launchConfigs?.[agent]
    if (!entry?.activeId) return null
    return entry.presets?.find(p => p.id === entry.activeId) || null
  }
  function open({ agent, cwd, resumeId, title, forkSource }, replaceId = null, previousItem = null, restoring = false) {
    if (!cwd || typeof agent !== 'string' || !agent) return
    if (!restoring && state.agentList.length && !state.agentList.some(item => item.id === agent)) return
    const existing = resumeId && state.tabs.find(t => t.agent === agent && t.resumeId === resumeId)
    if (existing && !replaceId) { select(existing.id); showConversationView(); return existing.id }
    const id = crypto.randomUUID()
    const root = title || basename(cwd)
    let label = root
    for (let i = 2; state.tabs.some(t => t.agent === agent && t.title === label && t.id !== replaceId); i++) {
      label = root + ' · ' + i
    }
    const boundId = profileAgents.includes(agent) ? state.projectProfiles[agent + '|' + dirKeyOf(cwd)] : ''
    const boundProfile = boundId ? state.profiles.find(p => p.id === boundId && p.agent === agent && p.available) : null
    const profileId = profileAgents.includes(agent) ? (boundProfile ? boundProfile.id : state.choices[agent] || '') : ''
    const profile = state.profiles.find(p => p.id === profileId && p.agent === agent)
    if (!restoring && profileId && !profile?.available) {
      patch({ providerDialog: agent })
      if (!state.loadingProfiles) void refreshProfiles()
      return
    }
    const preset = activeLaunchPreset(agent)
    if (resumeId) markRead({ agent, id: resumeId }, false)
    showConversationView()
    const tab = { id, agent, cwd, resumeId, forkSource, title: label, status: 'starting', profileId, profileName: profile?.name,
      presetId: preset?.id || '', presetName: preset?.name || '', extraArgs: preset?.args || '', extraEnv: preset?.env || '', startedAt: Date.now() }
    const terminal = createTerminal(tab, {
      font: state.font,
      theme: state.terminalTheme,
      saveImage: payload => api('saveImage', payload),
      setShortcuts,
      onInput: () => pokeWatch(id),
      onBell: () => markAttention(id),
      notice: (text, error) => tabNotice(id, text, error),
    }, (status, message) => {
      if (!terminals.has(id)) return
      const previous = state.tabs.find(t => t.id === id)
      const backgroundEnd = (status === 'exited' || status === 'error') && state.active !== id
      patch({ tabs: state.tabs.map(t => t.id === id ? { ...t, status, message, ...(backgroundEnd ? { attention: true } : {}) } : t) })
      if (backgroundEnd && previous?.status !== status) notifyTab(id, message || tr('后台终端已结束', 'Background terminal finished'))
    })
    terminals.set(id, terminal)
    if (replaceId) {
      terminals.get(replaceId)?.dispose()
      terminals.delete(replaceId)
    }
    const tabs = replaceId ? state.tabs.map(t => t.id === replaceId ? tab : t) : [...state.tabs, tab]
    patch({ ...rememberProject(agent, cwd), overlayTarget: currentConversationSurface() })
    persist(tabs, id, state.previous.filter(t => t !== previousItem && !(resumeId && t.resumeId === resumeId && t.agent === agent)))
    if (!resumeId) {
      const baseline = new Set(state.history.filter(item => item.agent === agent).map(item => item.id))
      watchNewSession(id, agent, cwd, Date.now(), baseline)
    }
    return id
  }
  function close(id) {
    stopWatch(id)
    clearTimeout(noticeTimers.get(id))
    noticeTimers.delete(id)
    terminals.get(id)?.dispose()
    terminals.delete(id)
    const index = state.tabs.findIndex(t => t.id === id)
    if (state.sessionFlags['tab:' + id]) {
      const sessionFlags = { ...state.sessionFlags }
      delete sessionFlags['tab:' + id]
      patch({ sessionFlags })
    }
    const tabs = state.tabs.filter(t => t.id !== id)
    const next = tabs[index] || tabs.at(-1)
    if (state.active === id && next) patch(rememberProject(next.agent, next.cwd))
    persist(tabs, state.active === id ? next?.id || null : state.active)
  }
  let providerRequest = 0
  async function refreshProfiles(host) {
    const request = ++providerRequest
    patch({ loadingProfiles: true, profileError: '' })
    try {
      // Never send new methods to a host still being replaced during HMR.
      let caps = host?.agents ? host : await api('agents')
      if (caps.providerApi !== 1) {
        await new Promise(resolve => setTimeout(resolve, 1600))
        if (request !== providerRequest) return
        caps = await api('agents')
      }
      if (caps.providerApi !== 1) throw new Error(tr('服务商模块尚未更新。请刷新配置，或重启 DSH 后再试。', 'Provider module is outdated. Refresh profiles or restart DSH and retry.'))
      const { profiles, canOpen, canSave, hasSwitchProfiles, notes } = await api('providers')
      if (request !== providerRequest) return
      patch({ profiles, canOpen, canSave, hasSwitchProfiles, providerReady: true,
        profileError: (notes || []).map(note => localizeMessage(note)).join(' '), loadingProfiles: false })
    } catch (error) {
      if (request !== providerRequest) return
      patch({ profiles: [], canSave: false, canOpen: false, providerReady: false, loadingProfiles: false,
        profileError: /unknown method/i.test(error.message) ? tr('服务商模块正在更新，请刷新配置。', 'Provider module is updating; refresh profiles.') : localizeMessage(error.message) })
    }
  }
  async function refresh(force = false) {
    if (state.busy) { refreshPending ||= force; return }
    if (!force && Date.now() < freshUntil) return
    const generation = ++load
    patch({ busy: true, errors: [] })
    const errors = [], agents = { ...state.agents }, history = []
    let agentList = state.agentList
    try {
      const result = await api('agents')
      agentList = Array.isArray(result.agents) ? result.agents : []
      for (const agent of agentList) agents[agent.id] = agent.available
      updateLabels(agentList)
      if (generation === load) {
        patch({ agents, agentList, agentApi: result.agentApi, agentEdit: result.agentEdit, sessionFork: result.sessionFork || false })
        void refreshProfiles(result)
      }
    } catch (error) {
      errors.push(error.message)
    }
    const sessionAgents = (agentList.length ? agentList.filter(agent => agent.sessions)
      : [{ id: 'claude' }, { id: 'codex' }]).map(agent => agent.id)
    await Promise.all(sessionAgents.map(async agent => {
      try {
        const { items } = await api('sessions', { agent, limit: 200 })
        for (const item of items) {
          if (item.id && item.title && item.title !== '(empty session)') history.push({ ...item, agent })
        }
      } catch (err) {
        const cached = originals.filter(item => item.agent === agent)
        history.push(...cached)
        errors.push((labels[agent] || agent) + tr('：', ': ') + err.message + (cached.length ? tr('（显示上次结果）', ' (showing cached results)') : ''))
      }
    }))
    if (generation !== load) return
    freshUntil = errors.length ? 0 : Date.now() + historyTtl
    history.sort((a, b) => b.updatedAt - a.updatedAt)
    const { provider } = state.filters
    if (!state.cwd || (provider && !read(dirKey(provider)))) {
      project(history.find(s => s.cwd && (!provider || provider === s.agent))?.cwd)
    }
    originals = history
    const captured = new Map()
    for (const tab of state.tabs) {
      if (tab.resumeId || typeof tab.startedAt !== 'number') continue
      const target = dirKeyOf(tab.cwd)
      const match = history.find(item => item.agent === tab.agent && dirKeyOf(item.cwd) === target &&
        typeof item.updatedAt === 'number' && item.updatedAt >= tab.startedAt - 2000)
      if (match) captured.set(tab.id, match.id)
    }
    patch({ ...projectHistory(originals, state.sessionFlags), errors, busy: false, agents, agentList })
    if (captured.size) {
      const tabs = state.tabs.map(tab => captured.has(tab.id) ? { ...tab, resumeId: captured.get(tab.id) } : tab)
      persist(tabs, state.active)
      for (const id of captured.keys()) stopWatch(id)
    }
    if (refreshPending) { refreshPending = false; await refresh(true) }
  }
  const apps = createAppCenter({
    request: api, read, save,
    onChanged: () => { freshUntil = 0; void refresh(true) },
  })
  function restoreOpenTabs() {
    const saved = readOpenTabs()
    if (!saved.tabs.length) return
    const entries = []
    const errors = []
    let activeId = null
    for (const item of saved.tabs) {
      try {
        if (saved.active !== null && item.id === saved.active) {
          const existing = item.resumeId && state.tabs.find(tab => tab.agent === item.agent && tab.resumeId === item.resumeId)
          const id = existing ? existing.id : open({ agent: item.agent, cwd: item.cwd, title: item.title, resumeId: item.resumeId }, null, null, true)
          if (existing) select(existing.id)
          if (id) { activeId = id; entries.push({ tabId: id }) }
          else errors.push(item.agent + ': open returned empty')
        } else {
          const duplicate = (item.resumeId && state.tabs.some(tab => tab.agent === item.agent && tab.resumeId === item.resumeId)) ||
            entries.some(entry => entry.tab && item.resumeId && entry.tab.agent === item.agent && entry.tab.resumeId === item.resumeId)
          if (duplicate) continue
          entries.push({ tab: {
            id: crypto.randomUUID(), agent: item.agent, cwd: item.cwd,
            title: item.title || basename(item.cwd), resumeId: item.resumeId, status: 'suspended',
          } })
        }
      } catch (error) {
        errors.push(item.agent + ': ' + (error?.message || String(error)))
      }
    }
    const ordered = []
    for (const entry of entries) {
      const tab = entry.tab || state.tabs.find(item => item.id === entry.tabId)
      if (tab && !ordered.includes(tab)) ordered.push(tab)
    }
    const active = saved.active === null ? null : (ordered.some(tab => tab.id === activeId) ? activeId : (ordered[0]?.id ?? null))
    if (ordered.length) persist(ordered, active, state.previous)
    if (saved.active === null) {
      if (state.active !== null) patch({ active: null })
      saveOpenTabs(state.tabs, null)
    } else if (active) {
      select(active)
      tabNotice(active, tr('已恢复上次会话（DSH 重启前的进程已停止）', 'Restored previous session (the process before DSH restart has stopped)'), false, true)
    }
    save('open-tabs-restore-v1', JSON.stringify({
      at: Date.now(), saved: saved.tabs.length, restored: active ? 1 : 0,
      suspended: ordered.filter(tab => tab.status === 'suspended').length, errors,
    }))
  }
  function activateTab(id) {
    const tab = state.tabs.find(item => item.id === id)
    if (!tab) return undefined
    if (terminals.has(id)) {
      select(id)
      showConversationView()
      return id
    }
    return open({ agent: tab.agent, cwd: tab.cwd, title: tab.title, resumeId: tab.resumeId }, id)
  }
  restoreTimer = setTimeout(() => {
    restoreTimer = null
    try { restoreOpenTabs() } catch { /* keep restored tabs even if one fails */ }
  }, 0)
  if (state.settings.trashDays > 0) api('trashPrune', { days: state.settings.trashDays }).catch(() => {})
  async function checkPluginUpdate(force = false) {
    try {
      const info = await api('pluginUpdate', { force })
      if (!disposed && info) {
        if (info.error) info.error = localizeMessage(info.error)
        patch({ pluginUpdateInfo: info })
      }
      return info
    } catch (error) {
      if (!disposed) patch({ pluginUpdateInfo: { ...(state.pluginUpdateInfo || {}), error: /unknown method/i.test(error?.message || '') ? tr('宿主尚未更新，请重启 DSH 后重试', 'Host is outdated; restart DSH and retry') : localizeMessage(String(error?.message || error)), updateAvailable: false } })
      return null
    }
  }
  const schedulePluginUpdate = (initial = false) => {
    if (disposed) return
    void checkPluginUpdate(false)
    if (initial) {
      // Light background polling; the host caches registry results for 6 hours.
      pluginUpdateTimer = setInterval(() => { if (!disposed) void checkPluginUpdate(true) }, 30 * 60_000)
    }
  }
  setTimeout(() => schedulePluginUpdate(true), 1500)
  return {
    ctx, apps, refresh, refreshProfiles, project, open, close, select,
    changeSession,
    setSessionMenu(sessionMenu) { patch({ sessionMenu }) },
    setMigrateDialog(migrateDialog) { patch({ migrateDialog }) },
    forkSession(item, id) {
      if (!id || !(state.sessionFork === true || state.sessionFork[item.agent]) || state.agents[item.agent] !== true) return
      open({ agent: item.agent, cwd: item.cwd, title: item.title + tr(' · 分叉', ' · Fork'), forkSource: id })
    },
    manageProviders(agent) {
      patch({ providerDialog: agent })
      if (agent && !state.providerReady && !state.loadingProfiles) void refreshProfiles()
    },
    providerModels(args) { return api('providerModels', args) },
    searchSessions(query, limit = 40) { return api('searchSessions', { query, limit }) },
    pluginUpdate(force = false) { return api('pluginUpdate', { force }) },
    setOverlayTarget(info) { const current = state.overlayTarget; if (!current || !info || current.el !== info.el || current.session !== info.session) patch({ overlayTarget: info }) },
    async exportSession(item) {
      let detail
      try { detail = await api('exportSession', { agent: item.agent, path: item.path || item.id }) }
      catch (error) { if (!/unknown method/i.test(error?.message || '')) throw error; detail = await api('session', { agent: item.agent, path: item.path || item.id }) }
      const title = item.title || detail.title || tr('会话', 'Session')
      const en = currentLanguage() === 'en'
      const lines = [
        '# ' + title, '',
        '- ' + tr('智能体：', 'Agent: ') + (labels[item.agent] || item.agent),
        '- ' + tr('会话 ID：', 'Session ID: ') + (item.id || ''),
        '- ' + tr('项目：', 'Project: ') + (item.cwd || ''),
        '- ' + tr('更新时间：', 'Updated: ') + (item.updatedAt ? new Date(item.updatedAt).toLocaleString(en ? 'en-US' : 'zh-CN') : ''),
        '', '---', '',
      ]
      for (const message of detail.messages || []) {
        lines.push(message.role === 'user' ? tr('## 用户', '## User') : tr('## 助手', '## Assistant'), '', message.text || '', '')
      }
      const content = lines.join('\n')
      const safeTitle = title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'session'
      const filename = `${item.agent || 'session'}-${safeTitle}.md`
      try {
        const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      } catch { /* return content so callers can fall back */ }
      return { filename, content }
    },
    async migrateSession(item, targetCwd) {
      let result
      try {
        result = await api('migrateSession', { agent: item.agent, path: item.path || '', id: item.id || '', cwd: item.cwd || '', targetCwd })
      } catch (error) {
        if (/unknown method/i.test(error?.message || '')) throw new Error(tr('宿主尚未更新：请完全退出 DSH（包括托盘进程）后重新打开再试', 'Host is outdated: fully quit DSH (including the tray process) and try again'))
        throw error
      }
      freshUntil = 0
      await refresh(true)
      return result
    },
    trashList() { return api('trashList') },
    async trashRestore(name) { const result = await api('trashRestore', { name }); freshUntil = 0; await refresh(true); return result },
    async trashEmpty() { const result = await api('trashEmpty'); freshUntil = 0; await refresh(true); return result },
    async updateProvider(args, remove = false) {
      if (!state.canSave) throw new Error(tr('本地配置暂不可用，请刷新后再试', 'Local profiles are unavailable; refresh and retry'))
      const item = await api(remove ? 'deleteProvider' : 'saveProvider', args)
      providerRequest++
      const choices = { ...state.choices }
      const profiles = state.profiles.filter(p => p.id !== args.id)
      if (!remove) { profiles.unshift(item); choices[args.agent] = item.id }
      else if (choices[args.agent] === args.id) delete choices[args.agent]
      patch({ profiles, choices, loadingProfiles: false })
      return item
    },
    loadMenu() {
      if (Date.now() < menuLoadUntil) return
      menuLoadUntil = Date.now() + historyTtl
      queueMicrotask(() => { if (!state.busy) void refresh() })
    },
    chooseProfile(agent, id) {
      if (!profileAgents.includes(agent)) return
      if (id && !state.profiles.some(p => p.agent === agent && p.id === id && p.available)) return
      const choices = { ...state.choices }
      if (id) choices[agent] = id
      else delete choices[agent]
      patch({ choices })
    },
    toggleGroup(key) {
      const expanded = new Set(state.projects.expanded)
      if (expanded.has(key)) expanded.delete(key)
      else expanded.add(key)
      updateProjects({ expanded: [...expanded] })
    },
    moveGroup(from, to, after) {
      const order = moveProject(state.projects.order, state.history, from, to, after)
      if (order !== state.projects.order) updateProjects({ order })
    },
    toggleMenu() { patch({ menuOpen: !state.menuOpen }) },
    startInProject(agent, cwd, item) {
      open({ agent, cwd, title: item?.title, resumeId: item?.id })
    },
    showTab(id) {
      activateTab(id)
    },
    showProject(agent, cwd) {
      rememberProject(agent, cwd)
      patch({ active: null, cwd, filters: { ...initialFilters, provider: state.filters.provider, local: true } })
      showAgentView()
    },
    showLauncher() {
      patch({ active: null })
      showAgentView()
    },
    showProvider(provider) {
      patch({ active: null, ...changeView(provider) })
      showAgentView()
    },
    filter(changes) {
      patch({ filters: { ...(changes ? state.filters : initialFilters), ...changes, provider: state.filters.provider } })
    },
    setProviderFilter(provider) {
      const next = typeof provider === 'string' ? provider : ''
      if (next && next !== state.filters.provider && !state.agentList.some(item => item.id === next) && !(next in labels)) return
      if (state.filters.provider === next) return
      views.set(state.filters.provider, state.filters)
      patch({ filters: { ...state.filters, provider: next, local: false } })
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    snapshot: () => state,
    setQuickAgents(ids) {
      const list = Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(id)))].slice(0, 12) : []
      save('quick-agents-v1', JSON.stringify(list))
      patch({ quickAgents: list })
    },
    toggleQuickAgent(id) {
      if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) return
      const current = state.quickAgents || []
      const next = current.includes(id) ? current.filter(item => item !== id) : [...current, id].slice(0, 12)
      this.setQuickAgents(next)
    },
    batchSessions(keys, changes) {
      const targets = new Set(keys)
      let sessionFlags = { ...state.sessionFlags }
      for (const key of targets) sessionFlags = updateFlags(sessionFlags, key, changes)
      const persistent = Object.fromEntries(Object.entries(sessionFlags).filter(([id]) => !id.startsWith('tab:')))
      save('session-flags-v1', JSON.stringify(persistent))
      patch({ sessionFlags, ...projectHistory(originals, sessionFlags) })
    },
    async deleteSessions(items) {
      const errors = []
      const deleted = []
      for (const item of items || []) {
        if (!item?.path && !item?.id) { errors.push((item?.title || item?.id || tr('会话', 'Session')) + tr('：缺少本地会话信息', ': missing local session information')); continue }
        try {
          await api('deleteSession', { agent: item.agent, path: item.path || '', id: item.id || '', cwd: item.cwd || '', title: item.title || '' })
          deleted.push(item)
        } catch (error) {
          errors.push((item.title || item.id || tr('会话', 'Session')) + tr('：', ': ') + error.message)
        }
      }
      if (deleted.length) {
        const keys = new Set(deleted.map(item => item.agent + ':' + item.id))
        const sessionFlags = { ...state.sessionFlags }
        for (const key of keys) delete sessionFlags[key]
        const persistent = Object.fromEntries(Object.entries(sessionFlags).filter(([id]) => !id.startsWith('tab:')))
        save('session-flags-v1', JSON.stringify(persistent))
        originals = originals.filter(item => !keys.has(item.agent + ':' + item.id))
        freshUntil = 0
        patch({ sessionFlags, ...projectHistory(originals, sessionFlags) })
        await refresh(true)
      }
      return { deleted: deleted.length, errors }
    },
    setDshView(view) { if ((view === 'agent' || view === 'chat') && state.dshView !== view) patch({ dshView: view }) },
    // Clicking the "DSH 对话" tab returns to the native conversation page with no terminal opened.
    moveTab(fromId, targetId, after = false) {
      if (!fromId || !targetId || fromId === targetId) return
      const fromIndex = state.tabs.findIndex(tab => tab.id === fromId)
      if (fromIndex < 0) return
      const tabs = [...state.tabs]
      const [moved] = tabs.splice(fromIndex, 1)
      let targetIndex = tabs.findIndex(tab => tab.id === targetId)
      if (targetIndex < 0) return
      if (after) targetIndex++
      tabs.splice(targetIndex, 0, moved)
      persist(tabs, state.active)
    },
    projectProfileId(agent, cwd) {
      return profileAgents.includes(agent) ? state.projectProfiles[agent + '|' + dirKeyOf(cwd)] || '' : ''
    },
    effectiveProfileId(agent, cwd) {
      if (!profileAgents.includes(agent)) return ''
      const boundId = state.projectProfiles[agent + '|' + dirKeyOf(cwd)]
      const bound = boundId ? state.profiles.find(p => p.id === boundId && p.agent === agent && p.available) : null
      return bound ? bound.id : state.choices[agent] || ''
    },
    bindProjectProfile(agent, cwd, profileId) {
      if (!profileAgents.includes(agent) || typeof cwd !== 'string' || !cwd.trim()) return
      const key = agent + '|' + dirKeyOf(cwd)
      const next = { ...state.projectProfiles }
      if (profileId) next[key] = profileId
      else delete next[key]
      save('project-profiles-v1', JSON.stringify(next))
      patch({ projectProfiles: next })
    },
    setLanguage(language) {
      const next = language === 'en' ? 'en' : 'zh'
      save('language-v1', next)
      patch({ language: next })
    },
    saveLaunchPreset(agent, input) {
      if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(agent || '')) return
      const entry = state.launchConfigs[agent] || { activeId: '', presets: [] }
      const id = input?.id || 'preset:' + crypto.randomUUID()
      const preset = { id, name: String(input?.name || '').trim().slice(0, 60) || tr('未命名预设', 'Untitled preset'),
        args: String(input?.args || '').trim().slice(0, 2000), env: String(input?.env || '').trim().slice(0, 4000), dangerous: input?.dangerous === true }
      const presets = entry.presets.some(p => p.id === id) ? entry.presets.map(p => p.id === id ? preset : p) : [...entry.presets, preset]
      const launchConfigs = { ...state.launchConfigs, [agent]: { activeId: input?.active ? id : entry.activeId, presets } }
      save('launch-configs-v1', JSON.stringify(launchConfigs))
      patch({ launchConfigs })
      return preset
    },
    deleteLaunchPreset(agent, id) {
      const entry = state.launchConfigs[agent]
      if (!entry) return
      const launchConfigs = { ...state.launchConfigs, [agent]: { activeId: entry.activeId === id ? '' : entry.activeId,
        presets: entry.presets.filter(p => p.id !== id) } }
      save('launch-configs-v1', JSON.stringify(launchConfigs))
      patch({ launchConfigs })
    },
    setActivePreset(agent, id) {
      const entry = state.launchConfigs[agent] || { presets: [] }
      if (id && !entry.presets.some(p => p.id === id)) return
      const launchConfigs = { ...state.launchConfigs, [agent]: { ...entry, activeId: id || '' } }
      save('launch-configs-v1', JSON.stringify(launchConfigs))
      patch({ launchConfigs })
    },
    setSettings(changes) {
      const next = { ...state.settings }
      if (typeof changes?.notifications === 'boolean') next.notifications = changes.notifications
      if (typeof changes?.closeConfirm === 'boolean') next.closeConfirm = changes.closeConfirm
      if (typeof changes?.restoreActive === 'boolean') next.restoreActive = changes.restoreActive
      if (Number.isFinite(Number(changes?.trashDays))) next.trashDays = Math.min(365, Math.max(0, Math.round(Number(changes.trashDays))))
      save('settings-v1', JSON.stringify(next))
      patch({ settings: next })
      if (next.trashDays > 0 && Number(changes?.trashDays) >= 0) void api('trashPrune', { days: next.trashDays }).catch(() => {})
    },
    broadcast(ids, text, enter = true) {
      const targets = Array.isArray(ids) ? ids : []
      const data = String(text || '')
      if (!data) return { sent: [], skipped: [] }
      const sent = [], skipped = []
      for (const id of targets) {
        const tab = state.tabs.find(t => t.id === id)
        const terminal = terminals.get(id)
        if (!tab || !terminal || tab.status === 'suspended' || tab.status === 'exited' || tab.status === 'error') {
          skipped.push(id)
          continue
        }
        try {
          if (!terminal.send(data)) { skipped.push(id); continue }
          sent.push(id)
          if (enter) {
            // Send Enter in a separate write after the paste chunk: TUIs such as Codex
            // otherwise treat a trailing CR inside one write as a literal newline.
            setTimeout(() => {
              if (disposed) return
              const live = terminals.get(id)
              if (live) { try { live.send('\r') } catch { /* terminal closed */ } }
            }, 180)
          }
        } catch { skipped.push(id) }
      }
      return { sent, skipped }
    },
    checkPluginUpdate,
    providerProbe(args) { return api('providerProbe', args) },
    providerBalance(args) { return api('providerBalance', args) },
    nativeAuth() { return api('nativeAuth') },
    usageStats(args) { return api('usageStats', args) },
    async exportConfig() {
      const host = await api('exportConfig')
      const keys = ['settings-v1', 'language-v1', 'launch-configs-v1', 'project-profiles-v1', 'quick-agents-v1',
        'provider-stars-v1', 'model-favorites-v1', 'font', 'terminal-theme-v1']
      const preferences = {}
      for (const key of keys) { const value = read(key); if (value !== null) preferences[key] = value }
      return { ...host, preferences }
    },
    async importConfig(raw) {
      if (!raw || typeof raw !== 'object' || raw.plugin !== 'dsh-uat') throw new Error(tr('配置文件不是 dsh-Uat 的导出格式', 'This file is not a dsh-Uat config export'))
      const allowed = {
        'settings-v1': value => value && typeof value === 'object',
        'language-v1': value => value === 'zh' || value === 'en',
        'launch-configs-v1': value => value && typeof value === 'object',
        'project-profiles-v1': value => value && typeof value === 'object',
        'quick-agents-v1': value => Array.isArray(value),
        'provider-stars-v1': value => Array.isArray(value),
        'model-favorites-v1': value => value && typeof value === 'object',
        'font': value => Number.isFinite(Number(value)) && Number(value) >= 9 && Number(value) <= 22,
        'terminal-theme-v1': value => typeof value === 'string' || (value && typeof value === 'object'),
      }
      let applied = 0
      for (const [key, value] of Object.entries(raw.preferences || {})) {
        if (!allowed[key] || !allowed[key](value)) continue
        try { localStorage.setItem(storagePrefix + key, typeof value === 'string' ? value : JSON.stringify(value)); applied++ } catch { /* ignore */ }
      }
      const settings = readSettings()
      const font = Number(read('font'))
      const terminalTheme = normalizeTheme(read('terminal-theme-v1'))
      let language = read('language-v1') === 'en' ? 'en' : 'zh'
      if (typeof raw.preferences?.language === 'string') language = raw.preferences.language === 'en' ? 'en' : 'zh'
      let launchConfigs = readLaunchConfigs()
      let projectProfiles = readProjectProfiles()
      let quickAgents = state.quickAgents
      try { const parsed = JSON.parse(read('quick-agents-v1') || 'null'); if (Array.isArray(parsed)) quickAgents = parsed.filter(id => typeof id === 'string') } catch { /* ignore */ }
      const nextFont = font >= 9 && font <= 22 ? font : state.font
      for (const terminal of terminals.values()) { terminal.setFont(nextFont); terminal.setTheme(terminalTheme) }
      patch({ settings, font: nextFont, terminalTheme, language, launchConfigs, projectProfiles, quickAgents })
      let providers = { imported: 0, skipped: 0 }
      if (Array.isArray(raw.providers) && raw.providers.length) providers = await api('importProviders', { providers: raw.providers })
      providerRequest++
      await refreshProfiles()
      return { applied, ...providers }
    },
    openConversationView() {
      if (state.active) { patch({ active: null }); saveOpenTabs(state.tabs, null) }
      showConversationView()
    },
    // Clicking an agent session tab shows its terminal under the native 对话 view.
    activateTab,
    openAgentView(tabId) {
      if (tabId) activateTab(tabId)
      else showConversationView()
    },
    bindConversation(sessionId, cwd) {
      if (typeof cwd !== 'string' || !cwd.trim()) return
      const path = cwd.trim()
      if (path === state.cwd) return
      save(dirKey(state.filters.provider), path)
      patch({ cwd: path })
    },
    terminal: id => terminals.get(id),
    async saveAgent(input) {
      const saved = await api('saveAgent', input)
      freshUntil = 0
      await refresh(true)
      return saved
    },
    async deleteAgent(id) {
      await api('deleteAgent', { id })
      if (state.filters.provider === id) patch(changeView(''))
      views.delete(id)
      freshUntil = 0
      await refresh(true)
    },
    forget(provider) { persist(state.tabs, state.active, provider ? state.previous.filter(t => t.agent !== provider) : []) },
    setFont(font) {
      save('font', String(font))
      for (const terminal of terminals.values()) terminal.setFont(font)
      patch({ font })
    },
    setTerminalTheme(value) {
      const terminalTheme = normalizeTheme(value)
      save('terminal-theme-v1', JSON.stringify(terminalTheme))
      for (const terminal of terminals.values()) terminal.setTheme(terminalTheme)
      patch({ terminalTheme })
    },
    dispose() {
      saveOpenTabs(state.tabs, state.active)
      disposed = true
      for (const entry of sessionWatch.values()) if (entry?.timer) clearTimeout(entry.timer)
      sessionWatch.clear()
      for (const timer of conversationSyncTimers) clearTimeout(timer)
      conversationSyncTimers.clear()
      if (restoreTimer) { clearTimeout(restoreTimer); restoreTimer = null }
      if (pluginUpdateTimer) { clearInterval(pluginUpdateTimer); pluginUpdateTimer = null }
      apps.dispose()
      for (const timer of noticeTimers.values()) clearTimeout(timer)
      noticeTimers.clear()
      load++
      providerRequest++
      for (const terminal of terminals.values()) terminal.dispose()
      terminals.clear()
      listeners.clear()
    },
  }
}
