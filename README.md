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

**dsh-Uat** 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的插件，把本机 Claude Code、Codex、OpenCode、Kimi Code、ZCode、Pi、Qwen Code 等 CLI 智能体接入 DSH 会话页。顶部保留 DSH 原生的「对话 / 轨迹 / 智能体」视图标签，下方统一管理会话标签和内嵌终端；「智能体」视图用来管理、检测与安装 CLI。

## 功能

- **原生融合**：顶部保留 DSH 的「对话 / 轨迹 / 智能体」标签；点击左侧项目里的智能体会话，会在「对话」页内直接打开终端，第二栏统一显示 DSH 对话与各智能体会话标签。
- **多智能体终端**：支持 Claude Code、Codex、OpenCode、Kimi Code、ZCode、Pi、Qwen Code、GitHub Copilot CLI、Amp 以及自定义命令。
- **历史会话**：读取各 CLI 的本机会话记录，在原始项目目录续聊或分叉；支持置顶、重命名、标为未读、归档、删除和多选批量操作。
- **会话全文搜索**：管理页搜索框支持按标题、项目路径和对话内容搜索，空格分隔多个关键词按 AND 匹配，结果带高亮摘要与命中次数，点击直接打开续聊。
- **回收站与导出**：删除的本机会话移入回收站，可还原到原目录或清空；右键会话可「导出为 Markdown」保存完整对话（大会话流式读取）。
- **标签管理**：会话标签支持拖动调整顺序并持久化；后台终端响铃或进程退出时标签高亮提醒，点开自动清除。
- **重启恢复**：重启 DSH 后恢复上次的标签；自动续聊上次激活的会话，其余标签显示为「待恢复」，点击后再启动。原项目目录不存在时会自动重建；空白新会话页点击智能体会话也会进入完整会话界面。
- **终端体验**：WebGL 渲染（失败回退 DOM）、跟随 DSH 明暗或自定义 ANSI 配色、字号调整、`Ctrl+V` 粘贴图片/拖图插入路径、OSC 颜色查询、聚焦终端时暂停 DSH 原生快捷键。
- **智能体管理**：自动检测本机已安装 CLI（合并最新 Windows 注册表 `PATH`），支持 npm / WinGet 安装更新、自定义命令和按智能体筛选历史会话。
- **服务商配置**：Claude Code、Codex、OpenCode、Pi、Qwen Code 支持「使用原有登录」或本地服务商配置；Claude Code、Codex 还支持读取本机 CC Switch。支持获取模型列表、连接测试与常用服务商模板。
- **插件更新提示**：在「智能体」管理页和「管理智能体」弹窗显示当前版本；发现 npm 上 `dsh-uat` 新版本时提示版本号和更新命令（不会自动替换）。

## 安装

**环境要求**：Windows 10/11 x64、DeepSeek Harness 桌面端（Web profile 也可）、带 npm 的 Node.js 24。

### 从 npm 安装（推荐）

```powershell
dsh plugin --profile web add dsh-uat
```

### 从 GitHub 安装

```powershell
dsh plugin --profile web add github:lllle1yh/dsh-Uat
```

> 桌面端使用的 `desktop` profile 由 DSH 桌面应用独占管理，请在 DSH 的插件管理界面中添加 `dsh-uat`（或本仓库地址），启用后重启 DSH。

安装完成后重启 DSH。之后可以在顶部「智能体」标签页，或右下角「管理智能体」中检测、安装并启动 CLI。

常用维护命令：

```powershell
# 更新（npm 安装）
dsh plugin --profile web update dsh-uat

# 卸载
dsh plugin --profile web remove dsh-uat
```

### 离线安装包

`npm run verify:package` 会生成 `output/packages/dsh-Uat-Windows.zip`（GitHub Release 也会提供）。解压后运行 `node .\install.mjs` 即可离线安装到当前用户的 `DSH_HOME`（默认 `~/.dsh`）；安装器会备份原配置并保留已有插件。

## 使用指南

### 1. 启动或继续会话

1. 打开 DSH 会话页，顶部切到「智能体」标签。
2. 选择项目目录，点击智能体卡片即可在项目目录启动新会话；也可以展开「最近会话」，点击历史记录在原目录续聊。
3. 启动后自动回到「对话」视图：顶部是 DSH 原生「对话 / 轨迹 / 智能体」标签，下方一栏是 DSH 对话与终端会话标签，终端嵌在对话区。
4. 点击「+」回到智能体管理/启动页；点击标签上的「×」关闭终端。

### 2. 管理智能体

| 操作 | 说明 |
| --- | --- |
| 检测本机 CLI | 打开「管理智能体」后自动检查，或点右上角刷新；展开条目可查看路径与版本 |
| 安装 / 更新 CLI | 点击安装或更新；支持 npm 时可选择安装目录，可设置每 6 小时检查与自动更新 |
| 自定义工具 | 点「＋ 自定义」，填写名称、命令或绝对路径、可选参数；配置保存在本机，移除条目不会卸载程序 |
| 切换服务商 | Claude Code、Codex、OpenCode、Pi、Qwen Code 可选择「使用原有登录」或本地配置（Claude Code、Codex 另支持 CC Switch）；修改只影响之后新启动的进程 |
| 会话管理 | 右键会话可置顶、重命名、归档、删除；启动页「最近会话」支持多选批量归档 / 置顶 / 删除 |

自定义命令示例：名称 `My Agent`，命令 `my-agent` 或完整路径，参数 `--model demo`。不要把密钥写在参数里。npm 安装会优先使用你配置的 HTTPS 源，失败时自动回退官方源或 npmmirror，不修改全局 npm 配置。热门智能体目录随版本内置，不依赖在线排行榜。

### 3. 搜索、回收站、导出与标签

- **搜索会话**：在「智能体」管理页搜索框输入关键字，除了筛选标题/项目，还会在「对话内容匹配」中返回匹配的对话片段；多个词用空格分隔，点击结果打开续聊。
- **回收站**：在「最近会话」标题旁点「回收站」，可把删除的会话还原回原目录，或清空回收站；旧版本没有原始路径记录的条目无法自动还原。
- **导出会话**：右键会话行 →「导出为 Markdown」，会下载包含标题、元信息和对话内容的 `.md` 文件（大会话采用流式读取，不受普通打开大小限制）。
- **标签操作**：拖动第二栏的智能体会话标签可调整顺序；后台终端的进程结束或响铃时标签会高亮，点击后清除。
- **重启后的待恢复标签**：重启 DSH 后上次激活会话自动续聊，其余标签显示「待恢复」，点开再启动。

### 4. 服务商配置

- 选择「使用原有登录」沿用 CLI 自身配置；也可以添加、编辑、删除本插件的本地服务商配置。
- 添加时可选择 Anthropic / OpenAI / DeepSeek / Kimi Code / 智谱 GLM / Qwen Code / 本地网关模板，填写接口地址和 API Key 后点击「获取模型」。
- 配置列表行可测试连接并获取模型（显示延迟与数量，5 分钟内缓存）；编辑已有配置时留空 API Key 可复用已保存的密钥。
- 密钥由当前 Windows 用户加密保存，不会返回渲染页面或写入日志。CC Switch 配置只读，不会修改原数据库。

### 5. 重启恢复

- 重启 DSH 后只自动启动上次激活的标签，恢复时状态栏会提示「已恢复上次会话（DSH 重启前的进程已停止）」。
- 其余标签以待恢复占位显示，点击标签时再启动并续聊，避免一次性拉起所有进程。
- 运行中的进程本身会随 DSH 退出停止，恢复的是标签和 CLI 会话上下文。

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
- 旧版数据目录、安装标记和 localStorage 记录会在首次启动时自动迁移；旧包注册会由安装器清理。
- 会话删除会把文件移到 `~/.dsh/dsh-uat/trash`（SQLite 会话删除前先备份数据库）；粘贴图片保存到 `~/.dsh/dsh-uat/images`。

## 常见问题

**为什么打开历史会话提示工作目录不存在？**  
原项目目录被删除时，插件会自动重建空目录再启动 CLI，以便按原路径恢复会话；如果父目录不可用或磁盘断开则会报错。

**为什么重启后终端看起来像被中断了？**  
DSH 退出时 PTY 进程会停止，插件会用会话 ID 启动新进程续聊，因此界面会显示已恢复提示；这不是异常中断。

**终端滚动卡顿？**  
插件默认启用 WebGL 渲染，并在 WebGL 上下文丢失时回退 DOM 渲染；如仍卡顿可反馈显卡/远程桌面环境。

**Amp 为什么没有历史？**  
Amp 当前以服务端存储为准，本地 `~/.local/share/amp/threads/*.json` 只有旧版本地缓存；没有缓存时只支持启动终端。

**支持哪些服务商管理？**  
目前 Claude Code、Codex、OpenCode、Pi、Qwen Code 支持服务商配置；其余 CLI 使用各自的登录与配置。

**插件自己的更新怎么检查？**  
打开「智能体」管理页或「管理智能体」弹窗会自动请求 npm 上 `dsh-uat` 的 `latest` 版本（约 6 小时缓存），当前版本低于最新版时显示提示和 `dsh plugin --profile web update dsh-uat` 命令；不会自动下载替换。

## 开发

```powershell
git clone https://github.com/lllle1yh/dsh-Uat.git
cd dsh-Uat
npm ci
npm test
npm run build
```

- `npm run verify:package`：构建客户端、生成离线包并在临时 DSH 配置中验证离线安装、重复注册和命令发现。
- `npm run build`：生成 DSH 加载的 `client.js`（已入库，修改前端源码后需重新构建并提交）。
- `node build.mjs --preview` 后运行 `node tests/preview.mjs --isolated`：隔离预览，不覆盖正在加载的客户端。
- 包名 `dsh-uat`，DSH 插件 ID `dsh-uat`，API/WS 路径 `/dsh-uat/*`；`client.js` 需与源码保持同步（CI 会检查）。
- 部分测试与预览依赖 `node-pty`；若本机没有可从 DSH 获取的该模块，可执行 `npm install --no-save --package-lock=false node-pty@1.2.0-beta.15`。

更多说明见 [使用指南](docs/DETAIL.md)、[会话菜单](docs/session-menu.md)。问题反馈请到 [GitHub Issues](https://github.com/lllle1yh/dsh-Uat/issues)。

## License

[MIT](LICENSE)
