import {check,uid,day,str,int,clockMinutes,range,offset,isOpen,version,listOf,
  permittedParent,validateDetails,validateItem,labels,states,stateLabel,Problem,isWorkout,trainingStatus} from './domain.mjs';

const cleanDate=s=>s?day(s):null;
const opList=['day','week'];
const checked=(s,id,rev)=>{const i=s.item(id);if(rev!==undefined)version(i,rev);return i};
const openTask=i=>i.kind==='task'&&isOpen(i);
const assertNotTrashed=i=>check(!i.details.trashedAt,'任务已移入回收站，请先恢复',409);
const assertActive=i=>check(!i.archived,'请先恢复已归档的记录');
const activeOf=(s,id,kind)=>{const item=s.item(id);assertActive(item);check(item.kind===kind,'对象类型与操作不匹配');return item};
function parentFor(s,kind,parent){
  if(!parent)return null;
  const k=permittedParent(kind);check(k,'这类对象请使用关联');
  const p=activeOf(s,parent,k);check(isOpen(p),'不能把新工作分配给已结束的上级');
  return p.id;
}
function persist(s,i,op,description,old=i.state){
  validateItem(i);
  const at=s.now();
  const result=s.run('UPDATE item SET parent=?,title=?,state=?,start=?,due=?,priority=?,details=?,updated=?,rev=rev+1,archived=? WHERE id=? AND rev=?',
    i.parent,i.title,i.state,i.start,i.due,i.priority,JSON.stringify(i.details),at,Number(i.archived),i.id,i.rev);
  check(result.changes===1,'另一处已更新该记录。请刷新',409);
  s.record(i.id,op,description,{was:old,state:i.state,parent:i.parent});
  return {id:i.id,rev:i.rev+1};
}
function link(s,src,dst,role='related',remove=false){
  check(['related','supports','depends','responds'].includes(role),'未知的关系');
  let a=s.item(src),b=s.item(dst);
  check(!a.details.trashedAt&&!b.details.trashedAt,'不能更改回收站中任务的关联，请先恢复',409);
  check(src!==dst,'不能关联自身');
  if(!remove){assertActive(a);assertActive(b)}
  if(role==='depends'){
    check(a.kind===b.kind&&['task','project'].includes(a.kind),'前置必须为同类任务或项目');
    // Both relation pickers edit the same edge. Only the dependent task
    // (src) would gain or lose a condition on work already under way.
    if(a.kind==='task'){
      check(isOpen(a)&&a.state!=='doing','进行中、已结束或已归档任务的前置关系只读。');
      check(!s.get("SELECT 1 FROM activity WHERE target=? AND kind='timer' AND end_at IS NULL",src),
        '任务正在专注，结束专注后再调整前置关系。');
      if(a.parent)check(isOpen(s.item(a.parent)),'项目已结束，不能调整任务先后关系。');
    }
    if(!remove)check(!s.get("SELECT 1 FROM edge WHERE src=? AND dst=? AND role='depends'",src,dst),
      '已存在这条先后关系。',409);
    if(!remove)check(!s.get(`WITH RECURSIVE chain(id) AS (
      SELECT ? UNION SELECT e.dst FROM chain c JOIN edge e ON c.id=e.src AND e.role='depends'
    ) SELECT 1 FROM chain WHERE id=?`,dst,src),'这条依赖将形成循环');
  }
  if(role==='responds')check(a.kind==='feedback'&&b.kind==='task','反馈只能由任务跟进');
  if(role==='supports')check(['plan','project','task'].includes(a.kind)&&['goal','plan'].includes(b.kind)&&a.kind!==b.kind&&(remove||a.parent!==b.id),'支持关系无效或已是主归属');
  if(role==='related'&&src>dst)[src,dst]=[dst,src];
  const q=remove?'DELETE FROM edge WHERE src=? AND dst=? AND role=?':'INSERT INTO edge(src,dst,role) VALUES(?,?,?)';
  check(s.run(q,src,dst,role).changes,'该关联不存在',409);
  // The relationship log outlives a record's visibility. A public feedback
  // item can be made private later, so never copy its title to another log.
  const caption=i=>i.details.private?'私密反馈':i.kind==='feedback'?'反馈':i.title;
  s.record(a.id,remove?'unlink':'link',(remove?'移除关联：':'关联：')+caption(a)+' → '+caption(b));
}
function next(s,p,target,text){
  const d=p.details;
  if(target||text)check(isOpen(p),'已关闭或已归档的项目不能指定新的下一步');
  const task=target?s.item(target):null;
  if(task)check(openTask(task)&&task.parent===p.id,'下一步必须属于该项目，且尚未完成');
  const before=d.nextId?s.item(d.nextId).title:d.nextText||'未指定';
  d.nextId=task?.id||null;
  d.nextText=task?'':str(text,400);
  return persist(s,p,'next',p.title+' · 下一步：'+before+' → '+(task?.title||d.nextText||'待补充'));
}
function removeNext(s,t,oldParent){
  if(!oldParent||t.kind!=='task')return;
  const p=s.item(oldParent);
  if(p.details.nextId===t.id&&(!openTask(t)||t.parent!==oldParent))next(s,p,null,'');
}
// Resolve legacy status before changing the saved day. Confirm a plan on
// the same life record; appointments, links and activity logs stay separate.
function saveTraining(s,details,requested,prior){
  if(!isWorkout({kind:'life',details})){
    check(requested===undefined,'请为健身训练填写训练时长后设置训练状态');
    return;
  }
  const today=s.today();
  const previous=prior&&(prior.details.trainingStatus??trainingStatus({...prior,archived:false},today,s.zone));
  details.trainingStatus=requested??previous??(details.on>today?'planned':'completed');
  if(details.trainingStatus==='completed'){
    check(day(details.on)<=today,'已练日期不能在未来，请先保存训练计划');
    if(previous==='planned'){
      assertActive(prior);
      details.trainingPlan??={on:prior.details.on,trainingMinutes:prior.details.trainingMinutes};
    }
  }
}
function create(s,a,actor){
  const kind=str(a.kind,20,true);
  check(Object.hasOwn(states,kind),'未知的记录类型');
  const title=str(a.title,240,true);
  const details=validateDetails(kind,a.details||{},true,actor);
  if(kind==='note'&&details.excerpt)s.bodies.validateExcerpt(details.excerpt,a.links);
  if(kind==='feedback')details.received??=s.today();
  if(['note','life'].includes(kind))details.on??=s.today();
  if(kind==='life')saveTraining(s,details,details.trainingStatus);
  const p=parentFor(s,kind,a.parent);
  // A task may inherit the parent's quadrant. Its deadline is always independent.
  if(kind==='task'&&p&&!Object.hasOwn(details,'quadrant')){
    const quadrant=s.item(p).details.quadrant;
    if(quadrant)details.quadrant=quadrant;
  }
  const row={kind,title,parent:p,start:cleanDate(a.start),due:cleanDate(a.due),state:a.state||states[kind][0],details};
  validateItem(row);
  check(!['done','closed','cancelled'].includes(row.state),'先新建，再通过状态操作完成或关闭');
  const id=uid(),now=s.now(),priority=int(a.priority??0,0,3);
  s.run('INSERT INTO item(id,kind,title,parent,start,due,state,priority,details,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    id,kind,title,p,row.start,row.due,row.state,priority,JSON.stringify(details),now,now);
  s.record(id,'create','新建'+labels[kind]+'「'+title+'」'+(p?'，归入「'+s.item(p).title+'」':'')+(row.due?'，期限 '+row.due:'')+
    (priority?'，优先级 '+['','低','中','高'][priority]:''),{state:row.state,parent:p});
  for(const dst of listOf(a.links||[]))link(s,id,dst);
  return {id,rev:1};
}
function checkPredecessors(s,id) {
  const blocked=s.get("SELECT i.title FROM edge e JOIN item i ON i.id=e.dst WHERE e.src=? AND e.role='depends' AND i.state NOT IN ('done','cancelled') AND json_extract(i.details,'$.trashedAt') IS NULL LIMIT 1",id);
  check(!blocked,'被前置项阻塞：'+(blocked?.title||''));
}
function guardReactivation(s,i,a){
  if(i.archived||i.state==='cancelled'||(a.allowOverlap===true&&s.actor==='manual'))return;
  const clashes=s.all(`SELECT old.day, old.time, t.title,old.minutes,other.time AS otherTime,other.minutes AS otherMinutes
    FROM slot old JOIN slot other ON old.day=other.day AND old.target<>other.target
    JOIN item t ON t.id=other.target
    WHERE old.target=? AND old.day>=? AND t.archived=0 AND t.state<>'cancelled'`,i.id,s.today())
    .filter(c=>clockMinutes(c.time)<clockMinutes(c.otherTime)+c.otherMinutes&&clockMinutes(c.otherTime)<clockMinutes(c.time)+c.minutes);
  if(clashes.length)throw new Problem('恢复后以下安排会重叠：'+clashes.map(c=>c.day+' '+c.time+' 与「'+c.title+'」').join('、'),422,{restoring:true});
}
function followupStatus(s,id){
  const actions=s.all(`SELECT t.state,t.archived FROM edge e JOIN item t ON t.id=e.dst
    WHERE e.src=? AND e.role='responds' AND json_extract(t.details,'$.trashedAt') IS NULL`,id);
  return {waiting:actions.some(x=>!x.archived&&!['done','cancelled'].includes(x.state)),
    completed:actions.some(x=>x.state==='done')};
}
function reviewFollowups(s,feedback){
  if(feedback.archived||!['following','verify'].includes(feedback.state))return;
  const {waiting,completed}=followupStatus(s,feedback.id);
  const ready=!waiting&&completed;
  const before=feedback.state,after=ready?'verify':'following';
  if(before===after)return;
  feedback.state=after;
  persist(s,feedback,'feedback-check',ready?'跟进行动已处理，反馈待验证':'跟进行动发生变化，反馈继续跟进',before);
}
function taskFollowups(s,id){
  for(const row of s.all("SELECT src FROM edge WHERE dst=? AND role='responds'",id))reviewFollowups(s,s.item(row.src));
}
// A completed task may have been reopened, moved, or recycled. Require the
// result for this completion in this project, never an earlier confirmation.
function requireTaskResults(s,project){
  const missing=s.get(`SELECT t.title,t.archived FROM item t
    WHERE t.parent=? AND t.kind='task' AND t.state='done'
      AND json_extract(t.details,'$.resultRequired')=1 AND json_extract(t.details,'$.trashedAt') IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM task_result r JOIN journal e ON e.seq=r.seq
        WHERE r.task=t.id AND e.parent=t.parent AND r.completion=(
          SELECT j.seq FROM journal j WHERE j.target=t.id AND j.op='state' AND j.state='done'
          ORDER BY j.seq DESC LIMIT 1
        )
      ) LIMIT 1`,project);
  if(missing)throw new Problem('请先'+(missing.archived?'恢复已归档任务并':'')+'补充任务成果「'+missing.title+'」，再验收项目。');
}
function state(s,i,a,extraStage=''){
  assertActive(i);
  check(i.kind!=='feedback','反馈请使用处置功能');
  const was=i.state;i.state=str(a.state,24,true);
  const oldStage=i.details.stage||'';
  check(i.state!==was||oldStage!==extraStage,'状态没有变化',409);
  if(i.kind==='task'){
    if(extraStage)i.details.stage=extraStage;else delete i.details.stage;
  }
  if(was==='cancelled')guardReactivation(s,i,a);
  check(!s.get('SELECT 1 FROM activity WHERE target=? AND kind=? AND end_at IS NULL',i.id,'timer')||!['done','cancelled'].includes(i.state),'请先结束正在计时的活动');
  if(['done','doing','active'].includes(i.state))checkPredecessors(s,i.id);
  if(i.kind==='project'&&['done','cancelled'].includes(i.state)){
    if(i.state==='done')check(a.accept===true&&str(a.reason,600,true),'结项需要确认验收结果');
    check(!s.get("SELECT id FROM item WHERE parent=? AND kind='task' AND archived=0 AND state NOT IN ('done','cancelled')",i.id),'还有未完成的任务，请先处理');
    if(i.state==='done')requireTaskResults(s,i.id);
    if(i.state==='done')check(!(i.details.milestones||[]).some(m=>!m.completed),'请逐一确认里程碑，或调整交付范围');
    i.details.nextText='';i.details.nextId=null;
  }
  if(['goal','plan'].includes(i.kind)&&['done','cancelled'].includes(i.state))
    check(!s.get("SELECT 1 FROM item WHERE parent=? AND archived=0 AND state NOT IN ('done','cancelled')",i.id),'还有未结项的下级工作，请先完成或重新分配');
  if(isOpen(i)&&i.parent)check(isOpen(s.item(i.parent)),'请先恢复上级项目或重新分配任务');
  removeNext(s,i,i.parent);
  const names={question:'待澄清',backlog:'以后再做'};
  const out=persist(s,i,'state',i.title+' · '+(names[oldStage]||stateLabel[was])+' → '+(names[extraStage]||stateLabel[i.state])+(a.reason?' · '+str(a.reason,600):''),was);
  if(i.kind==='task')taskFollowups(s,i.id);
  return out;
}
function update(s,i,a,actor){
  assertNotTrashed(i);
  const prev=i.parent,changed=[];
  const priorLife=i.kind==='life'?{...i,details:{...i.details}}:null;
  for(const key of ['title','parent','start','due','priority','archived']){
    if(!(key in a))continue;
    if(key==='archived')check(typeof a[key]==='boolean','归档值无效');
    if(key==='parent'&&a.parent===i.parent)continue;
    const value=key==='title'?str(a.title,240,true):key==='parent'?parentFor(s,i.kind,a.parent):key==='priority'?int(a.priority,0,3):key==='archived'?a.archived:cleanDate(a[key]);
    if(value===i[key])continue;
    if(key==='parent'&&value&&s.get("SELECT 1 FROM edge WHERE src=? AND dst=? AND role='supports'",i.id,value))
      link(s,i.id,value,'supports',true);
    if(key==='archived'&&value){
      check(!s.get('SELECT 1 FROM activity WHERE target=? AND kind=? AND end_at IS NULL',i.id,'timer'),'请先停止计时');
      check(!s.get("SELECT 1 FROM item WHERE parent=? AND archived=0 AND state NOT IN ('done','cancelled')",i.id),'还有进行中的下级工作，请先完成或移动它们');
      if(i.kind==='task'){
        const live=s.all('SELECT unit,first FROM commitment WHERE target=? AND active=1',i.id);
        for(const entry of live)commitment(s,i,{unit:entry.unit,day:entry.first,active:false,reason:'任务归档'});
      }
    }
    const fmt=v=>key==='parent'?(v?s.item(v).title:'无'):key==='archived'?(v?'归档':'使用中'):key==='priority'?['未定','低','中','高'][v]:v??'无';
    changed.push(({title:'名称',parent:'归属',start:'开始',due:'期限',priority:'优先级',archived:'归档'})[key]+'：'+fmt(i[key])+' → '+fmt(value));
    i[key]=value;
  }
  if(a.details)for(const [key,v] of Object.entries(validateDetails(i.kind,a.details,false,actor))){
    if(i.details[key]===v)continue;
    changed.push(({phase:'阶段',criterion:'验收标准',summary:'说明',estimate:'预计量',received:'收到日期',checkOn:'复查日',from:'来源',owner:'负责人',pages:'总量',position:'阅读位置',author:'作者',decision:'决定',private:'私密',unit:'单位',source:'出处',on:'记录日',category:'分类',trainingMinutes:'训练时长',trainingStatus:'训练状态',shareable:'可分享摘要',quadrant:'四象限',resultRequired:'成果要求',followUp:'跟进标记'})[key]||key);i.details[key]=v;
  }
  check(changed.length,'没有要保存的改动');
  if(priorLife)saveTraining(s,i.details,a.details?.trainingStatus,priorLife);
  if(a.archived===false&&i.parent&&isOpen(i))check(isOpen(s.item(i.parent)),'请先恢复上级，或将任务移到其他项目');
  if(a.archived===false)guardReactivation(s,i,a);
  removeNext(s,i,prev);
  return persist(s,i,'update',i.title+' · '+changed.join('，'));
}
function activity(s,i,a){
  assertActive(i);
  const type=a.type||'attempt', at=s.now(), when=day(a.day||s.today());
  check(['attempt','follow','reading','start','stop'].includes(type),'活动类型无效');
  let id=uid(),minutes=int(a.minutes??0,0,1440),value=null;
  if(type==='stop'){
    const run=s.get("SELECT * FROM activity WHERE kind='timer' AND target=? AND end_at IS NULL",i.id);
    check(run,'当前项目没有进行中的计时');
    id=run.id;minutes=Math.max(0,Math.round((Date.parse(at)-Date.parse(run.start_at))/60000));
    s.run('UPDATE activity SET end_at=?,minutes=?,note=? WHERE id=?',at,minutes,str(a.note,2000),id);
    s.record(i.id,'stop','结束计时 · '+i.title+' '+minutes+' 分钟');
    return {id};
  }
  if(type==='start'){
    checkPredecessors(s,i.id);
    check(isOpen(i)&&when===s.today(),'请选择未完成的活动，并使用今天的日期');
    check(!s.get("SELECT 1 FROM activity WHERE kind='timer' AND end_at IS NULL"),'已有一项正在计时',409);
  }else{
    check(when<=s.today(),'实际活动日期不能在未来');
    if(minutes)check(!s.get("SELECT 1 FROM activity WHERE kind='timer' AND end_at IS NULL AND target=?",i.id),
      '此项正在计时，可记录进展，请将手动分钟数留空或设为零');
  }
  if(type==='reading'){
    check(i.kind==='book','请选择一本书');
    check(a.backfill===undefined||typeof a.backfill==='boolean','补录标记无效');
    if(a.backfill)check(a.day,'补录阅读需要填写实际日期');
    value=int(a.position,0,1e7);
    const was=i.state,{pages,position=0}=i.details;
    check(!pages||value<=pages,'阅读位置超过总量');
    // A reading belongs to its actual day. Older clients can still enter a
    // sequence of past readings in order, without overwriting a later one.
    const historyOnly=a.backfill||value<position||when<s.today()&&(
      was==='done'||was==='paused'||
      s.get("SELECT 1 FROM activity WHERE target=? AND kind='reading' AND day>? LIMIT 1",i.id,when));
    if(!historyOnly){
      i.details.position=value;
      i.state=pages&&value===pages?'done':'reading';
      if(i.state==='done')check(!s.get("SELECT 1 FROM activity WHERE kind='timer' AND target=? AND end_at IS NULL",i.id),'请先结束正在计时的阅读');
      persist(s,i,'reading',i.title+' · 阅读到 '+value+(i.details.unit||' 页'),was);
    }
  }
  if(type==='follow')check(i.kind==='feedback','请选择反馈');
  const note=str(a.note,2000,type==='follow'||type==='attempt');
  let project=i.kind==='project'?i.id:i.kind==='task'?i.parent:null;
  if(i.kind==='task'&&when<s.today()){
    const row=s.get("SELECT parent FROM journal WHERE target=? AND day<=? AND op IN ('create','update','state') ORDER BY seq DESC LIMIT 1",i.id,when);
    project=row?.parent||null;
  }
  s.run('INSERT INTO activity(id,target,project,kind,day,at,note,minutes,start_at,value) VALUES(?,?,?,?,?,?,?,?,?,?)',id,i.id,project,type==='start'?'timer':type,when,at,note,minutes,type==='start'?at:null,value);
  if(type==='reading')s.run('INSERT INTO reading_unit(activity_id,unit) VALUES(?,?)',id,i.details.unit||'页');
  s.record(i.id,type,({start:'开始计时',follow:'新增跟进',attempt:'记录尝试',reading:'记录阅读'})[type]+' · '+i.title,{parent:project,when});
  return {id};
}
function commitment(s,i,a){
  check(!i.details.trashedAt,'回收站任务不可排期');
  check(i.kind==='task','日周任务计划只计入任务，其他活动可直接排时间块');
  const {unit,first}=range(a.unit,a.day);
  check(opList.includes(unit),'请选择日计划或周计划');
  const active=a.active!==false?1:0;
  if(active)check(openTask(i),'只能安排未完成的任务');
  const found=s.get('SELECT * FROM commitment WHERE unit=? AND first=? AND target=?',unit,first,i.id);
  if((found?.active??0)===active)return {id:i.id,unchanged:true};
  const stamp=s.now();
  s.run(`INSERT INTO commitment(id,unit,first,target,active,joined,changed,reason) VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(unit,first,target) DO UPDATE SET active=excluded.active,changed=excluded.changed,reason=excluded.reason`,
    uid(),unit,first,i.id,active,stamp,stamp,str(a.reason,400));
  const key=unit+':'+first;
  s.record(i.id,'commit',i.title+(active?' · 加入 ':' · 移出 ')+first+(unit==='day'?' 日计划':' 当周计划'),
    {was:active?null:key,state:active?key:null});
  return {id:i.id};
}
function slot(s,a){
  const prev=a.id?s.get('SELECT * FROM slot WHERE id=?',a.id):null;
  if(a.id){check(prev,'时间块已变更',409);if(a.rev!=null)version(prev,a.rev)}
  const id=prev?.id||uid(),i=s.item(prev?.target||a.target);
  assertNotTrashed(i);
  if(a.remove){check(prev,'没有这个时段');s.run('DELETE FROM slot WHERE id=?',id);s.record(i.id,'unslot',i.title+' · 移除 '+prev.day+' '+prev.time+' 安排');return {id}}
  check(isOpen(i),'不能安排已结束的工作');
  check(['task','project','book','life','note'].includes(i.kind),'请安排任务或活动');
  const date=day(a.day),time=str(a.time,5),minutes=int(a.minutes,1,1440),n=clockMinutes(time);
  check(n+minutes<=1440,'跨日安排请分成两段');
  const overlap=s.all("SELECT r.* FROM slot r JOIN item i ON i.id=r.target WHERE r.day=? AND r.id<>? AND i.archived=0 AND i.state<>'cancelled'",date,id).filter(r=>n<clockMinutes(r.time)+r.minutes&&clockMinutes(r.time)<n+minutes);
  // Existing duplicates may be resized or moved apart. Consent to parallel
  // work never permits another start for the same item at the same instant.
  const newStart=prev?.day!==date||prev?.time!==time;
  if(newStart&&overlap.some(r=>r.target===i.id&&r.time===time))
    throw new Problem('同一事项在该时间已有安排，请选择其他事项或时间。',422);
  if(overlap.length&&a.overlap!==true)throw new Problem('所选时间与已有安排重叠，请调整时间或明确允许重叠。',422,{overlap:true});
  s.run(`INSERT INTO slot(id,target,day,time,minutes) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day,time=excluded.time,minutes=excluded.minutes,rev=slot.rev+1`,id,i.id,date,time,minutes);
  s.record(i.id,'slot',i.title+' · '+(prev?prev.day+' '+prev.time+' → ':'安排 ')+date+' '+time+'，'+minutes+' 分钟。期限不变');
  return {id};
}

function freeze(s,a) {
  const {unit,first}=range(a.unit,a.day);
  check(opList.includes(unit),'只为日、周保存期初清单');
  check(!s.get('SELECT 1 FROM baseline WHERE unit=? AND first=?',unit,first),'该周期的原计划已经确认，不可覆盖',409);
  const planned=s.all("SELECT t.id,t.title,t.parent,t.due,t.state FROM commitment c JOIN item t ON t.id=c.target WHERE c.active=1 AND c.unit=? AND c.first=? AND t.archived=0 ORDER BY c.joined",unit,first);
  check(planned.every(i=>!['done','cancelled'].includes(i.state)),'原计划包含已结束的任务，请先移出');
  s.run('INSERT INTO baseline VALUES(?,?,?,?)',unit,first,JSON.stringify(planned),s.now());
  s.record(null,'freeze','确认 '+first+(unit==='week'?' 当周':' 当天')+' 原计划，共 '+planned.length+' 项',{state:unit+':'+first});
  return {first,unit};
}
function taskResult(s,a,actor){
  check(['manual','confirmed','preview'].includes(actor),'请在工作台确认成果',403);
  const task=checked(s,a.id,a.rev);
  assertActive(task);assertNotTrashed(task);
  check(task.kind==='task'&&task.state==='done','请先完成任务，再补充成果。');
  const completion=s.get("SELECT seq,state FROM journal WHERE target=? AND op='state' ORDER BY seq DESC LIMIT 1",task.id);
  check(completion?.state==='done','未找到对应完成记录，请重新核对任务状态。',409);
  const key='state:'+completion.seq;
  if(a.completion!==undefined)check(a.completion===key,'任务已重新完成，请刷新后再补充成果。',409);
  const result=str(a.result,1400,true),evidence=str(a.evidence,800);
  const source=a.source?s.item(a.source):null;
  check(!source||(!source.archived&&!source.details.trashedAt&&!source.details.private&&
    ['note','life','book'].includes(source.kind)),'任务成果只能引用可用的笔记、生活记录或书籍。');
  const hash=source&&s.get('SELECT 1 FROM body WHERE target=?',source.id)?s.bodies.read(source.id).hash:null;
  const description='补充任务成果 · '+task.title;
  const seq=s.record(task.id,'task-result',description,{parent:task.parent,
    effect:[description,result,evidence,source?.title].filter(Boolean).join(' · ')});
  s.run(`INSERT INTO task_result(seq,task,completion,result,evidence,source,source_rev,source_hash)
    VALUES(?,?,?,?,?,?,?,?)`,seq,task.id,completion.seq,result,evidence,source?.id??null,source?.rev??null,hash);
  return {id:task.id,resultId:'result:'+seq,completion:key};
}
function progress(s,a){
  const i=activeOf(s,a.project,'project');
  const id=uid(),result=str(a.result,1400,true),evidence=str(a.evidence,900,true),blocker=str(a.blocker,600);
  const src=a.source?s.item(a.source):null;
  check(!src?.details.private,'私密反馈不能直接公开为依据，请手动写脱敏结论');
  check(!src||!src.archived&&['book','note','life','task'].includes(src.kind),'请从未归档的书籍、笔记、生活记录或任务中选择进展依据');
  const when=day(a.day||s.today());
  check(when<=s.today(),'进展发生日不能在未来');
  const prior=s.get('SELECT effective FROM progress WHERE id=?',i.details.progressId||'');
  const pin=a.current!==false;
  check(!pin||!prior||when>=prior.effective,'旧进展请作为历史补录，不能覆盖较新的结论');
  const sourceHash=src&&s.get('SELECT 1 FROM body WHERE target=?',src.id)?s.bodies.read(src.id).hash:null;
  s.run('INSERT INTO progress VALUES(?,?,?,?,?,?,?,?,?,?,?)',id,i.id,result,evidence,blocker,when,s.now(),s.actor,src?.id||null,src?.rev||null,sourceHash);
  if(pin)i.details.progressId=id;
  return persist(s,i,pin?'progress':'backfill',i.title+(pin?' · 更新进展：':' · 补录：')+result+'，依据：'+evidence);
}
function decide(s,i,a) {
  check(i.kind==='feedback','仅适用于反馈');assertActive(i);
  const was=i.state;
  i.state=a.state||'following';
  Object.assign(i.details,validateDetails(i.kind,{decision:a.decision??i.details.decision??'',checkOn:a.checkOn??i.details.checkOn}));
  if(a.target){
    const t=activeOf(s,a.target,'task');check(!['done','closed'].includes(i.state),'已关闭的反馈不接受新增动作');
    check(openTask(t),'请选择一项未完成的行动');
    i.state='following';
    link(s,i.id,t.id,'responds');
  }
  if(i.state==='verify'){
    const {waiting,completed}=followupStatus(s,i.id);
    check(!waiting,'还有未完成的跟进行动');
    if(was!=='verify'&&!completed)check(s.actor==='manual'&&str(a.note,2000),'未见已完成的关联任务，请填写人工验证依据');
  }
  if(i.state==='closed')check(!s.get("SELECT 1 FROM activity WHERE kind='timer' AND target=? AND end_at IS NULL",i.id),'请先结束正在计时的跟进');
  if(a.note)activity(s,i,{type:'follow',note:a.note});
  if(i.state==='closed')check(str(a.note,2000,true),'关闭时请写明处理结果');
  return persist(s,i,'decide',i.title+' · '+stateLabel[was]+' → '+stateLabel[i.state],was);
}
function repeatTask(s,t,a){
  check(t.kind==='task','只能重复任务');
  assertNotTrashed(t);
  const when=day(a.day);
  const original=t.details;
  const fresh=create(s,{title:t.title,kind:'task',priority:t.priority,parent:t.parent,
    details:{summary:original.summary,estimate:original.estimate||0,quadrant:original.quadrant||'',owner:original.owner,
      ...(original.resultRequired?{resultRequired:true}:{}),...(original.followUp?{followUp:true}:{})}},s.actor);
  const copy=s.item(fresh.id);copy.details.series=t.details.series||t.id;copy.details.occurrence=when;
  check(!s.get("SELECT id FROM item WHERE json_extract(details,'$.series')=? AND json_extract(details,'$.occurrence')=?",copy.details.series,when),'该日已生成过这项重复任务',409);
  persist(s,copy,'repeat','重复到 '+when+'，不沿用完成状态或原截止日');
  for(const q of s.all("SELECT dst FROM edge WHERE src=? AND role='depends'",t.id)){
    const prior=s.item(q.dst);
    if(prior.details.trashedAt||prior.archived&&['done','cancelled'].includes(prior.state))continue;
    link(s,copy.id,q.dst,'depends');
  }
  commitment(s,copy,{unit:'day',day:when});return {id:copy.id,rev:copy.rev+1};
}
function shiftDay(s,a){
  const t=activeOf(s,a.id,'task'),from=day(a.from),to=day(a.to||offset(a.from,1));
  check(from!==to,'请选择新的日期');
  check(!s.get("SELECT 1 FROM activity WHERE target=? AND kind='timer' AND end_at IS NULL",t.id),'该任务正在计时。请先结束计时，再调整日期。',409);
  const inPlan=s.get("SELECT 1 FROM commitment WHERE unit='day' AND first=? AND target=? AND active=1",from,t.id);
  const slots=s.all('SELECT * FROM slot WHERE day=? AND target=?',from,t.id);
  check(inPlan||slots.length,'原日期没有安排这项任务');
  if(inPlan){commitment(s,t,{day:from,unit:'day',active:false,reason:a.reason||'改期至 '+to});commitment(s,t,{day:to,unit:'day'})}
  if(a.moveSlots!==false)for(const r of slots)slot(s,{id:r.id,day:to,time:r.time,minutes:r.minutes,overlap:a.overlap});
  return {id:t.id};
}

function milestone(s,a){
  const p=checked(s,a.project,a.rev);
  check(p.kind==='project'&&isOpen(p),'请先打开进行中的项目');
  const steps=p.details.milestones??=[];
  let m=steps.find(x=>x.id===a.milestone);
  const verb=a.action;
  if(verb==='add'){
    check(steps.length<120,'请为独立阶段另建项目');
    m={id:uid(),title:str(a.title,180,true),due:cleanDate(a.due),criterion:str(a.criterion,600),
      created:s.now(),completed:null,evidence:null};
    steps.push(m)
  }else{
    check(m,'该里程碑已变化，请刷新',409);
    if(verb==='confirm'){
      check(!m.completed,'已经验收',409);
      m.evidence=str(a.evidence,600,true);m.completed=s.now()
    }else if(verb==='reopen'){
      check(m.completed,'尚未验收',409);
      m.previous={completed:m.completed,evidence:m.evidence};
      m.evidence=null;m.completed=null
    }else if(verb==='edit'){
      check(!m.completed,'已通过的里程碑需重开后调整');
      m.title=str(a.title,180,true);m.due=cleanDate(a.due);m.criterion=str(a.criterion,600)
    }else throw new Problem('未知的里程碑动作');
  }
  const action=({add:'添加',confirm:'验收',edit:'调整',reopen:'重开'})[verb];
  return persist(s,p,'milestone',action+'里程碑 · '+m.title+(m.evidence?' · '+m.evidence:''));
}

function recycleTask(s,a,actor){
  check(actor==='manual','只有本人可以将任务移入回收站或恢复',403);
  const i=checked(s,a.id,a.rev);
  check(i.kind==='task','请选择任务');
  check(Number.isSafeInteger(a.rev),'请刷新后再操作',409);
  if(a.op==='task-trash'){
    check(!i.details.trashedAt,'已移入回收站',409);
    check(!s.get("SELECT 1 FROM activity WHERE kind='timer' AND target=? AND end_at IS NULL",i.id),'请先结束这项任务的专注计时');
    const prior={archived:i.archived,wasNext:!!i.parent&&s.item(i.parent).details.nextId===i.id,
      plan:s.all('SELECT id,unit,first,joined,reason FROM commitment WHERE target=? AND active=1',i.id)};
    if(!i.archived)update(s,i,{archived:true},actor);
    const current=s.item(i.id);
    current.details.trashedAt=s.now();current.details.recycle=prior;
    return persist(s,current,'update','移入任务回收站 · '+current.title);
  }
  check(i.details.trashedAt&&i.archived&&i.details.recycle,'任务不在回收站',409);
  const old=i.details.recycle;
  delete i.details.trashedAt;delete i.details.recycle;
  if(old.archived)return persist(s,i,'update','从回收站恢复到归档 · '+i.title);
  const p=i.parent&&s.item(i.parent);
  if(p&&!isOpen(p)&&!['done','cancelled'].includes(i.state))
    check(a.detach===true,'原项目已经结束。请选择恢复为独立任务，或先重新打开项目。',409);
  const out=update(s,i,{archived:false,allowOverlap:a.allowOverlap,...(a.detach?{parent:null}:{})},actor);
  for(const row of old.plan){
    const key=row.unit+':'+row.first;
    const changes=s.run('UPDATE commitment SET active=1,joined=?,changed=?,reason=? WHERE id=? AND target=? AND active=0',
      row.joined,s.now(),row.reason,row.id,i.id).changes;
    if(changes)s.record(i.id,'commit','恢复原计划 · '+i.title+' · '+row.first,{state:key});
  }
  if(!a.detach&&old.wasNext&&p&&isOpen(p)&&!p.details.nextId&&!p.details.nextText&&openTask(i))next(s,p,i.id,'');
  s.record(i.id,'update','从任务回收站恢复 · '+i.title,{parent:i.parent,state:i.state});
  return out;
}

function saveReview(s,a,actor){
  const snapshot=s.report(a.unit,a.day);
  const {unit,first,last}=snapshot;
  check(first<=s.today(),'不能确认未来的复盘');
  if(a.decisions!==undefined){
    check(unit!=='month','月复盘不转入后续计划');
    check(a.reflection==null&&a.followup==null&&a.newAction==null,'请分别提交任务去向和复盘正文');
    const decisions=listOf(a.decisions,60);
    check(decisions.length,'请选择需要处理的任务');
    const candidates=new Map([...snapshot.pending,...snapshot.resolved].map(row=>[row.id,row]));
    const key=unit+':'+first;
    for(const entry of decisions){
      const {id,action}=entry||{};
      check(['carry','skip','undo-skip'].includes(action),'请选择后续安排');
      const undo=action==='undo-skip';
      check(candidates.get(id)?.reason===(undo?'skipped':'pending'),'任务去向已变化，请刷新后再处理',409);
      candidates.delete(id);
      if(action==='carry'){
        const next=range(unit,entry.day);
        check(next.first>last,'请选择后续周期');
        commitment(s,s.item(id),{unit,day:next.first});
      }else{
        // Keep this choice local to the reviewed period. The task, its
        // commitments and every already saved review stay untouched.
        s.record(id,'review-decision',first+' '+(unit==='week'?'周':'日')+'复盘 · '+(undo?'撤回暂不延续':'暂不延续'),
          {state:undo?null:key,was:undo?key:null});
      }
    }
    return {decided:decisions.length};
  }
  const id=uid(),reflection=str(a.reflection,6000,true),followup=str(a.followup,3000);
  const version=s.get('SELECT coalesce(max(version),0)+1 AS n FROM review WHERE unit=? AND first=?',unit,first).n;
  // Capture the reviewed results before creating a follow-up, and store
  // the actual task ID rather than trying to match titles on the next read.
  if(a.newAction!=null){
    const action=a.newAction;
    const created=create(s,{kind:'task',title:action.title,parent:action.parent},actor);
    const task=s.item(created.id),scheduled=action.day?day(action.day):null;
    if(scheduled)commitment(s,task,{unit:'day',day:scheduled});
    snapshot.action={id:task.id,title:task.title,parent:task.parent,day:scheduled};
  }
  s.run('INSERT INTO review VALUES(?,?,?,?,?,?,?,?)',id,unit,first,version,JSON.stringify(snapshot),reflection,followup,s.now());
  s.record(null,'review','确认 '+first+' 复盘 · 第 '+version+' 版');
  return {id,version,...(snapshot.action?{actionId:snapshot.action.id}:{})};
}

export function mutate(s,a,actor){
  switch(a.op){
    case 'create':return create(s,a,actor);
    case 'update':{
      const i=checked(s,a.id,a.rev),result=update(s,i,a,actor);
      if(i.kind==='task'&&'archived' in a)taskFollowups(s,i.id);
      return result;
    }
    case 'state':return state(s,checked(s,a.id,a.rev),a);
    case 'task-flag':{
      check(actor==='manual','标记只能由本人操作',403);
      const i=checked(s,a.id,a.rev);assertActive(i);
      check(i.kind==='task'&&['urgent','important'].includes(a.flag)&&typeof a.value==='boolean','任务标记无效');
      const q=i.details.quadrant;
      let importance=q?['重要紧急','重要不紧急'].includes(q):i.priority===3;
      let urgency=['重要紧急','紧急不重要'].includes(q);
      if(a.flag==='important'){
        if(a.value===importance)return {id:i.id,unchanged:true};
        importance=a.value;
        if(importance){
          if(i.priority!==3)i.details.priorImportancePriority=i.priority;
          i.priority=3;
        }else{
          if(i.priority===3)i.priority=i.details.priorImportancePriority??2;
          delete i.details.priorImportancePriority;
        }
      }else{
        if(a.value===urgency)return {id:i.id,unchanged:true};
        urgency=a.value;
      }
      i.details.quadrant=importance?urgency?'重要紧急':'重要不紧急':urgency?'紧急不重要':'不紧急不重要';
      return persist(s,i,'update',(a.value?'设置':'取消')+(a.flag==='important'?'重要':'紧急')+'标记 · '+i.title);
    }
    case 'task-trash':case 'task-restore':{
      // Re-evaluate once after both archive and recycle flags are final.
      const result=recycleTask(s,a,actor);
      taskFollowups(s,result.id);
      return result;
    }
    case 'task-stage':{
      check(actor==='manual','任务状态菜单仅供本人使用',403);
      const item=checked(s,a.id,a.rev);
      check(item.kind==='task','请选择一项任务');
      const extra=['question','backlog'].includes(a.stage)?a.stage:'';
      const target=extra?'waiting':a.stage;
      check(states.task.includes(target),'无效任务状态');
      return state(s,item,{state:target,allowOverlap:a.allowOverlap,reason:a.reason},extra);
    }
    case 'link':
      link(s,a.id,a.target,a.role,!!a.remove);
      if(a.role==='responds')reviewFollowups(s,s.item(a.id));
      return {id:a.id};
    case 'next':return next(s,activeOf(s,a.project,'project'),a.nextId,a.text);
    case 'progress':return progress(s,a);
    case 'task-result':return taskResult(s,a,actor);
    case 'milestone':check(actor==='manual','里程碑需要本人确认',403);return milestone(s,a);
    case 'activity':return activity(s,s.item(a.id),a);
    case 'decide':return decide(s,s.item(a.id),a);
    case 'slot':return slot(s,a);
    case 'commit':return commitment(s,s.item(a.id),a);
    case 'baseline':return freeze(s,a);
    case 'repeat':return repeatTask(s,s.item(a.id),a);
    case 'defer':return shiftDay(s,a);
    case 'review':return saveReview(s,a,actor);
    default:throw new Problem('不支持的操作');
  }
}
