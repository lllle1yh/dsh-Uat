$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

$repo = if ($env:DSH_UAT_REPO) { $env:DSH_UAT_REPO } else { 'https://github.com/lllle1yh/dsh-Uat' }
$ref = if ($env:DSH_UAT_REF) { $env:DSH_UAT_REF } else { 'main' }
$force = $env:DSH_UAT_FORCE -eq '1'

if (-not $force -and (Get-Process | Where-Object { $_.ProcessName -eq 'DeepSeek Harness' })) {
  throw 'Please fully quit DeepSeek Harness first, then run this command again.'
}

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js 24 (with npm) is required. https://nodejs.org/' }
& node -e "if (Number(process.versions.node.split('.')[0]) < 24) process.exit(1)"
if ($LASTEXITCODE -ne 0) { throw 'Node.js 24 or newer is required. https://nodejs.org/' }

$nodeDir = Split-Path -Parent $node.Source
$npmCli = Join-Path $nodeDir 'node_modules\npm\bin\npm-cli.js'
$npmCmd = Join-Path $nodeDir 'npm.cmd'
function Invoke-Npm([string[]]$NpmArgs) {
  if (Test-Path -LiteralPath $npmCli) { & node $npmCli @NpmArgs }
  elseif (Test-Path -LiteralPath $npmCmd) { & $npmCmd @NpmArgs }
  else { & npm.cmd @NpmArgs }
  if ($LASTEXITCODE -ne 0) { throw "npm $($NpmArgs[0]) failed (exit code $LASTEXITCODE)." }
}

$tmp = Join-Path $env:TEMP ('dsh-uat-install-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp -Force | Out-Null
$pushed = $false
try {
  $zip = Join-Path $tmp 'source.zip'
  Write-Host 'Downloading dsh-Uat source...'
  Invoke-WebRequest -UseBasicParsing -Uri "$repo/archive/refs/heads/$ref.zip" -OutFile $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
  $src = Get-ChildItem -Path $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'package.json') } | Select-Object -First 1
  if (-not $src) { throw 'Failed to download repository source.' }

  Push-Location $src.FullName
  $pushed = $true
  Write-Host 'Installing build dependencies...'
  Invoke-Npm @('ci', '--no-audit', '--no-fund')
  Write-Host 'Building plugin package...'
  Invoke-Npm @('pack', '--silent', '--pack-destination', $tmp)
  $tgz = Get-ChildItem -Path $tmp -Filter '*.tgz' | Select-Object -First 1
  if (-not $tgz) { throw 'No package archive was produced.' }

  & node (Join-Path $src.FullName 'scripts\install.mjs') $tgz.FullName
  if ($LASTEXITCODE -ne 0) { throw "Plugin installation failed (exit code $LASTEXITCODE)." }
} finally {
  if ($pushed) { Pop-Location }
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
