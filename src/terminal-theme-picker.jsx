import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Palette } from 'lucide-react'
import { ANSI_KEYS, ANSI_LABELS, ANSI_LABELS_EN, customThemeFrom, normalizeTheme, themeLabel, themePresets } from './terminal-theme.js'
import { currentLanguage, tr } from './i18n.js'

const baseKeys = [
  ['background', '背景', 'Background'],
  ['foreground', '文字', 'Text'],
  ['cursor', '光标', 'Cursor'],
  ['selectionBackground', '选区', 'Selection'],
]

function Swatch({ background, color }) {
  return <span className="ah-theme-swatch" style={{ background, color }} aria-hidden="true">Aa</span>
}

export function TerminalThemePicker({ workspace, preference }) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState(null)
  const root = useRef(null)
  const pref = normalizeTheme(preference)
  const en = (workspace.snapshot?.().language || currentLanguage()) === 'en'
  const t = (zh, text) => en ? text : zh
  const ansiLabels = en ? ANSI_LABELS_EN : ANSI_LABELS
  const custom = pref.preset === 'custom' ? pref.custom : null
  useLayoutEffect(() => {
    if (!open) { setMenuStyle(null); return }
    const place = () => {
      const rect = root.current?.getBoundingClientRect()
      if (!rect) return
      const margin = 8
      const width = Math.min(272, window.innerWidth - margin * 2)
      const right = Math.max(margin, Math.min(window.innerWidth - rect.right, window.innerWidth - width - margin))
      setMenuStyle({
        position: 'fixed',
        right: right + 'px',
        bottom: Math.max(margin, window.innerHeight - rect.top + 8) + 'px',
        width: width + 'px',
        maxHeight: Math.max(140, rect.top - 16) + 'px',
      })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])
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
      title={t('终端配色主题', 'Terminal color theme')} aria-label={t('终端配色主题：', 'Terminal color theme: ') + themeLabel(pref)} onClick={() => setOpen(!open)}>
      <Palette size={13}/><span className="ah-cut">{themeLabel(pref)}</span><ChevronDown size={11}/>
    </button>
    {open && menuStyle && <div className="ah-theme-menu" role="dialog" aria-label={t('终端配色主题', 'Terminal color theme')} style={menuStyle}>
      <div className="ah-theme-presets">
        {themePresets.map(preset => {
          const colors = preset.colors
          return <button type="button" key={preset.id} aria-pressed={pref.preset === preset.id} onClick={() => choose(preset.id)}>
            {colors
              ? <Swatch background={colors.background} color={colors.foreground}/>
              : <span className="ah-theme-swatch ah-theme-auto" aria-hidden="true">Aa</span>}
            <span className="ah-cut">{preset.id === 'auto' ? t('跟随 DSH 明暗', 'Follow DSH theme') : preset.label}</span>
          </button>
        })}
        <button type="button" aria-pressed={pref.preset === 'custom'} onClick={() => choose('custom')}>
          <Swatch background={custom?.background || '#0c0c0c'} color={custom?.foreground || '#cccccc'}/>
          <span className="ah-cut">{t('自定义…', 'Custom…')}</span>
        </button>
      </div>
      {custom && <div className="ah-theme-custom">
        <div className="ah-theme-colors">
          {baseKeys.map(([key, zh, enLabel]) => <label key={key}>{t(zh, enLabel)}
            <input type="color" value={custom[key]} aria-label={t('自定义' + zh + '颜色', 'Custom ' + enLabel.toLowerCase() + ' color')} onChange={event => update(key, event.target.value)}/>
          </label>)}
        </div>
        <details>
          <summary>{t('ANSI 16 色', 'ANSI 16 colors')}</summary>
          <div className="ah-theme-ansi">
            {ANSI_KEYS.map(key => <label key={key} title={ansiLabels[key]}>
              <input type="color" value={custom[key]} aria-label={ansiLabels[key]} onChange={event => update(key, event.target.value)}/>
              <span>{ansiLabels[key]}</span>
            </label>)}
          </div>
        </details>
      </div>}
    </div>}
  </span>
}
