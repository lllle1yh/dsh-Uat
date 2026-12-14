<div align="center">
  <img src="icon.svg" alt="A2Hub" width="84">
  <h1>A2Hub</h1>
  <p><b>一个项目，多个智能体，一处继续工作。</b></p>
  <p>App &amp; Agent Hub for DeepSeek Harness</p>
  <a href="./cordis.patch.yml"><img src="https://img.shields.io/badge/DSH-Plugin-111827?style=flat-square" alt="DSH Plugin"></a>
  <a href="./docs/desktop-embedding.md"><img src="https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square" alt="Windows x64"></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/Node.js-24-397546?style=flat-square&amp;logo=nodedotjs&amp;logoColor=white" alt="Node.js 24"></a>
  <a href="./src/client.src.js"><img src="https://img.shields.io/badge/React-19-20232a?style=flat-square&amp;logo=react" alt="React 19"></a>
  <a href="https://github.com/lllle1yh/dsh-A2Hub/issues"><img src="https://img.shields.io/badge/GitHub-Issues-24292f?style=flat-square&amp;logo=github" alt="GitHub Issues"></a>
</div>

打开 DSH 的工作区，选一个项目，Claude Code、Codex 和 OpenCode 的历史会话就排在一起。点一条继续聊，或右键分叉试另一种解法。切到其他终端或常用应用时，原来的标签还在。

[安装插件](#安装插件) · [管理智能体](#管理智能体) · [能力对照](#能力对照) · [开发与打包](#开发与打包)

![项目首页：从同一工作区打开三种智能体会话](docs/workspace.png)

## 安装插件

适用于 **Windows 10/11 x64**。需要 DSH 桌面端和自带 npm 的 Node.js 24。插件安装包已包含客户端和运行依赖，安装插件本身可以离线完成。下载新智能体或使用在线模型仍需网络。

1. 启动一次 DSH 桌面端，让它创建 `desktop` 配置，然后完全退出 DSH。
2. 解压维护者提供的 `A2Hub-Windows.zip`。在解压目录打开 PowerShell，运行：
   ```powershell
   node .\install.mjs
   ```
3. 重新打开 DSH，进入 **智能体 → 管理智能体**。已安装的命令出现在首页。第一次使用时，先选项目目录，再点要用的智能体。

安装器读取当前用户的 `DSH_HOME`，未设置时使用 `~/.dsh`。它会在 `profiles/desktop` 中备份配置、保留原有插件，并注册 A2Hub。用新包重复运行即可升级。若发现同名开发链接，安装器会停止，避免覆盖源码。

只有源码？按下方[开发与打包](#开发与打包)生成安装包。GitHub 的源码 ZIP 不含构建产物。

## 管理智能体

| 想做什么 | 在哪里操作 |
| --- | --- |
| 检测已有命令 | 打开「管理智能体」，点右上角刷新。搜索名称或命令，展开条目查看路径 |
| 安装新 CLI | 在「可安装」里点「安装」。支持 npm 时，展开箭头可先选择安装目录 |
| 加入自己的工具 | 点「＋ 自定义」，分别填名称、命令或绝对路径，以及可选的启动参数。保存后可编辑、移除 |
| 切换模型服务 | Claude Code、Codex 的「管理服务商」支持沿用原登录、独立配置或读取 CC Switch。修改只影响新进程 |
| 检查更新 | 点「检查更新」，或保留默认的每 6 小时检查。勾选「自动更新 CLI」后才会自动升级 |
| 加入桌面应用 | 「应用中心 → 本机应用」搜索或手动导入。固定到画布后，可从侧栏、首页和右栏打开 |

![智能体管理窗口：查看本机版本、安装热门 CLI、管理更新](docs/agents.png)

两张截图均来自示例环境。热门列表是随版本维护的内置目录，不依赖在线排行榜。

**命令示例**：名称填 `My Agent`，命令填 `my-agent` 或本机程序的完整路径，参数填 `--model demo`。命令路径可以包含空格，参数按空格分隔。不要把密钥写在参数里。自定义配置保存在当前用户目录；移除条目不会卸载程序。

**网络和升级**：npm 优先尝试环境变量指定的 HTTPS 源，再尝试官方源和 npmmirror。查询或下载失败时切换可用源，不改全局配置。缺少安装工具时会显示原因和可用的官网入口。已安装、有明确新版本且支持更新的 CLI 才会进入自动队列；取消或失败会停止该轮更新。桌面应用和自定义命令不自动升级。

## 能力对照

| 智能体 | 项目终端 | 历史会话 | 续聊 / 分叉 |
| --- | --- | --- | --- |
| Claude Code、Codex CLI | 支持 | 本机 JSONL | 原生会话 ID |
| OpenCode | 支持 | 只读 SQLite | `--session` / `--fork` |
| Gemini CLI、Qwen Code、GitHub Copilot CLI、Amp | 支持启动 | 未接入 | 使用各自的 CLI |
| 自定义命令 | 需本机可执行 | 未接入 | 可配置带 `{id}` 的续聊参数模板，无自动历史和分叉 |

智能体自己管理登录、模型、工具和审批。能发现命令不代表已登录。OpenCode 默认读取 `~/.local/share/opencode/opencode.db`，设置了 `XDG_DATA_HOME` 时以它为准。点击会话不会改变上方的智能体筛选。

**桌面应用**：Codex 桌面端与 Codex CLI 是不同安装项。已运行的窗口需选择「移入 DSH」；有多个候选时按标题和尺寸选择。标签 × 请求正常关闭，应用可以自行收进托盘；「独立使用」才移回桌面。停靠需要 Windows .NET Framework 4.x 的 x64 C# 编译器，兼容性取决于目标应用、权限和 DPI。

## 开发与打包

```powershell
git clone https://github.com/lllle1yh/dsh-A2Hub.git
cd dsh-A2Hub
npm ci
npm run verify:package
```

最后一条命令构建客户端，离线安装打包结果，在临时配置里检查重复注册、命令发现和启动。成功后可分发 `output/packages/A2Hub-Windows.zip`。内部包名仍为 `@local/dsh-agent-hangar`，以兼容原配置。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行完整回归，包括 PTY、服务商和 Windows 原生窗口 |
| `npm run build` | 生成 DSH 加载的 `client.js` |
| `node build.mjs --preview` 然后 `node tests/preview.mjs --isolated` | 不覆盖正在加载的客户端。访问输出地址并追加 `/?sidebar&right` |
| `npm run preview` | 预览最近一次正式构建。安装操作为模拟，终端只回显输入 |

完整测试和预览还需要 `node-pty`。若没有全局 DSH CLI 提供该模块，可在开发目录运行 `npm install --no-save --package-lock=false node-pty@1.2.0-beta.15`。终端预览不能代替真实模型、输入法或原生窗口验收。

[使用指南](docs/DETAIL.md) · [会话菜单](docs/session-menu.md) · [桌面停靠](docs/desktop-embedding.md) · [开发约定](AGENTS.md) · [Claude Code 指南](CLAUDE.md)
