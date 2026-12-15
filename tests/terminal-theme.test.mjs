import test from 'node:test'
import assert from 'node:assert/strict'
import {
  customThemeFrom, isLightColor, normalizeTheme, oscColor, parseColor, resolveTheme, themeLabel, themePresets,
} from '../src/terminal-theme.js'

test('terminal themes default to following DSH and normalize stored preferences', () => {
  assert.deepEqual(normalizeTheme(null), { preset: 'auto' })
  assert.deepEqual(normalizeTheme('auto'), { preset: 'auto' })
  assert.deepEqual(normalizeTheme('{"preset":"solarized-dark"}'), { preset: 'solarized-dark' })
  assert.deepEqual(normalizeTheme({ preset: 'unknown' }), { preset: 'auto' })
  const custom = normalizeTheme('{"preset":"custom","custom":{"background":"#ABCDEF","foreground":"not-a-color","red":"#f00","brightBlue":"00ff00"}}')
  assert.equal(custom.preset, 'custom')
  assert.equal(custom.custom.background, '#abcdef')
  assert.equal(custom.custom.foreground, '#cccccc')
  assert.equal(custom.custom.red, '#ff0000')
  assert.equal(custom.custom.brightBlue, '#00ff00')
  assert.equal(themeLabel(custom), '自定义')
  assert.equal(themeLabel({ preset: 'campbell' }), 'Campbell（cmd）')
  assert.equal(themeLabel(null), '跟随 DSH 明暗')
})

test('terminal presets resolve to complete palettes and auto follows DSH colors', () => {
  const campbell = resolveTheme({ preset: 'campbell' }, null)
  assert.equal(campbell.background, '#0c0c0c')
  assert.equal(campbell.foreground, '#cccccc')
  assert.equal(campbell.brightWhite, '#f2f2f2')
  for (const preset of themePresets) {
    if (preset.id === 'auto') continue
    const theme = resolveTheme({ preset: preset.id }, null)
    assert.match(theme.background, /^#[0-9a-f]{6}$/)
    assert.match(theme.brightBlue, /^#[0-9a-f]{6}$/)
  }
  const light = resolveTheme({ preset: 'auto' }, { background: 'rgb(250, 250, 250)', color: 'rgb(30, 30, 30)' })
  assert.equal(light.selectionBackground, '#bad8ff')
  assert.equal(light.black, '#26272b')
  assert.equal(light.foreground, 'rgb(30, 30, 30)')
  const dark = resolveTheme({ preset: 'auto' }, { background: 'rgb(20, 20, 20)', color: 'rgb(235, 235, 235)' })
  assert.equal(dark.selectionBackground, '#395582')
  assert.equal(dark.black, undefined)
  const fallback = resolveTheme({ preset: 'auto' }, null)
  assert.equal(fallback.background, '#ffffff')
})

test('switching to custom starts from the active palette', () => {
  const fromSolarized = customThemeFrom({ preset: 'solarized-dark' })
  assert.equal(fromSolarized.preset, 'custom')
  assert.equal(fromSolarized.custom.background, '#002b36')
  assert.equal(fromSolarized.custom.foreground, '#839496')
  const fromAuto = customThemeFrom({ preset: 'auto' })
  assert.equal(fromAuto.custom.background, '#0c0c0c')
})

test('OSC color replies use the resolved theme surface', () => {
  assert.deepEqual(parseColor('#0c0c0c'), [12, 12, 12])
  assert.deepEqual(parseColor('rgb(255, 255, 255)'), [255, 255, 255])
  assert.deepEqual(parseColor('invalid', [1, 2, 3]), [1, 2, 3])
  assert.equal(isLightColor('#ffffff'), true)
  assert.equal(isLightColor('rgb(12, 12, 12)'), false)
  assert.equal(oscColor('#ffffff'), 'rgb:ffff/ffff/ffff')
  assert.equal(oscColor('#0c0c0c'), 'rgb:0c0c/0c0c/0c0c')
  assert.equal(oscColor('rgb(0, 128, 255)'), 'rgb:0000/8080/ffff')
})
