# Daily Workbench · 日常工作台

**v1.0.0** · [使用指南](docs/USER_GUIDE.md) · [安装要求](REQUIREMENTS.md) · [功能验收](docs/ACCEPTANCE.md) · [版本记录](CHANGELOG.md) · [引用与许可](#引用与许可)

在项目里理清先后顺序，到日历上安排时间。等人回复时，记下何时再查。工作做到一半，留个停点，下次从那里继续。记录保存在本机，笔记正文使用 Markdown。

## 快速开始

已有工作区时，先按[升级步骤](docs/data.md#保留原工作区升级)备份和停止旧服务。首次使用按下面的步骤启动。

使用 **Node.js 22.21.0 或更高版本**。[下载源码 ZIP](https://github.com/gqz04/daily-workbench/archive/refs/heads/main.zip) 并解压，在含 `package.json` 和 `server.mjs` 的目录运行以下命令，无需 `npm install`。

```sh
npm start
```

保持终端开启，在同一台电脑打开[工作台](http://127.0.0.1:43381/)。八套排版和侧栏共用一个工作区。默认目录为 `data/personal/`。程序创建新目录时载入 137 条初始记录，已有目录即使为空也不会补填。

新版默认只启动 `43381`。从旧版升级时，请更新书签和手动安装的 Obsidian 插件。

![总台中的任务、项目进展、并行日程与反馈](public/workbench-preview.svg)

### 保留工作区升级

本页标注当前源码版本。`main` 分支和 [GitHub Releases](https://github.com/gqz04/daily-workbench/releases) 的最新下载版可能不同。

先备份，在原终端按 `Ctrl+C` 停止旧版。在另一文件夹解压新版，用 `node server.mjs --root "原工作区的完整路径"` 打开已有的 `desk.sqlite` 所在目录。重启时沿用同一目录。换电脑时可把[完整备份恢复到新目录](docs/data.md#创建备份并恢复到新目录)。

## 从目标到今天的任务

| 想做什么 | 打开工作台 | 查阅说明 |
| --- | --- | --- |
| 拆解项目，安排一周 | [目标与规划](http://127.0.0.1:43381/#goals) · [项目](http://127.0.0.1:43381/#projects) · [任务](http://127.0.0.1:43381/#tasks) · [周排期](http://127.0.0.1:43381/#calendar/planner) | [目标、项目与计划排期](docs/planning.md) |
| 记录阅读与训练 | [阅读与笔记](http://127.0.0.1:43381/#records/cards) · [健身](http://127.0.0.1:43381/#fitness) | [阅读与笔记、健身](docs/records.md) |
| 从依据变化追到项目 | [全景工作区](http://127.0.0.1:43381/#panorama) · [反馈](http://127.0.0.1:43381/#feedback) · [复盘](http://127.0.0.1:43381/#review) | [反馈、全景工作区与复盘](docs/review.md) |

### 讲义印刷

从[讲义印刷案例](docs/planning.md#讲义印刷)看两项任务如何并行，为什么 25 分钟和 15 分钟的时段合计只占 25 分钟。

### 八套排版

[总台、大纲、表格和排期](docs/operating.md#八套排版)适合查看当天任务的来源、调整归属、批量修改和找空档。事务用来跟进答复，象限比较当天能做多少，周进度检查项目交付，精排集中处理当前任务。

例如[校对一批讲义](docs/review.md#按份跟进和收答复)，可以先在[精排](http://127.0.0.1:43381/#daily)按份生成分项。第七份需要复核，就把这一份交到[事务](http://127.0.0.1:43381/#digest)，登记等谁答复、何时再查。其余各份仍可继续，收到回复后再回到第七份。

## 可选连接

[Google 日历](docs/data.md#连接-google-日历)只读，[本机 Ollama](docs/data.md#连接本机-ollama)按需连接。两者都可关闭。

## 数据与备份

[备份与恢复](docs/data.md#创建备份并恢复到新目录) · [功能验收](docs/ACCEPTANCE.md) · [报告问题](CONTRIBUTING.md)

## 引用与许可

> gqz04. *Daily Workbench* (v1.0.0). 2027-01-01. [GitHub 仓库](https://github.com/gqz04/daily-workbench)

引用时注明实际使用的版本。机器可读信息见 [CITATION.cff](CITATION.cff)。

本项目采用[非商业参考许可](LICENSE)，仅供个人非商业学习、评估与参考，未采用开源许可。允许查看、克隆、拉取、下载并在本机运行，请保留许可和声明。未经另行授权，不得商用、再分发、制作衍生作品、复制集成到其他项目或提供托管服务。适用法律与 GitHub 服务条款授予的权利保留。[第三方素材](THIRD_PARTY_NOTICES.md)按各自许可使用。
