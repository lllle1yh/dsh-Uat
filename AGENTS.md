# A2Hub 开发约定

本文件适用于整个仓库。开始前读 [README](README.md)，再按任务查阅下方模块和对应测试。默认使用中文交流和编写提交信息。

## 项目边界

A2Hub 是 DeepSeek Harness 的插件。DSH 负责宿主、项目和插槽；各 CLI 保有登录、模型、工具与审批。插件管理入口、终端、历史展示与原生窗口，不代理模型调用。遵守当前任务范围，保留已有修改。

先运行 `git status --short --branch`，确认当前位置是插件仓库。该目录可能被 DSH 直接链接。正在运行的终端、桌面标签、手工导入记录和已有配置都属于用户；测试使用临时目录、合成会话和自建窗口。不要拿正在承载本次对话的 Codex 窗口做停靠、关闭或输入测试。

## 从哪里改

| 改动 | 入口 | 验证重点 |
| --- | --- | --- |
| 新 CLI 或原生会话 | `src/agents.js`、`src/agent-labels.js`、`index.js`、`src/opencode.js` | 命令发现、参数分词、ID、原目录、历史解析和分叉；未验证的能力不标为支持 |
| 项目与导航 | `src/workspace.js`、`src/projects.js`、`src/native-workspace.js`、`src/native-sessions.jsx` | 同名目录、上级项目匹配、展开、拖动、搜索；点击会话不改变上方筛选 |
| 会话菜单 | `src/session-state.js`、`src/session-menu.jsx`、`src/launcher.jsx` | 原生项目行、最近会话、终端标签共用行为；标签 ID 不冒充原生 ID |
| 终端 | `index.js`、`src/connection.js`、`src/terminal.js` | 一个标签只启动一个 PTY，切换传输沿用偏移；测试中断、重连、输入法和释放 |
| 服务商 | `src/providers.js`、`src/cc-switch.js`、`src/provider-dialog.jsx` | CC Switch 只读，密钥在宿主侧保护；切换只影响下一次启动 |
| 应用与更新 | `src/app-library*.js`、`src/canvas-model.js`、`src/app-center.*`、`src/software*.js` | 扫描不启动应用；安装后重新检测，取消与失败分开；用模拟安装器验证 |
| Windows 停靠 | `src/desktop-panel.jsx`、`src/desktop-host.js`、`src/DesktopDock.cs` | 只允许宿主解析应用路径；验证内容窗口、焦点、尺寸、隐藏、关闭、退出清理 |

阅读 [会话菜单约定](docs/session-menu.md) 和 [窗口生命周期](docs/desktop-embedding.md)。改接口时同步宿主分发、前端能力检查、预览响应和测试。客户端必须能理解热更新期间旧宿主的响应。

## 兼容与数据

- A2Hub 是展示名。内部包名 `@local/dsh-agent-hangar`、Cordis 补丁 ID、模块加载 ID、API 路径和持久化前缀沿用现有值。更名须先设计迁移和回退。
- 不修改用户的 CLI 历史、全局配置和 CC Switch 数据库。持久化字段要说明默认值、生命周期、缺少字段时的行为和旧数据兼容方式。
- 只记录复现所需的状态。不要把 API Key、令牌、用户环境变量、真实会话、个人目录或本机截图写入日志、测试数据和提交。
- 窗口 × 请求正常关闭，「独立使用」才主动分离。用户拒绝关闭时保留标签；托盘关闭不能重新弹出。切回对话时隐藏窗口，后台不抢焦点。

## 运行与交付

1. 使用 Node.js 24 和 npm。新检出目录运行 `npm ci`。预览和完整测试的 PTY 依赖见 README。
2. 先跑相关测试，例如 `node --test tests/host.test.mjs`。桌面改动在 Windows x64 上运行 `node --test tests/desktop.test.mjs`。输入测试要检查实际文本与宿主焦点，不能只验证窗口父子关系。
3. UI 用 `node build.mjs --preview` 和 `node tests/preview.mjs --isolated`。检查普通、窄屏、空状态、失败和取消。预览回显不代表真实模型回复或桌面兼容。
4. 交付前运行 `npm test` 和 `npm run build`。若工作目录被正在使用的 DSH 链接，在干净副本构建。未经授权不要热重载正在承载用户终端的实例。
5. 检查 `git diff --cached --check` 和 `git diff --cached --stat`，同步文档。不要提交生成的 `client.js`、依赖、临时助手、测试输出或用户配置。文档图片仅使用脱敏的示例环境。
6. 中文提交标题写具体行为，例如「修复切换桌面标签后键盘焦点丢失」。交付说明区分自动测试、隔离预览和真机验证，列出尚未验证的环境。
7. 每次提交后必须推送到 `origin/main`，不要只保留本地提交；推送失败（网络等原因）要重试并明确告知用户未推送状态。
