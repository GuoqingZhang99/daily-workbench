export const layouts = [
  {
    "id": "atlas",
    "name": "总台",
    "special": "今日任务、项目、日程与收集分区"
  },
  {
    "id": "tree",
    "name": "大纲",
    "special": "展开目标、规划、项目和行动"
  },
  {
    "id": "ledger",
    "name": "表格",
    "special": "就地编辑任务，批量安排日期"
  },
  {
    "id": "week",
    "name": "排期",
    "special": "按今日空档安排任务"
  },
  {
    "id": "digest",
    "name": "事务",
    "special": "按状态推进任务与处理反馈"
  },
  {
    "id": "matrix",
    "name": "象限",
    "special": "按重要性与紧急程度做决定"
  },
  {
    "id": "timeline",
    "name": "周进度",
    "special": "从一周进度查看关联项目与任务"
  },
  {
    "id": "daily",
    "name": "精排",
    "special": "在紧凑清单中浏览当天和本周"
  }
];
export const layoutById = new Map(layouts.map(layout => [layout.id, layout]));
