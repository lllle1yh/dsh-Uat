import React, { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, Copy, Download, FolderInput, FolderOpen, GitFork, Mail, MailOpen, PencilLine, Pin, PinOff, SquareArrowOutUpRight, SquareTerminal, Trash2 } from 'lucide-react'
import { sessionIdentity } from './session-state.js'
import { labels } from './brand.jsx'

function shortcut(e) {
  if (!e.ctrlKey || !e.shiftKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
  return { KeyG: 'rename', KeyU: 'unread', KeyF: 'fork', KeyA: 'archive' }[e.code]
}

export function sessionTrigger(workspace, item, tab = false, allowed = () => true) {
  const open = (e, action) => {
    e.preventDefault()
    e.stopPropagation()
    if (!allowed()) return
    const anchor = e.currentTarget
    const rect = anchor.getBoundingClientRect()
    const mouse = e.type === 'contextmenu' && (e.clientX || e.clientY)
    workspace.setSessionMenu({ item, tab, anchor, allowed, action, x: mouse ? e.clientX : rect.left + 20,
      y: mouse ? e.clientY : rect.bottom })
  }
  return {
    'aria-haspopup': 'menu',
    onContextMenu: event => open(event),
    onKeyDown(e) {
      const action = shortcut(e)
      if (action || e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) open(e, action)
    },
  }
}

export function SessionMenu({ workspace, state }) {
  const menu = state.sessionMenu
  if (!menu) return null
  return createPortal(<Popup workspace={workspace} state={state} menu={menu}/>, document.body)
}

function Popup({ workspace, state, menu }) {
  const en = state.language === 'en'
  const t = (zh, text) => en ? text : zh
  const root = useRef(null)
  const { item, tab, anchor, allowed, x, y } = menu
  const { id, key } = sessionIdentity(item, tab)
  const flags = state.sessionFlags[key] || {}
  const [view, setView] = useState('main')
  const [error, setError] = useState('')
  const [name, setName] = useState(item.title)
  const [target, setTarget] = useState('')
  const [migrating, setMigrating] = useState(false)
  const canResume = tab || !!id && state.agents[item.agent] === true
  const canExport = !tab && !!id && !!(item.path || id)
  const deletableAgents = ['claude', 'codex', 'opencode', 'pi', 'kimi', 'zcode', 'qwen', 'copilot', 'amp']
  const canDelete = !tab && !!id && deletableAgents.includes(item.agent)
  const runningTab = state.tabs.some(tab => tab.agent === 'claude' && tab.resumeId === id && !['suspended', 'exited', 'error'].includes(tab.status))
  const migrateBlocked = tab ? t('终端标签不支持迁移', 'Move from the session history menu instead') : item.agent !== 'claude' ? t('目前仅支持迁移 Claude Code 会话', 'Only Claude Code sessions can be moved for now') : !id || !item.path ? noId : runningTab ? t('请先关闭正在运行该会话的终端标签', 'Close the running terminal tab for this session first') : ''
  const canMigrate = !migrateBlocked
  const knownProjects = [...new Set([item.cwd, ...(state.history || []).map(row => row.cwd), ...(state.previous || []).map(row => row.cwd), state.cwd].filter(Boolean))]
    .filter(path => path.toLowerCase() !== String(item.cwd || '').toLowerCase())
  const forkable = !!id && state.agents[item.agent] === true &&
    (state.sessionFork === true || state.sessionFork?.[item.agent])
  const noId = t('尚未取得原生会话 ID', 'Native session ID not captured yet')
  const close = (focus = true) => {
    workspace.setSessionMenu(null)
    if (focus && anchor.isConnected) anchor.focus({ preventScroll: true })
  }
  function change(changes) {
    if (allowed()) workspace.changeSession(key, changes)
    close()
  }
  async function act(code) {
    if (!allowed()) return close()
    if (code === 'pin') return change({ pinned: !flags.pinned })
    if (code === 'rename') return setView('rename')
    if (code === 'unread') return change({ unread: !flags.unread })
    if (code === 'archive') return change({ archived: !flags.archived })
    if (code === 'apps') return setView('apps')
    if (code === 'migrate') return setView('migrate')
    if (code === 'back') return setView('main')
    if (code === 'copy') {
      if (!id) return
      try { await navigator.clipboard.writeText(id) }
      catch { setError(t('复制失败，请检查剪贴板权限', 'Copy failed; check clipboard permissions')); return }
      if (workspace.snapshot().sessionMenu === menu) close()
      return
    }
    if (code === 'fork' && !forkable) return setError(id ? t('分叉需要已安装的 CLI 和支持此操作的宿主', 'Forking requires an installed CLI and a supporting host') : noId)
    if (code === 'export') {
      if (!canExport) return setError(t('终端标签不支持导出', 'Export is not available for terminal tabs'))
      try { await workspace.exportSession(item); close(false) } catch (err) { setError(err.message); setView('main') }
      return
    }
    if (code === 'delete') return setView('delete')
    if (code === 'delete-confirm') {
      try {
        const result = await workspace.deleteSessions([item])
        if (result.errors?.length) { setError(result.errors.join('；')); setView('main') }
        else close(false)
      } catch (error) { setError(error.message); setView('main') }
      return
    }
    close(false)
    if (code === 'fork') workspace.forkSession(item, id)
    if (code === 'folder') workspace.showProject(item.agent, item.cwd)
    if (code === 'resume' && canResume) {
      if (tab) workspace.showTab(item.id)
      else workspace.startInProject(item.agent, item.cwd, item)
    }
  }
  useLayoutEffect(() => {
    const node = root.current
    const move = () => {
      node.style.left = Math.max(6, Math.min(x, innerWidth - node.offsetWidth - 6)) + 'px'
      node.style.top = Math.max(6, Math.min(y, innerHeight - node.offsetHeight - 6)) + 'px'
    }
    move()
    if (view === 'rename') node.querySelector('input')?.select()
    else node.querySelector('button:enabled')?.focus({ preventScroll: true })
    window.addEventListener('resize', move)
    return () => window.removeEventListener('resize', move)
  }, [view, error, menu])
  useLayoutEffect(() => {
    const outside = e => { if (!root.current?.contains(e.target)) close(false) }
    const blur = () => close(false)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('blur', blur)
    if (menu.action) void act(menu.action)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('blur', blur)
    }
  }, [menu])
  function keyboard(e) {
    e.stopPropagation()
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') {
      e.preventDefault()
      return view === 'main' ? close() : setView('main')
    }
    if (view === 'rename') return
    const action = shortcut(e)
    if (action) { e.preventDefault(); return act(action) }
    if (e.key === 'ArrowRight' && e.target.dataset.action === 'apps') return setView('apps')
    if (e.key === 'ArrowLeft' && view === 'apps') return setView('main')
    if (e.key === 'Tab') return close()
    if (!['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return
    e.preventDefault()
    const buttons = [...root.current.querySelectorAll('button:enabled')]
    const i = buttons.indexOf(e.target) + (e.key === 'ArrowUp' ? -1 : 1)
    buttons[e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (i + buttons.length) % buttons.length].focus()
  }
  function row(code, Icon, title, hotkey, disabledReason) {
    return <button type="button" role="menuitem" data-action={code} title={disabledReason || undefined}
      disabled={!!disabledReason} onClick={() => void act(code)}>
      <Icon size={16}/><span>{title}</span>{hotkey && <kbd>Ctrl ⇧ {hotkey}</kbd>}{code === 'apps' && <ChevronRight size={15}/>}
    </button>
  }
  return <div className="ah-session-menu" ref={root} onKeyDown={keyboard} onContextMenu={e => e.preventDefault()}
    role={view === 'rename' ? 'dialog' : 'menu'} aria-label={view === 'rename' ? t('重命名会话', 'Rename session') : t('会话操作', 'Session actions')}>
    {view === 'rename' ? <form onSubmit={e => { e.preventDefault(); if (name.trim()) change({ title: name.trim() }) }}>
      <label>{t('重命名会话', 'Rename session')}<input autoFocus required maxLength={160} value={name} onChange={e => setName(e.target.value)}/></label>
      <div><button type="button" onClick={() => close()}>{t('取消', 'Cancel')}</button><button disabled={!name.trim()} type="submit">{t('保存', 'Save')}</button></div>
    </form> : view === 'migrate' ? <div className="ah-session-migrate">
      <strong>{t('迁移到其他项目', 'Move to another project')}</strong>
      <p>{t('将把这条 Claude Code 会话的转录和附属子会话目录移动到目标项目，之后在目标项目下续聊；原项目不再显示。', 'Moves this Claude Code transcript and its companion subagent folder to the target project. Resume it there; it will no longer appear under the original project.')}</p>
      <label>{t('目标项目目录', 'Target project folder')}
        <input autoFocus required value={target} onChange={e => { setTarget(e.target.value); setError('') }} placeholder="C:\path\to\project" list="ah-migrate-projects"/>
      </label>
      <datalist id="ah-migrate-projects">{knownProjects.map(path => <option key={path} value={path}/>)}</datalist>
      {knownProjects.length > 0 && <div className="ah-session-migrate-projects">
        {knownProjects.slice(0, 6).map(path => <button type="button" className="ah-link" key={path} title={path} onClick={() => setTarget(path)}>{path}</button>)}
      </div>}
      <div><button type="button" disabled={migrating} onClick={() => { setError(''); setView('main') }}>{t('取消', 'Cancel')}</button>
        <button type="button" className="ah-primary" disabled={migrating || !target.trim() || !canMigrate} onClick={async () => {
          if (!target.trim() || migrating) return
          setMigrating(true); setError('')
          try { await workspace.migrateSession(item, target.trim()); close(false) }
          catch (err) { setError(String(err?.message || err)); setMigrating(false) }
        }}>{migrating ? t('迁移中…', 'Moving…') : t('确认迁移', 'Move session')}</button></div>
    </div> : view === 'delete' ? <div className="ah-session-delete">
      <strong>{t('删除会话？', 'Delete session?')}</strong>
      <p>{t('将把「' + item.title + '」的本机会话记录移到回收目录，并从列表移除。', 'Moves the local transcript for "' + item.title + '" to the trash folder and removes it from the list.')}</p>
      <div><button type="button" disabled={!allowed()} onClick={() => close()}>{t('取消', 'Cancel')}</button>
        <button type="button" className="ah-danger" disabled={!allowed()} onClick={() => void act('delete-confirm')}>{t('删除', 'Delete')}</button></div>
    </div> : view === 'apps' ? <>
      {row('back', ChevronLeft, t('返回', 'Back'))}
      <hr/>
      {row('resume', SquareTerminal, tab ? t('切回 ', 'Switch to ') + labels[item.agent] : labels[item.agent] + t(' · 续聊', ' · Resume'), '', !canResume && t('CLI 不可用', 'CLI unavailable'))}
      {row('folder', FolderOpen, t('查看本项目会话', 'View project sessions'))}
    </> : <>
      {row('pin', flags.pinned ? PinOff : Pin, flags.pinned ? t('取消置顶', 'Unpin') : t('置顶会话', 'Pin session'))}
      <hr/>
      {row('rename', PencilLine, t('重命名', 'Rename'), 'G')}
      {row('unread', flags.unread ? MailOpen : Mail, flags.unread ? t('标为已读', 'Mark read') : t('标为未读', 'Mark unread'), 'U')}
      <hr/>
      {row('fork', GitFork, t('分叉会话', 'Fork session'), 'F', !forkable && (id ? t('CLI 或宿主不支持分叉', 'CLI or host does not support forking') : noId))}
      <hr/>
      {row('migrate', FolderInput, t('迁移到其他项目…', 'Move to another project…'), '', migrateBlocked)}
      {row('copy', Copy, t('复制 Session ID', 'Copy session ID'), '', !id && noId)}
      {row('export', Download, t('导出为 Markdown', 'Export as Markdown'), '', tab ? t('终端标签不支持导出', 'Not available for terminal tabs') : !canExport && noId)}
      {row('apps', SquareArrowOutUpRight, t('在应用中打开', 'Open in app'))}
      <hr/>
      {row('archive', flags.archived ? ArchiveRestore : Archive, flags.archived ? t('恢复会话', 'Unarchive session') : t('归档会话', 'Archive session'), 'A')}
      {row('delete', Trash2, t('删除会话', 'Delete session'), '', !canDelete && (tab ? t('终端标签请在标签上关闭', 'Close terminal tabs from the tab strip') : !id ? noId : t('暂不支持删除该智能体的本机会话', 'Local session deletion is not supported for this agent')))}
    </>}
    {error && <div role="alert">{error}</div>}
  </div>
}
