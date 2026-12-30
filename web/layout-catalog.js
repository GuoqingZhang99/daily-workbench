// One registry for navigation, templates and acceptance tests. View-specific
// commands point to existing controls; none may implement a task mutation.
export const layouts=Object.freeze([
 {id:'atlas',name:'总台',family:'atlas',special:'今日任务、项目、日程与收集分区',
   commands:[['分区布局','[data-atlas="layout"]','layout'],['任务筛选与排序','[data-atlas="filter"]','settings'],['当日反馈','#feedback','feedback']]},
 {id:'tree',name:'大纲',family:'task',special:'展开目标、规划、项目和行动',
   commands:[['全部展开','[data-tv="expand"]','down'],['全部折叠','[data-tv="collapse"]','up'],['层级显示','[data-tv="columns"]','settings']]},
 {id:'ledger',name:'表格',family:'task',special:'就地编辑任务，批量安排日期',
   commands:[['显示表格列','[data-tv="columns"]','layout'],['批量排期','[data-tv="batch"]','calendar'],['搜索与筛选','[data-tv="filter"]','search']]},
 {id:'week',name:'排期',family:'week',special:'按今日空档安排任务',
   commands:[['排期显示设置','[data-week="settings"]','settings'],['按项目筛选','[data-week="filter"]','folder'],['打开周排期','#calendar/planner','calendar']]},
 {id:'digest',name:'事务',family:'atlas',special:'按状态推进任务与处理反馈',
   commands:[['筛选事务','[data-atlas="filter"]','settings'],['逾期事务','[data-atlas="tab:late"]','clock'],['反馈收件箱','#feedback','feedback']]},
 {id:'matrix',name:'象限',family:'strategy',special:'按重要性与紧急程度做决定',
   commands:[['四象限','[data-sv="mode"][data-id="matrix"]','layout'],['切换清单','[data-sv="mode"][data-id="list"]','list'],['筛选与显示','[data-sv="filter"]','settings']]},
 {id:'timeline',name:'周进度',family:'strategy',special:'从一周进度查看关联项目与任务',
   commands:[['展开或收起甘特图','[data-sv="expand"]','chart'],['切换项目排列','[data-sv="sort"]','list'],['周进度设置','[data-sv="filter"]','settings']]},
 {id:'daily',name:'精排',family:'atlas',special:'在紧凑清单中浏览当天和本周',
   commands:[['切换行距','[data-atlas="density"]','list'],['本周任务','[data-atlas="tab:week"]','calendar'],['分区布局','[data-atlas="layout"]','layout']]}
]);
export const homes=layouts.map(({id,name,special})=>[id,name,special]);
export const layoutById=new Map(layouts.map(x=>[x.id,x]));

// Native dialogs keep the rest of the document inert but Tab can still
// escape to browser chrome. Loop only at the actual ends of an open menu.
export function cycleMenuFocus(event){
  if(event.key!=='Tab'||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey)return;
  const items=[...event.currentTarget.querySelectorAll('button:enabled,a[href]')]
    .filter(el=>el.tabIndex>=0&&el.getClientRects().length&&!el.closest('[inert]'));
  const first=items[0],last=items.at(-1);
  if(event.target!==(event.shiftKey?first:last))return;
  event.preventDefault();
  (event.shiftKey?last:first).focus();
}

// A sidebar page owns the address bar while open. Keep the underlying layout
// in this history entry only, without changing the user's saved preference.
export function layoutAtAddress(hash=location.hash,state=history.state){
  const key=hash.slice(1);
  if(layoutById.has(key))return key;
  return layoutById.has(state?.deskLayout)?state.deskLayout:'atlas';
}
// Reviewed for every layout. Short names are also used by the matrix tests.
export const sharedActions=Object.freeze({
 stages:'行内状态',sort:'按项目与状态排序',focus:'专注与任务状态独立',remarks:'待办和日程悬停详情',
 schedule:'拖放排期与冲突预览',reorder:'清单内拖动排序',rail:'可编辑常驻导航',menu:'独立模板菜单',
 quick:'五个公共快捷入口',workspace:'统一数据与操作'
});
