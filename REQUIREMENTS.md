# Daily Workbench v0.6.1 · 安装要求与版本兼容

[项目首页](README.md) · [使用指南](docs/USER_GUIDE.md) · [功能验收](docs/ACCEPTANCE.md)

## 必需环境

| 组件 | 要求 |
| --- | --- |
| Node.js | 22.21.0 或更高版本，支持内置 SQLite。无需单独安装数据库或项目依赖 |
| npm | 使用 `npm start` 和 `npm test` 时需要。没有 npm 可用 `node server.mjs` 启动 |
| 浏览器 | 支持 JavaScript 模块、对话框和弹出菜单。允许本机站点使用 Cookie。禁用本地存储会影响偏好记忆 |
| 本机目录 | 需要读写权限。工作区默认位于 `data/personal/`。可用 `--root` 指定目录，相对路径从启动命令所在目录解析 |
| 本机端口 | 正式版使用 `127.0.0.1:43130`，Apple 版使用 `127.0.0.1:43218`。指定其他主端口时仅启动正式版 |

## 安装与启动

下载[源码 ZIP](https://github.com/GuoqingZhang99/daily-workbench/archive/refs/heads/main.zip) 并完整解压，或用 `git clone https://github.com/GuoqingZhang99/daily-workbench.git` 获取代码。进入同时包含 `server.mjs` 和 `package.json` 的目录，检查版本并启动。

```sh
node --version
npm --version
npm start
```

不需要运行 `npm install`。服务启动后打开[工作台](http://127.0.0.1:43130/)。两套界面均在这台电脑上运行。不要直接打开静态 HTML。启动失败时参阅[常见问题](docs/operating.md#常见问题)。

## 升级与可选组件

已有工作区请先按[保留原工作区升级](docs/data.md#保留原工作区升级)备份并停止旧版。使用过 `--root` 时沿用原目录。旧版 Obsidian 插件需和工作台一起更新。

日常功能可以离线运行。下面各项仅在使用对应功能时需要。

| 组件 | 兼容条件 |
| --- | --- |
| Obsidian | 随附插件要求桌面版 1.10.0 或更高版本 |
| Google 日历 | 需要网络、本人 Google 账号和 Desktop app 类型的 OAuth 客户端，启用 Calendar API |
| 本机 Ollama | 需要本机服务和已安装的聊天模型。服务须支持 `:local`，模型须支持对话和 JSON 输出 |
| 领域工作区扩展 | 仅加载兼容且本人有权使用的定义包。未提供扩展时使用内置功能 |

配置步骤见[本机数据、备份与可选连接](docs/data.md)。
