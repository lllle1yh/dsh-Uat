# dsh-Uat 使用指南

dsh-Uat 是 DeepSeek Harness（DSH）的插件，把本机 CLI 智能体接入会话页。DSH 原生视图标签保留为「对话 / 轨迹 / 智能体」：

- 顶部「对话」视图是会话主界面：下方标签栏包含 DSH 对话和各个智能体会话标签，点击智能体会话会在对话区显示对应的嵌入终端。
- 顶部「智能体」视图是管理/启动页：选择项目、启动或继续智能体会话、查看最近会话和筛选。
- 终端停在「对话」视图内，切到「插件」「设置」等页面后再点左侧智能体会话会自动回到会话界面。

## 智能体与会话

- 内置支持：Claude Code、Codex、OpenCode、Kimi Code、ZCode、Pi、Qwen Code、GitHub Copilot CLI、Amp、Doubao CLI；也支持添加自定义命令。
- 启动时按 PATH（含插件托管目录和 Windows 注册表最新 Path）检测已安装的 CLI，可在「管理智能体」中安装、更新、检查版本、添加自定义命令。
- 历史会话读取：
  - Claude Code：`~/.claude/projects`
  - Codex：`~/.codex/sessions`
  - OpenCode：`~/.local/share/opencode/opencode.db`
  - Pi：`~/.pi/agent/sessions`
  - Kimi Code：`~/.kimi-code`（`session_index.jsonl` / `wire.jsonl`）
  - ZCode：`~/.zcode/cli/db/db.sqlite`
  - Qwen Code：`~/.qwen/projects/*/chats/*.jsonl`
  - Copilot CLI：`~/.copilot/session-state/*/events.jsonl`
  - Amp：旧版本地缓存 `~/.local/share/amp/threads/*.json`（云端同步版本可能没有本地文件）
- 已接入历史的智能体都支持在右键菜单删除本机会话（移到 `~/.dsh/dsh-uat/trash`）；SQLite 会话删除前会先备份数据库。启动页「最近会话」支持多选批量归档、置顶、删除。
- 重启 DSH 后自动恢复上次的标签：上次激活的标签会自动重新启动并续聊，其他标签显示为「待恢复」，点击后再启动，避免一次性拉起所有进程。
- 原项目目录被删除时，打开会话会自动重建空目录再启动，以便按原路径恢复 CLI 会话。

## 会话搜索、回收站与导出

- 管理页搜索框支持按标题、项目路径和对话内容搜索；空格分隔多个关键词按 AND 匹配，结果展示高亮摘要和命中次数，点击直接续聊。
- 删除的会话移入 `~/.dsh/dsh-uat/trash`，可从「最近会话」旁的「回收站」还原或清空；新删除记录标题与原路径，旧条目会尝试从文件头解析标题。
- 会话右键菜单支持「导出为 Markdown」，Claude/Codex 的超大会话采用逐行流式读取。
- 会话标签支持拖动排序；后台终端响铃或进程结束时标签高亮；重启后非活跃标签显示「待恢复」。
- 打开「智能体」管理页或「管理智能体」弹窗会检查 npm 上 `dsh-uat` 的最新版本并提示更新命令，不自动替换。

## 0.1.6 新增

- 设置弹窗「关于」标签在发现插件新版本时显示红点，并打开时复用已有检查状态。

## 0.1.5 新增

- README 添加介绍视频与自定义智能体完整说明。
- 管理智能体的安装/更新支持后台运行：关闭弹窗后悬浮条显示进度，完成后 Toast/系统通知，重新聚焦自动同步宿主任务。
- 迁移会话界面改为居中弹窗，支持已知项目列表、文件夹选择与错误提示。
- Claude Code 会话迁移到其他项目；DeepSeek `/anthropic` 地址获取模型失败修复。

## 0.1.4 新增

- 设置 → 关于页新增 Star 入口（中性卡片，仅星图标黄色）、问题反馈与功能建议入口（预填 GitHub Issue 模板与当前版本）。
- 服务商接口地址支持任意合法 HTTP/HTTPS（含公网 IP），非本机 HTTP 会提示明文传输风险。
- 添加服务商新增「接口协议」选择：OpenAI 兼容（Chat Completions）/ OpenAI Responses / Anthropic Messages，所有智能体都可自由选择。
- 服务商协议会保存、复制、导出导入，用于模型列表请求及 OpenCode/Pi 启动协议映射。
- 支持将 Claude Code 会话迁移到其他项目目录（移动 JSONL 与附属目录并改写 cwd）。
- 修复 DeepSeek `/anthropic` 地址无法获取模型列表：自动尝试服务商根路径 `/v1/models`。

## 0.1.2 新增

- 统一标签栏支持批量广播到多个终端（文本与回车分开发送，兼容 Codex TUI）。
- 设置中心：语言（中文/English）、启动预设、服务商工具、Token 用量、配置导入导出（不含密钥）、关于与版本。
- 服务商：CC Switch 自动检测与跟随当前配置、可用性与延迟检测、失败备用推荐、API 余额查询、模型收藏、项目服务商绑定、原生登录状态。
- 每 30 分钟检查 npm 插件更新，发现新版本在设置、智能体标题与顶部标签显示红点。
- 后台系统通知、关闭终端确认、回收站保留天数自动清理。

## 终端

- 使用 xterm.js + WebGL 渲染（上下文丢失时回退 DOM），支持配色主题（跟随 DSH 明暗、Campbell、One Half、Solarized、自定义 ANSI16）、字号调整、`Ctrl+V` 图片粘贴 / 拖图到终端并插入路径。
- 终端回复 OSC 10/11/12 颜色查询并设置 `COLORFGBG`；Claude Code 启动时通过临时 `--settings` 跟随终端明暗，不修改全局配置。
- 终端聚焦期间暂停 DSH 原生快捷键拦截（如 `Ctrl+B`、`Ctrl+O`）。
- 拖拽文件到 dsh-Uat 界面时不会触发 DSH 原生输入框的全屏拖拽遮罩。

## 服务商

- Claude Code、Codex、OpenCode、Pi、Qwen Code 支持「使用原有登录」和本地加密配置；Claude Code、Codex 还支持读取本机 CC Switch 配置。OpenCode 通过 `OPENCODE_CONFIG_CONTENT` 注入临时 provider；Pi 通过临时 agent 配置目录（链接原会话/设置并合并 `models.json`）注入；Qwen Code 通过 `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` 环境变量注入，均不改全局配置。
- 编辑本地配置时可填写接口地址/密钥后「获取模型」；CC Switch 和本地配置列表条目都可以测试连接并获取模型（结果显示延迟和数量，5 分钟内缓存）。
- 模板包含 Anthropic / OpenAI / DeepSeek / Kimi Code / 智谱 GLM / Qwen Code / 本地网关。
- 密钥由当前 Windows 用户加密保存；修改只影响之后新建或重启的会话，不改写 CC Switch 或 CLI 的全局配置。

## 数据与存储

- 本机插件数据位于 `~/.dsh/dsh-uat`（服务商配置、自定义智能体、回收站、粘贴图片）；旧版目录首次启动自动迁移。
- 浏览器 localStorage 前缀 `dsh-uat:` 保存打开的标签、字体、终端主题、快捷智能体、收藏等。
- 智能体自身负责登录、模型、工具和审批；插件不代理模型请求，也不会把密钥发送到渲染页面。

## 开发与验证

```powershell
npm ci
npm test
npm run build
```

- `npm test`：完整回归（63 项），包括宿主接口、服务商、会话解析与删除、终端主题、导航和恢复。
- `npm run build`：重新生成 `client.js`（已入库，DSH 会加载它）。
- `node build.mjs --preview` + `node tests/preview.mjs --isolated`：隔离预览。
- `npm run verify:package`：生成离线安装包 `output/packages/dsh-Uat-Windows.zip`。

[会话菜单](session-menu.md)
