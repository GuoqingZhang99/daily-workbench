// Only fictional input is accepted. Callers own the workspace lock, file
// staging and the outer transaction. This module never locates a data folder.
import {clockMinutes,day,offset,uid} from './domain.mjs';
import {asQuadrant} from '../web/task-state.js';

export const starterDay='2026-12-27';
const ensure=(ok,message)=>{if(!ok)throw new Error(message)};

// execute() and bodyChange() each normally own a transaction. Keep those
// command boundaries as savepoints inside one all-or-nothing import.
export const exampleStoreClass=Store=>class ImportStore extends Store{
  completedOn=new Map();
  transaction(fn,dry=false){
    if(!this.db.isTransaction)return super.transaction(fn,dry);
    this.db.exec('SAVEPOINT example_command');
    try{
      const result=fn();
      if(dry)this.db.exec('ROLLBACK TO example_command');
      this.db.exec('RELEASE example_command');
      return result;
    }catch(error){
      this.db.exec('ROLLBACK TO example_command; RELEASE example_command');
      throw error;
    }
  }
  record(id,op,description,context={}){
    // Preserve the real write timestamp. Reports use this separate effective
    // day for the sample's completed tasks, including the preceding week.
    if(op==='state'&&context.state==='done'&&this.completedOn.has(id)){
      context={...context,when:this.completedOn.get(id)};
    }
    return super.record(id,op,description,context);
  }
};

export function importExample(s,sample,today){
  ensure(s.db.isTransaction&&s.epoch()===0&&!s.get('SELECT 1 FROM item LIMIT 1'),'仅可向全新工作区写入示例。');
  const {goals,plans,projects,tasks,notes,feedback,books,slots}=sample;
  const counts={goal:goals.length,plan:plans.length,project:projects.length,task:tasks.length,
    note:notes.length,feedback:feedback.length,book:books.length,life:slots.filter(x=>x.google).length};
  ensure(Object.values(counts).join(',')==='4,6,12,76,13,8,4,1'&&slots.length===9,'示例范围已变化，请重新检查。');
  const shift=(Date.parse(day(today))-Date.parse(day(sample.today)))/86400000;
  const date=value=>offset(value,shift);
  const ids=Object.create(null);
  const save=actions=>s.execute({requestId:uid(),base:s.epoch(),actions}).result;
  function create(key,kind,title,options={},stage){
    ensure(!ids[key],'示例标识重复。');
    const actions=[{op:'create',kind,title,...options}];
    if(stage)actions.push({op:'task-stage',id:'$0',stage});
    return ids[key]=save(actions)[0].id;
  }
  for(const g of [...goals].reverse())create(g.id,'goal',g.title);
  for(const p of [...plans].reverse())create(p.id,'plan',p.title,{parent:ids[p.goalId]});
  for(const p of [...projects].reverse()){
    const start=tasks.filter(t=>t.projectId===p.id).map(t=>t.date).sort()[0];
    create(p.id,'project',p.title,{parent:ids[p.planId],start:date(start),due:date(p.due),
      state:{进行中:'active',等待:'paused',待启动:'planned'}[p.state],details:{estimate:p.total}});
  }
  for(const t of [...tasks].reverse()){
    const id=create(t.id,'task',t.title,{parent:ids[t.projectId],priority:t.priority,
      due:t.due?date(t.due):null,state:t.state==='进行中'?'doing':'open',
      details:{estimate:t.minutes,summary:t.note,quadrant:asQuadrant(t)}},t.state==='等待'?'question':undefined);
    if(t.done)s.completedOn.set(id,date(t.date));
  }
  for(const t of tasks)save([{op:'commit',unit:'day',id:ids[t.id],day:date(t.date)}]);
  for(const b of [...books].reverse())create(b.id,'book',b.title,{state:'reading',links:[ids[b.projectId]],
    details:{position:b.page,pages:b.pages,unit:'页'}});
  for(const n of [...notes].reverse()){
    const id=create(n.id,'note',n.title,{links:[ids[n.projectId]],
      details:{on:date(n.date),summary:n.body,source:'工作台示例'}});
    s.bodies.save(id,n.body,null);
  }
  for(const f of [...feedback].reverse())create(f.id,'feedback',f.title,{
    links:[ids[f.projectId]],state:f.status==='跟进中'?'following':'inbox',
    details:{received:date(f.date),from:f.from,summary:f.body,private:false}
  });
  for(const slot of slots){
    const target=slot.google?create('local-event','life',slot.title,{
      details:{on:date(slot.date),category:'示例活动',summary:'本机示例排期，未读取或写入外部日历。'}
    }):ids[slot.taskId||slot.sourceId];
    ensure(target,'时间块缺少对应记录。');
    ids[slot.id]=save([{op:'slot',target,day:date(slot.date),time:slot.start,
      minutes:clockMinutes(slot.end)-clockMinutes(slot.start)}])[0].id;
  }
  save([{op:'baseline',unit:'day',day:today}]);
  for(const [id] of [...s.completedOn].sort((a,b)=>a[1].localeCompare(b[1]))){
    save([{op:'task-stage',id,rev:s.item(id).rev,stage:'done',reason:'工作台示例'}]);
  }
  for(const p of projects){
    const source=notes.find(n=>n.projectId===p.id&&n.title===p.source);
    const [,fact]=save([{op:'next',project:ids[p.id],nextId:ids[p.nextId]},
      {op:'progress',project:ids[p.id],result:p.progress,evidence:p.source,
        source:source?ids[source.id]:null,day:date(p.updated)}]);
    ensure(fact.id===ids[p.id],'进展归属不匹配。');
  }
  const state=s.state(today),report=s.report('day',today);
  for(const [kind,n] of Object.entries(counts))ensure(state.items.filter(i=>i.kind===kind).length===n,'数量不符：'+kind);
  ensure(state.slots.length===slots.length&&state.progress.length===projects.length&&
    state.commitments.length===tasks.length&&state.bodies.length===notes.length&&
    state.activities.length===0&&report.minutes===0&&report.original.length===16&&report.actual.length===4,
    '导入后的安排、正文或复盘统计不符。');
  for(const when of new Set(s.completedOn.values())){
    const actual=new Set(s.report('day',when).actual);
    const expected=[...s.completedOn].filter(([,d])=>d===when);
    ensure(actual.size===expected.length&&expected.every(([id])=>actual.has(id)),'历史完成日不符：'+when);
  }
  return {sampleDay:sample.today,today,shift,
    workspace:s.workspace,zone:s.zone,importedAt:s.now(),counts,slots:slots.length,
    progress:state.progress.length,completed:s.completedOn.size,completedToday:report.actual.length,ids,version:s.epoch()};
}

// The standalone workshop exercises and the full starter use the same plan.
export function addWorkshopCases(s,{ids,today},clock=()=>{},initialTitle=title=>title){
  ensure(s.db.isTransaction&&ids.g1,'需要先准备基础示例。');
  const date=n=>offset(today,n);
  const save=(...actions)=>s.execute({requestId:uid(),base:s.epoch(),actions}).result;
  const create=(kind,title,fields)=>save({op:'create',kind,title:initialTitle(title),...fields})[0].id;

  clock('16:52:22');
  const plan=create('plan','工作坊现场筹备',{parent:ids.g1,start:date(-3),due:date(7),
    details:{estimate:4,criterion:'开场前完成场地、人员、讲义和设备准备。'}});
  const project=(title,start,due,criterion,estimate=1)=>create('project',title,{
    parent:plan,start:date(start),due:date(due),details:{estimate,criterion}});
  const task=(parent,title,due,estimate,summary)=>create('task',title,{
    parent,priority:2,due:date(due),details:{estimate,summary}});

  const room=project('会场布置',0,3,'确认座位、通道和讲台位置。');
  const seats=task(room,'核对桌椅数量',1,20,'按场地平面图逐排核对，再把结果记为项目进展。');
  save({op:'commit',id:seats,unit:'day',day:date(1)},{op:'next',project:room,nextId:seats});
  const team=project('志愿者排班',-2,5,'签到台和教室入口均有志愿者值班。');
  const entrance=task(team,'确认入口签到人选',2,15,'候选人已经回复，可以指定这条任务为下一步。');
  save({op:'commit',id:entrance,unit:'day',day:date(2)},
    {op:'progress',project:team,result:'四人已确认值班，入口还缺一人。',evidence:'志愿者回执汇总',day:today});

  const print=project('讲义印刷',-1,7,'按最终报名人数交付纸质讲义。');
  const count=task(print,'按报名人数复核印量',3,15,'印量确认单已更新，复核后重新确认进展。');
  const first=create('note','讲义印量确认单',{links:[print],details:{on:today,
    source:'示例 · 工作坊报名统计',summary:'印厂已按 30 份讲义报价。'}});
  save({op:'next',project:print,nextId:count},
    {op:'progress',project:print,result:'印厂已按 30 份讲义报价。',evidence:'印量确认单第一版 · 30 份',source:first,day:today},
    {op:'update',id:first,rev:s.item(first).rev,details:{summary:'第二版报名人数增至 36 人，需要按 36 份重新报价。'}});

  const equipment=project('设备联调',-3,0,'投影与扩声设备测试均通过。');
  const check=task(equipment,'测试投影与麦克风',0,10,'模拟验收记录，仅用于熟悉项目结项。');
  s.completedOn.set(check,today);
  save({op:'task-stage',id:check,rev:s.item(check).rev,stage:'done'},
    {op:'progress',project:equipment,result:'投影画面和扩声音量均已确认。',evidence:'示例设备测试记录',source:check,day:today});
  save({op:'state',id:equipment,rev:s.item(equipment).rev,state:'done',accept:true,reason:'投影与扩声设备测试均通过。'});

  clock('17:04:57');
  const proof=task(print,'校对印刷文件',4,25,'核对定稿的页码和出血，与询价可以同时进行。');
  const quote=task(print,'确认 36 份报价',4,15,'按更新后的 36 份向印厂确认单价和交付时间。');
  const order=task(print,'提交印刷',6,10,'文件和报价都确认后，向印厂提交定稿和印量。');
  save(...[[proof,count],[quote,count],[order,proof],[order,quote]].map(([id,target])=>
    ({op:'link',id,target,role:'depends'})),{op:'update',id:print,details:{estimate:4}});
  clock('17:45:37');
  save({op:'slot',target:proof,day:date(4),time:'10:00',minutes:25},
    {op:'slot',target:quote,day:date(4),time:'10:00',minutes:15,overlap:true});
  return {plan,room,seats,team,entrance,print,first,equipment,check,count,proof,quote,order};
}

// Only the fresh workspace replays these appointments and the two revisions.
// The caller supplies its temporary import clock, then opens a normal Store.
export function importCurrentWorkspace(s,sample,clock=()=>{}){
  // Replay the original title revision within the import transaction.
  // Its ordering determines recent projects and whether a source needs
  // review. Only the objects created below can take part in the revision.
  const original={...sample,slots:sample.slots.map(x=>x.google?{...x,title:x.title+'（示例）'}:x)};
  const base=importExample(s,original,starterDay);
  const workshop=addWorkshopCases(s,base,clock,title=>'示例 · '+title);
  const ids={...base.ids,...workshop};
  const save=(...actions)=>s.execute({requestId:uid(),base:s.epoch(),actions});
  clock('19:50:20');
  save({op:'slot',target:ids.t3,day:starterDay,time:'17:00',minutes:30,overlap:true});
  clock('20:54:37');
  save({op:'slot',target:ids.t88,day:starterDay,time:'22:00',minutes:30});
  for(const [time,state] of [['21:20:24','done'],['21:20:26','open'],['21:20:26','done'],['21:20:27','open']]){
    clock(time);
    save({op:'state',id:ids.count,state});
  }
  clock('21:36:48');
  save(...['plan','room','team','print','equipment','count','check','proof','quote','order','local-event','seats','entrance','first']
    .map(key=>{
      const row=s.item(ids[key]);
      return {op:'update',id:row.id,rev:row.rev,title:row.title.replace(/^示例 · |（示例）$/u,'')};
    }));
  const state=s.state(starterDay),report=s.report('day',starterDay);
  const counts=Object.fromEntries(Object.keys(base.counts).map(kind=>[kind,state.items.filter(i=>i.kind===kind).length]));
  ensure(state.items.length===137&&state.slots.length===13&&state.slots.filter(x=>x.day===starterDay).length===11&&
    state.commitments.length===78&&state.edges.length===30&&state.progress.length===15&&state.bodies.length===13&&
    state.taskUpdates.filter(u=>u.task===ids.count).length===4&&!s.item(ids.print).details.nextId,
    '初始工作区的记录、安排或进展不符。');
  const completed=s.completedOn.size;
  s.completedOn.clear();
  return {...base,ids,counts,slots:state.slots.length,progress:state.progress.length,version:s.epoch(),
    completed,completedToday:report.actual.length};
}
