import {stageOf,stages,canArrange} from './task-state.js';
import {changeStage} from './stage-picker.js';
import {availableLinks,canEditPrerequisites} from './project-dependencies.js';
import {goalChild,goalModel} from './goal-model.js';
import {goalChoiceLabel,supportTargets} from './goal-actions.js';
import {nextPicker} from './project-next.js';
import {feedbackProgress} from './feedback-model.js';
import {calendarReader,estimate,plannerContext,inspectSlot,slotCommand,openCalendarSlot} from './planner.js';
import {I,h,btn,iconBtn,mono,labels,kinds,names,priorities,active,shift,monday,fmt,week,stamp,pill,status,ref,empty,panel,meter,ratio,titleOf,membership,projectInfo,option,stateChoices,relationTitles,editorFieldChanged} from './ui.js';
export const field=(label,name,value='',type='text',props='')=>`<label class="field"><span>${label}</span><input type="${type}" name="${name}" value="${h(value)}" ${props}></label>`;
export const area=(label,name,value='',size=3,req='')=>`<label class="field"><span>${label}</span><textarea name="${name}" rows="${size}" ${req}>${h(value)}</textarea></label>`;
export const select=(label,name,opts,value='',props='')=>`<label class="field"><span>${label}</span><select name="${name}" ${props}>${opts.map(([v,t])=>option(v,t,value)).join('')}</select></label>`;
const box=(label,k,on=false,value='1')=>`<label class="checklabel"><input type="checkbox" name="${k}" value="${h(value)}" ${on?'checked':''}><span>${h(label)}</span></label>`;
const brief=t=>'<p class="muted small">'+h(t)+'</p>';
const two=(...x)=>'<div class="columns">'+x.join('')+'</div>';
const projectCaption=item=>'<div class="pj-context" title="'+h(item.title)+'">'+I('project',14)+'<span>'+h(item.title)+'</span></div>';
const dialogIcons={project:'project',progress:'edit',next:'arrow',result:'check',followup:'feedback',milestone:'flag',
  schedule:'calendar',insight:'bars',link:'link',state:'circle',attempt:'clock',task:'circle',confirm:'check'};
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const slotRange=x=>x.time+' – '+clock(+x.time.slice(0,2)*60+ +x.time.slice(3)+x.minutes);

// A deadline or a weekly intention alone does not give a task a day to move.
function scheduledDays(s,id){
  const days=s.commitments.filter(c=>c.target===id&&c.active&&c.unit==='day').map(c=>c.first);
  for(const slot of s.activeSlots)if(slot.target===id)days.push(slot.day);
  return [...new Set(days)].sort();
}

// An explicit "确认并排" applies only to the local appointments on screen.
// An external conflict or a second overlapping block for the same object
// requires a separate choice. Never carry that choice to an edited proposal.
export function schedulePreview(s,google,plan,slot){
  const context=plannerContext(s,google);
  const result=inspectSlot(context,plan,slot);
  const intersections=result.overlaps||[];
  const local=intersections.filter(x=>!x.slot.google);
  const external=intersections.filter(x=>x.slot.google);
  const same=local.some(x=>x.slot.target===plan.target);
  const duplicate=local.some(x=>x.slot.target===plan.target&&x.slot.time===plan.time);
  const parallel=!!plan.target&&!same&&local.length>0;
  const key=JSON.stringify([plan.target,plan.day,plan.time,plan.minutes,
    intersections.map(({slot:x})=>[x.id,x.time,x.minutes,!!x.google])]);
  return {context,result,local,external,same,duplicate,parallel,key};
}

function scheduleForm(app,show,slot,id,date){
  const {s,v}=app,base=s.version;
  const eligible=s.items.filter(t=>active(t)&&['task','project','book','life','note'].includes(t.kind));
  const choices=[['','请选择任务或活动'],...eligible.map(t=>[t.id,t.title])];
  const target=slot?.target||id;
  const length=slot?.minutes||estimate(s.map.get(target))||30;
  let shown,submitting=false;
  show(slot?'调整时段':'安排时间',
    (slot?mono(titleOf(s,target)):select('安排对象','target',choices,target,'required'))+
    field('日期','day',slot?.day||date,'date','required')+
    two(field('开始时间','time',slot?.time||'09:00','time','required'),
        field('分钟','minutes',length,'number','min=1 max=1440 required'))+
    '<div class="pl-preview" data-schedule-preview aria-live="polite"></div>'+
    '<label class="checklabel pl-allow" hidden><input type="checkbox" name="overlap"><span></span></label>'+
    brief('时段不改变任务期限。')+
    (slot?btn('unslot','移除此时段','','text danger',slot.id,'data-slot-rev="'+slot.rev+'"'):''),
    async()=>{
      if(submitting)return false;
      const checkVersion=()=>{
        if(app.s.workspace!==s.workspace||app.s.version!==base)throw Error('工作区已更新，请重新打开时段再确认。');
      };
      const changed=()=>{
        draw();
        throw Error('时段或日历已有变化，请查看最新安排再确认。');
      };
      checkVersion();
      let next=read();
      const {plan,key,mode}=next,allowed=consent.checked;
      if(key!==shown||mode==='loading')changed();
      submitting=true;
      try{
        if(mode==='live'){
          preview.insertAdjacentHTML('beforeend',brief('正在复查 Google 日历忙闲…'));
          const checked=await calendar.recheck(plan.day);
          if(!activeForm())return false;
          checkVersion();
          next=read();
          if(!checked||key!==shown||key!==next.key||allowed!==consent.checked)changed();
        }
        if(next.duplicate)throw Error('同一事项在该时间已有安排，请选择其他事项或时间。');
        if((next.external.length||next.same)&&!allowed)throw Error('请确认重叠安排或调整时间。');
        const command=slotCommand(next.context,plan,slot,next.parallel||allowed);
        await app.execute([command],base);
      }finally{
        submitting=false;
      }
    },'保存',false,s.map.get(target)?.kind==='project'||s.map.get(v.id)?.kind==='project'?'schedule':'');
  const form=document.querySelector('#modal #editor'),fields=form.elements;
  const preview=form.querySelector('[data-schedule-preview]'),submit=form.querySelector('[type=submit]');
  const consent=fields.overlap,approval=consent.closest('label');
  const activeForm=()=>app.v===v&&form.isConnected&&form.closest('dialog')?.open;
  const calendar=calendarReader(app,s,v,()=>{if(activeForm())draw()});
  if(!slot){
    // A deliberate duration change belongs to this booking, even after
    // choosing a different target. Otherwise follow the selected task.
    const targetField=fields.namedItem('target');
    let touched=false;
    fields.minutes.addEventListener('input',()=>{touched=true});
    targetField.addEventListener('change',()=>{
      if(!touched)fields.minutes.value=estimate(s.map.get(targetField.value))||30;
    });
  }
  function candidate(){
    return {target:slot?.target||fields.namedItem('target').value,
      day:fields.day.value,time:fields.time.value,minutes:fields.minutes.valueAsNumber};
  }
  function read(){
    const plan=candidate(),{mode,google}=calendar.get(plan.day);
    const next=schedulePreview(s,google,plan,slot);
    return {...next,plan,mode,key:mode+':'+next.key};
  }
  function draw(){
    const {plan,mode,result,local,external,same,duplicate,parallel,key}=read();
    if(key!==shown)consent.checked=false;
    shown=key;
    const loading=mode==='loading';
    const needsApproval=!!plan.target&&!duplicate&&(!!external.length||same);
    approval.hidden=!needsApproval;
    consent.disabled=!needsApproval;
    consent.required=needsApproval;
    approval.querySelector('span').textContent=external.length
      ?'允许与 Google 日历重叠'+(same?'，并为同一对象重复排期':'')+'，只保存本机时段'
      :'仍要给同一对象安排重叠时段';
    submit.textContent=parallel?'确认并排':'保存';
    submit.disabled=!!(submitting||loading||!plan.target||result.error||result.unchanged||duplicate||needsApproval&&!consent.checked);
    const lines=local.map(({slot:x,minutes})=>'<p>'+slotRange(x)+' · '+h(titleOf(s,x.target))+' · 重叠 '+minutes+' 分钟</p>').join('');
    const googleLines=external.map(({slot:x,minutes})=>'<p>'+slotRange(x)+' · 重叠 '+minutes+' 分钟</p>').join('');
    preview.innerHTML=result.error?brief(result.error):
      (duplicate?'<p class="pl-hot">同一事项在该时间已有安排，请选择其他事项或时间。</p>':'')+
      (lines?'<div class="pl-diff" data-local-overlap><strong>同一时间已有 '+local.length+' 个安排</strong>'+lines+'</div>':'')+
      (googleLines?'<div class="pl-conflicts" data-google-overlap><strong>Google 日历 · 只读</strong>'+googleLines+'</div>':'')+
      (loading?brief('正在检查日历忙闲…'):mode==='failed'||mode==='unavailable'?brief('Google 日历暂不可用，已检查本机安排。'):'');
  }
  form.oninput=draw;
  form.onchange=draw;
  form.addEventListener('desk:submit-end',()=>{if(activeForm())draw()});
  draw();
}

// Only record editors own a draft. Previews, filters and confirmation
// dialogs retain their own exit behavior. The shell already confirms its
// own navigation, so leave programmatic closes and successful saves alone.
function guardRecordEditor(dialog){
  let source;
  const current=()=>dialog.open?dialog.querySelector('form[data-record-editor]'):null;
  const saving=form=>form.querySelector('[type=submit]:disabled');
  const dirty=form=>[...form.elements].some(editorFieldChanged);
  const mayLeave=form=>!saving(form)&&(!dirty(form)||window.confirm(form.dataset.recordEditor+'有未保存的修改。要放弃这些修改吗？'));
  function cancel(event){
    const form=current();
    if(!form||mayLeave(form))return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  dialog.addEventListener('cancel',event=>{
    // A nested task dialog translates Escape into a Back click. Let that
    // click own the decision, just like a direct press on the Back button.
    if(!current()?.querySelector('[data-ta=back]'))cancel(event);
  },true);
  dialog.addEventListener('click',event=>{
    const exit=event.target.closest('[data-do=dismiss],[data-ta=back]');
    if(!exit)return;
    const form=current();
    // A deliberate Cancel keeps its existing action. Task details have
    // always confirmed this button as well as the nested Back action.
    if(form&&!form.hasAttribute('data-task-editor')&&exit.closest('.modal-foot')&&!saving(form))return;
    cancel(event);
  },true);
  function leaving(event){
    const form=current();
    if(!form||!saving(form)&&!dirty(form))return;
    event.preventDefault();
    if(event.type==='beforeunload')event.returnValue=true;
  }
  window.addEventListener('desk:check-drafts',leaving);
  window.addEventListener('beforeunload',leaving);
  // A history step inside the pane changes the hash without unloading it.
  // Restore the same history entry on cancellation, keeping the form alive.
  window.addEventListener('hashchange',event=>{
    const form=current();
    if(!form||event.newURL!==source.url&&mayLeave(form))return;
    event.stopImmediatePropagation();
    if(event.newURL===source.url)return;
    const {key,url,state}=source;
    const restore=()=>history.pushState(state,'',url);
    if(key&&window.navigation.entries().some(entry=>entry.key===key)){
      window.navigation.traverseTo(key).finished.catch(restore);
    }else restore();
  },true);
  return (form,kind)=>{
    form.dataset.recordEditor=labels[kind]||kind;
    if(kind==='task')form.dataset.taskEditor='';
    form.dataset.draftGuard='';
    source={key:window.navigation?.currentEntry?.key,url:location.href,state:history.state};
  };
}

export function editors(app){
 const dlg=document.querySelector('#modal');
 const protectRecord=guardRecordEditor(dlg);
 const {toast,api,execute,navigate}=app;
 const show=(title,content,onSubmit=null,submit='保存',wide=false,variant='')=>{
   dlg.className=wide?'wide':'';
   const icon=dialogIcons[variant];
   dlg.innerHTML=`<form id="editor"${icon?' data-pj="'+h(variant)+'"':''}><div class="modal-head"><h2 id="editor-title">${icon?I(icon,16):''}${h(title)}</h2>${iconBtn('dismiss','close','关闭')}</div>
     <div class="modal-body">${content}</div><div class="form-error" role="alert" hidden></div>
     ${onSubmit?`<div class="modal-foot">${btn('dismiss','取消','','quiet')}<button class="btn primary" type="submit">${h(submit)}</button></div>`:''}</form>`;
   dlg.setAttribute('aria-labelledby','editor-title');
   if(!dlg.open)dlg.showModal();
   const form=dlg.querySelector('form');
   form.onsubmit=async e=>{
     e.preventDefault();if(!onSubmit)return;
     const error=dlg.querySelector('.form-error');error.hidden=true;
     const submitBtn=form.querySelector('[type=submit]');
     if(submitBtn.disabled)return;
     submitBtn.disabled=true;
     try{
       const f=new FormData(form);
       const response=await onSubmit(Object.fromEntries(f),f,form);
       if(response!==false&&form.isConnected)dlg.close()
     }catch(err){error.textContent=err.message;error.hidden=false;error.scrollIntoView({block:'nearest'})}
     finally{
       submitBtn.disabled=false;
       // Some previews change while validating the submission. Reapply the
       // current eligibility after releasing this form's in-flight lock.
       form.dispatchEvent(new Event('desk:submit-end'));
     }
   };
   dlg.querySelector('input:not([type=checkbox],[type=hidden]):enabled,textarea:enabled,select:enabled')?.focus();
 };
 const showRecord=(kind,...args)=>{
   show(...args);
   const form=dlg.querySelector('form');
   protectRecord(form,kind);
   return form;
 };
 const confirm=(title,body,fn,ok='确认',variant='')=>show(title,body,fn,ok,false,variant);
 const choices=(items,first='不关联')=>[...(first!==false?[['',first]]:[]),...items.map(i=>[i.id,i.title])];
 function action(type,id='',el){
   const preview=el?.closest('#peek,.action-list[data-peek-day]');
   const {s,v}=app,i=s.map.get(id),date=preview?.dataset.peekDay||v.date||s.today;
   const base=s.version;
   const save=actions=>execute(actions,base);
   const available=s.byKind.task.filter(active);
   const current=i?.details||{};
   const taskPage=i?.kind==='task'&&(v.name==='tasks'||!!preview);
   const projectPage=v.name==='item'&&s.map.get(v.id)?.kind==='project';
   const revise=(kind,item=null,parent='')=>{
     const editing=!!item,d=item?.details||{},task=kind==='task',fb=kind==='feedback',book=kind==='book',doc=['note','life'].includes(kind),work=['project','plan','goal'].includes(kind),pk={task:'project',project:'plan',plan:'goal'}[kind];
     // A note created at a book begins with an editable citation, even
     // when text has not been highlighted in the reader.
     const fromBook=kind==='note'&&!editing&&s.map.get(parent)?.kind==='book';
     const attribution=book=>book.title+(book.details.position?' · 第 '+book.details.position+' '+(book.details.unit||'页'):'');
     const initialSource=fromBook?attribution(s.map.get(parent)):d.source;
     const html=(editing?'':select('类型','kind',Object.entries(labels),kind))+
       field(task?'要做什么':book?'书名':kind==='project'?'项目名称':'标题','title',item?.title||'','text','required maxlength="240"')+
       (pk?select('所属'+labels[pk],'parent',choices(s.items.filter(x=>x.kind===pk&&(active(x)||x.id===item?.parent))),item?.parent||parent):'')+
       (kind==='project'?field('当前阶段','phase',d.phase):'')+
       (fb?two(field('反馈来源','from',d.from),field('收到日期','received',d.received||s.today,'date','required'))+
       field('复查日期','checkOn',d.checkOn,'date')+box('私密反馈，仅本人可见，不交给助手或插件','private',d.private??true):'')+
       (book?field('作者','author',d.author)+two(field('总量','pages',d.pages||'','number','min="0"'),field('单位','unit',d.unit||'页')):'')+
       (doc?two(field('日期','on',d.on||date,'date','required'),field(kind==='life'?'类别':'来源',kind==='life'?'category':'source',d.category||initialSource)):'')+
       (work||task?two(field('开始日','start',item?.start||'','date'),field('期限','due',item?.due||'','date'))+
         two(select('优先级','priority',priorities.map((n,i)=>[i,n]),item?.priority||0),field(task?'预估（分钟）':kind==='project'?'预定任务数':kind==='goal'?'预定规划数':'预定项目数','estimate',d.estimate||'','number','min="0"')):'')+
       (task?field('负责人','owner',d.owner):'')+
       (task?box('完成后需要成果','resultRequired',!!d.resultRequired):'')+
       (task||kind==='project'?select('四象限','quadrant',[['','未选择'],...['重要紧急','重要不紧急','紧急不重要','不紧急不重要'].map(t=>[t,t])],d.quadrant??(task&&!editing?s.map.get(parent)?.details.quadrant:'')):'')+
       (work?area(kind==='project'?'验收标准':'希望交付什么，如何判断完成','criterion',d.criterion,2,
         kind==='project'?'placeholder="要交付什么，怎样算完成？" maxlength="600"':''):'')+
       area(fb?'反馈内容':doc?'摘要':'补充说明','summary',d.summary,kind==='project'?2:3)+
       (fb?area('可以分享的脱敏摘要','shareable',d.shareable,2):'')+
       (!editing&&!work&&!task?select('关联项目、目标或书籍','related',choices(s.items.filter(x=>['project','goal','book'].includes(x.kind)&&!x.archived&&(x.kind==='book'||active(x)))),parent):'')+
       (task&&!editing?'<div class="row wrap gap">'+box('加入指定日计划','day',v.name==='home')+box('加入该周计划','week')+box('作为项目下一步','next')+'</div>'+
         field(projectPage?'计划日期':'计划日期 · 单独勾选日计划或周计划才会加入','plannedDay',date,'date','required')+'<div id="suggestion"></div>':'')+
       (doc&&!editing?area('Markdown 正文','body','',5)+brief('先保存记录，再单独保存正文。'):'');
     const form=showRecord(kind,editing?'编辑'+labels[kind]:'新建'+labels[kind],html,async o=>{
       const details={};
       for(const key of ['criterion','summary','estimate','owner','quadrant','from','received','checkOn','phase','pages','unit','author','on','source','category','shareable'])if(key in o)details[key]=['estimate','pages'].includes(key)?Number(o[key]):o[key];
       if(fb)details.private=!!o.private;
       if(task&&!!o.resultRequired!==!!d.resultRequired)details.resultRequired=!!o.resultRequired;
       const a={op:editing?'update':'create',title:o.title,details};
       if(editing){a.id=item.id;a.rev=item.rev}else{a.kind=kind;if(o.related)a.links=[o.related]}
       if(pk)a.parent=o.parent||null;
       if(task||work)Object.assign(a,{start:o.start||null,due:o.due||null,priority:Number(o.priority)});
       const acts=[a];
       for(const unit of ['day','week'])if(o[unit])acts.push({op:'commit',id:'$0',day:o.plannedDay||date,unit});
       if(o.next){
        if(!a.parent)throw Error('请先选择所属项目');acts.push({op:'next',project:a.parent,nextId:'$0'})
       }
       const result=await save(acts);
       if(!editing&&o.body){
         const created=result.result[0].id;
         try{await api('/bodies/'+created,'PUT',{text:o.body,hash:null});await app.refresh()}
         catch(e){show('记录已建，正文未保存',brief(e.message)+area('请保留这份草稿','draft',o.body,12));return false}
       }
       if(!editing&&app.openLibrary&&(fromBook||v.name==='records'&&v.id==='cards'&&(book||doc))){
         app.openLibrary(result.result[0].id);
       }else if(!editing&&!task&&v.name!=='item')navigate('item/'+result.result[0].id)
     },editing?'保存修改':'创建',doc,kind==='project'?'project':task&&projectPage?'task':'');
     if(!editing)form.elements.kind.onchange=e=>{
       const title=form.elements.title.value;
       // Switching type carries the title to the replacement form.
       if([...form.elements].some(el=>!['kind','title'].includes(el.name)&&editorFieldChanged(el))&&
          !window.confirm('切换类型会保留标题，放弃其他'+labels[kind]+'修改。要切换吗？')){
         e.target.value=kind;
         return;
       }
       revise(e.target.value);
       dlg.querySelector('[name=title]').value=title
     };
     if(fromBook){
       const source=dlg.querySelector('[name=source]');
       let generated=initialSource;
       dlg.querySelector('[name=related]').onchange=e=>{
         if(source.value!==generated)return;
         const other=s.map.get(e.target.value);
         source.value=generated=other?.kind==='book'?attribution(other):'';
       };
     }
     if(task&&!editing){
       const owner=dlg.querySelector('[name=parent]'),quad=dlg.querySelector('[name=quadrant]');
       const {day,week,plannedDay}=owner.form.elements;
       if(projectPage){
         const syncDay=()=>{
           plannedDay.disabled=!(day.checked||week.checked);
           plannedDay.closest('label').hidden=plannedDay.disabled;
         };
         day.addEventListener('change',syncDay);
         week.addEventListener('change',syncDay);
         syncDay();
       }
       let custom=false;
       quad.onchange=()=>{custom=true};
       owner.onchange=()=>{
         const project=s.map.get(owner.value),area=dlg.querySelector('#suggestion');
         if(!custom)quad.value=project?.details.quadrant||'';
         area.replaceChildren();
         if(!project?.start)return;
         const count=(s.children.get(project.id)||[]).filter(t=>t.kind==='task').length;
         const suggested=shift(project.start,count);
         const warning=suggested<s.today?'，该日已过':project.due&&suggested>project.due?'，已超过项目期限':'';
         const why='以项目开始日为起点，已有 '+count+' 项任务。按每天一项建议排在 '+suggested+warning+'。不修改截止日。';
         area.innerHTML=brief(projectPage?'建议 '+fmt(suggested)+warning:why)+
           '<button type="button" class="btn text">采用建议日期</button>';
         const apply=area.querySelector('button');
         if(projectPage)apply.title=why;
         apply.onclick=()=>{
           plannedDay.value=suggested;
           day.checked=true;
           day.dispatchEvent(new Event('change'));
         }
       };
       owner.onchange();
     }
     dlg.querySelector('[name=title]').focus();
   };
   if(type==='create'){
     let parent=el?.dataset.parent||'';
     if(!parent&&v.name==='records'&&v.id==='cards'&&id==='note'){
       const card=s.map.get(document.querySelector('main [data-lib-editor]')?.dataset.libEditor);
       if(card?.kind==='book'&&!card.archived)parent=card.id;
     }
     return revise(id||'task',null,parent);
   }
   if(type==='edit'&&i?.kind==='feedback'&&el?.dataset?.checkOn==='1'){
     return show('调整复查日',mono(i.title)+field('复查日期','checkOn',current.checkOn,'date')+
       brief('清空日期可取消复查提醒。只改日期，不改变反馈状态或增加跟进次数。'),o=>{
         if((current.checkOn||'')===o.checkOn)throw Error('复查日期没有变化。');
         return save([{op:'update',id,rev:i.rev,details:{checkOn:o.checkOn||null}}]);
       },'保存日期');
   }
   if(type==='edit')return revise(i.kind,i);
   if(type==='focusnote'){
     const running=s.busy?.target===id;
     const other=s.busy&&!running;
     show('为当前任务记笔记',mono(i.title)+
       field('笔记标题','title',i.title.slice(0,195)+' · 过程笔记','text','required maxlength="240"')+
       area('记录这次准备做什么','summary','',2)+
       (running?brief('这项任务已经开始计时。'):other?brief('另有活动正在计时，本次只建笔记。'):box('同时开始计时，投入归入原任务','start',true))+
       brief('自动关联原任务和所属项目。不重复创建任务。'),
       async o=>{
         const links=[id];if(i.parent&&!s.map.get(i.parent)?.archived)links.push(i.parent);
         const a=[{op:'create',kind:'note',title:o.title,links,details:{source:'任务过程',summary:o.summary,on:s.today}}];
         if(o.start)a.push({op:'activity',type:'start',id});
         const r=await save(a);
         navigate('item/'+r.result[0].id)
       },'创建笔记');return
   }
   if(type==='carry'){
     const r=v.report;
     if(!r||r.unit==='month'||r.first>s.today)return;
     const {unit,first:day,pending=[]}=r;
     const decide=decisions=>save([{op:'review',unit,day,decisions}]);
     if(id){
       const action=el.hasAttribute('data-rv-undo')?'undo-skip':el.hasAttribute('data-rv-skip')?'skip':'carry';
       const decision=action==='carry'?{id,action,day:el.dataset.dest}:{id,action};
       return decide([decision]);
     }
     if(!pending.length)return show('没有需要转入的任务',brief('本期任务都已有去向。'));
     const earliest=shift(r.last,1),weekly=unit==='week';
     const when=earliest<s.today?(weekly?monday(s.today):s.today):earliest;
     show('安排未完成事项',brief('仅列出还没有去向的任务。沿用原任务、期限和已有时段。')+
       field(weekly?'加入所选日期所在周的周计划':'加入哪一天的日计划','dest',when,'date','required min="'+earliest+'"')+
       '<div class="checklist">'+pending.map(t=>box(t.title,'items',false,t.id)).join('')+'</div>',(o,f)=>{
         const ids=f.getAll('items');
         if(!ids.length||ids.length>60)throw Error('请选择 1 到 60 项');
         const next=weekly?monday(o.dest):o.dest;
         if(next<earliest)throw Error('请选择后续周期');
         return decide(ids.map(id=>({id,action:'carry',day:next})));
       },'加入后续计划');return
   }
   if(type==='search'){
     show('搜索工作台',field('查找任务、项目、笔记或反馈','query','','search','placeholder="输入标题、项目阶段或摘要"')+'<div id="results"></div>');
     const q=dlg.querySelector('input'),render=()=>{
      const needle=q.value.trim().toLowerCase();
      dlg.querySelector('#results').innerHTML=s.items.filter(t=>[t.title,t.details.phase,t.details.summary].join(' ').toLowerCase().includes(needle)).slice(0,35).map(t=>`<a class="data-row row" href="#item/${t.id}">${I(kinds[t.kind])}<strong class="grow">${h(t.title)}</strong>${pill(labels[t.kind])}</a>`).join('')||empty('无匹配结果')
     };q.oninput=render;render();return;
   }
   if(type==='toggle'){
     const state=i.state==='done'?'open':'done';
     return taskPage?changeStage(app,i,state,base):save([{op:'state',id,rev:i.rev,state}])
   }
   if(type==='archive')return confirm(i.archived?'恢复记录':'归档记录',mono(i.title)+brief('归档会改变默认显示范围，不会把任务标成完成。'),()=>save([{op:'update',id,rev:i.rev,archived:!i.archived}]),'确认',i.kind==='project'?'confirm':'');
   if(type==='state'){
     const states=stateChoices(i);
     const hierarchy=i.kind==='goal'||i.kind==='plan';
     const unfinished=hierarchy?goalModel(s).byId.get(id)?.blocking||[]:[];
     const note=unfinished.length?`<p class="ga-warning" role="status" hidden>请先完成或重新分配 ${unfinished.length} 项直属${i.kind==='goal'?'规划':'项目'}。${
       h(unfinished.slice(0,3).map(child=>child.title).join('、'))}${unfinished.length>3?'等':''}</p>`:'';
     show('更改状态',mono(i.title)+select('状态','state',states.map(k=>[k,i.kind==='task'?stages[k]:names[k]]),i.kind==='task'?stageOf(i):i.state)+note+area(hierarchy?'变更原因或完成结果':'变更原因或项目验收结果','reason','',2),
       o=>taskPage?changeStage(app,i,o.state,base,o.reason):
         save([i.kind==='task'?{op:'task-stage',id,rev:i.rev,stage:o.state,reason:o.reason}:{op:'state',id,rev:i.rev,state:o.state,reason:o.reason,accept:i.kind==='project'&&o.state==='done'}]),'确认状态',false,i.kind==='project'||projectPage?'state':'');
     if(unfinished.length){
       const form=dlg.querySelector('form'),choice=form.elements.state;
       const sync=()=>{
         const blocked=choice.value==='done'||choice.value==='cancelled';
         form.querySelector('.ga-warning').hidden=!blocked;
         form.querySelector('button[type=submit]').disabled=blocked;
       };
       choice.addEventListener('change',sync);
       sync();
     }
     if(i.kind==='project'){
       const {state,reason}=dlg.querySelector('form').elements;
       const sync=()=>{
         reason.required=state.value==='done';
         reason.previousElementSibling.textContent=reason.required?'项目验收结果':'变更原因';
         reason.placeholder=reason.required?'记录已验收的成果':'选填';
       };
       state.addEventListener('change',sync);
       sync();
     }
     return
   }
   if(type==='taskmenu'){
     const schedulable=canArrange(i),project=active(s.map.get(i.parent));
     const inDay=membership(s,id,'day',date),inWeek=membership(s,id,'week',date);
     // A completed task may still belong to a plan. Removing that membership
     // is valid; adding a new one or moving it to another day is not.
     show(i.title,`<div class="action-list"${preview?' data-peek-day="'+h(date)+'"':''}>${btn('state','更改状态','circle','',id)}
     ${schedulable?btn('schedule','安排时段','calendar','',id):''}
     ${schedulable||inDay?btn('putday',inDay?'移出当日计划':'加入 '+fmt(date)+' 日计划','list','',id):''}
     ${schedulable||inWeek?btn('putweek',inWeek?'移出当周计划':'加入当周计划','calendar','',id):''}
     ${schedulable&&project?btn('setnext','作为项目下一步','arrow','',id):''}
     ${schedulable&&s.busy?.target!==id&&scheduledDays(s,id).length?btn('defer','调整计划日期','clock','',id):''}
     ${!i.parent||project?btn('repeat','另建一次执行','plus','',id):''}
     ${btn('edit','编辑任务与期限','edit','',id)}${btn('trashtask','移到回收站','back','danger',id)}</div>`);return
   }
   if(type==='putday'||type==='putweek'){
     const unit=type==='putday'?'day':'week';dlg.close();return save([{op:'commit',id,unit,day:date,active:!membership(s,id,unit,date)}])
   }
   if(type==='setnext'){const proj=s.map.get(i.parent);return confirm('指定项目下一步',projectCaption(proj)+mono(i.title)+(proj.details.nextId||proj.details.nextText?brief('确认后将替换原有的下一步。'):''),()=>save([{op:'next',project:i.parent,nextId:id}]),'确认','next')}
   if(type==='plan'||type==='weekplan'){
     const unit=type==='plan'?'day':'week',d=id||date;
     const list=s.byKind.task.filter(t=>active(t)||membership(s,t.id,unit,d));
     show(unit==='day'?'选择日计划':'选择周计划',brief(fmt(d)+' · 改变计划不会改写已确认的期初清单。')+
      '<div class="checklist">'+(list.map(t=>box(t.title+(active(t)?'':'（已结束）'),'tasks',membership(s,t.id,unit,d),t.id)).join('')||empty('请先建立任务'))+'</div>',
       (o,f)=>{const ids=f.getAll('tasks');const acts=list.filter(t=>ids.includes(t.id)!==membership(s,t.id,unit,d)).map(t=>({op:'commit',id:t.id,active:ids.includes(t.id),unit,day:d}));if(acts.length)return save(acts)});return
   }
   if(type==='freeze')return confirm('确认原计划',brief('保存 '+fmt(id)+' 的'+(el.dataset.unit==='week'?'周':'日')+'计划作为复盘依据。确认后可继续调整安排，原清单保持不变。'),()=>save([{op:'baseline',day:id,unit:el.dataset.unit}]));
   if(type==='defer'||type==='repeat'){
     const repeat=type==='repeat';
     const days=repeat?[]:scheduledDays(s,id);
     if(!repeat&&!days.length)throw Error('这项任务还没有日计划或时段，请先安排。');
     const from=days.find(day=>day>=date)||days.at(-1)||date;
     const selected=repeat?'':select('原日期','from',days.map(day=>[day,day]),from,'required');
     show(repeat?'另建一次执行':'调整计划日期',mono(i.title)+selected+field('新日期','to',shift(from,1),'date','required')+brief(repeat?'会建立一条新任务，并加入该日计划。原任务保持不变。':'移动当天的承诺与时段，保留原截止日期。'),
       o=>save([repeat?{op:'repeat',id,day:o.to}:{op:'defer',id,from:o.from,to:o.to}]));return
   }
   if(type==='schedule'||type==='slotedit'){
     const slot=type==='slotedit'?s.slots.find(r=>r.id===id):null;
     if(type==='slotedit'&&!slot)throw Error('时段已变化，请重新选择。');
     // A due-date preview can belong to a different day than the selected
     // column. Its direct and overflow actions share the same source date.
     if(v.name==='calendar')return openCalendarSlot(app,slot?{prev:slot}:{date,preselect:id});
     return scheduleForm(app,show,slot,id,date);
   }
   if(type==='unslot'){
     const slot=s.slots.find(r=>r.id===id);
     if(!slot||el?.dataset.slotRev&&Number(el.dataset.slotRev)!==slot.rev)throw Error('时段已变化，请重新选择。');
     return confirm('移除此时段',brief('保留任务、期限和计划。'),()=>save([{op:'slot',id,rev:slot.rev,remove:true}]));
   }
   if(type==='nextstep'){
      const picker=nextPicker(s,i);
      show('项目下一步',projectCaption(i)+picker.html+
        '<button type="button" class="btn text pj-manual">改用文字描述</button>'+
        area('自定义行动','text',current.nextText,2,'maxlength="400" placeholder="描述下一步，或留空让工作台推荐"'),
        o=>save([{op:'next',project:id,...o}]),'保存下一步',false,'next');
      const form=dlg.querySelector('form'),task=form.elements.nextId,text=form.elements.text,manual=form.querySelector('.pj-manual');
      picker.bind(form);
      const sync=()=>{text.disabled=!!task.value;text.closest('label').hidden=text.disabled;manual.hidden=!text.disabled};
      task.addEventListener('change',sync);
      manual.onclick=()=>{task.value='';task.dispatchEvent(new Event('change'));text.focus()};
      sync();return
   }
   if(type==='progress'){
     const source=s.map.get(el?.dataset.source);
     const materials=s.items.filter(x=>!x.details.private&&!x.archived&&x.id!==id&&['book','note','life','task'].includes(x.kind));
     if(el?.dataset.source&&!materials.includes(source))throw Error('依据已变化，请重新选择已保存的资料。');
     show('确认项目进展',projectCaption(i)+
       area('已取得的结果','result','',3,'required maxlength="1400" placeholder="写下已经确认的成果"')+
       field('依据','evidence',source?.title||'','text','required placeholder="例如版本号、验收记录或本人确认"')+
       select('引用已有资料','source',choices(materials,'不引用'),source?.id)+
       two(field('发生日期','day',s.today,'date','max="'+s.today+'" required'),field('阻碍','blocker','','text','placeholder="如有，请填写"'))+
       box('只补录历史，不更新当前结论','past'),o=>save([{op:'progress',project:id,...o,current:!o.past}]),'确认并记录',false,'progress');return
   }
   if(type==='link'){
     const task=i.kind==='task',roles=[['related','资料关联']];
     if(task&&!i.archived&&i.state!=='cancelled'){
       if(canEditPrerequisites(s,i))roles.push(['depends','对方是前置任务']);
       roles.push(['after','对方是后续任务']);
     }else if(i.kind==='project')roles.push(['depends','对方是前置条件']);
     const targets=supportTargets(s,i);
     if(goalChild(i)&&!i.archived)roles.push(['supports',i.kind==='plan'?'同时支持另一个目标':'同时支持另一个目标或规划']);
     show('关联已有内容',select('关系','role',roles)+select('关联对象','target',[],'','required'),o=>{
       if(o.role==='supports'&&!targets.some(t=>t.id===o.target))throw Error('请选择尚未支持的有效目标或规划。');
       return save([o.role==='after'?{op:'link',id:o.target,target:id,role:'depends'}:{op:'link',id,role:o.role,target:o.target}]);
     },'保存',false,i.kind==='project'||projectPage?'link':'');
     const {role,target}=dlg.querySelector('form').elements;
     const update=()=>{
       const work=task&&['depends','after'].includes(role.value);
       const items=role.value==='supports'?targets:work?availableLinks(s,i,role.value==='after'?'after':'before'):
         s.items.filter(t=>t.id!==id&&!t.archived&&!t.details.private&&!t.details.trashedAt&&
           (role.value!=='depends'||t.kind==='project'));
       target.innerHTML=option('',items.length?'请选择':'暂无可选对象','')+items.map(x=>{
         if(role.value==='supports')return option(x.id,goalChoiceLabel(s,x),'');
         const prefix=work?(s.map.get(x.parent)?.title||'独立任务'):labels[x.kind];
         return option(x.id,prefix+' · '+x.title,'');
       }).join('');
     };
     role.onchange=update;
     update();
     return;
   }
   if(type==='unlink'){
     const edge=s.edges[Number(id)];return confirm('解除关系',brief('两个对象都将保留。'),()=>save([{op:'link',id:edge.src,target:edge.dst,role:edge.role,remove:true}]))
   }
   if(type==='breakdown'){
     const n=current.estimate,first=i.start,last=i.due;
     if(!first||!last||!n||n>24)return show('按阶段拆分',brief('请先填好开始日、期限和 1 至 24 的预定项目数。')+btn('edit','编辑规划','edit','primary',id));
     const days=(Date.parse(last)-Date.parse(first))/86400000+1;
     if(n>days)return show('无法平均分段',brief('预定项目数量超过天数。请调整日期或手动安排。'));
     const existing=(s.children.get(id)||[]).filter(x=>x.kind==='project'&&goalChild(x)),start=existing.length;
     const parts=Array.from({length:n},(_,j)=>({title:i.title+' · '+(j+1),start:shift(first,Math.floor(j*days/n)),due:shift(first,Math.floor((j+1)*days/n)-1)})).slice(start);
     if(!parts.length)return show('已经拆分',brief('现有项目数量已达到预定数量。'));
     const conflicts=proposed=>existing.filter(x=>x.start&&x.due&&proposed.some(p=>p.start<=x.due&&x.start<=p.due));
     const clashes=conflicts(parts);
     show('拆分为项目',brief('按完整天数均分。已建项不改，新项目沿用规划归属。')+
       (clashes.length?brief('与已有日期重叠：'+clashes.map(x=>x.title+'（'+x.start+' 至 '+x.due+'）').join('、')):'')+
       parts.map((p,j)=>'<div class="split-part">'+two(field('项目名','t'+j,p.title,'text','required'),brief(fmt(p.start)+' 至 '+fmt(p.due)))+
         two(field('开始','s'+j,p.start,'date','required'),field('截至','d'+j,p.due,'date','required'))+'</div>').join('')+
       box('允许已检查的项目日期重叠','allow'),o=>{
         const proposed=parts.map((p,j)=>({op:'create',kind:'project',parent:id,title:o['t'+j],start:o['s'+j],due:o['d'+j],details:{quadrant:'重要不紧急'}}));
         if(proposed.some(p=>p.start<first||p.due>last||p.start>p.due))throw Error('请把每段起止时间放在规划区间内');
         if(!o.allow&&(conflicts(proposed).length||proposed.some((p,i)=>proposed.slice(0,i).some(t=>p.start<=t.due&&t.start<=p.due))))throw Error('有项目时间重叠，请调整或明确允许。');
         return save(proposed)
       },'确认创建 '+parts.length+' 项');return;
   }

   if(type==='decide'){
     if(i?.kind!=='feedback'||i.archived)throw Error('请先选择一条未归档的反馈。');
     const {pending:waiting,completed,linked}=feedbackProgress(s,i);
     const used=new Set(linked.map(t=>t.id));
     const project=t=>s.map.get(t.parent)?.title||'独立任务';
     const options=available.filter(t=>!used.has(t.id)&&!t.details.trashedAt&&!t.details.private)
       .map(t=>[t.id,t.title+' · '+project(t)]);
     const projects=pending(s);
     const related=projects.filter(p=>s.edges.some(e=>e.role==='related'&&
       (e.src===p.id&&e.dst===id||e.dst===p.id&&e.src===id)));
     const tasks=waiting.length?`<details data-feedback-pending>
       <summary>${waiting.length} 项未完成 · ${completed.length} 项已完成</summary>
       <ul>${waiting.map(t=>`<li><strong>${h(t.title)}</strong><span>${h(project(t))} · ${h(stages[stageOf(t)])}</span></li>`).join('')}</ul>
     </details>`:'<p data-feedback-pending>没有未完成的跟进任务'+(completed.length?' · '+completed.length+' 项已完成':'')+'</p>';
     // Derive both the visible outcome and the write from the same choice.
     // Closing discards unsaved task actions but leaves existing work intact.
     function outcome(o){
       const closing=o.state==='closed';
       const title=closing?'':o.newTitle?.trim()||'',target=closing?'':o.target;
       const adding=!!(title||target),state=adding?'following':o.state;
       const evidence=state==='verify'&&i.state!=='verify'&&!completed.length;
       let error='';
       if(title&&target)error='请在关联已有任务和新建任务之间选择一项。';
       else if(!closing&&o.next&&(!title||!o.parent))error='设置项目下一步需要填写新任务并选择所属项目。';
       else if(state==='verify'&&waiting.length)error='还有 '+waiting.length+' 项跟进任务未完成，暂时不能转待验证。';
       else if(closing&&s.busy?.target===id)error='请先结束这条反馈的计时，再关闭反馈。';
       return {state,title,target,adding,closing,evidence,error};
     }
     const reopening=i.state==='closed';
     show(reopening?'重开反馈':i.state==='verify'?'验证反馈':'处理反馈',
       `<div class="fb-decision-title"><strong>${h(i.title)}</strong>${current.private?pill('仅本人','gold'):''}</div>`+tasks+
       two(select('决定','decision',[['accepted','采纳'],['partial','部分采纳'],['defer','暂缓'],['declined','不采纳']],current.decision||'accepted'),
         select('处理状态','state',[['following','跟进中'],['verify','待验证'],['closed','已关闭'],['inbox','待处理']],reopening||i.state==='inbox'?'following':i.state))+
       field('复查日期','checkOn',current.checkOn,'date')+area('跟进说明','note','',2,'maxlength="2000"')+
       '<fieldset data-feedback-actions><legend>跟进任务（可选）</legend>'+
       select('关联已有任务','target',[['','不关联已有任务'],...options])+
       field('或新建任务（脱敏标题）','newTitle','','text','maxlength="240" placeholder="例如，补充图表的单位说明"')+
       '<div data-feedback-new>'+two(select('所属项目','parent',choices(projects,'独立任务'),related.length===1?related[0].id:''),
         field('加入日计划（可选）','scheduled','','date'))+box('将新任务设为项目下一步','next')+'</div>'+
       brief('新任务仅使用手填标题，不复制反馈原文、来源或跟进说明。')+'</fieldset>',o=>{
         const {state,title,target,closing,evidence,error}=outcome(o);
         if(error)throw Error(error);
         const note=o.note.trim();
         if(!note&&(closing||evidence))throw Error(closing?'关闭时请写明处理结果。':'请填写人工验证依据。');
         const actions=[];
         if(title)actions.push({op:'create',kind:'task',title,parent:o.parent||null});
         actions.push({op:'decide',id,state,decision:o.decision,checkOn:o.checkOn,note,
           ...(title||target?{target:title?'$0':target}:{})});
         if(title&&o.scheduled)actions.push({op:'commit',id:'$0',unit:'day',day:o.scheduled});
         if(title&&o.next)actions.push({op:'next',project:o.parent,nextId:'$0'});
         return save(actions);
       },'确认处理');
     const form=dlg.querySelector('#editor'),fields=form.elements;
     form.classList.add('fb-decision');
     const actions=form.querySelector('[data-feedback-actions]'),extra=form.querySelector('[data-feedback-new]');
     const note=fields.note.closest('label').querySelector('span'),submit=form.querySelector('[type=submit]');
     const result=document.createElement('div');
     result.setAttribute('data-feedback-result','');
     result.setAttribute('role','status');
     form.querySelector('.modal-foot').prepend(result);
     function redraw(){
       actions.disabled=actions.hidden=fields.state.value==='closed';
       extra.hidden=!fields.newTitle.value.trim();
       for(const control of [fields.parent,fields.scheduled,fields.next])control.disabled=extra.hidden;
       const {state,adding,closing,evidence,error}=outcome(Object.fromEntries(new FormData(form)));
       fields.note.required=closing||evidence;
       note.textContent=closing?'处理结果（必填）':evidence?'人工验证依据（必填）':'跟进说明（填写后记一次跟进）';
       const reason=error||(closing?
         '只关闭反馈。已有任务保留，本次不新增或关联任务。':adding?
         '将新增或关联未完成任务，完成后再验证。':state==='verify'?
         '核实结果后，选「已关闭」并写明处理结果。':state==='inbox'?'保留在待处理，已有任务不变。':
         reopening?'重新打开反馈，已有任务和跟进记录保留。':'记录跟进情况，完成任务后再验证。');
       result.dataset.state=error?'blocked':state;
       result.innerHTML='<strong>'+(error?'暂不能保存':'保存后 · '+names[state])+'</strong><span>'+h(reason)+'</span>';
       submit.textContent=closing?'确认关闭':reopening?'确认重开':adding?'确认跟进':
         state==='verify'&&i.state!=='verify'?'转待验证':'确认处理';
       submit.disabled=!!error;
     }
     form.oninput=redraw;
     form.onchange=redraw;
     redraw();
     return;
   }
   if(type==='read'){
     if(i?.kind!=='book'||i.archived)throw Error('请先选择一本未归档的书。');
     const correct=el?.dataset?.correct==='1',backfill=!correct&&el?.dataset?.backfill==='1';
     const mode=correct?'correct':backfill?'backfill':'record';
     const title=correct?'更正书签':backfill?'补录历史':'记录阅读';
     const unit=current.unit||'页',pages=current.pages||0,position=current.position||0;
     const readingNow=s.busy?.target===id;
     const latest=(s.activities||[]).reduce((day,x)=>x.target===id&&x.kind==='reading'&&x.day>day?x.day:day,'');
     function nextState(value){
       if(pages&&value===pages)return 'done';
       if(!correct||i.state==='done'||i.state==='unread'&&value>0)return 'reading';
       return i.state;
     }
     const input=field((correct?'更正为':'阅读到')+'（'+h(unit)+'）','position',backfill?'':position,
       'number','min="0" max="'+(pages||1e7)+'" step="1" required');
     const fields=correct?input:
       two(input,field('实际阅读日期','day',backfill?shift(s.today,-1):s.today,'date','required min="1900-01-01" max="'+s.today+'"'))+
       field(readingNow?'正在计时，手动分钟保持为零':'额外手动分钟（不含已计时部分）',
         'minutes',0,'number','min="0" max="1440"'+(readingNow?' readonly':''))+
       area('本次阅读备注（可选）','note','',3,'maxlength="2000"');
     show(title,'<div data-reading-mode="'+mode+'">'+mono(i.title)+
       brief('当前书签 '+position+(pages?' / '+pages:'')+' '+unit+' · '+names[i.state])+'</div>'+fields+
       '<p class="muted small" data-reading-effect role="status"></p>',o=>{
         const value=Number(o.position);
         if(!correct)return save([{op:'activity',type:'reading',id,position:value,day:o.day,
           minutes:Number(o.minutes),note:o.note,...(backfill?{backfill:true}:{})}]);
         const state=nextState(value),actions=[];
         if(value!==position)actions.push({op:'update',id,rev:i.rev,details:{position:value}});
         if(state!==i.state)actions.push({op:'state',id,rev:i.rev+actions.length,state});
         if(!actions.length)throw Error('书签和阅读状态没有变化。');
         return save(actions);
       },correct?'保存更正':backfill?'保存补录':'保存');
     const form=dlg.querySelector('#editor'),effect=form.querySelector('[data-reading-effect]');
     function explain(){
       const value=form.elements.position.valueAsNumber,day=form.elements.day?.value;
       if(backfill)return '只增加所选日期的阅读记录。当前书签和状态不变。';
       if(!form.elements.position.validity.valid)return '请输入有效的阅读位置。';
       const historyOnly=!correct&&(value<position||day<s.today&&(day<latest||i.state==='paused'||i.state==='done'));
       if(historyOnly)return '只记录这次阅读，当前书签和状态不变。要调整当前位置，请用「更正书签」。';
       const state=nextState(value);
       if(readingNow&&state==='done')return '请先结束计时，再将书籍标为已读。';
       const result='书签 '+value+' '+unit+' · '+(state==='done'?'已读':names[state])+'。';
       return result+(correct?'不增加阅读次数或时长，也不改动历史记录。':'计入实际阅读日期的次数和时长。');
     }
     const refresh=()=>{effect.textContent=explain()};
     form.oninput=refresh;
     form.onchange=refresh;
     refresh();
     return;
   }
   if(i?.kind==='feedback'&&(type==='attempt'||type==='follow')){
     const follow=type==='follow';
     return show(follow?'记跟进':'另记尝试',mono(i.title)+
       brief(follow?'记一次反馈跟进，保留当前处理状态。':'这次尝试单独统计，不增加反馈跟进次数。')+
       field('发生日期','day',s.today,'date','required max="'+s.today+'"')+
       (follow?'':field('额外手动分钟（不含已计时部分）','minutes',0,'number','min="0" max="1440"'))+
       area(follow?'跟进内容':'尝试结果或卡点','note','',3,'required maxlength="2000"'),
       o=>save([{op:'activity',id,type,...o}]),follow?'保存跟进':'保存尝试');
   }
   if(type==='attempt'||type==='follow'){
     show(type==='attempt'?'记录一次尝试':'添加跟进',mono(i.title)+
       field('发生日期','day',s.today,'date','required max="'+s.today+'"')+
       (type==='follow'?'':field('额外手动分钟，计时过的部分请勿重复填写','minutes',0,'number','min=0 max=1440'))+
       area('实际结果或卡点','note','',4,'required'),o=>save([{op:'activity',id,type,...o}]),'保存',false,i.kind==='project'?'attempt':'');return
   }
   if(type==='timer'){
     if(s.busy?.target===id&&i.kind==='project'){
       return show('结束项目专注',projectCaption(i)+
         brief('这段时间计入项目的实际活动和复盘，不会改变任务或项目状态。')+
         area('本次做了什么（可选）','note','',3),
         o=>save([{op:'activity',type:'stop',id,note:o.note}]),'保存并结束',false,'attempt');
     }
     if(s.busy?.target===id)return show('结束计时',mono(i.details.private?'私密反馈':i.title)+area('这段时间完成了什么','note','',3)+
       (i.kind==='task'?box('同时将这项任务标记为完成','finish')+brief('结束和完成一起保存。不会重复建任务，也不会改动原日程或期限。'):''),
       o=>save([{op:'activity',type:'stop',id,note:o.note},...(o.finish?[{op:'state',id,rev:i.rev,state:'done'}]:[])]),'结束计时');
     return save([{op:'activity',type:'start',id}])
   }
   if(type==='review'){
     const r=v.report;
     if(!r||r.first>s.today)return;
     const period=({day:'日',week:'周',month:'月'})[r.unit];
     const span=fmt(r.first)+(r.last===r.first?'':' 至 '+fmt(r.last));
     const planned=r.unit!=='month'&&r.baselineAt&&r.original.length?' · 原计划兑现 '+r.done.length+' / '+r.original.length:'';
     showRecord('复盘','确认'+period+'复盘',brief(span+' · 完成 '+r.actual.length+' 项'+planned+' · 投入 '+r.minutes+' 分钟')+
       area('实际结果、偏差与原因','reflection','',4,'required')+area('接下来的决定','followup','',2)+
       field('新行动（可选）','newTitle','','text','maxlength="240"')+
       two(select('所属项目','parent',choices(pending(s))),field('加入日计划（可留空）','scheduled',shift(s.today,1),'date'))+
       brief('填入新行动会新建任务。安排日只加入日计划，不预订时段。保存后保留每一版复盘。'),o=>{
         const review={op:'review',unit:r.unit,day:r.first,reflection:o.reflection,followup:o.followup};
         if(o.newTitle.trim())review.newAction={title:o.newTitle.trim(),parent:o.parent||null,day:o.scheduled||null};
         return save([review]);
       },'保存复盘');return
   }
   if(type==='body'){
      return api('/bodies/'+id).then(doc=>{
        show('编辑正文 · '+i.title,area('Markdown','text',doc.text,14)+brief('保存前检查文件版本。外部编辑后优先保留双方内容。')+
        `<div class="row gap wrap">${btn('rewrite','改写选区','ai','outline small-btn',id)}${doc.versions?.length>1?select('载入历史到草稿','history',[[doc.hash,'当前正文'],...doc.versions.filter(x=>x.hash!==doc.hash).map(x=>[x.hash,stamp(x.date,s.zone)])]):''}</div><div id="rewrite-box"></div>`,
        async o=>{
          await api('/bodies/'+id,'PUT',{hash:doc.hash,text:o.text});toast('正文已保存');await app.refresh()
        },'保存正文',true);
        const selector=dlg.querySelector('[name=history]');
        if(selector)selector.onchange=async()=>{try{const prior=await api('/bodies/'+id+'?version='+selector.value);dlg.querySelector('textarea').value=prior.text}catch(e){toast(e.message)}};
      })
   }
   if(type==='rewrite'){
     const t=dlg.querySelector('[name=text]'),box=dlg.querySelector('#rewrite-box');
     const a=t.selectionStart,b=t.selectionEnd,selected=t.value.slice(a,b),before=t.value;
     if(selected.length>3000){box.textContent='请选取不超过 3000 字的段落。';return}if(!selected){box.textContent='请先在上方正文中选中要调整的文字。';return}
     box.textContent='本机模型正在整理选区…';
     return api('/ask','POST',{message:'改写选中的段落，使语言更清晰、简洁，保留原意。',selection:selected,provider:'ollama'}).then(r=>{
       if(!r.rewrite?.after){box.textContent=r.answer;return}
       box.innerHTML='<h3>原文</h3>'+mono(selected)+'<h3>建议修改</h3>'+mono(r.rewrite.after)+'<button type="button" class="btn primary" id="replace-text">替换到草稿</button>';
       box.querySelector('button').onclick=()=>{if(t.value!==before){box.textContent='正文已变化，请重新选择。';return}t.setRangeText(r.rewrite.after,a,b,'end');box.textContent='已放入草稿，保存后才写入正文。'}
     }).catch(e=>box.textContent=e.message)
   }
   if(type==='pair')return show('配对本机设备',brief('令牌仅展示一次。Obsidian 允许处理任务。助手只能读取非私密状态并提出修改，不能执行或确认。')+select('权限范围','scope',[['obsidian','Obsidian · 任务操作'],['agent','本机 AI / MCP · 只读与提案']])+field('设备名称','name','','text','required placeholder="例如本机 Obsidian"'),async o=>{
      const r=await api('/pair','POST',o);show('一次性显示设备令牌',area('仅交给授权的本机客户端，勿放进笔记','token',r.token,3,'readonly')+brief('设置中可随时撤销。'));await app.refresh();return false
   },'生成令牌');
   if(type==='revoke')return confirm('撤销设备',brief('该令牌将立即失效。'),async()=>{await api('/revoke','POST',{id});await app.refresh()});
   if(type==='backup')return confirm('创建本地备份',brief('备份含私密记录和 Markdown 正文，以明文存放在受管工作区的 backups 目录。'),async()=>{
     const r=await api('/backup','POST',{});show('备份完成',mono(r.path)+brief('版本 '+r.version+' · '+r.bodies+' 份正文'));return false
   });
   if(type==='out')return confirm('导出离线任务包',brief('包含全部未归档任务和所属项目的标题、优先级、状态、期限及版本。不含笔记或反馈正文。文件为明文，有效期 30 天。'),async()=>{
     const packet=await api('/tasks-out','POST',{});const a=document.createElement('a');
     a.href=URL.createObjectURL(new Blob([JSON.stringify(packet)],{type:'application/json'}));
     a.download='desk-tasks-'+s.today+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
   },'下载任务包');
   if(type==='in'){
     show('比较修改包',brief('选择离线编辑器导出的 desk-edits.json。比较时不会写入任务。')+
       '<input type="file" accept=".json,application/json" name="edits" required>',async o=>{
       if(o.edits.size>1100000)throw Error('文件过大，请分批处理');
       let packet;try{packet=JSON.parse(await o.edits.text())}catch{throw Error('无法解析修改包')}
       const preview=await api('/tasks-in','POST',packet);
       const value=(k,v)=>k==='state'?names[v]:k==='priority'?priorities[v]:v||'无';
       const lines=preview.rows.map((r,j)=>{
         const entries=Object.entries(r.changes);
         const delta=entries.map(([k,v])=>({due:'期限',priority:'优先级',state:'状态'})[k]+' '+value(k,r.before[k])+' → '+value(k,v)).join('，');
         return '<div class="data-row"><div class="grow">'+(r.conflict?'<b>'+h(r.title)+'</b>'+brief(r.reason):box(r.title,'apply',false,String(j)))+brief(delta)+'</div></div>'
       }).join('');
       show('逐项确认离线修改',brief('一次最多选择 20 项。完成任务可能清空项目下一步并让关联反馈进入待验证。冲突项保留本机版本。')+lines,async(o,f)=>{
         const selected=f.getAll('apply').map(v=>preview.rows[Number(v)]);
         if(!selected.length||selected.length>20||selected.some(r=>!r||r.conflict))throw Error('请勾选 1 至 20 项无冲突的修改');
         await execute(selected.flatMap(r=>r.actions),preview.version)
       },'提交所选修改',true);return false
     },'读取差异');return
   }
   if(type==='scan')return api('/scan','POST',{}).then(()=>app.refresh()).then(()=>toast('已检查正文'));
 }
 const pending=s=>s.byKind.project.filter(active);
 return {show,showRecord,action,confirm};
}
