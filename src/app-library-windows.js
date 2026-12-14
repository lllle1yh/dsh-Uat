import { execFile } from 'node:child_process'
import { join } from 'node:path'

// Fixed scripts only: no workspace, HTTP or shortcut arguments become command text.
function shell(source, signal, timeout, data = '') {
  const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const script = '[Console]::OutputEncoding = [Text.Encoding]::UTF8\n$ErrorActionPreference = "Stop"\n' + source
  return new Promise((resolve, reject) => {
    const child = execFile(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')], { signal, timeout, windowsHide: true,
      maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (error, output) => {
      if (signal.aborted) return reject(new Error('应用库已关闭'))
      if (error) return reject(new Error(error.killed ? '读取应用超时，请重试' : 'Windows 无法读取应用信息，请重试'))
      try { resolve(output.trim() ? JSON.parse(output) : null) }
      catch { reject(new Error('Windows 返回的应用信息不可用')) }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(data)
  })
}

const scan = String.raw`
$rows = @{}
$issues = @()
function Add-App([string]$file, [string]$name, [string]$source) {
  if (-not $file -or -not $name) { return }
  $file = [Environment]::ExpandEnvironmentVariables($file.Trim().Trim('"'))
  if ($file -notmatch '^[A-Za-z]:[\\/].+\.exe$' -or $file.Substring(2) -match '[:*?"<>|]' -or $rows.ContainsKey($file)) { return }
  if ($name -match '(^|\s)(Uninstall|Remove|Update|Setup|Installer)\b|卸载|解除安装|移除程序') { return }
  if (-not [IO.File]::Exists($file)) { return }
  $rows[$file] = @{ name=$name.Trim(); path=$file; source=$source }
}

try {
  $links = New-Object -ComObject WScript.Shell
  foreach ($kind in @('Programs', 'CommonPrograms', 'DesktopDirectory', 'CommonDesktopDirectory')) {
    $root = [Environment]::GetFolderPath($kind)
    if (-not $root -or $root -notmatch '^[A-Za-z]:[\\/]') { continue }
    $deep = $kind -like '*Programs'
    foreach ($link in Get-ChildItem -LiteralPath $root -File -Filter '*.lnk' -Recurse:$deep -ErrorAction SilentlyContinue) {
      try {
        $shortcut = $links.CreateShortcut($link.FullName)
        if ($shortcut.Arguments) { continue }
        $kindName = if ($deep) { '开始菜单' } else { '桌面' }
        Add-App $shortcut.TargetPath $link.BaseName $kindName
      } catch {}
    }
  }
} catch { $issues += '快捷方式' }

try {
  $names = @{}
  foreach ($item in Get-StartApps) {
    if ($item.AppID -like '*!*') { $names[$item.AppID] = $item.Name }
  }
  $families = @{}
  foreach ($key in $names.Keys) { $families[$key.Split('!')[0]] = $true }
  foreach ($package in Get-AppxPackage -PackageTypeFilter Main) {
    if (-not $package.InstallLocation -or -not $families.ContainsKey($package.PackageFamilyName)) { continue }
    try {
      foreach ($app in (Get-AppxPackageManifest $package).Package.Applications.Application) {
        $key = $package.PackageFamilyName + '!' + $app.Id
        if ($names.ContainsKey($key) -and $app.Executable -and $app.Executable -notmatch '(^[\\/]|[:%]|\.\.)') {
          Add-App (Join-Path $package.InstallLocation $app.Executable) $names[$key] 'Microsoft Store'
        }
      }
    } catch {}
  }
} catch { $issues += '商店' }

try {
  foreach ($base in @('HKCU:\Software','HKLM:\Software','HKLM:\Software\WOW6432Node')) {
    $root = $base + '\Microsoft\Windows\CurrentVersion'
    foreach ($row in Get-ItemProperty -Path ($root + '\Uninstall\*') -ErrorAction SilentlyContinue) {
      if (-not $row.DisplayName -or $row.SystemComponent -eq 1) { continue }
      try {
        $icon = ([string]$row.DisplayIcon -replace ',\s*-?\d+$','').Trim('"')
        Add-App $icon $row.DisplayName '已安装程序'
        if ($row.InstallLocation -and $row.DisplayName -notmatch '[:/\\*?"<>|]') {
          Add-App ([IO.Path]::Combine($row.InstallLocation.Trim('"'), $row.DisplayName + '.exe')) $row.DisplayName '已安装程序'
        }
      } catch {}
    }
    foreach ($row in Get-ChildItem -Path ($root + '\App Paths') -ErrorAction SilentlyContinue) {
      try { Add-App $row.GetValue('') ([IO.Path]::GetFileNameWithoutExtension($row.PSChildName)) '应用注册表' } catch {}
    }
  }
} catch { $issues += '已安装程序' }
[Console]::Write((ConvertTo-Json -InputObject @{ rows=@($rows.Values); issues=$issues } -Depth 4 -Compress))
`

const choose = String.raw`
Add-Type -AssemblyName System.Windows.Forms
$dialog = [Windows.Forms.OpenFileDialog]::new()
try {
  $dialog.Title = '导入本机桌面应用'
  $dialog.Filter = 'Windows 应用程序 (*.exe)|*.exe'
  $dialog.Multiselect = $false
  $dialog.CheckFileExists = $true
  $dialog.RestoreDirectory = $true
  $dialog.DereferenceLinks = $false
  if ($dialog.ShowDialog() -eq [Windows.Forms.DialogResult]::OK) {
    [Console]::Write((ConvertTo-Json -InputObject $dialog.FileName -Compress))
  }
} finally { $dialog.Dispose() }
`

const images = String.raw`
Add-Type -AssemblyName System.Drawing
$files = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
$result = @{}
foreach ($entry in $files) {
  $icon = $bitmap = $stream = $null
  try {
    $icon = [Drawing.Icon]::ExtractAssociatedIcon($entry.path)
    $bitmap = $icon.ToBitmap()
    $stream = [IO.MemoryStream]::new()
    $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
    if ($stream.Length -lt 32768) { $result[$entry.id] = 'data:image/png;base64,' + [Convert]::ToBase64String($stream.ToArray()) }
  } catch {} finally {
    foreach ($resource in @($stream,$bitmap,$icon)) { if ($resource) { $resource.Dispose() } }
  }
}
[Console]::Write((ConvertTo-Json -InputObject $result -Compress))
`

export const discoverApps = signal => shell(scan, signal, 25000)
export const chooseApp = signal => shell(choose, signal, 0)
export const appIcons = (items, signal) => shell(images, signal, 18000,
  Buffer.from(JSON.stringify(items.map(({ id, path }) => ({ id, path })))).toString('base64'))
