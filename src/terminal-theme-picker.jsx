import React, { useEffect, useRef, useState } from 'react'
import { ChevronDown, Palette } from 'lucide-react'
import { ANSI_KEYS, ANSI_LABELS, customThemeFrom, normalizeTheme, themeLabel, themePresets } from './terminal-theme.js'

const baseKeys = [
  ['background', '背景'],
  ['foreground', '文字'],
  ['cursor', '光标'],
  ['selectionBackground', '选区'],
]

function Swatch({ background, color }) {
  return <span className="ah-theme-swatch" style={{ background, color }} aria-hidden="true">Aa</span>
}

export function TerminalThemePicker({ workspace, preference }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const pref = normalizeTheme(preference)
  const custom = pref.preset === 'custom' ? pref.custom : null
  useEffect(() => {
    if (!open) return
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    const key = event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  function choose(id) {
    if (id === 'custom') workspace.setTerminalTheme(customThemeFrom(pref))
    else workspace.setTerminalTheme({ preset: id })
  }
  function update(key, value) {
    const source = custom || customThemeFrom(pref).custom
    workspace.setTerminalTheme({ preset: 'custom', custom: { ...source, [key]: value } })
  }
  return <span className="ah-theme-picker" ref={root}>
    <button type="button" className="ah-font ah-theme-trigger" aria-haspopup="dialog" aria-expanded={open}
      title="终端配色主题" aria-label={'终端配色主题：' + themeLabel(pref)} onClick={() => setOpen(!open)}>
      <Palette size={13}/><span className="ah-cut">{themeLabel(pref)}</span><ChevronDown size={11}/>
    </button>
    {open && <div className="ah-theme-menu" role="dialog" aria-label="终端配色主题">
      <div className="ah-theme-presets">
        {themePresets.map(preset => {
          const colors = preset.colors
          return <button type="button" key={preset.id} aria-pressed={pref.preset === preset.id} onClick={() => choose(preset.id)}>
            {colors
              ? <Swatch background={colors.background} color={colors.foreground}/>
              : <span className="ah-theme-swatch ah-theme-auto" aria-hidden="true">Aa</span>}
            <span className="ah-cut">{preset.label}</span>
          </button>
        })}
        <button type="button" aria-pressed={pref.preset === 'custom'} onClick={() => choose('custom')}>
          <Swatch background={custom?.background || '#0c0c0c'} color={custom?.foreground || '#cccccc'}/>
          <span className="ah-cut">自定义…</span>
        </button>
      </div>
      {custom && <div className="ah-theme-custom">
        <div className="ah-theme-colors">
          {baseKeys.map(([key, label]) => <label key={key}>{label}
            <input type="color" value={custom[key]} aria-label={'自定义' + label + '颜色'} onChange={event => update(key, event.target.value)}/>
          </label>)}
        </div>
        <details>
          <summary>ANSI 16 色</summary>
          <div className="ah-theme-ansi">
            {ANSI_KEYS.map(key => <label key={key} title={ANSI_LABELS[key]}>
              <input type="color" value={custom[key]} aria-label={ANSI_LABELS[key]} onChange={event => update(key, event.target.value)}/>
              <span>{ANSI_LABELS[key]}</span>
            </label>)}
          </div>
        </details>
      </div>}
    </div>}
  </span>
}
