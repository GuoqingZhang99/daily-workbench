# Daily Workbench · 日常工作台

**v0.7.2** · [使用指南](docs/USER_GUIDE.md) · [安装要求](REQUIREMENTS.md) · [功能验收](docs/ACCEPTANCE.md) · [版本记录](CHANGELOG.md) · [引用与许可](#引用与许可)

同一项工作，在项目里看前后顺序，在日历里安排时间，在复盘里对照原计划。任务和日程保存在本机，笔记使用 Markdown。

## 快速开始

使用 **Node.js 22.21.0 或更高版本**。[下载源码 ZIP](https://github.com/GuoqingZhang99/daily-workbench/archive/refs/heads/main.zip) 并解压，在含 `package.json` 和 `server.mjs` 的目录运行以下命令，无需 `npm install`。

```sh
npm start
```

保持终端开启，在同一台电脑打开[正式版](http://127.0.0.1:43130/)或 [Apple 版](http://127.0.0.1:43218/)。首次创建工作区目录时载入 137 条初始记录。已有目录保留原样。

### 切换界面

点顶栏「Apple 版」切换，点「正式版」返回。两套界面共用一个工作区，其他电脑上的记录不会自动同步。[启动与界面](docs/operating.md#切换界面)

![总台中的任务、项目进展、并行日程与反馈](public/workbench-preview.svg)

### 保留工作区升级

本页标注当前源码版本。`main` 分支和 [GitHub Releases](https://github.com/GuoqingZhang99/daily-workbench/releases) 的最新下载版可能不同。

先备份并停止旧服务。将新版放在另一个文件夹，按[升级指南](docs/data.md#保留原工作区升级)重新打开原工作区。

## 从目标到今天的任务

| 想做什么 | 打开工作台 | 查阅说明 |
| --- | --- | --- |
| 拆解项目，安排一周 | [目标与规划](http://127.0.0.1:43130/#goals) · [项目](http://127.0.0.1:43130/#projects) · [任务](http://127.0.0.1:43130/#tasks) · [周排期](http://127.0.0.1:43130/#calendar/planner) | [目标、项目与计划排期](docs/planning.md) |
| 记录阅读与训练 | [阅读与笔记](http://127.0.0.1:43130/#records/cards) · [健身](http://127.0.0.1:43130/#fitness) | [阅读与笔记、健身](docs/records.md) |
| 从依据变化追到项目 | [全景工作区](http://127.0.0.1:43130/#panorama) · [反馈](http://127.0.0.1:43130/#feedback) · [复盘](http://127.0.0.1:43130/#review) | [反馈、全景工作区与复盘](docs/review.md) |

### 讲义印刷

从[讲义印刷案例](docs/planning.md#讲义印刷)看两项任务如何并行，为什么 25 分钟和 15 分钟的时段合计只占 25 分钟。

### 八套排版

[排版选择与快捷入口](docs/operating.md#八套排版)介绍总台、大纲、表格、排期、事务、象限、周进度与精排。

## 可选连接

[Google 日历](docs/data.md#连接-google-日历)只读，[本机 Ollama](docs/data.md#连接本机-ollama)按需连接。两者都可关闭。

## 数据与备份

[备份与恢复](docs/data.md#创建备份并恢复到新目录) · [功能验收](docs/ACCEPTANCE.md) · [报告问题](CONTRIBUTING.md)

## 引用与许可

> GuoqingZhang99. *Daily Workbench* (v0.7.2). 2026-12-30. [GitHub 仓库](https://github.com/GuoqingZhang99/daily-workbench)

引用时注明实际查看的版本或提交标识。机器可读信息见 [CITATION.cff](CITATION.cff)。

本项目采用[非商业参考许可](LICENSE)，仅供个人非商业学习、评估与参考，未采用开源许可。允许查看、克隆、拉取、下载并在本机运行，请保留许可和声明。未经另行授权，不得商用、再分发、制作衍生作品、复制集成到其他项目或提供托管服务。适用法律与 GitHub 服务条款授予的权利保留。[第三方素材](THIRD_PARTY_NOTICES.md)按各自许可使用。
