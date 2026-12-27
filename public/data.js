// Local, fictional, reset-on-refresh fixture. Each frame has its own state.
// The same three open actions, two completions and four blocks in each design.
export function makeDesk(){
  const today='2026-12-26',tomorrow='2026-12-27',yesterday='2026-12-25';
  const projects=[
    {id:'p1',title:'数据工作坊 · 试讲准备',done:2,total:5,next:'补充一组抽样误差例题',progress:'讲义第一版完成，待补例题后试讲。',updated:yesterday,due:'2027-01-02',source:'讲义一版与校对清单',color:'#7960BF'},
    {id:'p2',title:'工作坊报名页',done:1,total:3,next:'检查报名表的手机布局',progress:'桌面版报名流程已跑通。',updated:'2026-12-24',due:'2027-01-06',source:'报名页预览 03',color:'#27866e'},
    {id:'p3',title:'春季阅读计划',done:3,total:8,next:'整理第三章的阅读摘录',progress:'已完成前三章，正在整理笔记。',updated:yesterday,due:'2027-01-13',source:'读书笔记与进度记录',color:'#c47d37'}
  ];
  const tasks=[
    ['t1','补充一组抽样误差例题','p1',today,'10:30',60,3,tomorrow,false,'比较两组样本量，再画出误差变化。'],
    ['t2','检查报名表的手机布局','p2',today,'14:00',40,3,today,false,'检查手机上的提交按钮和必填项提示。'],
    ['t3','整理第三章的阅读摘录','p3',today,'',30,2,'2026-12-31',false,'摘录两段，写下它们在讲义中的用法。'],
    ['t4','校对讲义中的三张图','p1',today,'09:00',45,2,today,true,'已统一图例、轴标签和颜色。'],
    ['t5','整理报名确认邮件文案','p2',today,'',20,1,today,true,'已明确活动时间和参加方式。'],
    ['t6','确认试讲教室','p1',yesterday,'',15,3,yesterday,false,'确认投影和白板是否可用。'],
    ['t7','安排第一次试讲','p1',tomorrow,'09:30',45,2,tomorrow,false,'请两位同学试听，收集第一轮意见。'],
    ['t8','核对报名名单','p2',tomorrow,'',30,2,'2026-12-29',false,'核对重复报名。'],
    ['t9','阅读第四章','p3',tomorrow,'20:00',30,1,'2026-12-31',false,'记录信息层级与视觉节奏。']
  ].map(([id,title,projectId,date,time,minutes,priority,due,done,note])=>({id,title,projectId,date,time,minutes,priority,due,done,note}));
  const slots=[
    ['s1','t4','09:00','09:45'],['s2','t1','10:30','11:30'],['s3','t2','14:00','14:40'],['s4','','19:30','20:00']
  ].map(([id,taskId,start,end])=>{
    const t=tasks.find(x=>x.id===taskId);return {id,taskId,title:t?.title||'信息设计的原则',projectId:t?.projectId||'p3',date:today,start,end,done:!!t?.done}
  });
  const feedback=[
    {id:'f1',from:'体验者 B',title:'报名页的按钮在小屏幕上不够明显',projectId:'p2',body:'手机上输入完成后，键盘盖住了提交按钮。收起键盘才能看到。',status:'待处理'},
    {id:'f2',from:'同事 A',title:'讲义里的抽样过程需要一个直观例子',projectId:'p1',body:'先看两次抽样结果，让大家猜哪一组更可靠，再给公式。',status:'跟进中'}
  ];
  const notes=[
    {id:'n1',title:'试讲清单与练习说明',body:'先让大家猜结论，再展示两组样本的差异。\n\n讲义的第 2 页用一张图说明抽样误差。练习保留两种样本量，让学生先判断，再计算。\n\n试讲前，检查投影上的图例是否足够清晰。',projectId:'p1',date:today},
    {id:'n2',title:'报名页预览记录',body:'桌面浏览器已经可以完成报名。\n\n小屏幕重点检查输入键盘、按钮位置和错误提示。',projectId:'p2',date:yesterday},
    {id:'n3',title:'第三章 · 先提出问题，再画图',body:'先明确读者想比较什么，再安排图例和标签。\n\n同一类信息用一致的颜色。',projectId:'p3',date:yesterday},
    {id:'n4',title:'用彩色小球演示抽样',body:'先抽 5 个，再抽 50 个。把每次结果记在同一条数轴上。',projectId:'p1',date:'2026-12-23'}
  ];
  const books=[
    {id:'b1',title:'信息设计的原则',page:106,pages:288,projectId:'p3'},
    {id:'b2',title:'地图里的故事',page:38,pages:236,projectId:'p3'}
  ];
  const d={today,tasks,projects,slots,feedback,notes,books,project:id=>projects.find(p=>p.id===id)};
  d.toggle=id=>{
    const task=d.tasks.find(x=>x.id===id);if(!task)return;
    task.done=!task.done;
    for(const v of d.slots)if(v.taskId===id)v.done=task.done;
    const p=d.project(task.projectId);
    if(p){
      p.done=Math.max(0,Math.min(p.total,p.done+(task.done?1:-1)));
      if(task.done&&p.next===task.title)p.next=d.tasks.find(x=>x.projectId===p.id&&!x.done)?.title||'确认交付';
      if(!task.done)p.next=task.title;
    }
    return task;
  };
  let seq=10;
  d.addTask=(title,projectId='',date=today)=>{
    if(!String(title).trim())return null;
    const task={id:'t'+seq++,title:String(title).trim(),projectId,date,time:'',minutes:30,priority:2,due:'',done:false,note:''};
    d.tasks.push(task);const p=d.project(projectId);if(p)p.total++;
    return task;
  };
  return d
}
