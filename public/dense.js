import {makeDesk as simple} from './data.js';

// Keep archived completions in project progress, but never offer them as a next step.
const isDoneTask=t=>t.done||t.state==='完成'||t.state==='已完成';
export const countsForProgress=t=>!!t&&!t.trashedAt&&!['已取消','已作废'].includes(t.state)&&(!t.archived||isDoneTask(t));
export const isOpenTask=t=>countsForProgress(t)&&!t.private&&!isDoneTask(t);

const sheet=[
 ['p1','l1','数据工作坊 · 试讲准备','讲义第一版完成，待补例题后试讲。','讲义一版与校对清单','2027-01-02','#795cca','补充一组抽样误差例题|确认试讲教室|校对讲义中的三张图|安排第一次试讲|整理学生易错点|整合试讲反馈|排练开场环节|打印试讲练习'],
 ['p2','l1','工作坊报名页','桌面版报名流程已跑通。','报名页预览 03','2027-01-06','#25856d','检查报名表的手机布局|核对报名名单|整理报名确认邮件文案|对齐页面标题|检查无障碍标签|接入人数上限'],
 ['p3','l2','春季阅读计划','读完前三章，正在整理笔记。','阅读记录','2027-01-13','#bf762c','整理第三章的阅读摘录|完成第一章阅读|整理第二章例子|阅读第四章|对照两种图例|写阅读札记|准备共读问题|核对参考书目'],
 ['p4','l3','现场调研分析','收齐第一批材料，正在统一字段。','访谈纪要 04','2027-01-09','#4178bd','合并访谈中的重复标签|检查缺失字段|更新样本清单|复核问卷措辞|画出反馈分布|写阶段结论'],
 ['p5','l3','数据图册修订','方法页已定稿，剩下制图和注释。','图册修改清单','2027-01-11','#b85f81','重排图册第六页|统一数字小数位|补齐图源说明|压缩导出样张|检查灰度对比|交付阅读版'],
 ['p6','l4','每周通讯','周末刊选题已定，等待配图。','通讯草稿 08','2026-12-28','#4b77a0','拟好本周通讯标题|复查文中引用|给本期配图加说明|校正两处数据|预览窄屏版式|完成本周通讯'],
 ['p7','l4','摄影专题','已选出 18 张备选照片。','选片记录','2027-01-15','#897441','挑出三张专题封面|确认拍摄地点|整理拍摄时间|修订图注|确认授权范围|整理作品册'],
 ['p8','l5','家庭出行','路线初定，比较两处住宿。','旅行清单','2027-01-04','#5b9376','核对两条换乘路线|比较住宿地点|补充步行时间|确认出发时间|检查行李清单|汇总预算'],
 ['p9','l5','书房整理','书桌已腾空，准备归档。','物品清单','2027-01-10','#9772c1','归档桌面的纸质资料|测量书架尺寸|归还借阅资料|整理备用线材|清点文具|更新索引'],
 ['p10','l2','知识库迁移','试转完成，正在补全双链。','导入检查表','2027-01-12','#278a96','修复失效的笔记双链|统一文献标签|检查重复文档|合并索引页|复查阅读标记|整理归档目录'],
 ['p11','l6','冬季训练','完成上周三次训练，按周调整。','训练日志','2027-01-24','#bd7754','记录今天的训练量|拟定下周安排|检查装备|整理本周日志|补记训练时长|回看月度变化'],
 ['p12','l6','月末回顾','待归集本月记录。','每周小结','2026-12-31','#716e9e','整理本月未结事项|汇总实际投入|检查原定目标|整理关键决定|列出下月重点|确认本期复盘']
];
export function makeDesk(){
 // BEGIN PERSONAL DESK
 if(typeof window!=='undefined'&&new URLSearchParams(location.search).get('desk')==='1'){
   if(window===window.parent||!window.parent.workbench)throw Error('请从日常工作台打开。');
   const d=window.parent.workbench.mount(window);
   import('./preview-remarks.js').then(({installPreviewRemarks})=>installPreviewRemarks(window,location.pathname.split('/').pop().replace(/\.html$/,''),d));
   return d;
 }
 // END PERSONAL DESK
 const original=simple(),today=original.today;
 const offset=n=>new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10);
 const goals=['完成工作坊交付','建立阅读与知识体系','发布调研与作品','安排家庭与个人生活'].map((title,i)=>({id:'g'+(i+1),title}));
 const plans=[['试讲与报名',1],['春季共读',2],['研究与可视化',3],['内容发布',3],['家庭安排',4],['个人节奏',4]].map(([title,n],i)=>({id:'l'+(i+1),title,goalId:'g'+n}));
 const projects=[],tasks=[],notes=[...original.notes],feedback=original.feedback.map((v,i)=>({...v,date:offset(-i)}));
 const stateNames=['进行中','进行中','进行中','进行中','进行中','等待','进行中','等待','进行中','进行中','进行中','待启动'];
 let c=50;
 const order=['1.0','2.0','3.0','1.2','2.2','4.0','5.0','6.0','7.0','8.0','9.0','10.0','11.0','12.0','4.2','1.6'];
 const reserved={'1.0':1,'2.0':2,'3.0':3,'1.2':4,'2.2':5,'1.1':6,'1.3':7,'2.1':8,'3.3':9};
 // Sample choices, independent of deadlines. Editing a date never changes a flag.
 const urgent=new Set(['1.0','2.0','4.0','5.0','9.0','10.0','11.0']);
 const slots=[];
 for(const [i,[id,planId,title,progress,source,due,color,items]] of sheet.entries()){
   const mark=String(i+1).padStart(2,'0');
   projects.push({id,mark,title,planId,progress,source,updated:offset(-i%5),due,color,state:stateNames[i]});
   items.split('|').forEach((name,j)=>{
     const k=(i+1)+'.'+j,n=reserved[k]||++c,index=order.indexOf(k),prior=original.tasks.find(t=>t.id==='t'+n);
     const done=['1.1','5.3','9.4'].includes(k)?false:index>=0?[3,4,14,15].includes(index):j!==0&&j!==3&&j<=([2,3,2,3,4,2,4,1,3,4,2,0][i]);
     const when=index>=0?today:k==='1.1'||k==='5.3'||k==='9.4'?offset(-1):done?offset(-1-(i+j)%7):offset(1+(j===3?0:(i+j)%6));
     const clock={'1.0':['10:30',60],'2.0':['14:00',40],'1.2':['09:00',45],'1.6':['08:15',30],'4.0':['11:45',30],'5.0':['15:15',40],'6.0':['17:00',30]}[k];
     const task={id:'t'+n,projectId:id,title:name,date:when,time:clock?.[0]||'',minutes:clock?.[1]||prior?.minutes||[15,25,30,45,60][(i+j)%5],
       due:prior?.due||(when<today?when:index>=0&&i%3===0?today:when>today?when:offset(1+i%4)),priority:prior?.priority||(i+j)%3+1,
       state:done?'完成':index===0||index===5?'进行中':i===5||i===7?'等待':'待办',done,note:prior?.note||source+'。'+progress};
     task.important=task.priority===3;
     task.urgent=urgent.has(k);
     tasks.push(task);
     if(j===0)projects[i].nextId=task.id;
     if(clock){
       const minutes=Number(clock[0].slice(0,2))*60+Number(clock[0].slice(-2))+clock[1];
       slots.push({id:'s'+n,title:name,date:today,taskId:task.id,projectId:id,start:clock[0],end:String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0'),done,google:false});
     }
   });
   if(i>=3)notes.push({id:'n'+(i+2),projectId:id,title:source,date:offset(-i%7),body:progress+'\n\n下一步要做的是'+items.split('|')[0]+'。'});
 }
 const ranking=t=>t.date===today?order.indexOf(t.projectId.substring(1)+'.'+sheet.find(x=>x[0]===t.projectId)[7].split('|').indexOf(t.title)):100;
 tasks.sort((a,b)=>ranking(a)-ranking(b)||a.date.localeCompare(b.date));
 const reading=original.books.find(b=>b.id==='b1');
 slots.push({id:'s80',taskId:'',sourceKind:'books',sourceId:reading.id,projectId:reading.projectId,date:today,start:'19:30',end:'20:00',title:reading.title,done:false,google:false},
   {id:'s81',taskId:'',projectId:'',start:'16:00',end:'16:30',title:'线上答疑',date:today,done:false,google:true});
 slots.sort((a,b)=>a.start.localeCompare(b.start));
 for(const [i,[projectId,from,title,body]] of [
    ['p4','研究组','访谈标签存在同义词','先整理同义词表，再比较两个小组的分类。'],
    ['p5','编辑','图例需要区分黑白打印','请用不同线型补充色彩编码。'],
    ['p6','读者','邮件预览标题太长','部分手机上只看到前 14 个字。'],
    ['p3','共读组','第三章的两张图能否对照','两张图使用了不同的横轴，需要单独提醒。'],
    ['p8','家人','换乘时间需要留得更宽松','想要把换乘间隔留到二十分钟。'],
    ['p7','审稿人','图注还缺少拍摄地点','专题第 3、9、11 张图的地点没有标出。']
 ].entries())feedback.push({id:'f'+(i+3),projectId,from,title,body,date:offset(-i%4),status:i%3===1?'跟进中':'待处理'});
 const books=[...original.books,{id:'b3',title:'图形与表达',page:71,pages:240,projectId:'p5'},{id:'b4',title:'访谈方法手册',page:45,pages:193,projectId:'p4'}];
 const d={today,projects,goals,plans,tasks,notes,feedback,books,slots,project:id=>projects.find(x=>x.id===id)};
 d.sync=()=>{
   for(const p of d.projects){
     const all=d.tasks.filter(t=>t.projectId===p.id&&countsForProgress(t));
     p.total=all.length;p.done=all.filter(isDoneTask).length;
     const next=all.find(t=>t.id===p.nextId&&isOpenTask(t))||all.find(isOpenTask);
     p.next=next?.title||(p.total&&p.total===p.done?'确认交付':'暂无可执行项');p.nextId=next?.id||'';
   }
   // Only linked follow-ups change automatically. An inbox or closed decision
   // stays as entered, even when another task changes.
   for(const f of d.feedback){
     if(f.resolved||f.archived||!['跟进中','待验证'].includes(f.status))continue;
     const linked=d.tasks.filter(t=>t.id===f.taskId||t.id===f.link||t.feedbackId===f.id);
     if(!linked.length)continue;
     const remaining=linked.filter(countsForProgress);
     f.status=remaining.length&&remaining.every(isDoneTask)?'待验证':'跟进中';
   }
   for(const x of d.slots){const task=d.tasks.find(t=>t.id===x.taskId);if(task){x.done=isDoneTask(task);x.title=task.title;x.projectId=task.projectId}}
   return d
 };
 d.toggle=id=>{
   const t=d.tasks.find(x=>x.id===id);if(!t)return null;
   t.done=!t.done;t.state=t.done?'完成':'待办';t.completedOn=t.done?today:'';
   d.sync();return t;
 };
 d.addTask=(title,projectId='',date=today)=>{
   if(!String(title).trim())return null;
   const t={id:'t'+(++c),title:String(title).trim(),projectId,date,time:'',minutes:30,priority:2,due:'',done:false,state:'待办',note:''};
   d.tasks.push(t);d.sync();return t;
 };
 if(typeof window!=='undefined')import('./preview-remarks.js').then(({installPreviewRemarks})=>installPreviewRemarks(window,location.pathname.split('/').pop().replace(/\.html$/,''),d));
 return d.sync()
}
