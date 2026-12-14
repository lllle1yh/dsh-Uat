<div align="center">

<img src="./icon.svg" width="82" alt="A2Hub">

# A2Hub

**App & Agent Hub for DeepSeek Harness**

在同一个 DSH 工作区里，继续智能体会话、切换终端、使用本机应用。

[![DSH Plugin](https://img.shields.io/badge/DSH-Plugin-10253b?style=flat-square)](./cordis.patch.yml)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square)](./docs/desktop-embedding.md)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-417e38?style=flat-square&logo=nodedotjs&logoColor=white)](./package.json)
[![React 19](https://img.shields.io/badge/React-19-20232a?style=flat-square&logo=react)](./src/client.src.js)
[![npm](https://img.shields.io/badge/npm-ci-CB3837?style=flat-square&logo=npm&logoColor=white)](./package-lock.json)
[![GitHub Issues](https://img.shields.io/badge/GitHub-Issues-24292f?style=flat-square&logo=github)](https://github.com/lllle1yh/dsh-A2Hub/issues)

[快速开始](#快速开始) · [接入 DSH](#接入-dsh) · [智能体支持](#智能体支持) · [开发与贡献](#开发与贡献)

</div>

比如你在 Workbench 项目里用 Codex 修了一个问题，又让 Claude Code 做了审查。下次展开这个项目，两条会话会排在一起。点击任意一条就回到原目录和原会话，另一条仍然可见。需要看飞书时，直接切到应用标签。

![A2Hub 的项目首页：左侧是工作区和常用应用，主区按项目列出 Claude Code 与 Codex 会话](./docs/workspace.png)

*截图来自本地演示环境，使用示例项目。可用入口由宿主和本机安装情况决定。*

## 快速开始

开发环境使用 **Windows 10/11 x64、Node.js 24、npm 和 Git**。预览与完整测试需要可解析的 `node-pty`。如果全局安装的 DSH CLI 已提供它，直接使用即可。

```powershell
git clone https://github.com/lllle1yh/dsh-A2Hub.git
cd dsh-A2Hub
npm ci
npm run build
npm run preview
```

打开终端打印的本地地址，在末尾加 `/?sidebar` 查看示例工作区，或加 `/?sidebar&right&dark` 查看右栏和暗色界面。选择示例会话后，输入 `size` 查看终端尺寸，输入 `exit` 结束。按 Ctrl+C 停止预览。

预览使用真实的本地回显终端，但不会调用模型、安装软件或嵌入桌面窗口。若提示找不到 `node-pty`，可在仓库目录执行 `npm install --no-save --package-lock=false node-pty@1.2.0-beta.15`，然后重试。

## 接入 DSH

1. 安装并启动一次 DSH 桌面端，确认已创建 `desktop` 配置。完成上面的构建，确认插件目录中有 `client.js`。
2. 退出 DSH，备份 `%USERPROFILE%\.dsh\profiles\desktop\package.json`。如果设置过 `DSH_HOME`，从该目录找 `profiles\desktop`。
3. 把下方示例中的两项**合并**到现有文件。将路径替换为仓库绝对路径，保留原来的依赖和所有 bundle，只追加一次插件名称。
4. 在配置目录按原来的包管理方式安装依赖（使用 pnpm 的配置可运行 `pnpm install`），然后重新打开 DSH。在左侧找到「智能体」，选择项目并启动已安装的 CLI。

```json
{
  "dependencies": {
    "@local/dsh-agent-hangar": "link:D:/Projects/dsh-A2Hub"
  },
  "dsh": {
    "profile": {
      "bundles": ["@local/dsh-agent-hangar"]
    }
  }
}
```

`@local/dsh-agent-hangar` 是插件现有的内部包名。保留它可以继续使用原有的配置和画布。卸载时，退出 DSH，移除刚添加的两项，重新安装该配置的依赖即可。无需删除 CLI 的历史文件。

## 智能体支持

| 入口 | 在项目中启动 | 本地历史、续聊和分叉 | 插件内服务商 |
| --- | --- | --- | --- |
| Claude Code、Codex CLI | 支持 | 支持，使用原生会话 ID | 原有登录、本地配置或兼容的 CC Switch 配置 |
| OpenCode | 支持 | 已实现 SQLite 读取和命令模板，测试使用样例库 | 沿用 CLI |
| Gemini CLI、Qwen Code、GitHub Copilot CLI、Amp | 提供启动入口 | 未接入历史读取 | 沿用 CLI |
| 自定义智能体 | 配置命令和参数 | 可配置续聊参数，未接入历史扫描 | 沿用 CLI |

启动入口不代表已安装或已登录。各 CLI 自己执行任务、处理权限和保存原生会话。Codex CLI 和 Codex 桌面端是两个安装项。

- **切换与整理**：从「智能体 → 全部项目」看合并列表。右键会话可置顶、改名、标未读、分叉、复制 ID 或归档。改名和归档只改变 A2Hub 的本地显示。
- **配置服务商**：不装 CC Switch 也能用。选择「使用原有登录」，或在「管理服务商」添加配置。切换配置只影响之后启动的进程。Windows 上的本地密钥使用当前用户的系统保护机制保存。
- **应用中心**：「本机应用」可扫描、搜索或手动导入程序；添加到画布后，左栏、首页和右栏共享同一份顺序。「安装更新」只管理内置目录中的软件。
- **更新策略**：当前源码默认开启「每 6 小时检查更新」和「自动更新」。后者会在检查后逐个升级已安装且有明确新版本的 CLI。只需要提示时请关闭「自动更新」。桌面应用需手动发起更新。

## 桌面应用

在 Windows 版 DSH 中，A2Hub 使用原生子窗口承载应用。已有独立窗口时，点「移入 DSH」；有多个候选时，按标题和尺寸选择。切换标签只隐藏窗口。点 **×** 请求应用正常关闭，应用可以收进托盘或要求确认；点 **独立使用** 则把它移回桌面。

桌面助手使用系统 .NET Framework 4.x 的 x64 C# 编译器。应用被扫描到不代表它允许停靠。自绘窗口、不同 DPI 模式、登录弹窗、输入法和文件拖放需要按应用实测。浏览器预览无法验证这些行为。

## 开发与贡献

| 目的 | 命令 |
| --- | --- |
| 完整测试 | `npm test` |
| 仅测试 Windows 窗口和焦点 | `node --test tests/desktop.test.mjs` |
| 在不覆盖活动客户端的情况下预览 | `node build.mjs --preview`，然后 `node tests/preview.mjs --isolated` |
| 构建 DSH 客户端 | `npm run build`，生成的 `client.js` 不提交 |

提交问题时请附上 DSH 与目标 CLI 或应用版本、复现操作和实际结果。截图请遮挡聊天、密钥和个人目录。提交说明使用中文，写清用户能观察到的变化和验证结果。

[使用指南](docs/DETAIL.md) · [会话菜单](docs/session-menu.md) · [Windows 嵌入](docs/desktop-embedding.md) · [开发约定](AGENTS.md) · [Claude Code 指南](CLAUDE.md)
