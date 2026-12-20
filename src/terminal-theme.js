import { tr } from './i18n.js'
/**
 * Terminal color themes. Presets mirror common Windows Terminal / cmd schemes
 * and can be customized per user. Stored in localStorage as JSON.
 */

export const ANSI_KEYS = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow',
  'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
]

export const ANSI_LABELS = {
  black: '黑', red: '红', green: '绿', yellow: '黄', blue: '蓝', magenta: '品红', cyan: '青', white: '白',
  brightBlack: '亮黑', brightRed: '亮红', brightGreen: '亮绿', brightYellow: '亮黄',
  brightBlue: '亮蓝', brightMagenta: '亮品红', brightCyan: '亮青', brightWhite: '亮白',
}
export const ANSI_LABELS_EN = {
  black: 'Black', red: 'Red', green: 'Green', yellow: 'Yellow', blue: 'Blue', magenta: 'Magenta', cyan: 'Cyan', white: 'White',
  brightBlack: 'Bright black', brightRed: 'Bright red', brightGreen: 'Bright green', brightYellow: 'Bright yellow',
  brightBlue: 'Bright blue', brightMagenta: 'Bright magenta', brightCyan: 'Bright cyan', brightWhite: 'Bright white',
}

const campbell = {
  background: '#0c0c0c', foreground: '#cccccc', cursor: '#ffffff', cursorAccent: '#0c0c0c', selectionBackground: '#264f78',
  black: '#0c0c0c', red: '#c50f1f', green: '#13a10e', yellow: '#c19c00', blue: '#0037da', magenta: '#881798', cyan: '#3a96dd', white: '#cccccc',
  brightBlack: '#767676', brightRed: '#e74856', brightGreen: '#16c60c', brightYellow: '#f9f1a5', brightBlue: '#3b78ff',
  brightMagenta: '#b4009e', brightCyan: '#61d6d6', brightWhite: '#f2f2f2',
}

const oneHalfDark = {
  background: '#282c34', foreground: '#dcdfe4', cursor: '#dcdfe4', cursorAccent: '#282c34', selectionBackground: '#3e4451',
  black: '#282c34', red: '#e06c75', green: '#98c379', yellow: '#e5c07b', blue: '#61afef', magenta: '#c678dd', cyan: '#56b6c2', white: '#dcdfe4',
  brightBlack: '#5c6370', brightRed: '#e06c75', brightGreen: '#98c379', brightYellow: '#e5c07b', brightBlue: '#61afef',
  brightMagenta: '#c678dd', brightCyan: '#56b6c2', brightWhite: '#ffffff',
}

const oneHalfLight = {
  background: '#fafafa', foreground: '#383a42', cursor: '#0184bc', cursorAccent: '#ffffff', selectionBackground: '#bfceff',
  black: '#383a42', red: '#e45649', green: '#50a14f', yellow: '#c18401', blue: '#0184bc', magenta: '#a626a4', cyan: '#0997b3', white: '#a0a1a7',
  brightBlack: '#4f525e', brightRed: '#e06c75', brightGreen: '#98c379', brightYellow: '#e5c07b', brightBlue: '#61afef',
  brightMagenta: '#c678dd', brightCyan: '#56b6c2', brightWhite: '#ffffff',
}

const solarizedDark = {
  background: '#002b36', foreground: '#839496', cursor: '#93a1a1', cursorAccent: '#002b36', selectionBackground: '#073642',
  black: '#073642', red: '#dc322f', green: '#859900', yellow: '#b58900', blue: '#268bd2', magenta: '#d33682', cyan: '#2aa198', white: '#eee8d5',
  brightBlack: '#002b36', brightRed: '#cb4b16', brightGreen: '#586e75', brightYellow: '#657b83', brightBlue: '#839496',
  brightMagenta: '#6c71c4', brightCyan: '#93a1a1', brightWhite: '#fdf6e3',
}

const solarizedLight = {
  background: '#fdf6e3', foreground: '#657b83', cursor: '#268bd2', cursorAccent: '#fdf6e3', selectionBackground: '#eee8d5',
  black: '#073642', red: '#dc322f', green: '#859900', yellow: '#b58900', blue: '#268bd2', magenta: '#d33682', cyan: '#2aa198', white: '#eee8d5',
  brightBlack: '#002b36', brightRed: '#cb4b16', brightGreen: '#586e75', brightYellow: '#657b83', brightBlue: '#839496',
  brightMagenta: '#6c71c4', brightCyan: '#93a1a1', brightWhite: '#fdf6e3',
}

const lightAnsi = {
  black: '#26272b', red: '#b42f39', green: '#117047', yellow: '#946100', blue: '#2053be', magenta: '#923998', cyan: '#057384', white: '#616876',
  brightBlack: '#707885', brightBlue: '#325fd0', brightCyan: '#08829a', brightGreen: '#0f875b', brightMagenta: '#ae419c',
  brightRed: '#d33440', brightYellow: '#996300', brightWhite: '#32363f',
}

/** User-selectable presets. `auto` follows the DSH light/dark tokens. */
export const themePresets = Object.freeze([
  { id: 'auto', label: '跟随 DSH 明暗' },
  { id: 'campbell', label: 'Campbell（cmd）', colors: campbell },
  { id: 'one-half-dark', label: 'One Half Dark', colors: oneHalfDark },
  { id: 'solarized-dark', label: 'Solarized Dark', colors: solarizedDark },
  { id: 'solarized-light', label: 'Solarized Light', colors: solarizedLight },
  { id: 'one-half-light', label: 'One Half Light', colors: oneHalfLight },
])

const presetIds = new Set([...themePresets.map(item => item.id), 'custom'])
export const DEFAULT_THEME = Object.freeze({ preset: 'auto' })

function hex(value, fallback) {
  if (typeof value !== 'string') return fallback
  const text = value.trim()
  if (/^#[0-9a-f]{6}$/i.test(text)) return text.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(text)) return '#' + [...text.slice(1)].map(ch => ch + ch).join('').toLowerCase()
  if (/^[0-9a-f]{6}$/i.test(text)) return '#' + text.toLowerCase()
  return fallback
}

function palette(value, base = campbell) {
  const result = {}
  for (const [key, fallback] of Object.entries(base)) result[key] = hex(value?.[key], fallback)
  return result
}

/** Normalize a stored/UI preference into `{ preset, custom? }`. */
export function normalizeTheme(value) {
  let raw = value
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { raw = { preset: raw } }
  }
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_THEME }
  const preset = presetIds.has(raw.preset) ? raw.preset : DEFAULT_THEME.preset
  if (preset !== 'custom') return { preset }
  return { preset: 'custom', custom: palette(raw.custom, campbell) }
}

export function themeLabel(value) {
  const pref = normalizeTheme(value)
  if (pref.preset === 'custom') return tr('自定义', 'Custom')
  const item = themePresets.find(item => item.id === pref.preset)
  if (!item || item.id === 'auto') return tr('跟随 DSH 明暗', 'Follow DSH theme')
  return item.label
}

/** Build a custom preference starting from the current preset. */
export function customThemeFrom(value) {
  const pref = normalizeTheme(value)
  const source = pref.preset === 'custom' ? pref.custom : pref.preset === 'auto' ? campbell
    : themePresets.find(item => item.id === pref.preset)?.colors || campbell
  return { preset: 'custom', custom: palette(source, campbell) }
}

function parseRgb(value) {
  if (typeof value !== 'string') return null
  const hex = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    const text = hex[1].length === 3 ? [...hex[1]].map(ch => ch + ch).join('') : hex[1]
    return [parseInt(text.slice(0, 2), 16), parseInt(text.slice(2, 4), 16), parseInt(text.slice(4, 6), 16)]
  }
  const match = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
  if (!match) return null
  return match.slice(1, 4).map(Number)
}

/** Parse `#rgb` / `#rrggbb` / `rgb(…)` into `[r, g, b]`. */
export function parseColor(value, fallback = [255, 255, 255]) {
  return parseRgb(value) || fallback
}

/** Whether the color is a light surface (used for light/dark detection). */
export function isLightColor(value) {
  const [r, g, b] = parseColor(value)
  return r * 0.299 + g * 0.587 + b * 0.114 > 145
}

/** XTerm-style `rgb:rrrr/gggg/bbbb` response for OSC 10/11/12 color queries. */
export function oscColor(value, fallback = [255, 255, 255]) {
  const parts = parseColor(value, fallback).map(number => {
    const channel = Math.max(0, Math.min(255, Math.round(number)))
    return Math.round(channel * 257).toString(16).padStart(4, '0')
  })
  return `rgb:${parts.join('/')}`
}

/** xterm theme for the `auto` preset, derived from the current DSH surface. */
export function autoTheme(host) {
  const background = typeof host?.background === 'string' && host.background ? host.background : '#ffffff'
  const foreground = typeof host?.color === 'string' && host.color ? host.color : '#24272c'
  const light = isLightColor(background)
  return {
    background, foreground,
    cursor: light ? '#2563eb' : foreground,
    cursorAccent: light ? '#ffffff' : background,
    selectionBackground: light ? '#bad8ff' : '#395582',
    ...(light ? lightAnsi : {}),
  }
}

/** Resolve to the object passed to xterm's `theme` option. */
export function resolveTheme(value, host) {
  const pref = normalizeTheme(value)
  if (pref.preset === 'auto') return autoTheme(host)
  if (pref.preset === 'custom') return { ...pref.custom }
  const colors = themePresets.find(item => item.id === pref.preset)?.colors || campbell
  return { ...colors }
}
