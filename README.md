<div align="center">
  <img src="icon.svg" alt="dsh-Uat" width="84">
  <p><b>一个项目，多个智能体，一处继续工作。</b></p>
  <p>Unified Agent Terminal for DeepSeek Harness</p>
  <a href="./cordis.patch.yml"><img src="https://img.shields.io/badge/DSH-Plugin-111827?style=flat-square" alt="DSH Plugin"></a>
  <a href="./docs/DETAIL.md"><img src="https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square" alt="Windows x64"></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/Node.js-24-397546?style=flat-square" alt="Node.js 24"></a>
  <a href="./src/client.src.js"><img src="https://img.shields.io/badge/React-19-20232a?style=flat-square" alt="React 19"></a>
</div>

```text
██████╗ ███████╗██╗  ██╗      ██╗   ██╗ █████╗ ████████╗
██╔══██╗██╔════╝██║  ██║      ██║   ██║██╔══██╗╚══██╔══╝
██║  ██║███████╗███████║█████╗██║   ██║███████║   ██║
██║  ██║╚════██║██╔══██║╚════╝██║   ██║██╔══██║   ██║
██████╔╝███████╗██║  ██║      ╚██████╔╝██║  ██║   ██║
╚═════╝ ╚══════╝╚═╝  ╚═╝       ╚═════╝ ╚═╝  ╚═╝   ╚═╝
[+] Unified Agent Terminal
```

dsh-Uat 是 DeepSeek Harness（DSH）的插件，把本机 CLI 智能体接入 DSH 会话页：顶部保留 DSH 原生的「对话 / 轨迹 / 智能体」视图标签，下方一栏统一管理 DSH 会话与各智能体会话标签，终端直接嵌入对话页；「智能体」视图则是管理、检测与安装 CLI 的页面。

## 功能

- 在一个 DSH 窗口内切换 Claude Code、Codex、OpenCode、Kimi Code、ZCode、Pi、Qwen Code 等本地 CLI 终端。
- 支持读取本机历史会话，并在原始项目目录续聊或分叉；支持置顶、重命名、归档、删除（移到 `~/.dsh/agent-hangar/trash`）以及多选批量操作。
- 重启 DSH 后自动恢复上次打开的终端标签，并用会话 ID 继续原对话；新启动会话也会自动记录会话 ID。
- 终端支持主题跟随 DSH 明暗或自定义 ANSI 配色、字号调整、`Ctrl+V` 粘贴图片并插入路径。
- 「智能体」管理页自动检测本机已安装的 CLI（扫描 `PATH` 与插件托管目录），支持 npm / WinGet 安装更新、自定义命令以及按智能体筛选历史会话。
- Claude Code、Codex 可在启动时选择「使用原有登录」或插件管理/CC Switch 服务商配置；其他 CLI 使用各自的登录与配置。

## 安装

**环境要求**：Windows 10/11 x64、DeepSeek Harness 桌面端（Web profile 也可）、带 npm 的 Node.js 24（仅在重新构建时需要）。

### 在 DSH 中安装

打开 DSH 的插件管理页面，选择添加插件，填入本仓库地址 `https://github.com/lllle1yh/dsh-Uat`（或本地仓库路径），启用 **dsh-Uat** 后重启 DSH。桌面端使用的 `desktop` profile 由 DSH 桌面应用独占管理，请通过应用内的插件入口操作。

### 命令行安装

```powershell
# 从 GitHub 安装（这里以 web profile 为例，换成你的 profile 名）
dsh plugin --profile web add github:lllle1yh/dsh-Uat
```

安装完成后重启 DSH。之后可在顶部「智能体」标签页或右下角「管理智能体」检测、安装并启动 CLI。

常用维护命令：

```powershell
# 更新插件
dsh plugin --profile web update github:lllle1yh/dsh-Uat

# 卸载插件
dsh plugin --profile web remove @local/dsh-agent-hangar
```

### 离线安装包

`npm run verify:package` 会在 `output/packages/` 生成 `dsh-Uat-Windows.zip`。解压后在目录内运行 `node .\install.mjs` 可离线安装到当前用户的 `DSH_HOME`（默认 `~/.dsh`）；安装器会备份原配置并保留已有插件。

## 管理智能体

| 操作 | 说明 |
| --- | --- |
| 检测本机 CLI | 打开「管理智能体」后自动检查，或点右上角刷新；展开条目可查看路径与版本 |
| 安装 / 更新 CLI | 在列表中点击安装或更新；支持 npm 时可选择安装目录，可设置每 6 小时检查与自动更新 |
| 自定义工具 | 点「＋ 自定义」，填写名称、命令或绝对路径、可选参数；配置保存在本机，移除条目不会卸载程序 |
| 切换服务商 | Claude Code、Codex 可选择「使用原有登录」、本地配置或 CC Switch；编辑时可获取模型列表，列表行可测试连接/获取模型；修改只影响之后新启动的进程 |
| 会话管理 | 右键会话可置顶、重命名、归档、删除（支持全部已接入历史的智能体）；启动页「最近会话」支持多选批量归档 / 置顶 / 删除 |

热门智能体目录随版本内置；自定义命令示例：名称 `My Agent`，命令 `my-agent` 或完整路径，参数 `--model demo`。不要把密钥写在参数里。npm 安装会优先使用你配置的 HTTPS 源，失败时自动回退官方源或 npmmirror，不修改全局 npm 配置。

## 支持的智能体

| 智能体 | 终端 | 历史会话 | 续聊 / 分叉 |
| --- | --- | --- | --- |
| Claude Code | 支持 | 本机 JSONL（`~/.claude/projects`） | 原生会话 ID，支持分叉 |
| Codex CLI | 支持 | 本机 JSONL（`~/.codex/sessions`） | 原生会话 ID，支持分叉 |
| OpenCode | 支持 | SQLite（`~/.local/share/opencode/opencode.db`） | `--session` / `--fork` |
| Kimi Code | 支持 | `~/.kimi-code`（`session_index.jsonl`、`wire.jsonl`） | `--resume` |
| ZCode | 支持 | SQLite（`~/.zcode/cli/db/db.sqlite`） | `--resume` |
| Pi | 支持 | `~/.pi/agent/sessions` | `--session` / `--fork` |
| Qwen Code | 支持 | `~/.qwen/projects/*/chats/*.jsonl` | `--resume` |
| GitHub Copilot CLI | 支持 | `~/.copilot/session-state/*/events.jsonl` | `--resume=<id>` |
| Amp | 支持 | 旧版本地缓存 `~/.local/share/amp/threads/*.json`（当前云端同步版本可能无本地文件） | `amp threads continue <id>`，支持分叉 |
| 自定义命令 | 需本机可执行 | 暂未接入 | 可配置带 `{id}` 的续聊参数模板 |

智能体自身负责登录、模型、工具调用与审批；插件不代理模型请求。能检测到命令不代表已经登录。OpenCode 在设置了 `XDG_DATA_HOME` 时以该变量为准。

## 开发

```powershell
git clone https://github.com/lllle1yh/dsh-Uat.git
cd dsh-Uat
npm ci
npm test
npm run build
```

- `npm run verify:package`：构建客户端、生成离线包（`output/packages/dsh-Uat-Windows.zip`）并在临时 DSH 配置中验证安装、重复注册和命令发现。
- `npm run build`：生成 DSH 加载的 `client.js`（该文件不入库）。
- `node build.mjs --preview` 后运行 `node tests/preview.mjs --isolated`：隔离预览，不覆盖正在加载的客户端。
- 内部包名保持 `@local/dsh-agent-hangar`，以兼容已有配置。

部分测试与预览依赖 `node-pty`；若本机没有可从 DSH 获取的该模块，可在开发目录执行 `npm install --no-save --package-lock=false node-pty@1.2.0-beta.15`。源码 ZIP 不含 `client.js`，直接安装请使用上方脚本或离线包。

更多说明见 [使用指南](docs/DETAIL.md)、[会话菜单](docs/session-menu.md)。
