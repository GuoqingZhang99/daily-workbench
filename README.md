# Daily Workbench · 日常工作台

Daily Workbench 是一款在本机运行的个人项目管理工具。它把目标、项目、任务和日程放在同一个工作区，让人可以从一次交付追溯到相关材料、投入时间和反馈处理结果。

[下载](https://github.com/gqz04/daily-workbench/releases/latest) · [安装要求](REQUIREMENTS.md) · [使用指南](docs/USER_GUIDE.md) · [功能总览](docs/PRODUCT.md) · [模块手册](docs/MODULES.md)

## 项目与日常工作

| 工作内容 | 功能 |
| --- | --- |
| 项目交付 | [目标与规划](docs/MODULES.md#目标与项目) · [任务依赖](docs/planning.md#先做什么) · [成果与验收](docs/planning.md#从开始专注到项目验收) |
| 时间管理 | [日计划与周计划](docs/planning.md#定下日计划和周计划) · [日历与排期](docs/planning.md#在日历上安排时段) · [周容量](docs/planning.md#这周还排得下吗) |
| 知识与生活 | [阅读与笔记](docs/records.md) · [生活与健身](docs/MODULES.md#阅读与生活) · [全景与领域工作区](docs/MODULES.md#全景与领域工作区) |
| 跟进与回顾 | [反馈处理](docs/review.md) · [分项跟进](docs/review.md#按份跟进和收答复) · [复盘](docs/review.md#复盘并决定下一步) |

## 八种工作视图

同一项任务可以在大纲中确定归属，在日历上分段安排，在精排中记录停点。切换视图时，已保存的任务、时段和办理记录随工作区一起保留。

[总台](docs/MODULES.md#总台) · [大纲](docs/MODULES.md#大纲) · [表格](docs/MODULES.md#表格) · [排期](docs/MODULES.md#排期) · [事务](docs/MODULES.md#事务) · [象限](docs/MODULES.md#象限) · [周进度](docs/MODULES.md#周进度) · [精排](docs/MODULES.md#精排) · [界面概览](public/workbench-preview.svg)

## 数据与集成

任务和日程保存在本机 SQLite 数据库，笔记正文采用 Markdown。日常工作可以离线完成，外部连接按需启用。

[备份与恢复](docs/data.md#创建备份并恢复到新目录) · [Google 日历](docs/data.md#连接-google-日历) · [Obsidian](docs/data.md#用-obsidian-打开正文) · [工作台助手与 MCP](docs/MODULES.md#工作台助手与可选连接) · [常见问题](docs/operating.md#常见问题)

## 项目资料

**v1.0.1** · [发行说明](CHANGELOG.md) · [功能验收](docs/ACCEPTANCE.md) · [问题反馈](CONTRIBUTING.md) · [引用](CITATION.cff) · [非商业参考许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
