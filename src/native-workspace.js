import { keyOf } from './projects.js'

export function directory(ctx, workspaceId) {
  const item = ctx.workspaces.list.getSnapshot().items.find(row => row.workspaceId === workspaceId)
  if (!item?.path || !ctx.remoteAccess.source('workspace', workspaceId, 'session/create').getSnapshot()) return
  return item.path
}

// A child project takes precedence over its parent. Do not confuse "app" and "app-old".
export function groupHistory(projects, items, agent = '') {
  const roots = projects.filter(p => p.path).map(p => [keyOf(p.path), p.workspaceId])
    .sort(([a], [b]) => b.length - a.length)
  const groups = new Map()
  const seen = new Set()
  for (const item of items) {
    if (!item.cwd || agent && item.agent !== agent) continue
    const path = keyOf(item.cwd)
    const id = item.agent + ':' + item.id
    if (seen.has(id)) continue
    seen.add(id)
    const root = roots.find(([dir]) => path === dir || path.startsWith(dir === '/' ? dir : dir + '/'))
    const key = root?.[1] ?? ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  return groups
}

export function sessionProject(ctx, sessionId) {
  const item = ctx.workspaces.list.getSnapshot().items.find(row => row.sessionIds?.includes(sessionId))
  return item && directory(ctx, item.workspaceId)
}

export function nativeProjects(workspace, labels) {
  const { ctx } = workspace
  return {
    id: 'agent-hangar.projects', target: 'workspace', order: 90,
    observe: ({ workspaceId }) => [ctx.workspaces.list, ctx.remoteAccess.source('workspace', workspaceId, 'session/create'), workspace],
    resolve({ workspaceId, path }) {
      const cwd = directory(ctx, workspaceId)
      if (!cwd || keyOf(cwd) !== keyOf(path)) return []
      workspace.loadMenu()
      const { filters, agents, agentList, history, choices, profiles, loadingProfiles, profileError } = workspace.snapshot()
      const selected = filters.provider ? [filters.provider] : agentList?.length
        ? agentList.filter(item => item.available).map(item => item.id) : Object.keys(labels)
      return selected.map(agent => {
        const available = agents[agent] !== false
        const profile = profiles.find(item => item.agent === agent && item.id === choices[agent])
        const options = profiles.filter(item => item.agent === agent)
        const selectedLabel = profile?.name || (choices[agent] ? '配置不可用' : '使用原有登录')
        const group = groupHistory(ctx.workspaces.list.getSnapshot().items, history, agent)
        const recent = (group.get(workspaceId) || []).slice(0, 5)
        const run = action => () => {
          if (directory(ctx, workspaceId) !== cwd) throw new Error('工作区已变化，请重新打开菜单')
          action()
        }
        return {
          id: agent, label: labels[agent], icon: { key: 'agent-hangar.' + agent },
          children: [
            { id: 'new', label: '新建会话', disabled: !available,
              run: run(() => workspace.startInProject(agent, cwd)) },
            { id: 'view', label: '查看本项目会话', run: run(() => workspace.showProject(agent, cwd)) },
            ...(['claude', 'codex'].includes(agent) ? [{ id: 'profile', label: '服务商 · ' + selectedLabel, children: [
              { id: 'default', label: '使用原有登录', run: run(() => workspace.chooseProfile(agent, '')) },
              ...options.map(item => ({
                id: item.id, label: item.name + (item.current ? ' · CC Switch 当前' : '') + (!item.available ? ' · 不支持直连' : ''),
                disabled: !item.available, run: run(() => workspace.chooseProfile(agent, item.id)),
              })),
              { id: 'manage', separatorBefore: true, label: '管理服务商…', run: run(() => workspace.manageProviders(agent)) },
              { id: 'refresh', label: loadingProfiles ? '加载中…' : profileError ? '读取失败，重试' : '刷新配置',
                disabled: loadingProfiles, run: run(workspace.refreshProfiles) },
            ] }] : []),
            ...recent.map((item, i) => ({
              id: 'recent-' + i, label: item.title, separatorBefore: i === 0, disabled: !available,
              run: run(() => workspace.startInProject(agent, item.cwd, item)),
            })),
          ],
        }
      })
    },
  }
}
