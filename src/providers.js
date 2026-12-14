import { execFile } from 'node:child_process'
import { mkdir, readFile, rename, unlink, writeFile, access } from 'node:fs/promises'
import { join, isAbsolute, basename } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { claudeModels, efforts, launchOptions, listProfiles, validEndpoint } from './cc-switch.js'

const windows = process.platform === 'win32'
const storage = () => join(homedir(), '.dsh', 'agent-hangar')
const filename = 'providers-v1.json'
const supported = agent => agent === 'claude' || agent === 'codex'

function powershell(script, input = '') {
  const command = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise((resolve, reject) => {
    const child = execFile(command, ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; " + script],
      { windowsHide: true, timeout: 9000, maxBuffer: 65536 }, (err, stdout) => {
        if (err) reject(new Error('Windows 本地服务不可用，请重试'))
        else resolve(stdout.trim())
      })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

async function protect(value, decrypt = false) {
  if (!windows) throw new Error('当前系统不支持本地配置加密')
  const input = decrypt ? value : Buffer.from(value, 'utf8').toString('base64')
  const result = await powershell(
    'Add-Type -AssemblyName System.Security; $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd()); ' +
    '$result = [Security.Cryptography.ProtectedData]::' + (decrypt ? 'Unprotect' : 'Protect') +
    '($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
    '[Console]::Write([Convert]::ToBase64String($result))', input)
  if (!result) throw new Error('无法读取本机密钥，请重新输入')
  return decrypt ? Buffer.from(result, 'base64').toString('utf8') : result
}

let installed
export async function findSwitch() {
  if (!windows) return null
  if (installed && await access(installed).then(() => true, () => false)) return installed
  const exe = await powershell(String.raw`
    $roots = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
               'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
               'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
    foreach ($app in Get-ItemProperty -Path $roots -ErrorAction SilentlyContinue) {
      if ($app.DisplayName -eq 'CC Switch' -and $app.InstallLocation) {
        $file = Join-Path $app.InstallLocation 'cc-switch.exe'
        if (Test-Path -LiteralPath $file -PathType Leaf) { [Console]::Write($file); break }
      }
    }
  `).catch(() => '')
  installed = isAbsolute(exe) && basename(exe).toLowerCase() === 'cc-switch.exe' ? exe : null
  return installed
}

async function localRows() {
  try {
    const rows = JSON.parse(await readFile(join(storage(), filename), 'utf8'))
    if (!Array.isArray(rows) || !rows.every(row => supported(row?.agent) && typeof row.encrypted === 'string')) throw new Error()
    return rows
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw new Error('本地服务商文件无法读取，原文件已保留')
  }
}

function visible({ id, agent, name, endpoint, model, auth, sonnet, haiku, opus, effort }) {
  return { id, agent, name, endpoint, model, local: true, available: true,
    ...(agent === 'claude' ? { auth: auth || 'bearer', sonnet, haiku, opus } : { effort }) }
}

export async function providers() {
  const app = findSwitch()
  const notes = []
  const local = await localRows().catch(error => { notes.push(error.message); return [] })
  let profiles = []
  try {
    await access(join(homedir(), '.cc-switch', 'cc-switch.db'))
    profiles = await listProfiles(undefined, true)
  } catch (error) {
    if (error.code !== 'ENOENT') notes.push('CC Switch 配置暂时无法读取。')
  }
  return { profiles: [...local.map(visible), ...profiles], canSave: windows,
    canOpen: !!(await app), hasSwitchProfiles: profiles.length > 0, notes }
}

function validate({ name, endpoint, model, agent, auth, haiku, sonnet, opus, effort }) {
  if (!supported(agent)) throw new Error('请选择智能体')
  if (!name || name.length > 64 || /[\0\r\n]/.test(name)) throw new Error('请填写服务商名称')
  if (!validEndpoint(endpoint) || endpoint.length > 500) throw new Error('请输入 HTTPS 接口地址，本机地址可使用 HTTP')
  if (/\/(?:v1\/)?(?:responses|messages|chat\/completions)\/?$/i.test(endpoint)) throw new Error('请填写接口根地址，去掉末尾的消息或响应路径')
  const models = agent === 'claude' ? [model, haiku, sonnet, opus] : [model]
  if (!model || models.some(value => value && (typeof value !== 'string' || !/^[a-zA-Z0-9._:/-]{1,160}$/.test(value)))) {
    throw new Error('请填写有效的模型 ID')
  }
  if (agent === 'claude' && auth && !['bearer', 'api-key'].includes(auth)) throw new Error('请选择有效的鉴权方式')
  if (agent === 'codex' && effort && !efforts.includes(effort)) throw new Error('请选择有效的推理强度')
}

export async function changeProvider(args, remove = false) {
  const rows = await localRows()
  const index = rows.findIndex(row => row.id === args.id && row.agent === args.agent)
  if ((remove || args.id) && index < 0) throw new Error('服务商已移除，请刷新')
  let row
  if (remove) rows.splice(index, 1)
  else {
    const field = key => typeof args[key] === 'string' ? args[key].trim() : ''
    row = { agent: args.agent, id: args.id || 'local:' + randomUUID(),
      name: field('name'), endpoint: field('endpoint'), model: field('model') }
    if (row.agent === 'claude') {
      row.auth = field('auth') || 'bearer'
      for (const alias of Object.keys(claudeModels)) if (field(alias)) row[alias] = field(alias)
    } else if (field('effort')) row.effort = field('effort')
    validate(row)
    if (rows.some(item => item.agent === row.agent && item.id !== row.id && item.name.toLowerCase() === row.name.toLowerCase())) {
      throw new Error('该智能体已有同名本地配置，请更换名称')
    }
    const key = field('apiKey')
    if (!key && (index < 0 || rows[index].endpoint !== row.endpoint)) throw new Error('首次配置或修改接口地址时，请重新填写 API Key')
    if (key.length > 8192 || /[\0\s]/.test(key) || key === 'PROXY_MANAGED') throw new Error('请填写不含空格和前缀的密钥')
    row.encrypted = key ? await protect(key) : rows[index].encrypted
    if (index < 0) rows.push(row)
    else rows[index] = row
  }
  const folder = storage()
  const temp = join(folder, randomUUID() + '.tmp')
  try {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeFile(temp, JSON.stringify(rows), { flag: 'wx', mode: 0o600 })
    await rename(temp, join(folder, filename))
  } catch {
    await unlink(temp).catch(() => {})
    throw new Error('无法保存本地服务商，请重试')
  }
  return row ? visible(row) : { removed: true }
}

export async function localOptions(agent, id) {
  const row = (await localRows()).find(r => r.agent === agent && r.id === id)
  if (!row) throw new Error('所选本地配置已移除，请重选')
  validate(row)
  const key = await protect(row.encrypted, true)
  let settings
  if (agent === 'claude') {
    const env = { ANTHROPIC_BASE_URL: row.endpoint, ANTHROPIC_MODEL: row.model }
    env[row.auth === 'api-key' ? 'ANTHROPIC_API_KEY' : 'ANTHROPIC_AUTH_TOKEN'] = key
    for (const [alias, variable] of Object.entries(claudeModels)) if (row[alias]) env[variable] = row[alias]
    settings = { env }
  } else {
    const config = ['model_provider="local"', 'model="' + row.model + '"']
    if (row.effort) config.push('model_reasoning_effort="' + row.effort + '"')
    config.push('[model_providers.local]', 'wire_api="responses"', 'base_url="' + row.endpoint + '"')
    settings = { auth: { OPENAI_API_KEY: key }, config: config.join('\n') }
  }
  const options = launchOptions({ app_type: agent, settings_config: JSON.stringify(settings) })
  if (!options) throw new Error('本地服务商配置不完整，请重新编辑')
  return options
}
