<div align="center">
  <img src="icon.svg" alt="dsh-Uat logo" width="96" />

  # dsh-Uat

  **Unified Agent Terminal for DeepSeek Harness**

  把本机 CLI 智能体接入 DSH 会话页，在一个工作区里管理、继续和切换多个智能体会话。

  [npm](https://www.npmjs.com/package/dsh-uat) · [Releases](https://github.com/lllle1yh/dsh-Uat/releases) · [Issues](https://github.com/lllle1yh/dsh-Uat/issues) · [使用指南](docs/DETAIL.md)

  [![npm version](https://img.shields.io/npm/v/dsh-uat.svg)](https://www.npmjs.com/package/dsh-uat)
  [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
  [![Node.js](https://img.shields.io/badge/node-%3E%3D24-339933.svg)](package.json)
  [![CI](https://github.com/lllle1yh/dsh-Uat/actions/workflows/ci.yml/badge.svg)](https://github.com/lllle1yh/dsh-Uat/actions/workflows/ci.yml)
</div>

## 目录

- [简介](#简介)
- [演示视频](#演示视频)
- [功能特性](#功能特性)
- [支持的智能体](#支持的智能体)
- [环境要求](#环境要求)
- [安装](#安装)
- [快速开始](#快速开始)
- [使用指南](#使用指南)
- [数据与隐私](#数据与隐私)
- [更新与卸载](#更新与卸载)
- [常见问题](#常见问题)
- [开发](#开发)
- [贡献](#贡献)
- [License](#license)

## 简介

**dsh-Uat** 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的插件。它把本机已安装的 Claude Code、Codex、OpenCode、Kimi Code、ZCode、Pi、Qwen Code 等 CLI 智能体接入 DSH 会话页：

- 顶部保留 DSH 原生的「对话 / 轨迹 / 智能体」视图标签；
- 在「对话」页内嵌终端，第二栏统一显示 DSH 对话与各智能体会话标签；
- 在「智能体」视图管理、检测、安装 CLI，并浏览本机历史会话；
- 各 CLI 仍然使用自己的登录、模型、工具与权限配置，插件不代理模型请求。

## 演示视频

<div align="center">
  <a href="media/dsh-Uat-Custom.mp4"><img src="media/dsh-Uat-Custom.gif" alt="dsh-Uat 介绍视频" width="100%"></a>
  <p><a href="media/dsh-Uat-Custom.mp4">▶ 下载完整介绍视频（MP4）</a></p>
</div>

> GitHub 会过滤 README 中的 `<video>` 标签，这里使用与视频同步的 GIF 内嵌预览并自动循环播放；点击画面或下方链接可打开完整 MP4。

## 功能特性

### 会话与终端

- **原生融合**：点击左侧项目中的智能体会话，直接在当前会话页打开内嵌终端，无需离开 DSH。
- **多标签管理**：统一标签栏显示 DSH 对话和各个终端会话；支持拖动排序、关闭、重启恢复，后台终端响铃或进程退出时标签高亮提醒。
- **批量广播**：在标签栏点击「广播」，勾选多个运行中的终端并发送同一段文本（可选追加回车）；文本与回车分开写入，兼容 Claude Code、Codex 等不同 TUI。
- **启动预设**：在设置中为每个 CLI 保存多套附加参数和环境变量，支持危险预设标识与 Claude/Codex 模板，启动页可选择当前预设。
- **终端体验**：基于 xterm.js，支持 WebGL 渲染（失败回退 DOM）、跟随 DSH 明暗或自定义 ANSI 配色、字号调整。
- **输入与图片**：`Ctrl+V` 粘贴图片、拖拽图片到终端自动插入路径；聚焦终端时暂停 DSH 原生快捷键。
- **重启恢复**：重启 DSH 后自动续聊上次激活的会话，其余标签显示为「待恢复」，点击后再启动；原项目目录丢失时自动重建。

### 历史会话

- **多 CLI 历史**：读取各 CLI 本机保存的会话记录，在原始项目目录续聊或分叉。
- **会话全文搜索**：支持按标题、项目路径和对话内容搜索；多个关键词用空格分隔，按 AND 匹配，结果附带高亮摘要与命中次数。
- **会话操作**：支持置顶、重命名、标为未读、归档、删除、多选批量操作，以及「导出为 Markdown」。Claude Code 会话还支持迁移到其他项目目录（移动转录与附属子会话并改写 cwd）。
- **回收站**：删除的本机会话移入回收站，可还原到原目录或清空。

### 智能体管理

- **自动检测**：检测本机已安装的 CLI（合并最新 Windows 注册表 `PATH`），显示路径与版本。
- **安装与更新**：支持 npm / WinGet 安装或更新，可设置定时检查与自动更新。
- **自定义智能体**：添加任意本机可执行的 CLI 作为自定义智能体，支持名称、命令/绝对路径、启动参数、含 `{id}` 占位符的续聊参数和官网地址；可在启动页、快捷栏和侧边栏启动与续聊，移除配置不会卸载本机程序。
- **服务商配置**：Claude Code、Codex、OpenCode、Pi、Qwen Code 支持「使用原有登录」或插件本地服务商配置；Claude Code、Codex 自动读取本机 CC Switch（只读），默认「跟随当前配置」随 CC Switch 切换生效。
- **服务商检测与用量**：支持原生登录状态检测、延迟与可用性检测、失败备用推荐、API 余额查询（DeepSeek/Kimi/OpenRouter/SiliconFlow 等）、模型收藏、项目服务商绑定，以及 Claude Code / Codex Token 消耗与费用估算。
- **设置中心**：在「智能体」页右上角打开设置，包含通用、启动配置、服务商、用量、数据、关于；支持简体中文 / English 界面语言切换、配置导入导出（默认不含密钥）、回收站保留天数与后台系统通知。
- **插件更新提示**：启动后每 30 分钟检查 npm 上 `dsh-uat` 新版本；有新版本时在「智能体」「设置」和顶部「智能体」标签显示红点，版本号与更新命令在设置中查看，不会自动替换当前安装。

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
| Amp | 支持 | 旧版本地缓存 `~/.local/share/amp/threads/*.json` | `amp threads continue <id>`，支持分叉 |
| 自定义智能体 | 需本机可执行 | 暂未接入 | 可配置带 `{id}` 的续聊参数模板 |

> 智能体自身负责登录、模型、工具调用与审批。能检测到命令不代表已经登录。OpenCode 在设置 `XDG_DATA_HOME` 时以该变量为准。

## 环境要求

- Windows 10 / 11 x64
- DeepSeek Harness 桌面端（Web profile 同样可用）
- Node.js ≥ 24（含 npm）

## 安装

### 从 npm 安装（推荐）

```powershell
dsh plugin --profile web add dsh-uat
```

### 从 GitHub 安装

```powershell
dsh plugin --profile web add github:lllle1yh/dsh-Uat
```

### 桌面端

DSH 桌面端独占管理 `desktop` profile，请在 DSH 的插件管理界面中添加 `dsh-uat`（或本仓库地址），启用后重启 DSH。

### 离线安装包

每次 [GitHub Release](https://github.com/lllle1yh/dsh-Uat/releases) 会附带 `dsh-Uat-Windows.zip`。解压后运行：

```powershell
node .\install.mjs
```

安装器会安装到当前用户的 `DSH_HOME`（默认 `~/.dsh`），并保留已有插件和配置。本地构建可通过 `npm run verify:package` 生成离线包。

安装完成后重启 DSH，即可在顶部「智能体」标签或「管理智能体」中开始使用。

## 快速开始

1. 打开 DSH，进入顶部「智能体」标签。
2. 选择项目目录，点击智能体卡片启动新会话；也可以展开「最近会话」，点击历史记录在原目录续聊。
3. 启动后自动回到「对话」视图：顶部是 DSH 原生「对话 / 轨迹 / 智能体」标签，下方是统一会话标签栏，终端嵌入对话区。
4. 点击标签栏「+」回到启动页，点击标签上的「×」关闭终端会话。

## 使用指南

### 标签与会话

- 第二栏统一显示「DSH 对话」和各个智能体会话标签。
- 拖动智能体会话标签可调整顺序，顺序会被保存。
- 后台终端响铃或进程结束时标签高亮，点击后清除。
- 重启 DSH 后只自动恢复上次激活的标签，其余标签以待恢复占位显示。

### 会话搜索

在「智能体」管理页搜索框输入关键字：

- 自动筛选标题、项目路径；
- 在「对话内容匹配」中列出命中对话片段；
- 多个关键词用空格分隔，要求全部命中；
- 点击结果直接打开对应会话继续对话。

### 回收站与导出

- 删除本机会话时，文件会移入回收站；在「最近会话」标题旁点击「回收站」可查看、还原到原目录或清空。
- 右键会话选择「导出为 Markdown」，可下载包含标题、元信息和对话内容的 `.md` 文件。
- Claude Code / Codex 的超大会话导出采用流式读取，不受普通打开大小限制。
- SQLite 会话（OpenCode / ZCode）删除前会先备份数据库，但无法从回收站自动还原为会话。

### 智能体管理

| 操作 | 说明 |
| --- | --- |
| 检测本机 CLI | 打开「管理智能体」自动检查，或点击右上角刷新；展开条目查看路径与版本 |
| 安装 / 更新 CLI | 支持 npm / WinGet，可选择安装目录，可设置每 6 小时检查与自动更新 |
| 自定义智能体 | 点击「＋ 自定义」，填写名称、命令或绝对路径、启动参数、续聊参数与官网 |
| 会话管理 | 右键会话置顶、重命名、归档、删除、导出；「最近会话」支持多选批量操作 |

> npm 安装会优先使用你配置的 HTTPS 源，失败时回退官方源或 npmmirror，不修改全局 npm 配置。

### 自定义智能体

在「智能体」页或「管理智能体」弹窗点击「＋ 自定义」，可以把你常用的本机 CLI/脚本接入 dsh-Uat：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| 名称 | 是 | 启动页、快捷栏和标签页显示的名称 |
| 命令或程序路径 | 是 | `PATH` 中的命令名，或可执行文件的绝对路径，例如 `my-agent` / `C:\Tools\agent.exe` |
| 启动参数 | 否 | 启动时追加的参数，按空格拆分，支持单双引号，例如 `--model demo` |
| 续聊参数 | 否 | 续聊时使用的参数模板，`{id}` 会被替换为捕获到的会话 ID，例如 `--resume {id}` |
| 官网 | 否 | 管理列表中展示的官方链接 |

- 保存后可以像内置智能体一样从启动页卡片、侧边栏快捷栏启动，也能使用启动预设、批量广播和重启恢复。
- 自定义智能体的历史会话读取暂未接入，勾选续聊模板并捕获到会话 ID 后可在「上次打开」中重新打开。
- 自定义配置保存在本机 `~/.dsh/dsh-uat/agents-v1.json`；删除条目只删除配置，不会卸载程序。
- **不要把 API Key、令牌写进启动参数**，参数会出现在进程命令行中；需要鉴权请使用环境变量或 CLI 自身的登录配置。

### 批量广播、启动预设与设置

- **批量广播**：点击统一标签栏的「广播」，选择目标终端并输入文本；勾选「发送后按回车」可自动提交。输入框会先发送文本，约 180ms 后再发送回车，避免 Codex 把回车当作粘贴换行。
- **启动预设**：在「设置 → 启动配置」为每个智能体新建预设，填写附加参数和环境变量（每行 `KEY=VALUE`）；会跳过确认或扩大权限的预设可标记为危险。启动页对应智能体卡片下方会出现预设下拉。
- **设置页**：入口在「智能体」页右上角，与「管理智能体」并排。设置中可切换中文/英文、调整字号、开启后台系统通知、关闭终端确认、回收站保留天数，并查看当前版本与检查更新。
- **关于页**：显示当前版本、检查更新、一键复制/查看诊断信息、Star 项目入口，以及「提交问题」「功能建议」快捷入口（预填 GitHub Issue 模板）。
- **红点提示**：发现新版本时，「智能体」标题、「设置」按钮和 DSH 顶部原生「智能体」标签右上角会出现红点。

### 服务商配置

- **CC Switch 用户**：Claude Code / Codex 会自动检测 `~/.cc-switch`，服务商管理顶部显示检测到的配置数量和当前配置；保持「跟随当前配置」即可随 CC Switch 切换，无需在插件里重复添加。
- **没有 CC Switch**：不会报错，可继续使用 CLI 原有登录，或添加插件本地服务商配置；OpenCode、Pi、Qwen Code 使用本地配置。
- 添加本地配置时可选择 Anthropic / OpenAI / DeepSeek / Kimi Code / 智谱 GLM / Qwen Code / 本地网关模板，选择接口协议（OpenAI 兼容 Chat Completions / OpenAI Responses / Anthropic Messages），填写接口地址和 API Key 后点击「获取模型」。HTTP/HTTPS 地址都支持，非本机 HTTP 会提示明文风险；`/anthropic` 结尾的端口会自动回退到服务商根路径获取模型列表。
- 支持获取模型列表并收藏常用模型、测试连接与延迟、查询 API 余额、把项目绑定到指定服务商；当前默认服务商探测失败时会推荐可用的备用配置。
- 「设置 → 用量」可按近 7 / 30 / 90 天统计 Claude Code 与 Codex 的 Token 消耗，并按常见公开模型单价估算费用（仅供参考）。
- 「设置 → 数据」可导出/导入配置：包含界面偏好、启动预设、项目绑定、收藏和服务商元数据，默认不包含 API Key 或令牌；导入后的本地服务商需重新填写密钥。
- 密钥由当前 Windows 用户加密保存，不会返回渲染页面或写入日志；CC Switch 只读，不修改原数据库。
- 修改服务商配置只影响之后新启动的进程。

### 重启与恢复

DSH 退出时终端进程会停止。重启后：

- 插件会用原会话 ID 启动新进程并续聊，状态栏会提示已恢复；
- 其余标签显示「待恢复」，点击时才启动，避免一次性拉起所有进程；
- 原项目目录不存在时会自动重建空目录，以便按原路径恢复。

## 数据与隐私

| 数据 | 位置 |
| --- | --- |
| 插件数据（服务商配置、自定义智能体、回收站、粘贴图片） | `~/.dsh/dsh-uat` |
| 已删除会话 | `~/.dsh/dsh-uat/trash` |
| 粘贴图片 | `~/.dsh/dsh-uat/images` |
| 打开的标签、主题、字号、收藏等界面状态 | 浏览器 localStorage，前缀 `dsh-uat:` |

- 旧版数据目录、安装标记和 localStorage 记录会在首次启动时自动迁移。
- 插件不会修改用户的 CLI 历史、全局配置或 CC Switch 数据库。
- 安全相关的审计与加固不在当前版本范围内，请自行评估本机使用场景。

## 更新与卸载

```powershell
# 更新（npm 安装）
dsh plugin --profile web update dsh-uat

# 卸载
dsh plugin --profile web remove dsh-uat
```

在「智能体」页右上角打开「设置」可查看当前版本和更新命令；发现新版本时设置、智能体标题及顶部「智能体」标签会显示红点。

## 常见问题

<details>
<summary>为什么打开历史会话提示工作目录不存在？</summary>

原项目目录被删除时，插件会自动重建空目录再启动 CLI，以便按原路径恢复会话；如果父目录不可用或磁盘断开则会报错。
</details>

<details>
<summary>为什么重启后终端看起来像被中断了？</summary>

DSH 退出时 PTY 进程会停止，插件会用会话 ID 启动新进程续聊，因此界面会显示已恢复提示，并非异常中断。
</details>

<details>
<summary>终端滚动卡顿怎么办？</summary>

插件默认启用 WebGL 渲染，并在 WebGL 上下文丢失时回退 DOM 渲染；如果仍然卡顿，请反馈显卡或远程桌面环境。
</details>

<details>
<summary>为什么 Amp 没有历史会话？</summary>

Amp 当前以服务端存储为准，本地 `~/.local/share/amp/threads/*.json` 只包含旧版本地缓存；没有缓存时仅支持启动终端。
</details>

<details>
<summary>支持哪些服务商管理？</summary>

目前 Claude Code、Codex、OpenCode、Pi、Qwen Code 支持服务商配置，其余 CLI 使用各自登录与配置。
</details>

<details>
<summary>插件自己如何检查更新？</summary>

插件启动后会请求 npm 上 `dsh-uat` 的 `latest` 版本，并每 30 分钟定时检查一次；发现新版本时在「智能体」「设置」和顶部「智能体」标签显示红点，具体版本号与更新命令在「设置 → 关于」中查看；不会自动下载或替换。
</details>

## 开发

```powershell
git clone https://github.com/lllle1yh/dsh-Uat.git
cd dsh-Uat
npm ci
npm test
npm run build
```

### 常用脚本

| 命令 | 说明 |
| --- | --- |
| `npm test` | 运行全部 Node.js 测试 |
| `npm run build` | 构建 DSH 加载的 `client.js`（已入库，修改前端源码后需重新构建并提交） |
| `npm run verify:package` | 构建客户端、生成离线安装包并在临时 DSH 配置中验证安装、重复注册与命令发现 |
| `node build.mjs --preview` + `node tests/preview.mjs --isolated` | 隔离预览界面，不覆盖正在加载的客户端 |

### 项目结构

| 路径 | 说明 |
| --- | --- |
| `index.js` | 宿主入口：HTTP/WS API、PTY、会话读取/搜索/删除/回收站、插件更新检查 |
| `src/client.src.js` | 客户端入口：原生视图融合、标签栏、终端面板 |
| `src/workspace.js` | 客户端状态管理、标签与视图切换、搜索/导出/回收站调用 |
| `src/launcher.jsx` | 「智能体」管理页与启动页 |
| `src/app-center.jsx` | 「管理智能体」弹窗与插件更新提示 |
| `src/terminal.js` | xterm 终端封装、主题与图片粘贴 |
| `src/providers.js` | 服务商配置、模型列表与延迟检测 |
| `src/agents.js` | 各 CLI 智能体定义与发现 |
| `src/trash-dialog.jsx` | 回收站弹窗 |
| `src/settings-dialog.jsx` | 设置中心（通用 / 启动配置 / 服务商 / 用量 / 数据 / 关于） |
| `src/usage-stats.js` | Claude Code / Codex Token 用量与费用估算 |
| `src/plugin-update.js` | npm 版本检查 |
| `tests/` | 单元测试、CLI fixture 回归、隔离安装与冒烟测试 |

说明：

- 包名 `dsh-uat`，DSH 插件 ID `dsh-uat`，API/WS 路径 `/dsh-uat/*`。
- `client.js` 需要与前端源码保持同步，CI 会检查构建差异。
- 部分测试与预览依赖 `node-pty`，如本机缺少可执行：
  `npm install --no-save --package-lock=false node-pty@1.2.0-beta.15`

更多实现细节见 [使用指南](docs/DETAIL.md) 与 [会话菜单说明](docs/session-menu.md)。

## 贡献

欢迎提交 Issue 和 Pull Request：

1. Fork 本仓库并创建分支；
2. 保持改动聚焦，补充对应测试；
3. 提交前运行 `npm test` 和 `npm run build`；
4. 提交 PR 时说明变更内容、验证方式和未覆盖范围。

请勿在 Issue、日志或测试数据中提交 API Key、令牌、真实会话内容或个人目录。

## License

本项目基于 [MIT License](LICENSE) 开源。
