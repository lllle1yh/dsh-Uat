<div align="center">
  <img src="icon.svg" alt="dsh-Uat" width="84">
  <p><b>一个项目，多个智能体，一处继续工作。</b></p>
  <p>Unified Agent Terminal for DeepSeek Harness</p>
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

dsh-Uat 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的插件，把本机 CLI 智能体接入 DSH 会话页：顶部保留 DSH 原生的「对话 / 轨迹 / 智能体」视图标签，下方一栏统一管理 DSH 会话与各智能体会话标签，终端直接嵌入对话页；「智能体」视图则是管理、检测与安装 CLI 的页面。

## 特性

- **原生融合**：顶部保留 DSH 的「对话 / 轨迹 / 智能体」标签；会话标签栏位于对话页内，点击左侧项目里的智能体会话即可打开内嵌终端。
- **多智能体终端**：支持 Claude Code、Codex、OpenCode、Kimi Code、ZCode、Pi、Qwen Code、GitHub Copilot CLI、Amp（以及自定义命令），在同一个 DSH 窗口内切换。
- **历史与续聊**：读取各 CLI 的本机会话历史，在原始项目目录续聊或分叉；支持置顶、重命名、归档、删除和多选批量操作。
- **重启恢复**：重启 DSH 后恢复上次标签，自动续聊上次激活的会话，其余标签按需点击恢复；原项目目录被删除时会自动重建。
- **终端体验**：WebGL 渲染、跟随 DSH 明暗或自定义 ANSI 主题、字号调整、`Ctrl+V` 粘贴图片/拖图插入路径、聚焦终端时暂停 DSH 快捷键。
- **智能体管理**：自动检测本机 CLI（含最新 Windows 注册表 `PATH`），支持 npm / WinGet 安装更新、自定义命令、按智能体筛选会话。
- **服务商配置**：Claude Code、Codex、OpenCode、Pi、Qwen Code 支持「使用原有登录」或本地服务商配置；Claude Code、Codex 还支持读取 CC Switch。支持获取模型列表与连接测试。

## 安装

**环境要求**：Windows 10/11 x64、DeepSeek Harness 桌面端（Web profile 也可）、带 npm 的 Node.js 24（仅在重新构建时需要）。

### 从 npm 安装（推荐）

```powershell
dsh plugin --profile web add dsh-uat
```

### 从 GitHub 安装

```powershell
dsh plugin --profile web add github:lllle1yh/dsh-Uat
```

安装后重启 DSH。之后可在顶部「智能体」标签页或右下角「管理智能体」检测、安装并启动 CLI。

常用维护命令：

```powershell
# 更新插件
dsh plugin --profile web update dsh-uat

# 卸载插件
dsh plugin --profile web remove dsh-uat
```

> 桌面端使用的 `desktop` profile 由 DSH 桌面应用独占管理，请通过应用内的插件入口添加本仓库或 npm 包后重启。

### 离线安装包

`npm run verify:package` 会在 `output/packages/` 生成 `dsh-Uat-Windows.zip`。解压后在目录内运行 `node .\install.mjs` 可离线安装到当前用户的 `DSH_HOME`（默认 `~/.dsh`）；安装器会备份原配置并保留已有插件。

## 使用

1. 打开 DSH 会话页，顶部选择「智能体」进入管理/启动页。
2. 选择项目目录并点击智能体卡片启动新会话；也可以展开「最近会话」，在原始项目目录续聊历史会话。
3. 启动后自动回到「对话」视图，下方标签栏显示所有 DSH/智能体会话，终端直接嵌入对话区。
4. 在左侧会话行、最近会话或终端标签上右键，可置顶、重命名、标为未读、分叉、归档或删除。

### 管理智能体

| 操作 | 说明 |
| --- | --- |
| 检测本机 CLI | 打开「管理智能体」后自动检查，或点右上角刷新；展开条目可查看路径与版本 |
| 安装 / 更新 CLI | 在列表中点击安装或更新；支持 npm 时可选择安装目录，可设置每 6 小时检查与自动更新 |
| 自定义工具 | 点「＋ 自定义」，填写名称、命令或绝对路径、可选参数；配置保存在本机，移除条目不会卸载程序 |
| 切换服务商 | Claude Code、Codex、OpenCode、Pi、Qwen Code 可选择「使用原有登录」、本地配置（Claude Code、Codex 另支持 CC Switch）；编辑时可获取模型列表，列表行可测试连接/获取模型；修改只影响之后新启动的进程 |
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

## 数据

- 本机插件数据位于 `~/.dsh/dsh-uat`（服务商配置、自定义智能体、回收站、粘贴图片）。
- 浏览器 localStorage 前缀 `dsh-uat:` 保存打开的标签、字体、终端主题、快捷智能体、收藏等。
- 旧版 `@local/dsh-agent-hangar` 的数据目录、安装标记和 localStorage 记录会在首次启动时自动迁移。
- 密钥由当前 Windows 用户加密保存；不会发送到渲染页面或写入日志。

## 开发

```powershell
git clone https://github.com/lllle1yh/dsh-Uat.git
cd dsh-Uat
npm ci
npm test
npm run build
```

- `npm run verify:package`：构建客户端、生成离线包（`output/packages/dsh-Uat-Windows.zip`）并在临时 DSH 配置中验证安装、重复注册和命令发现。
- `npm run build`：生成 DSH 加载的 `client.js`（已入库，修改前端源码后需要重新构建并提交）。
- `node build.mjs --preview` 后运行 `node tests/preview.mjs --isolated`：隔离预览，不覆盖正在加载的客户端。
- 包名 `dsh-uat`，DSH 插件 ID `dsh-uat`，API/WS 路径 `/dsh-uat/*`。

部分测试与预览依赖 `node-pty`；若本机没有可从 DSH 获取的该模块，可在开发目录执行 `npm install --no-save --package-lock=false node-pty@1.2.0-beta.15`。

更多说明见 [使用指南](docs/DETAIL.md)、[会话菜单](docs/session-menu.md)。
