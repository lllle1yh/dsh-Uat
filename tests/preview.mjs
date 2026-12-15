import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { startPtyHost } from './pty-host.mjs'

const shell = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ['preview.jsx'], bundle: true, write: false, platform: 'browser',
  define: { 'process.env.NODE_ENV': '"development"' },
})
const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>dsh-Uat · 本地回显预览</title><style>body{margin:0}#app{display:flex;flex-direction:column;height:100dvh}html.dark{--dsw-alias-bg-base:#1e2024;--dsw-alias-label-primary:#e4e6eb;--dsw-alias-label-secondary:#acb2bf;--dsw-alias-border-l1:#383b43;--dsw-alias-brand-primary:#91b3ff}</style><div id="app"></div><script src="/preview.js"></script><script src="/client.js"></script></html>'
const demoStyle = `<style>
.demo-workspace { margin:20px 8px; font:13px/1.6 "Microsoft YaHei UI",sans-serif }
.demo-workspace [role=treeitem],.demo-session { display:flex; align-items:center; justify-content:space-between; padding:4px 0 4px 8px; cursor:pointer }
.demo-workspace [role=treeitem]:hover { background:#80808012; border-radius:6px }
.demo-session { padding-left:29px }
.demo-workspace button,.demo-workspace summary { color:inherit; background:none; font:inherit; padding:4px 7px; border:0; cursor:pointer; text-align:left; border-radius:4px }
.demo-workspace button:hover,.demo-workspace summary:hover { background:#80808020 }
.demo-menu { margin:4px 0; padding:4px; border:1px solid #80808035; border-radius:6px }
.demo-menu details>*:not(summary) { display:block; margin-left:10px }
.demo-menu button:disabled { opacity:.55 }
</style>`
const previewClient = process.argv.includes('--isolated') ? '../output/playwright/preview-client.js' : '../client.js'
const host = await startPtyHost({
  fixtures: process.argv.includes('--local-icons') ? {
    icons: Object.fromEntries(Object.entries(await (await import('../src/software-windows.js')).desktopInventory())
      .filter(([, app]) => app.icon).map(([id, app]) => [id, app.icon])),
  } : {},
  onRequest: async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/client.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(await readFile(new URL(previewClient, import.meta.url)))
    if (req.url === '/preview.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(shell.outputFiles[0].contents)
    if (req.url === '/favicon.ico') return res.writeHead(204).end()
    if (req.url.split('?')[0] !== '/') return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html.replace('</style>', '</style>' + demoStyle))
  },
})
console.log(host.url)
process.once('SIGINT', host.close)
process.once('SIGTERM', host.close)
