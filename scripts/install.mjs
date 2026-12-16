// Run next to the verified dsh-Uat .tgz. No build tools, git checkout or network required.
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const id = 'dsh-uat'
const base = resolve(process.env.DSH_HOME || join(homedir(), '.dsh'))
const profile = join(base, 'profiles', 'desktop')
const manifest = join(profile, 'package.json')
const link = join(profile, 'node_modules', id)
const storage = join(base, 'dsh-uat', 'versions')
const archive = resolve(process.argv[2] || join(import.meta.dirname, 'dsh-Uat.tgz'))
const npm = process.env.npm_execpath || join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
if (!existsSync(manifest)) throw Error('请先打开一次 DSH 桌面端，退出后再安装。未找到：' + manifest)
if (!existsSync(archive)) throw Error('找不到 dsh-Uat.tgz，请解压完整安装包后再试。')
if (!existsSync(npm)) throw Error('需要带 npm 的 Node.js 24。')
const raw = readFileSync(manifest, 'utf8')
const config = JSON.parse(raw.replace(/^\uFEFF/, ''))
const bundles = config.dsh?.profile?.bundles
if (!Array.isArray(bundles)) throw Error('无法识别桌面配置，未进行修改。')
const old = config.dependencies?.[id]
const existing = lstatSync(link, {throwIfNoEntry:false})
const previous = existing?.isSymbolicLink() ? realpathSync(link) : null
let destRoot = previous
if (previous) for (let i = 0; i < id.split('/').length + 1; i++) destRoot = dirname(destRoot)
const owned = previous && old === 'link:' + previous.replaceAll('\\', '/') &&
  !relative(storage, destRoot).startsWith('..') && existsSync(join(destRoot, '.dsh-uat'))
if ((old || existing || bundles.includes(id)) && !owned) {
  throw Error('已有开发链接或其他安装，请先移除旧版 dsh-Uat 注册。未改动现有配置。')
}

mkdirSync(storage, {recursive:true})
const dest = mkdtempSync(join(storage, 'build-'))
const pkg = join(dest, 'node_modules', id)
const nonce = randomUUID()
const pending = manifest + '.' + nonce + '.tmp'
const backup = manifest + '.dsh-uat-' + nonce + '.bak'
let linked = false, moved = false
try {
  execFileSync(process.execPath, [npm, 'install', '--prefix', dest, '--offline', '--ignore-scripts',
    '--no-fund', '--no-audit', archive], {cwd:dest, windowsHide:true, stdio:'inherit'})
  for (const name of ['client.js','index.js','cordis.patch.yml','node_modules/smol-toml/package.json']) {
    if (!existsSync(join(pkg, name))) throw Error('安装包缺少 ' + name)
  }
  if (readFileSync(manifest,'utf8') !== raw) throw Error('DSH 配置已变化，请退出 DSH 后重试。')
  writeFileSync(join(dest, '.dsh-uat'), nonce)
  config.dependencies ??= {}
  // Remove the pre-rename package registration so only dsh-uat is loaded.
  for (const legacyId of ['@local/dsh-uat', ['@local', ['dsh', 'agent', 'hangar'].join('-')].join('/')]) {
    delete config.dependencies[legacyId]
    const legacyIndex = bundles.indexOf(legacyId)
    if (legacyIndex >= 0) bundles.splice(legacyIndex, 1)
  }
  config.dependencies[id] = 'link:' + pkg.replaceAll('\\', '/')
  if (!bundles.includes(id)) bundles.push(id)
  writeFileSync(backup, raw, {flag:'wx'})
  writeFileSync(pending, JSON.stringify(config, null, 2) + '\n', {flag:'wx'})
  mkdirSync(dirname(link), {recursive:true})
  if (owned) { renameSync(link, link + '.' + nonce); moved = true }
  symlinkSync(pkg, link, process.platform === 'win32' ? 'junction' : 'dir')
  linked = true
  renameSync(pending, manifest)
} catch (e) {
  if (linked) rmSync(link)
  if (moved) renameSync(link + '.' + nonce, link)
  rmSync(pending, {force:true})
  rmSync(dest, {recursive:true, force:true})
  throw e
}
if (moved) rmSync(link + '.' + nonce)
console.log('已安装 dsh-Uat。重新打开 DSH 后点击「智能体 → 管理智能体」。')
console.log('配置备份：' + backup)
