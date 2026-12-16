import React, { useLayoutEffect, useRef, useState } from 'react'
import { RotateCcw, Trash2, X } from 'lucide-react'
import { Brand, labels } from './brand.jsx'

function timeLabel(ms) {
  if (!ms) return ''
  return new Date(ms).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function TrashDialog({ workspace, onClose }) {
  const dialog = useRef(null)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  const [error, setError] = useState('')
  async function reload() {
    setLoading(true)
    try {
      const result = await workspace.trashList()
      setItems(Array.isArray(result?.items) ? result.items : [])
      setError('')
    } catch (err) {
      setError(/unknown method/i.test(err?.message || '') ? '宿主尚未更新，请重启 DSH 后重试' : String(err?.message || err))
    } finally {
      setLoading(false)
    }
  }
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    void reload()
    return () => { try { el.close() } catch { /* ignore */ } }
  }, [])
  async function restore(item) {
    if (busy || !item.restorable) return
    setBusy(item.name)
    setError('')
    try {
      await workspace.trashRestore(item.name)
      await reload()
    } catch (err) { setError(String(err?.message || err)) } finally { setBusy('') }
  }
  async function empty() {
    if (busy) return
    if (!confirmEmpty) { setConfirmEmpty(true); return }
    setBusy('__empty__')
    setError('')
    try {
      await workspace.trashEmpty()
      setConfirmEmpty(false)
      await reload()
    } catch (err) { setError(String(err?.message || err)) } finally { setBusy('') }
  }
  return <dialog ref={dialog} className="ah-providers ah-trash-dialog" aria-labelledby="ah-trash-title" onCancel={e => {
    e.preventDefault()
    if (!busy) onClose()
  }}>
    <header>
      <Trash2 size={17}/><strong id="ah-trash-title">回收站</strong>
      <button type="button" className="ah-provider-icon" aria-label="关闭回收站" title="关闭" disabled={!!busy} onClick={onClose}><X size={16}/></button>
    </header>
    <p>删除的本机会话会移动到这里；还原会把文件放回原目录。</p>
    {error && <p className="ah-provider-error" role="alert">{error}</p>}
    <div className="ah-trash-list">
      {loading ? <p className="ah-provider-empty">正在读取回收站…</p> : items.length ? items.map(item =>
        <div className="ah-trash-item" key={item.name}>
          <Brand agent={item.agent} size={18}/>
          <span className="ah-provider-info">
            <strong className="ah-cut">{item.title || item.name}</strong>
            <small className="ah-cut" title={item.target || item.name}>
              {(labels[item.agent] || item.agent || '未知智能体')}{item.target ? ' · ' + item.target : ' · 旧版记录（无法自动还原）'}
            </small>
          </span>
          <time>{timeLabel(item.deletedAt)}</time>
          <button type="button" disabled={!!busy || !item.restorable} title={item.restorable ? '还原到原目录' : '缺少原始路径记录，无法自动还原'}
            onClick={() => void restore(item)}><RotateCcw size={13}/>{busy === item.name ? '还原中…' : '还原'}</button>
        </div>) : <p className="ah-provider-empty">回收站是空的</p>}
    </div>
    <footer>
      {items.length > 0 && <button type="button" className="ah-provider-delete" disabled={!!busy} onClick={() => void empty()}>
        <Trash2 size={13}/>{confirmEmpty ? '确认清空全部（不可恢复）' : '清空回收站'}</button>}
      <span className="ah-space"/>
      {confirmEmpty && <button type="button" disabled={!!busy} onClick={() => setConfirmEmpty(false)}>取消</button>}
      <button type="button" disabled={!!busy} onClick={onClose}>关闭</button>
    </footer>
  </dialog>
}
