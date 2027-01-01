# Daily Workbench v1.0.1 · 安装要求

[项目首页](README.md) · [使用指南](docs/USER_GUIDE.md) · [模块手册](docs/MODULES.md) · [功能验收](docs/ACCEPTANCE.md)

## 运行环境

| 组件 | 要求 |
| --- | --- |
| Node.js | 22.21.0 或更高版本，使用内置 SQLite。无需另装数据库或运行 `npm install` |
| 浏览器 | 支持 JavaScript 模块、对话框和弹出菜单。允许本机站点使用 Cookie 和本地存储 |
| 工作区 | 本机可读写的目录。默认使用程序目录下的 `data/personal/`，同一工作区一次只由一个服务打开 |

## 启动与停止

从[发行页](https://github.com/gqz04/daily-workbench/releases/latest)下载 `Source code (zip)` 并完整解压。在包含 `package.json` 和 `server.mjs` 的目录打开终端，检查 Node.js 版本并启动服务。

```sh
node --version
npm start
```

没有 npm 时可直接运行 `node server.mjs`。保持终端开启，在同一台电脑访问 [http://127.0.0.1:43381/](http://127.0.0.1:43381/)。停止前先保存编辑，再在终端按 `Ctrl+C`。

| `node server.mjs` 的可选参数 | 用法 |
| --- | --- |
| `--root <目录>` | 指定工作区。相对路径从执行命令的目录解析。沿用已有工作区时，选择含 `desk.sqlite` 的目录 |
| `--port <端口号>` | 指定可用的本机端口。按终端显示的地址访问。随附的 Obsidian 插件固定连接默认端口 |

工作台只在创建目录时写入初始记录。已有目录保持原有内容，空目录从空白开始。具体步骤见[选择工作区](docs/operating.md#选择工作区)和[数据与备份](docs/data.md)。

## 可选组件

日常规划和记录可离线使用。按需配置以下功能。

| 功能 | 条件 |
| --- | --- |
| Obsidian 侧栏插件 | Obsidian 桌面版 1.10.0 或更高版本 |
| Google 日历 | 网络连接、Google 账号、已启用 Calendar API 的桌面应用 OAuth 客户端 |
| 本机助手 | 支持 `:local` 的本机 Ollama 服务，已安装支持对话和 JSON 输出的模型 |
| 领域工作区扩展 | 与工作台兼容的本地定义包。未加载扩展时使用内置功能 |
