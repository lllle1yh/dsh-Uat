// Install the exact archive we distribute, offline, with no inherited agent
// configuration or global package search directories.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, existsSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const cwd = resolve(import.meta.dirname, '..')
const dest = join(cwd, 'output', 'packages')
const npm = process.env.npm_execpath
assert.ok(npm, 'Run npm run verify:package')
const run = (args, dir, env = process.env) => execFileSync(process.execPath, [npm, ...args], {
  cwd:dir, env, stdio:'inherit', windowsHide:true, timeout:120000,
})
mkdirSync(dest, {recursive:true})
const { default: pkg } = await import('../package.json', { with: { type:'json' } })
const archive = join(dest, pkg.name.replace(/^@/, '').replace('/','-') + '-' + pkg.version + '.tgz')
run(['pack','--silent','--pack-destination',dest],cwd)
assert.ok(existsSync(archive))
copyFileSync(archive,join(dest,'dsh-Uat.tgz'))
copyFileSync(join(cwd,'scripts','install.mjs'),join(dest,'install.mjs'))
copyFileSync(join(cwd,'README.md'),join(dest,'README.md'))
const temp = mkdtempSync(join(tmpdir(),'dsh-uat-clean-'))
try {
  const base = join(temp,'新用户 sandbox')
  mkdirSync(base)
  const env = { ...process.env, npm_config_cache:join(temp,'empty-cache'), npm_config_userconfig:join(temp,'empty.npmrc') }
  run(['install','--prefix',base,'--offline','--ignore-scripts','--no-audit','--no-fund',archive],base,env)
  const dsh = join(base,'custom DSH')
  const profile = join(dsh,'profiles','desktop')
  const file = join(profile,'package.json')
  mkdirSync(profile,{recursive:true})
  const initial = {dependencies:{other:'1.0.0'},dsh:{profile:{bundles:['other']}}}
  writeFileSync(file,JSON.stringify(initial))
  const install = () => execFileSync(process.execPath,[join(dest,'install.mjs')],{
    cwd:base,env:{...env,DSH_HOME:dsh},windowsHide:true,timeout:30000,stdio:'pipe',
  })
  try { install(); install() } catch (error) { console.error(error.stderr?.toString().slice(0,750)); throw error }
  const updated = JSON.parse(readFileSync(file,'utf8'))
  assert.deepEqual(updated.dsh.profile.bundles,['other',pkg.name])
  assert.equal(updated.dependencies.other,'1.0.0')
  assert.ok(existsSync(join(profile,'node_modules',pkg.name,'client.js')))
  writeFileSync(file, JSON.stringify({ ...updated, dependencies:{[pkg.name]:'link:developer'} }))
  assert.throws(install)
  assert.equal(JSON.parse(readFileSync(file,'utf8')).dependencies[pkg.name], 'link:developer')
  const isolated = { USERPROFILE:base, HOME:base, APPDATA:join(base,'roaming'), LOCALAPPDATA:join(base,'local'),
    PATH:join(base,'empty'), SystemRoot:process.env.SystemRoot, TEMP:temp, TMP:temp, DSH_UAT_DISABLE_REGISTRY_PATH:'1' }
  execFileSync(process.execPath, ['--input-type=module','-e',String.raw`
    import assert from 'node:assert/strict'
    import { createRequire } from 'node:module'
    import { join,dirname } from 'node:path'
    import { pathToFileURL } from 'node:url'
    import { homedir } from 'node:os'
    import { existsSync, mkdirSync, copyFileSync } from 'node:fs'
    import { spawnSync } from 'node:child_process'
    import { Readable,PassThrough } from 'node:stream'
    import { EventEmitter } from 'node:events'
    assert.equal(homedir(),process.cwd())
    const req=createRequire(join(process.cwd(),'probe.cjs'))
    const root=dirname(req.resolve('dsh-uat'))
    for(const file of ['client.js','icon.svg','cordis.patch.yml','locale/zh.json'])
      assert.ok(existsSync(join(root,file)),file)
    const {apply}=await import(pathToFileURL(join(root,'index.js')))
    const cleanup=[]
    let route
    apply({effect(fn){cleanup.push(fn())},webServer:{register(r){route=r}},subprocess:{
      async spawnTerminal({argv,cwd,env}) {
        const p=spawnSync(argv[0],argv.slice(1),{cwd,env:{...process.env,...env},windowsHide:true,encoding:'utf8',timeout:6000})
        assert.equal(p.status,0)
        assert.equal(p.stdout.trim(),process.version)
        return {output:new PassThrough(),done:Promise.resolve({exitCode:p.status}),terminate:async()=>{}}
      }
    }})
    async function call(method,args={}) {
      const request=Readable.from([Buffer.from(JSON.stringify({method,args}))])
      return new Promise((resolve,reject)=>route.handler(request,Object.assign(new EventEmitter(),{
        writeHead(){},end(buf){const data=JSON.parse(buf);if(data.ok)resolve(data.result);else reject(Error(data.error))}
      })))
    }
    try {
      const first=await call('agents')
      assert.ok(first.agents.length>=7)
      assert.equal(first.agents.filter(a=>a.available).length,0)
      const apps=join(homedir(),'.local','bin')
      mkdirSync(apps,{recursive:true})
      const path=join(apps,process.platform==='win32'?'opencode.exe':'opencode')
      copyFileSync(process.execPath,path)
      assert.equal((await call('agents')).agents.find(a=>a.id==='opencode').location,path)
      const custom=await call('saveAgent',{command:path,label:'Portable CLI',args:'--version'})
      assert.equal((await call('agents')).agents.find(a=>a.id===custom.id).available,true)
      const {id}=await call('termStart',{agent:custom.id,cwd:homedir(),clientId:'portable'})
      await call('termKill',{id})
      await call('deleteAgent',{id:custom.id})
      assert.equal((await call('agents')).agents.some(a=>a.custom),false)
    } finally {while(cleanup.length)await cleanup.pop()?.()}
  `],{cwd:base,env:isolated,stdio:'inherit',windowsHide:true,timeout:20000})
  if (process.platform === 'win32') {
    execFileSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop'\nCompress-Archive -LiteralPath 'dsh-Uat.tgz','install.mjs','README.md' -DestinationPath 'dsh-Uat-Windows.zip' -Force"],
      {cwd:dest,windowsHide:true,timeout:45000,stdio:'inherit'})
  }
  console.log('Offline installation, fresh profile, discovery and launch passed:',dest)
} finally {
  rmSync(temp,{recursive:true,force:true,maxRetries:3})
}
