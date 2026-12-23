import { builtinAgents } from './agents.js'
import { spawn, execFile, execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, win32 } from 'node:path'
import { randomUUID } from 'node:crypto'

export const software = [
  ...builtinAgents.map(({ id, label, command, npm, winget, homepage }) => ({
    id, name: label, command, npm, winget, officialUrl: homepage,
  })),
  { id: 'codex-desktop', name: 'Codex 桌面端', winget: '9PLM9XGG6VKS', source: 'msstore',
    officialUrl: 'https://apps.microsoft.com/detail/9plm9xgg6vks' },
  { id: 'doubao-desktop', name: '豆包电脑版', winget: 'ByteDance.Doubao', officialUrl: 'https://www.doubao.com/download' },
  { id: 'cc-switch', name: 'CC Switch', winget: 'farion1231.CC-Switch',
    officialUrl: 'https://github.com/farion1231/cc-switch/releases' },
]

const system = (...parts) => join(process.env.SystemRoot || 'C:\\Windows', 'System32', ...parts)
const local = () => join(homedir(), '.dsh', 'dsh-uat')
const marker = id => join(local(), id + '-install-v1.json')
const paths = () => (process.env.PATH || '').split(delimiter).map(d => d.replace(/^"|"$/g, '')).filter(isAbsolute)
function file(path) {
  try { return statSync(path).isFile() } catch { return false }
}

function npmVersion(dir, app) {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'node_modules', app.npm, 'package.json'), 'utf8'))
    if (pkg.name === app.npm && typeof pkg.version === 'string') return pkg.version
  } catch { /* Standalone installs have no npm manifest. */ }
}

function managedDirectory(id) {
  const app = software.find(item => item.id === id && item.npm)
  if (!app || process.platform !== 'win32') return ''
  try {
    const { dir } = JSON.parse(readFileSync(marker(id), 'utf8'))
    if (validateLocation(dir) && file(join(dir, id + '.cmd')) && npmVersion(dir, app)) return dir
  } catch { /* Fall back to PATH when the installation is removed. */ }
  return ''
}

export function softwareCliDir(id) {
  if (process.platform !== 'win32') return ''
  const app = software.find(item => item.id === id && item.npm)
  if (!app) return ''
  const preferred = managedDirectory(id)
  if (preferred) return preferred
  const cli = detectCli(app, '')
  if (!cli) return ''
  const dir = dirname(cli.path)
  return paths().some(p => !win32.relative(p, dir)) ? '' : dir
}

export function validateLocation(dir) {
  if (typeof dir !== 'string' || dir.length > 235 || !/^[a-z]:[\\/]/i.test(dir) ||
      /[<>:"|?*%\x00-\x1f;]/.test(dir.slice(2)) || dir.slice(3).split(/[\\/]/).some(p => /[. ]$/.test(p))) {
    throw new Error('请选择本机绝对目录，例如 D:\\Apps\\Agents')
  }
  const path = win32.normalize(dir)
  if (path === win32.parse(path).root) throw new Error('请选择磁盘下的独立安装目录')
  return path
}

export async function rememberCli(app, dir) {
  const path = marker(app.id)
  const temp = path + '.' + randomUUID()
  await mkdir(local(), { recursive: true })
  try {
    await writeFile(temp, JSON.stringify({ dir }), { flag: 'wx' })
    await rename(temp, path)
  } finally { await rm(temp, { force: true }).catch(() => {}) }
}

function npmRunner() {
  const dirs = searchDirs()
  const node = dirs.map(dir => join(dir,'node.exe')).find(file)
  if (!node) return null
  for (const dir of dirs) {
    const npm = join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js')
    if (file(node) && file(npm)) return [node, npm]
  }
  return null
}

let registryDirs = []
let registryCheckedAt = 0
const registryTtl = 10_000

// DSH inherits PATH when it starts; read the latest persisted Windows PATH so
// CLIs installed while DSH is running are detected without an app restart.
function readRegistryPathDirs() {
  if (process.platform !== 'win32') return []
  const reg = system('reg.exe')
  const result = []
  for (const key of ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment']) {
    let output = ''
    try {
      output = execFileSync(reg, ['query', key, '/v', 'Path'], {
        encoding: 'utf8', windowsHide: true, timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch { continue }
    for (const line of output.split(/\r?\n/)) {
      const match = line.match(/^\s*Path\s+REG_[A-Z_]+\s+(.+)$/i)
      if (!match) continue
      const expanded = match[1].trim().replace(/%([^%]+)%/g, (text, name) => process.env[name] ?? text)
      for (const part of expanded.split(';')) result.push(part.trim().replace(/^"|"$/g, ''))
    }
  }
  return result
}

export function refreshSearchDirs() {
  if (process.platform !== 'win32' || process.env.DSH_UAT_DISABLE_REGISTRY_PATH === '1') return
  const now = Date.now()
  if (now - registryCheckedAt < 2000) return
  registryCheckedAt = now
  registryDirs = readRegistryPathDirs()
}

export function searchDirs() {
  if (process.platform === 'win32' && Date.now() - registryCheckedAt > registryTtl) refreshSearchDirs()
  const local = process.env.LOCALAPPDATA
  const roaming = process.env.APPDATA
  const prefix = process.env.npm_config_prefix || process.env.NPM_CONFIG_PREFIX
  const dirs = [...paths(), ...registryDirs, prefix, roaming && join(roaming, 'npm'),
    join(homedir(), '.local', 'bin'), join(homedir(), '.opencode', 'bin'),
    join(homedir(), '.bun', 'bin'), join(homedir(), 'scoop', 'shims'),
    local && join(local, 'Microsoft', 'WinGet', 'Links'), local && join(local,'pnpm'),
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'nodejs')]
  return [...new Set(dirs.filter(d => d && isAbsolute(d)))]
}

function detectCli(app, preferred = managedDirectory(app.id)) {
  const dirs = [preferred, ...searchDirs()].filter(Boolean)
  for (const dir of dirs) {
    for (const ext of ['.exe', '.cmd', '.bat']) {
      const path = join(dir, (app.command || app.id) + ext)
      if (!file(path)) continue
      const version = ext === '.cmd' ? npmVersion(dir, app) : null
      return { path, version: version || null, prefix: version ? dir : null }
    }
  }
  return null
}

// Fixed script: no values from the UI or workspace enter the PowerShell command.
const scan = String.raw`
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$items = @{}
$roots = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
foreach ($row in Get-ItemProperty -Path $roots -ErrorAction SilentlyContinue) {
  if ($row.DisplayName -match '^CC[- ]?Switch$') { $id = 'cc-switch'; $binary = 'cc-switch.exe' }
  elseif ($row.DisplayName -match '^(豆包|Doubao)(电脑版)?$') { $id = 'doubao-desktop'; $binary = 'Doubao.exe' }
  else { continue }
  $icon = ([string]$row.DisplayIcon -replace ',\s*-?\d+$','').Trim('"')
  $iconDir = if ($icon) { [IO.Path]::GetDirectoryName($icon) }
  foreach ($dir in @($row.InstallLocation, $iconDir)) {
    if (-not $dir -or -not [IO.Path]::IsPathRooted($dir)) { continue }
    $exe = Join-Path $dir $binary
    if (Test-Path -LiteralPath $exe -PathType Leaf) {
      $items[$id] = @{ path=$exe; version=$row.DisplayVersion }
      break
    }
  }
}
$pkg = Get-AppxPackage -Name OpenAI.Codex | Where-Object { $_.PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' } | Select-Object -First 1
if ($pkg) {
  $app = (Get-AppxPackageManifest $pkg).Package.Applications.Application | Where-Object Id -eq 'App' | Select-Object -First 1
  if ($app) { $items['codex-desktop'] = @{ path=(Join-Path $pkg.InstallLocation $app.Executable); version=$pkg.Version.ToString() } }
}
$items | ConvertTo-Json -Compress
`

const icons = String.raw`
Add-Type -AssemblyName System.Drawing
foreach ($app in $items.Values) {
  $icon = $bitmap = $stream = $null
  try {
    $icon = [Drawing.Icon]::ExtractAssociatedIcon($app.path)
    $bitmap = $icon.ToBitmap()
    $stream = [IO.MemoryStream]::new()
    $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
    $app.icon = 'data:image/png;base64,' + [Convert]::ToBase64String($stream.ToArray())
  } catch { } finally {
    foreach ($resource in @($stream,$bitmap,$icon)) { if ($resource) { $resource.Dispose() } }
  }
}
`

export async function desktopInventory(signal, withIcons = true) {
  if (process.platform !== 'win32') return {}
  const script = withIcons ? scan.replace('$items | ConvertTo-Json', icons + '\n$items | ConvertTo-Json') : scan
  const data = await runProcess(system('WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NonInteractive', '-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { signal })
  return JSON.parse(data)
}

export function runProcess(command, args, { signal, timeout = 15000, progress } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const child = spawn(command, args, { cwd: homedir(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let output = '', timedOut = false, stop
    const cancel = () => {
      if (!child.pid || child.exitCode !== null || stop) return
      stop = new Promise(done => {
        execFile(system('taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, err => {
          if (err && child.exitCode === null) child.kill()
          done()
        })
      })
    }
    const timer = setTimeout(() => { timedOut = true; cancel() }, timeout)
    signal?.addEventListener('abort', cancel, { once: true })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      output = (output + chunk).slice(-128000)
      const percent = [...chunk.matchAll(/\b(\d{1,3})\s*%/g)].at(-1)
      if (percent) progress?.(Math.min(99, Number(percent[1])))
    })
    child.stderr.resume()
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
    }
    child.once('error', () => { cleanup(); reject(new Error('无法启动本机软件管理工具')) })
    child.once('close', async code => {
      cleanup()
      if (stop) await stop
      if (signal?.aborted) return reject(signal.reason)
      if (timedOut) return reject(new Error('操作超时，请检查网络后刷新软件状态'))
      if (code !== 0) return reject(new Error('命令未完成（退出码 ' + code + '），请检查软件源和权限后刷新'))
      resolve(output.trim())
    })
  })
}

export async function inventory(signal, preferred = {}) {
  if (process.platform !== 'win32') return { unsupported: true }
  refreshSearchDirs()
  const winget = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Microsoft', 'WindowsApps', 'winget.exe')
  // Windows app execution aliases may be launchable even when stat() says ENOENT.
  const runner = await runProcess(winget, ['--version'], { signal, timeout: 4000 }).catch(() => '')
  const result = { winget: runner ? winget : null, npm: npmRunner() }
  try {
    Object.assign(result, await desktopInventory(signal, false))
  } catch {
    signal?.throwIfAborted()
    result.desktopError = '无法读取 Windows 已安装应用，请重试'
  }
  await Promise.all(software.filter(a => a.npm).map(async app => {
    const cli = detectCli(app, preferred[app.id])
    if (!cli) return
    if (!cli.version && cli.path.toLowerCase().endsWith('.exe')) {
      const output = await runProcess(cli.path, ['--version'], { signal, timeout: 4000 }).catch(() => '')
      cli.version = output.match(/\bv?\d+\.\d+\.\d+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?\b/)?.[0].replace(/^v/, '') || null
    }
    result[app.id] = cli
  }))
  signal?.throwIfAborted()
  return result
}
