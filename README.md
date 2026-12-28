# Daily Workbench · 日常工作台

**v0.3.2** · [快速开始](#快速开始) · 启动后打开[全景工作区](http://127.0.0.1:43130/#panorama) · [讲义印刷](#讲义印刷) · [可选连接](#可选连接) · [升级记录](CHANGELOG.md) · [引用与许可](#引用与许可)

把项目拆成任务，拖到日历里的空档。完成一项，就能看见接下来可以做什么。在项目里查成果和依据，到周末再对照原计划，看看哪些事如期完成，哪些临时加入。

![总台中的任务、项目进展、并行日程与反馈](public/workbench-preview.svg)

*总台把任务、项目进展、日程和反馈放在同一页。*

## 快速开始

需要 **Node.js 22.21.0 或更高版本**和现代浏览器。无需 `npm install` 或登录。已有旧版数据时，先看[保留工作区升级](#保留工作区升级)。

1. 到[最新发布页](https://github.com/GuoqingZhang99/daily-workbench/releases/latest)下载 **Source code (zip)** 并完整解压，或用 `git clone https://github.com/GuoqingZhang99/daily-workbench.git` 获取代码。
2. 在同时包含 `package.json` 和 `server.mjs` 的目录打开终端，运行 `npm start` 或 `node server.mjs`。使用期间保持终端开启，按 `Ctrl+C` 停止服务。
3. 在同一台电脑打开[全景工作区](http://127.0.0.1:43130/#panorama)或[日常工作台](http://127.0.0.1:43130/)。不要直接双击 HTML 文件。

全景汇总项目、任务和进展，[领域工作区](http://127.0.0.1:43130/#folio)按主题整理资料。两页与八套排版共用同一工作区。

侧栏页面可以刷新、收藏，点「工作台」回到原排版。复制地址只保留页面位置，不带记录编号、搜索词或筛选条件。对方也要先启动程序，看到的是自己电脑上的记录。页面未载入时，确认服务在运行，再点「重试」。

首次创建工作区时载入 **137 条工作记录**。已有目录即使为空也不会重新填充。修改保存在本机，不会自动同步到其他电脑。

### 保留工作区升级

先用旧版「设置与数据」创建本地备份，按 `Ctrl+C` 停止旧服务。保留旧目录，把新版 ZIP 解压或重新克隆到**另一个文件夹**。

找到旧版解压目录下的 `data/personal`，确认里面有 `desk.sqlite`。以前用过 `--root` 的，找到当时指定的目录。在新版程序目录打开终端，把下方引号里的内容换成原工作区的完整目录路径。

```sh
node server.mjs --root "原工作区的完整路径"
```

以后用这条命令代替 `npm start`。v0.2 的全景书签曾用 `#folio`，升级后请改用[全景工作区](http://127.0.0.1:43130/#panorama)。

使用旧版 Obsidian 插件时，请同时更新插件。退出 Obsidian，用新版 `integrations/obsidian/local-project-desk/` 中的 `main.js`、`manifest.json` 和 `styles.css` 替换原插件目录下的同名文件，保留设置和笔记。重新打开后，插件菜单可直达全部 19 个侧栏页面。

## 讲义印刷

「今天」按本机日期显示，原计划和日程保留原日期。打开 [2026 年 12 月 27 日](http://127.0.0.1:43130/#calendar/day/2026-12-27)，可以看到当天的 11 个时段。再到[项目](http://127.0.0.1:43130/#projects)搜索「讲义印刷」，沿着四项任务查看进展。

1. **查依据。** 纸质讲义需要 36 份，原报价按 30 份计算。在「当前进展」点「查看原记录」，对照最新印量确认单与原报价。
2. **看先后。** 在「关联任务」的「任务流程」里展开「依赖图」。复核印量后，校对文件和确认报价可以并行。两项都完成后才能提交印刷。
3. **看排期。** 打开 [12 月 31 日的日历](http://127.0.0.1:43130/#calendar/day/2026-12-31)。校对和确认报价都在 10:00 开始，分别持续 25 分钟和 15 分钟。重叠时间只算一次，合计占用 **25 分钟**。
4. **查历史。** 展开「进展时间线」，查看「按报名人数复核印量」的两次完成和两次重开。任务状态会变，项目结论仍由本人单独确认。

自己的项目也可这样安排。在依赖图上把前置任务右侧的 ＋ 拖到后续任务，检查方向后确认。也可用 `Tab` 聚焦 ＋，按 `Enter` 开始，用方向键选择任务，再按 `Enter` 预览。

## 八套排版

从顶栏切换排版。长日程可以在列表内滚动，今天的红线标出当前时间。

| 想做的事 | 可以从这里开始 |
| --- | --- |
| 安排今天 | **1 总台** 调整任务和日程的位置，**4 排期** 从空档安排任务 |
| 拆解项目 | **2 大纲** 从目标逐层展开，**3 表格** 批量排期或修改属性 |
| 决定先做什么 | **5 事务** 检查逾期和待办，**6 象限** 按重要性与紧急程度筛选 |
| 回看本周 | **7 周进度** 聚焦单个项目，**8 精排** 对照整周清单和每日时段 |

## 可选连接

在[设置与数据](http://127.0.0.1:43130/#settings)里连接自己的 Google 账号或本机 Ollama。两项都可关闭，手动排期、记录结果和复盘仍可使用。

<details>
<summary><strong>Google 日历</strong>　只读主日历，默认仅显示忙闲</summary>

1. 在自己的 Google Cloud 项目[启用 Calendar API](https://developers.google.com/workspace/calendar/api/quickstart/nodejs)，配置[同意屏幕和受众](https://developers.google.com/workspace/guides/configure-oauth-consent)。外部测试模式下将自己列为测试用户。
2. 创建 [Desktop app 类型的 OAuth 客户端](https://developers.google.com/identity/protocols/oauth2/native-app)，下载 JSON 并放在项目目录外。在「服务连接」选择桌面应用 JSON，点「连接 Google 日历」完成授权，再点「测试读取」。
3. 需要查看标题时，勾选「本次显示事件标题」。仅当前标签页生效，关闭图层时清除。图层开启且页面可见时约每 30 秒检查一次。读取失败后会清空外部事件并重试，此时冲突检查可能遗漏外部安排。

Google 的[只读权限](https://developers.google.com/workspace/calendar/api/auth)覆盖本人拥有的日历事件，工作台只查询主日历。令牌仅保留在本机服务内存中。点「断开 Google 日历」清除本机连接，撤销账号侧授权需前往 [Google 第三方连接](https://myaccount.google.com/connections)。

</details>

<details>
<summary><strong>本机 Ollama</strong>　引用资料，预览修改，确认后保存</summary>

1. 启动本机 Ollama，准备支持对话的本地模型。可用 [`ollama ls`](https://docs.ollama.com/cli) 查看已安装模型。
2. 在「本机 Ollama」点「测试连接」，从通过检查的模型中选择一项，再点「连接 Ollama」。工作台不会下载模型或转用云端服务。
3. 打开「工作台助手」，用 `@` 引用项目，问「这个项目最新进展怎么样？」默认使用连接时选中的模型，也可选择「自动 · 按任务」。修改提案会列出受影响的记录，点「确认修改」才保存。

点「断开 Ollama」停用连接，保留地址和模型偏好。完整的权限、资料范围和本地模型要求见[运行要求](REQUIREMENTS.md)。

</details>

## 数据与备份

工作台只监听本机。结构化记录保存在 SQLite，受管笔记正文保存在 Markdown。默认工作区位于 `data/personal/`。要在项目目录外保存数据，可用 `node server.mjs --root "../my-workbench"` 指定目录，以后启动时沿用同一路径。

在「设置与数据」点「创建本地备份」，保留完整备份目录。备份和导出都含明文资料，请勿上传。JSON 导出供查阅，恢复需使用完整备份。

<details>
<summary>恢复到新目录</summary>

先停止原服务。将下面的第一个参数替换为实际备份目录。目标目录应当尚不存在，父目录须已存在，且位于原工作区和备份之外。恢复成功后再运行第二条命令。

```sh
node server/restore.mjs "完整备份目录" "../recovered-workbench"
node server.mjs --root "../recovered-workbench"
```

打开[恢复后的工作区](http://127.0.0.1:43130/)检查任务与正文，按需重新配对设备和连接服务。

</details>

在项目根目录运行 `npm test` 做本机检查。自动化测试使用模拟连接，实际账号授权和模型推理需单独验证。[功能验收](REQUIREMENTS.md) · [反馈说明](CONTRIBUTING.md)

## 引用与许可

> GuoqingZhang99. *Daily Workbench* (v0.3.2). 2026-12-28. [GitHub 仓库](https://github.com/GuoqingZhang99/daily-workbench)

引用时注明实际查看的版本或提交标识。机器可读信息见 [CITATION.cff](CITATION.cff)。

本项目采用[非商业参考许可](LICENSE)，仅供个人非商业学习、评估与参考，未采用开源许可。允许查看、克隆、拉取、下载并在本机运行，请保留许可和声明。未经另行授权，不得商用、再分发、制作衍生作品、复制集成到其他项目或提供托管服务。适用法律与 GitHub 服务条款授予的权利保留。[第三方素材](THIRD_PARTY_NOTICES.md)按各自许可使用。
