import React from 'react'
import { createRoot } from 'react-dom/client'

const root = createRoot(document.getElementById('app'))
const slots = new Map()
const query = new URLSearchParams(location.search)
document.documentElement.classList.toggle('dark', query.has('dark'))
const project = { workspaceId: 'demo', path: 'C:\\Demo\\Reports', sessionIds: ['demo-session'] }
const projects = [{ workspaceId: 'work', path: 'C:\\Demo\\Workbench', sessionIds: [] }, project]
const list = { items: projects }
let menu
const noop = () => () => {}

function DemoWorkspace() {
  const Action = slots.get('sidebar.workspaces.session.row.action')
  const [opened, setOpened] = React.useState(false)
  const [expanded, setExpanded] = React.useState([])
  const [, refresh] = React.useReducer(x => x + 1, 0)
  React.useEffect(() => {
    if (!opened) return
    const off = menu.observe(project).map(source => source.subscribe(refresh))
    return () => off.forEach(dispose => dispose())
  }, [opened])
  function entries(items) {
    return items.map(item => item.children
      ? <details key={item.id}><summary>{item.label}</summary>{entries(item.children)}</details>
      : <button key={item.id} type="button" disabled={item.disabled}
          onClick={() => { setOpened(false); item.run() }}>{item.label}</button>)
  }
  return <section className="demo-workspace" onKeyDown={event => { if (event.key === 'Escape') setOpened(false) }}>
    <strong>工作区</strong>
    <div role="tree" aria-label="项目">
      {projects.map(row => {
        const id = row.workspaceId
        const title = row.path.split('\\').pop()
        const visible = expanded.includes(id)
        return <div key={id}>
          <div data-row-key={'workspace:' + id} role="treeitem" aria-expanded={visible}
            onContextMenu={e => { e.preventDefault(); setOpened(row) }}
            onClick={() => setExpanded(visible ? expanded.filter(k => k !== id) : [...expanded, id])}>
            <span>{visible ? '⌄' : '›'}　{title}</span>
            <button aria-label={title + ' 工作区菜单'} onClick={e => { e.stopPropagation(); setOpened(opened ? false : row) }}>···</button>
          </div>
          {visible && row === project && <div className="demo-session">DSH · 报表讨论<Action sessionId="demo-session" useWorkspaces={select => select(list)} useWorkspaceAccess={() => true}/></div>}
        </div>
      })}
    </div>
    {opened && <div className="demo-menu">{entries(menu.resolve(opened))}</div>}
  </section>
}
function Frame({ id }) {
  const View = slots.get(id ? 'main' : 'conversation.session.header.utilities')
  if (!query.has('sidebar')) return <View/>
  const Icon = slots.get('sidebar.panellist')
  const Trailing = slots.get('sidebar.panellist.trailing')
  const wide = !query.has('rail')
  return <div style={{ display:'flex', height:'100%', color:'var(--dsw-alias-label-primary, #24272c)', background:'var(--dsw-alias-bg-base, white)' }}>
    <aside data-sidebar-scrollport={wide ? '' : undefined} style={{ overflowY:'auto', flexShrink:0, padding:'15px 9px', width:wide ? 245 : 38, borderRight:'1px solid var(--dsw-alias-border-l1,#e5e7ec)' }}>
    <nav aria-label="面板">
      <div>
        <button type="button" aria-label="智能体" aria-current={id ? 'page' : undefined}
          style={{ display:'flex', alignItems:'center', gap:9, border:0, padding:'8px 10px', width:'100%', borderRadius:6, background:'#80808014', color:'inherit', cursor:'pointer' }}
          onClick={() => ctx.layout.selectPanel('agent-hangar')}>
          <span aria-hidden="true" style={{display:'flex'}}><Icon size={wide ? 16 : 18} active={!!id}/></span>
          {wide && <span>智能体</span>}
          <span style={{marginLeft:'auto', display:'flex'}}><Trailing wide={wide} active={!!id}/></span>
        </button>
      </div>
    </nav>
    {wide && <DemoWorkspace/>}
    </aside>
    <main style={{display:'flex', flexDirection:'column', minWidth:0, flex:1}}><View/></main>
    {query.has('right') && <aside style={{width:310,borderLeft:'1px solid #8883'}}>{React.createElement(slots.get('sidebar.right.pane.tab'))}</aside>}
  </div>
}
const ctx = {
  sidebarRight: {
    commandTarget: () => ({ sessionId: 'demo-session' }),
    openTabFromTarget(kind) {
      if (kind !== 'agent-hangar.canvas') throw Error('Unknown preview tab')
      query.set('right','')
      ctx.layout.selectPanel(null)
    },
  },
  sidebarRightTabs: { register() { return () => {} } },
  contextMenus: { register(provider) { menu = provider; return () => { menu = null } } },
  workspaces: { list: { getSnapshot: () => list, subscribe: noop } },
  remoteAccess: { source: () => ({ getSnapshot: () => true, subscribe: noop }) },
  slots: {
    inject: (_, register) => register(),
    register: ({ name }, Component) => { slots.set(name, Component); return () => slots.delete(name) },
  },
  uiWorkspace: { pickDirectory: async () => null },
  layout: {
    selectPanel(id) {
      const Overlay = slots.get('shell.overlay')
      root.render(<><Frame id={id}/><Overlay/></>)
    },
  },
  effect: fn => fn(),
}
window.__ModuleLoader__ = {
  load({ factory }) {
    const plugin = factory(name => {
      if (name === 'react') return React
      throw new Error('Unknown dependency: ' + name)
    })
    plugin.apply(ctx)
    ctx.layout.selectPanel('agent-hangar')
  },
}
