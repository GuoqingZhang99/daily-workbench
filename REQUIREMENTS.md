# Daily Workbench v1.0.0 · 安装要求与版本兼容

[项目首页](README.md) · [使用指南](docs/USER_GUIDE.md) · [功能验收](docs/ACCEPTANCE.md)

## 必需环境

| 组件 | 要求 |
| --- | --- |
| Node.js | 22.21.0 或更高版本，支持内置 SQLite。无需单独安装数据库或项目依赖 |
| npm | 使用 `npm start` 和 `npm test` 时需要。没有 npm 可用 `node server.mjs` 启动 |
| 浏览器 | 支持 JavaScript 模块、对话框和弹出菜单。允许本机站点使用 Cookie。禁用本地存储会影响偏好记忆 |
| 本机目录 | 需要读写权限。工作区默认位于 `data/personal/`。可用 `--root` 指定目录，相对路径从启动命令所在目录解析 |
| 本机端口 | 默认只在 `127.0.0.1:43381` 提供工作台。可用 `--port` 改端口，按终端显示的地址访问。随附的 Obsidian 插件固定连接默认地址 |

## 安装与启动

下载[源码 ZIP](https://github.com/gqz04/daily-workbench/archive/refs/heads/main.zip) 并完整解压，或用 `git clone https://github.com/gqz04/daily-workbench.git` 获取代码。进入同时包含 `server.mjs` 和 `package.json` 的目录，检查版本并启动。

```sh
node --version
npm --version
npm start
```

不需要运行 `npm install`。服务启动后打开[工作台](http://127.0.0.1:43381/)。八套排版和侧栏共用一个工作区。不要直接打开静态 HTML。启动失败时参阅[常见问题](docs/operating.md#常见问题)。

## 升级与可选组件

升级前先[备份并停止旧版](docs/data.md#保留原工作区升级)。新版放在独立目录，用 `--root` 指回原有的工作区。新旧服务不能同时打开同一工作区。旧版书签及 Obsidian 插件需一并更新。

只有工作台自己创建目录时才会载入 137 条初始记录。想从空白开始，先建一个空文件夹再用 `--root` 指向它。以后重启时沿用同一目录。

日常功能可以离线运行。下面各项仅在使用对应功能时需要。

| 组件 | 兼容条件 |
| --- | --- |
| Obsidian | 随附插件要求桌面版 1.10.0 或更高版本 |
| Google 日历 | 需要网络、本人 Google 账号和 Desktop app 类型的 OAuth 客户端，启用 Calendar API |
| 本机 Ollama | 需要本机服务和已安装的聊天模型。服务须支持 `:local`，模型须支持对话和 JSON 输出 |
| 领域工作区扩展 | 仅加载兼容且本人有权使用的定义包。未提供扩展时使用内置功能 |

配置步骤见[本机数据、备份与可选连接](docs/data.md)。
