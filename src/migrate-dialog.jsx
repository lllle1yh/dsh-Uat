import React, { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Check, FolderInput, FolderOpen, X } from 'lucide-react'
import { Brand } from './brand.jsx'

const pathKey = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

export function MigrateDialog({ workspace }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const item = state.migrateDialog
  return item ? <Dialog key={item.id + '|' + (item.path || '')} workspace={workspace} state={state} item={item}/> : null
}

function Dialog({ workspace, state, item }) {
  const en = state.language === 'en'
  const t = (zh, text) => en ? text : zh
  const dialog = useRef(null)
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = item.cwd || ''
  const close = () => { if (!busy) workspace.setMigrateDialog(null) }
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => { try { el.close() } catch { /* ignore */ } }
  }, [])
  const knownProjects = useMemo(() => {
    const seen = new Set([pathKey(current)])
    const result = []
    const add = path => {
      if (typeof path !== 'string' || !path.trim()) return
      const clean = path.trim()
      const key = pathKey(clean)
      if (seen.has(key)) return
      seen.add(key); result.push(clean)
    }
    try { for (const row of workspace.ctx?.workspaces?.list?.getSnapshot?.()?.items || []) add(row.path) } catch { /* ignore */ }
    add(state.cwd)
    for (const row of state.history || []) add(row.cwd)
    for (const row of state.previous || []) add(row.cwd)
    return result.slice(0, 30)
  }, [workspace, state.cwd, state.history, state.previous, current])
  const running = (state.tabs || []).some(tab => tab.agent === 'claude' && tab.resumeId === item.id &&
    !['suspended', 'exited', 'error'].includes(tab.status))
  async function pickFolder() {
    try {
      const picker = window.__DSH_DIRECTORY_PICKER__
      const result = picker?.pick ? await picker.pick() : await workspace.ctx?.uiWorkspace?.pickDirectory?.()
      if (typeof result === 'string' && result.trim()) { setTarget(result.trim()); setError('') }
    } catch { setError(t('目录选择器不可用，请直接填写路径', 'Folder picker unavailable; enter the path manually')) }
  }
  async function submit() {
    if (busy || running || !target.trim()) return
    if (pathKey(target) === pathKey(current)) { setError(t('目标项目与当前项目相同', 'Target project is the same as the current project')); return }
    setBusy(true); setError('')
    try {
      const result = await workspace.migrateSession(item, target.trim())
      workspace.setMigrateDialog(null)
      try { workspace.project(result.to) } catch { /* ignore */ }
    } catch (err) {
      setError(String(err?.message || err)); setBusy(false)
    }
  }
  return <dialog ref={dialog} className="ah-providers ah-migrate-dialog" aria-labelledby="ah-migrate-title" onCancel={event => { event.preventDefault(); close() }}>
    <header>
      <FolderInput size={18}/><strong id="ah-migrate-title">{t('迁移到其他项目', 'Move to another project')}</strong>
      <button type="button" className="ah-provider-icon" aria-label={t('关闭', 'Close')} title={t('关闭', 'Close')} disabled={busy} onClick={close}><X size={16}/></button>
    </header>
    <div className="ah-migrate-current">
      <Brand agent={item.agent} size={22}/>
      <div>
        <small>{t('当前项目', 'Current project')}</small>
        <strong className="ah-cut" title={current}>{current || t('未知', 'Unknown')}</strong>
        <span className="ah-cut" title={item.title}>{item.title}</span>
      </div>
    </div>
    <p className="ah-migrate-hint">{t('会把这条 Claude Code 会话的转录和附属子会话目录移动到目标项目，并改写其中的工作目录；迁移后在目标项目下续聊，原项目不再显示。', 'Moves this Claude Code transcript and its companion subagent folder to the target project and rewrites its working directory. Resume it under the target project; it will no longer appear in the original project.')}</p>
    {knownProjects.length > 0 && <div className="ah-migrate-projects" role="listbox" aria-label={t('已知项目', 'Known projects')}>
      {knownProjects.map(path => {
        const selected = pathKey(path) === pathKey(target)
        return <button type="button" key={path} className="ah-migrate-project" role="option" aria-selected={selected} data-selected={selected || undefined} onClick={() => { setTarget(path); setError('') }}>
          <span className="ah-cut" title={path}>{path}</span>
          {selected && <Check size={14}/>}
        </button>
      })}
    </div>}
    <label className="ah-migrate-path">{t('目标项目目录', 'Target project folder')}
      <span className="ah-migrate-path-row">
        <input autoFocus value={target} disabled={busy} onChange={event => { setTarget(event.target.value); setError('') }}
          placeholder={t('输入或选择目标项目目录', 'Enter or choose the target project folder')}/>
        <button type="button" className="ah-migrate-pick" disabled={busy} onClick={() => void pickFolder()} title={t('选择文件夹', 'Choose folder')}>
          <FolderOpen size={15}/>{t('选择', 'Choose')}
        </button>
      </span>
    </label>
    {running && <p className="ah-migrate-error" role="alert">{t('该会话正在终端标签中运行，请先关闭对应终端后再迁移。', 'This session is running in a terminal tab. Close that terminal tab before moving it.')}</p>}
    {error && <p className="ah-migrate-error" role="alert">{error}</p>}
    <footer>
      <button type="button" disabled={busy} onClick={close}>{t('取消', 'Cancel')}</button>
      <button type="button" className="ah-primary" disabled={busy || running || !target.trim()} onClick={() => void submit()}>
        {busy ? t('迁移中…', 'Moving…') : t('确认迁移', 'Move session')}
      </button>
    </footer>
  </dialog>
}
