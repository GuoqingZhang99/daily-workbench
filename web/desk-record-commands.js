// The layout contains display rows, not replaceable database records. In
// particular, a card shows just one of its links and may show a body excerpt.
const collections={goals:'goal',plans:'plan',projects:'project',books:'book',notes:'note',feedback:'feedback'};
const parents={plan:['goalId','goal'],project:['planId','plan']};
const workStates={'进行中':'active','待启动':'planned','筹备':'planned','等待':'paused','暂停':'paused','已完成':'done','已取消':'cancelled'};
const bookStates={'想读':'unread','在读':'reading','暂停':'paused','已完成':'done','已读':'done'};
const feedbackStates={'待处理':'inbox','跟进中':'following','待验证':'verify','已处理':'closed','已关闭':'closed'};
const properties={
  goal:['criterion','estimate'],plan:['criterion','estimate'],
  project:['criterion','estimate','phase','quadrant','checkOn'],
  note:['source'],life:['category','trainingMinutes'],book:['author','pages','unit'],
  feedback:['from','shareable','checkOn']
};
const text=value=>String(value??'').trim();
const changed=(old,row,key)=>Object.hasOwn(row,key)&&old?.[key]!==row[key];
const mapById=rows=>new Map((rows||[]).map(item=>[item.id,item]));
const displayOnly=new Set(['rev','rawState','done','total','archivedDone','updated','confirmed',
  'sourceChanged','mark','color','short','icon']);
// Textareas normalize CRLF to LF. A title-only edit must leave the original
// Markdown bytes and its history alone.
const lines=value=>typeof value==='string'?value.replace(/\r\n?/g,'\n'):value;
const bodyChanged=(old,row)=>changed(old,row,'body')&&!!(old||row.body)&&lines(old?.body)!==lines(row.body);
const addedIds=(old,row,key)=>(row[key]||[]).filter(id=>!old?.[key]?.includes(id));
const valueOf=(labels,value)=>{
  if(Object.hasOwn(labels,value))return labels[value];
  if(Object.values(labels).includes(value))return value;
  throw Error('这种状态暂不支持，请在侧栏详情中处理。');
};

// Only the command assembler can issue aliases. Never interpret a raw layout
// value as an alias, or let a guessed ID expose a hidden source.
function resolver(ctx,after){
  const items=mapById(ctx.state.items);
  const local=new Map();
  for(const [key,kind] of Object.entries({...collections,tasks:'task'})){
    for(const row of after[key]||[])if(!items.has(row.id)){
      local.set(row.id,key==='notes'&&row.kind==='life'?'life':kind);
    }
  }
  return (id,...kinds)=>{
    if(!id||typeof id!=='string'||id.startsWith('$'))throw Error('记录标识无效，请重新打开工作台。');
    const ref=ctx.ref(id);
    if(/^\$\d+$/.test(ref)){
      if(!local.has(id)||kinds.length&&!kinds.includes(local.get(id)))throw Error('新记录的关联类型不匹配。');
      return ref;
    }
    const item=items.get(ref);
    if(!item||item.archived||item.details?.private||item.details?.trashedAt||
       kinds.length&&!kinds.includes(item.kind))throw Error('记录不可用或已设为私密，请在侧栏查看。');
    return ref;
  };
}

function changes(before,after,key){
  const prior=mapById(before[key]),rows=after[key]||[],ids=new Set();
  const pairs=[];
  for(const row of rows){
    if(!row.id||ids.has(row.id)||typeof row.id!=='string'||row.id.startsWith('$'))
      throw Error('记录标识缺失或重复，请重新打开工作台。');
    ids.add(row.id);
    const old=prior.get(row.id);
    // Completing a task can advance its project's revision and change the
    // displayed count while the same dialog is still open. Compare only
    // record edits, including explicit selection of a different next task.
    if(!old||Object.keys(row).some(k=>{
      if(displayOnly.has(k)||k==='next'&&row.nextId)return false;
      if(!Array.isArray(row[k]))return changed(old,row,k);
      return old[k]?.length!==row[k].length||row[k].some((id,i)=>old[k][i]!==id);
    }))pairs.push([old,row]);
  }
  for(const id of prior.keys())if(!ids.has(id))throw Error('工作台不直接删除资料，请到侧栏详情中归档。');
  return pairs;
}

function fields(old,row,kind,item,resolve){
  const patch={},details={};
  const set=(name,to=patch,as=name)=>{
    if(!changed(old,row,name))return;
    const raw=row[name];
    const value=['start','due','checkOn','on','received'].includes(as)?raw||null:
      ['estimate','priority','pages','trainingMinutes'].includes(as)?Number(raw):text(raw);
    const actual=to===patch?item:item?.details;
    if(actual?.[as]!==value)to[as]=value;
  };
  set('title');
  if(['goal','plan','project'].includes(kind)){
    for(const key of ['start','due','priority'])set(key);
    const parent=parents[kind];
    if(parent&&changed(old,row,parent[0])){
      const target=row[parent[0]]?resolve(row[parent[0]],parent[1]):null;
      if(target!==(item?.parent??null))patch.parent=target;
    }
  }
  for(const key of properties[kind])set(key,details);
  set('summary',details);
  if(kind==='feedback'){
    set('body',details,'summary');
    set('date',details,'received');
    if(!row.resolved&&!['已处理','已关闭','closed'].includes(row.status))set('decision',details);
    if(!old)details.private=true;
  }
  if(kind==='note'||kind==='life')set('date',details,'on');
  if(Object.keys(details).length)patch.details=details;
  return patch;
}

// Create parents before children. Leave references to new tasks for recordLinks.
export function recordCommands(before,after,ctx){
  const resolve=resolver(ctx,after),items=mapById(ctx.state.items);
  for(const [key,type] of Object.entries(collections)){
    for(const [old,row] of changes(before,after,key)){
      const kind=type==='note'&&row.kind==='life'?'life':type;
      if(row.kind&&row.kind!==kind||old?.kind&&old.kind!==kind)
        throw Error('暂不支持改变记录类型，请在侧栏处理。');
      if(row.private&&(kind!=='feedback'||old)||row.archived||row.trashedAt||old&&changed(old,row,'private'))
        throw Error('私密与归档设置请在侧栏详情中修改。');
      const item=old?items.get(resolve(row.id,kind)):null;
      if(old?.rev!=null&&old.rev!==item.rev)
        throw Object.assign(Error('记录已变化，请刷新后再修改。'),{code:409});
      if(!old&&items.has(ctx.ref(row.id)))throw Error('记录标识已被使用，请重新打开工作台。');
      const patch=fields(old,row,kind,item,resolve);
      const labels=kind==='book'?bookStates:workStates;
      const state=['goal','plan','project','book'].includes(kind)&&changed(old,row,'state')?
        valueOf(labels,row.state):null;
      const closes=state==='done'||state==='cancelled';
      const read=kind==='book'&&changed(old,row,'page')&&Number(row.page)!==(item?.details.position??0);
      // The home layouts edit the current position. A backward correction
      // is not another reading session. Only the explicit log records a reread.
      const correction=read&&item&&Number(row.page)<(item.details.position??0);
      if(correction)(patch.details??={}).position=Number(row.page);
      if(!old){
        if(!patch.title)throw Error('请先填写记录名称。');
        if(state&&!closes)patch.state=state;
        ctx.register(row.id,ctx.add({op:'create',kind,...patch}));
        if(kind==='feedback')ctx.notice?.('已存入私密反馈，请在侧栏查看。');
      }else if(Object.keys(patch).length){
        ctx.add({op:'update',id:item.id,rev:item.rev,...patch});
      }
      const id=ctx.ref(row.id);
      let current=item?.state;
      if(read){
        const atEnd=Number(row.page)===Number(row.pages)&&Number(row.pages)>0;
        if(correction){
          const desired=atEnd?'done':current==='done'?'reading':current;
          if(desired!==current&&(!state||state===desired)){
            ctx.add({op:'state',id,state:desired});
            current=desired;
          }
        }else{
          ctx.add({op:'activity',id,type:'reading',position:Number(row.page),day:ctx.state.today});
          current=atEnd?'done':'reading';
        }
      }
      if(old&&state&&state!==current&&!closes){
        ctx.add({op:'state',id,state});
      }
      if(['note','life','book'].includes(kind)&&bodyChanged(old,row)){
        if(typeof row.body!=='string')throw Error('正文无效，请重新打开记录。');
        if(old&&ctx.state.bodies?.some(b=>b.target===id)&&!Object.hasOwn(ctx.state.noteBodies||{},id))
          throw Error('工作台未载入完整正文，请从侧栏打开原记录后编辑。');
        if(old&&Object.hasOwn(ctx.state.noteBodies||{},id)&&lines(old.body)!==lines(ctx.state.noteBodies[id]))
          throw Object.assign(Error('正文已变化，请保留草稿并在侧栏查看最新正文。'),{code:409});
        const original=ctx.state.noteBodies?.[id];
        const body=original?.includes('\r\n')?lines(row.body).replace(/\n/g,'\r\n'):row.body;
        ctx.body(row.id,body);
      }
    }
  }
}

function projectActions(old,row,ctx,resolve,tasks,bodies,restored){
  const project=resolve(row.id,'project');
  if(['progress','source','sourceId','blocker'].some(k=>changed(old,row,k)&&text(old?.[k])!==text(row[k]))){
    const result=text(row.progress),evidence=text(row.source);
    if(!result||!evidence)throw Error('请同时填写项目进展和依据，或到侧栏项目详情中确认进展。');
    if(bodies.has(row.sourceId))throw Error('请先保存来源正文，再确认项目进展。');
    const day=changed(old,row,'effective')&&row.effective||changed(old,row,'updated')&&row.updated||ctx.state.today;
    const action={op:'progress',project,result,evidence,day};
    const priorId=ctx.state.items.find(i=>i.id===project)?.details.progressId;
    const priorFact=ctx.state.progress?.find(x=>x.id===priorId);
    const restricted=priorFact?.privateSource||priorFact?.source&&!old?.sourceId;
    if(restricted){
      if(!changed(old,row,'source')||!changed(old,row,'progress'))
        throw Error('原进展依据受限，请在侧栏确认新的结论和依据。');
    }
    const blocker=row.blocker??(restricted?'':priorFact?.blocker);
    if(blocker)action.blocker=blocker;
    if(row.sourceId)action.source=resolve(row.sourceId,'book','note','life','task');
    ctx.add(action);
  }
  // A linked task's displayed title and each project's counts are computed.
  // Finishing or moving the prior task clears its next pointer in the store.
  const nextId=row.nextId||'',prior=old?.nextId||'';
  if(nextId){
    if(nextId!==prior&&!restored.has(nextId))ctx.add({op:'next',project,nextId:resolve(nextId,'task')});
    return;
  }
  const next=text(row.next);
  if(prior){
    const task=tasks.get(prior);
    if(!task||task.projectId!==row.id||task.done||task.archived||task.trashedAt||['完成','已完成','已取消'].includes(task.state))return;
  }
  if(prior||next!==text(old?.next))ctx.add({op:'next',project,text:prior&&row.next===old.next?'':next});
}

function relations(ctx,resolve){
  const related=new Set(),responds=new Set();
  const pair=(a,b)=>a<b?a+'|'+b:b+'|'+a;
  for(const edge of ctx.state.edges||[]){
    if(edge.role==='related')related.add(pair(edge.src,edge.dst));
    if(edge.role==='responds')responds.add(pair(edge.src,edge.dst));
  }
  const link=(from,to,kinds,remove=false)=>{
    const key=pair(ctx.ref(from),ctx.ref(to));
    if(related.has(key)===!remove)return;
    const id=resolve(from),target=resolve(to,...kinds);
    ctx.add({op:'link',id,target,role:'related',...(remove?{remove:true}:{})});
    if(remove)related.delete(key);else related.add(key);
  };
  const follow=(from,to)=>{
    if(responds.has(pair(ctx.ref(from),ctx.ref(to))))return false;
    const id=resolve(from,'feedback'),target=resolve(to,'task'),key=pair(id,target);
    if(id.startsWith('$'))throw Error('新建反馈默认私密，请在侧栏反馈页添加跟进任务。');
    ctx.add({op:'decide',id,target,state:'following'});
    responds.add(key);
    return true;
  };
  return {link,follow};
}

function undoFollowup(row,id,ctx,resolve,prior,tasks){
  const previous=prior.get(row.undoFollowupId);
  const task=resolve(row.undoFollowupId,'task');
  const items=mapById(ctx.state.items),item=items.get(task);
  const responses=ctx.state.edges.filter(e=>e.role==='responds'&&(e.src===id||e.dst===task)&&
    !items.get(e.dst)?.details.trashedAt);
  // An ordinary task deletion also resets the card label in some layouts.
  // Only the explicit undo of a new, unedited, single follow-up can reset it.
  const receipt=ctx.followups?.get(task);
  const original=valueOf(feedbackStates,row.status);
  const stale=()=>{throw Error('跟进任务或关联已变化，无法撤销这次转换。')};
  if(!previous||tasks.has(previous.id)||row.taskId||row.link||row.taskIds?.length||
     item?.rev!==1||item.state!=='open'||responses.length!==1||
     responses[0].src!==id||responses[0].dst!==task)stale();
  if(!ctx.followups){
    // No local creation receipt. Preserve the historical link as in the
    // standalone command API, which only supports inbox rollback.
    if(original!=='inbox')stale();
    ctx.add({op:'decide',id,state:'inbox'});
    return;
  }
  // Only an explicit undo in the creating frame may unlink this exact
  // relation. A normal trip to the recycle bin never removes any links.
  if(!receipt||receipt.id!==id||receipt.state!==original||receipt.taskRev!==item.rev||
      receipt.feedbackRev!==items.get(id)?.rev||items.get(id)?.state!=='following')stale();
  const active=ctx.state.commitments.filter(c=>c.active&&c.target===task).map(c=>c.unit+':'+c.first).sort();
  const slots=ctx.state.slots.filter(s=>s.target===task);
  if(slots.length!==receipt.slots.length||slots.some(s=>!receipt.slots.some(([k,rev])=>s.id===k&&s.rev===rev))||
     active.length!==receipt.commitments.length||active.some((s,i)=>s!==receipt.commitments[i])||
     ctx.state.edges.some(e=>e.role!=='responds'&&(e.src===task||e.dst===task))||
     ctx.state.activities?.some(a=>a.target===task))stale();
  ctx.add({op:'link',id,target:task,role:'responds',remove:true});
  if(original!=='following'){
    const note=original==='closed'||original==='verify'?'撤销新建的跟进任务，恢复此前的反馈状态。':'';
    ctx.add({op:'decide',id,state:original,...(note?{note}:{})});
  }
}

function feedbackAction(old,row,ctx,resolve,linked,taskChanges,prior,tasks){
  if(!old)return;
  if(row.undoFollowupId&&changed(old,row,'undoFollowupId'))
    return undoFollowup(row,resolve(row.id,'feedback'),ctx,resolve,prior,tasks);
  const resolved=changed(old,row,'resolved');
  const status=changed(old,row,'status');
  if(!resolved&&!status)return;
  const state=resolved?(row.resolved?'closed':'inbox'):valueOf(feedbackStates,row.status);
  const id=resolve(row.id,'feedback');
  if(state==='closed'){
    const note=text(row.result||row.note);
    if(!row.decision||!note)throw Error('请到侧栏反馈页填写处置决定和处理结果后关闭。');
    ctx.add({op:'decide',id,state,decision:row.decision,note});
    return;
  }
  // The server recomputes follow-up state from *all* responding tasks.
  const targets=[old.taskId,old.link,...(old.taskIds||[])].filter(Boolean);
  if(linked.has(row.id)||targets.some(t=>taskChanges.has(t)))return;
  if(state==='verify'&&!text(row.note))throw Error('请到侧栏反馈页填写验证依据。');
  ctx.add({op:'decide',id,state,...(row.note?{note:row.note}:{})});
}

// Run after task creation, before scheduled slots and final task transitions.
export function recordLinks(before,after,ctx){
  const resolve=resolver(ctx,after),{link,follow}=relations(ctx,resolve);
  const prior=mapById(before.tasks),tasks=mapById(after.tasks);
  const taskChanges=new Set(),linked=new Set(),bodies=new Set();
  // Undo puts the original task ID back into the projection. task-restore
  // already retains the original edges and restores the next step if free.
  const restored=new Set(ctx.state.items.filter(i=>i.kind==='task'&&i.details.trashedAt&&tasks.has(i.id)&&
    !tasks.get(i.id).trashedAt).map(i=>i.id));
  const respond=(feedback,task)=>{
    if(follow(feedback,task))linked.add(feedback);
  };
  for(const [id,old] of prior){
    const task=tasks.get(id);
    if(!task||['state','done','trashedAt','archived'].some(k=>changed(old,task,k)))taskChanges.add(id);
  }
  for(const t of tasks.values()){
    const old=prior.get(t.id);
    if(restored.has(t.id)){taskChanges.add(t.id);continue}
    if(t.feedbackId&&changed(old,t,'feedbackId'))respond(t.feedbackId,t.id);
    for(const id of addedIds(old,t,'feedbackIds'))respond(id,t.id);
    if(t.sourceId&&changed(old,t,'sourceId')){
      if(['feedback','f'].includes(t.sourceKind))respond(t.sourceId,t.id);
      else link(t.id,t.sourceId,['note','life','book','project']);
    }
    if(t.noteId&&changed(old,t,'noteId'))link(t.id,t.noteId,['note','life']);
    if(t.bookId&&changed(old,t,'bookId'))link(t.id,t.bookId,['book']);
  }
  for(const key of ['notes','books','feedback']){
    for(const [old,row] of changes(before,after,key)){
      if(key!=='feedback'&&bodyChanged(old,row))bodies.add(row.id);
      // A feedback card without a project edge can display its task's
      // parent. Restoring that task does not create a new project edge.
      const inferred=key==='feedback'&&!row.projectIds?.length&&
        row.projectId===tasks.get(row.taskId||row.link)?.projectId;
      if(changed(old,row,'projectId')&&!inferred){
        if(old?.projectId)link(row.id,old.projectId,['project'],true);
        if(row.projectId)link(row.id,row.projectId,['project']);
      }
      for(const id of addedIds(old,row,'projectIds'))link(row.id,id,['project']);
      if(key==='notes'){
        if(row.bookId&&changed(old,row,'bookId'))link(row.id,row.bookId,['book']);
        for(const id of addedIds(old,row,'bookIds'))link(row.id,id,['book']);
      }
      const targets=addedIds(old,row,'taskIds');
      for(const field of ['taskId','link'])if(row[field]&&changed(old,row,field))targets.push(row[field]);
      for(const task of new Set(targets)){
        if(key==='feedback')respond(row.id,task);
        else link(row.id,task,['task']);
      }
      if(key==='feedback')feedbackAction(old,row,ctx,resolve,linked,taskChanges,prior,tasks);
    }
  }
  for(const [old,row] of changes(before,after,'projects'))projectActions(old,row,ctx,resolve,tasks,bodies,restored);
  // Children must finish before a parent can close. The batch version, not
  // a stale per-item revision, protects these deferred state transitions.
  for(const key of ['books','projects','plans','goals']){
    for(const [old,row] of changes(before,after,key)){
      if(!changed(old,row,'state'))continue;
      const state=valueOf(key==='books'?bookStates:workStates,row.state);
      if(!['done','cancelled'].includes(state))continue;
      if(key==='books'&&changed(old,row,'page')&&Number(row.page)===Number(row.pages)&&Number(row.pages)>0)continue;
      const action={op:'state',id:resolve(row.id,collections[key]),state};
      if(key==='projects'&&state==='done'){
        if(row.accept!==true||!text(row.reason))throw Error('请到侧栏项目详情中填写验收结果后结项。');
        Object.assign(action,{accept:true,reason:text(row.reason)});
      }
      if(ctx.finish)ctx.finish(action);else ctx.add(action);
    }
  }
}
