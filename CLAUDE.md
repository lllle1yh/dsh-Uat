# Claude Code · A2Hub

@AGENTS.md

共享规则以 [AGENTS.md](AGENTS.md) 为准。开始修改前查看 [README](README.md) 和 `git status --short --branch`，从用户实际点击的入口追到宿主处理方法。

## 调试路径

- 启动或续聊：`src/launcher.jsx` → `src/workspace.js` → `src/terminal.js` → `src/connection.js` → `index.js`。先核对项目目录、原生 ID 与 CLI 参数，再检查 PTY 是否收到输入。
- Claude Code 历史：从宿主的 `claudeHeadInfo`、`claudeMessages` 和 `src/agents.js` 查看标题、恢复与分叉。用临时 JSONL 验证普通会话、自定义标题、空记录和子智能体过滤。
- 模型配置：核对 `src/providers.js` 与 `src/cc-switch.js` 的字段映射。沿用原有登录和选择本地服务商是两条路径。使用测试配置，检查结果时只输出是否命中和错误类别。
- 终端异常：先在隔离预览输入 `size`，调整窗口后再次输入，再验证中文、粘贴、切换标签和断线重连。真实 Claude Code 还可能显示目录信任或登录提示，不能把提示界面当作对话成功。

交付时使用中文，给出变更、验证证据与未覆盖范围。不要为完成测试而向真实联系人发送消息或更改全局 CLI 配置。
