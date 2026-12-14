import { createCanvas } from './canvas-model.js'

const checkInterval = 6 * 60 * 60 * 1000
const message = error => /unknown method/i.test(error.message) ? '应用中心尚未加载，请刷新或重启 DSH。' : error.message

export function createAppCenter({ request, read, save, onChanged }) {
  const canvas = createCanvas({ request, read, save })
  const listeners = new Set()
  let disposed = false, version = 0, statusTimer, checkTimer, jobGeneration = 0
  let queue = []
  const lastCheck = Number(read('last-update-check')) || 0
  let state = {
    visible: false, focus: '', page: 'library', items: [], error: '', pending: false, checking: false, loading: false,
    job: null, checkedAt: Math.min(Date.now(), lastCheck), ready: false, auto: read('check-updates') !== '0',
    autoUpdate: read('auto-update') === '1',
  }
  function patch(changes) {
    if (disposed) return
    state = { ...state, ...changes }
    for (const notify of listeners) notify()
  }
  async function load(checkUpdates = false) {
    if (disposed || state.loading || state.checking || state.job?.status === 'running') return
    const current = ++version
    patch({ loading: !checkUpdates, checking: checkUpdates, error: '' })
    try {
      if (!state.ready) {
        const capabilities = await request('agents')
        if (capabilities.softwareApi !== 1) throw Error('应用中心尚未加载，请刷新或重启 DSH。')
        if (disposed) return
        patch({ ready: true })
        await poll(jobGeneration)
      }
      const result = await request('softwareList', { checkUpdates })
      if (current !== version || disposed) return
      const items = result.items
      if (checkUpdates) save('last-update-check', String(Date.now()))
      if (checkUpdates) queue = state.autoUpdate
        ? items.filter(row => row.kind === 'cli' && row.installed && row.canUpdate && row.updateAvailable).map(row => row.id)
        : []
      patch({ items, checkedAt: checkUpdates ? Date.now() : state.checkedAt, error: result.warning || '' })
    } catch (error) {
      queue = []
      patch({ error: message(error), ready: false })
    } finally {
      if (current === version) {
        patch({ loading: false, checking: false })
        if (checkUpdates) queueMicrotask(autoUpdateNext)
      }
    }
  }
  function autoUpdateNext() {
    if (disposed || !state.autoUpdate || state.job?.status === 'running' || state.pending || state.loading || state.checking) return
    while (queue.length) {
      const id = queue.shift()
      if (state.items.some(row => row.id === id && row.installed && row.canUpdate && row.updateAvailable)) {
        void invoke('update', id)
        return
      }
    }
  }
  function updateJob(job, generation) {
    if (generation !== jobGeneration || disposed) return
    clearTimeout(statusTimer)
    const completed = (state.job?.status === 'running' || state.pending) && job && job.status !== 'running'
    patch({ job, pending: false })
    if (job?.status === 'running') statusTimer = setTimeout(() => poll(generation), 850)
    else if (completed && job.action !== 'open') {
      if (job.status === 'success') {
        onChanged()
        canvas.invalidate()
        void load().then(autoUpdateNext)
      } else {
        queue = []
        void load()
      }
    }
  }
  async function poll(generation) {
    try {
      const job = await request('softwareStatus')
      if (generation !== jobGeneration || disposed) return
      if (state.job?.status === 'running') patch({ error: '' })
      updateJob(job, generation)
    } catch (error) {
      if (generation !== jobGeneration || disposed) return
      patch({ pending: false, error: message(error) })
      if (state.job?.status === 'running') statusTimer = setTimeout(() => poll(generation), 3500)
    }
  }
  async function invoke(action, id, location) {
    if (disposed || !state.ready || state.pending || state.loading || state.checking) return
    const running = state.job?.status === 'running'
    if (running !== (action === 'cancel')) return
    if (action === 'cancel') queue = []
    const generation = ++jobGeneration
    clearTimeout(statusTimer)
    patch({ pending: true, error: '', job: running ? state.job : null })
    try {
      const job = action === 'cancel' ? await request('softwareCancel') : await request('softwareStart', { action, id, location })
      updateJob(job, generation)
    } catch (error) {
      patch({ pending: false, error: message(error) })
      if (running) void poll(generation)
    }
  }
  function schedule(retry) {
    clearTimeout(checkTimer)
    if (!state.auto || disposed) return
    checkTimer = setTimeout(async () => {
      const before = state.checkedAt
      await load(true)
      if (before === state.checkedAt) schedule(15 * 60 * 1000)
      else schedule()
    }, retry || (state.checkedAt ? Math.max(0, checkInterval - (Date.now() - state.checkedAt)) : checkInterval))
  }
  schedule()
  return {
    canvas,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    snapshot: () => state,
    show(focus = '') {
      patch({ visible: true, focus, page: !focus ? 'library' : ['cc-switch','doubao','codex-desktop'].includes(focus) ? 'manage' : 'agents' })
      if (!focus) void canvas.load()
      if (focus || state.auto) void load(state.auto && Date.now() - state.checkedAt >= checkInterval)
    },
    agents() {
      patch({ visible: true, page: 'agents', focus: '' })
      void load()
    },
    page(page) {
      patch({ page, focus: '' })
      if (page === 'library') void canvas.load()
      else void load()
    },
    hide() { patch({ visible: false }) },
    auto(value) {
      save('check-updates', value ? '1' : '0')
      patch({ auto: value })
      if (value) void load(true)
      schedule()
    },
    autoUpdate(value) {
      save('auto-update', value ? '1' : '0')
      if (!value) queue = []
      patch({ autoUpdate: value })
      if (value) void load(true)
    },
    load, invoke,
    dispose() {
      canvas.dispose()
      disposed = true
      clearTimeout(statusTimer)
      clearTimeout(checkTimer)
      listeners.clear()
    },
  }
}
