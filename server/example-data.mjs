// Only fictional input is accepted. Callers own the workspace lock, file
// staging and the outer transaction. This module never locates a data folder.
import {clockMinutes,day,offset,uid} from './domain.mjs';
import {asQuadrant} from '../web/task-state.js';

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
    const target=slot.google?create('local-event','life',slot.title+'（示例）',{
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

// Extra cases for a new demonstration workspace. These are intentionally not
// added by the separate one-time import into an existing empty workspace.
export function addWorkshopCases(s,{ids,today}){
  ensure(s.db.isTransaction&&ids.g1,'需要先准备基础示例。');
  const date=n=>offset(today,n);
  const save=(...actions)=>s.execute({requestId:uid(),base:s.epoch(),actions}).result;
  const create=(kind,title,fields)=>save({op:'create',kind,title:'示例 · '+title,...fields})[0].id;
  const plan=create('plan','工作坊现场筹备',{parent:ids.g1});
  const project=(title,start,due,estimate=1)=>create('project',title,{
    parent:plan,start:date(start),due:date(due),details:{estimate}});
  const task=(parent,title,due,estimate=30)=>create('task',title,{
    parent,due:date(due),details:{estimate}});
  const note=(project,title,summary)=>{
    const id=create('note',title,{links:[project],details:{on:today,summary}});
    s.bodies.save(id,summary,null);
    return id;
  };

  const room=project('会场布置',0,4);
  save({op:'next',project:room,nextId:task(room,'核对会场座位',3)});
  const team=project('志愿者排班',0,6);
  task(team,'确认志愿者轮班',4);
  const teamList=note(team,'志愿者值班表','已有六位志愿者确认，可分两班轮值。');
  save({op:'progress',project:team,result:'六位志愿者已确认。',evidence:'志愿者值班表',source:teamList});

  const print=project('讲义印刷',0,8,4);
  const count=task(print,'按报名人数复核印量',4);
  const proof=task(print,'校对印刷文件',5,25);
  const quote=task(print,'确认 36 份报价',5,15);
  const order=task(print,'提交印刷',6);
  const first=note(print,'印量确认单第一版 · 30 份','初稿按三十份核价。');
  save({op:'next',project:print,nextId:count},
    {op:'progress',project:print,result:'印厂已按 30 份讲义报价。',evidence:'印量确认单第一版 · 30 份',source:first},
    {op:'update',id:first,rev:s.item(first).rev,title:'示例 · 最新印量确认单 · 36 份',
      details:{summary:'报名人数增加，按 36 份重新核价。'}});
  s.bodies.save(first,'报名人数增加，按 36 份重新核价。',s.bodies.read(first).hash);
  save(...[[proof,count],[quote,count],[order,proof],[order,quote]].map(([id,target])=>
    ({op:'link',id,target,role:'depends'})),
    {op:'slot',target:proof,day:date(5),time:'10:00',minutes:25},
    {op:'slot',target:quote,day:date(5),time:'10:00',minutes:15,overlap:true});

  const equipment=project('设备联调',-3,0),check=task(equipment,'测试投影与音响',-1);
  s.completedOn.set(check,date(-1));
  save({op:'task-stage',id:check,rev:s.item(check).rev,stage:'done'},
    {op:'progress',project:equipment,result:'投影与音响均通过现场测试。',evidence:'现场联调记录',day:date(-1)});
  save({op:'state',id:equipment,rev:s.item(equipment).rev,state:'done',accept:true,reason:'投影、音响测试通过。'});
  return {plan,room,team,print,equipment,count,proof,quote,order};
}
