import {art} from './desk-icons.js';
import {h,I,btn,iconBtn,option,active,priorities,week,stamp,monday,labels,kinds} from './ui.js';
import {flagsOf,stageOf,stageLabel,stages,canArrange} from './task-state.js';
import {taskPreviewModel} from './task-preview-model.js';
import {taskResultButton} from './task-result.js';
import {taskOutcome} from './project-progress.js';
import {statusMark} from './work-status.js';

const dateText=(d,today)=>d.slice(0,4)===today.slice(0,4)?d.slice(5).replace('-','/'):d.replaceAll('-','/');
const limit=3;
function section(title,body,count){
  return body?`<section class="tp-section"><h3>${h(title)}${count?'<small>'+count+'</small>':''}</h3>${body}</section>`:'';
}
function compact(rows,render){
  const front=rows.slice(0,limit).map(render).join('');
  return front+(rows.length>limit?`<details class="tp-extra"><summary>${I('down',13)} 还有 ${rows.length-limit} 项</summary>${rows.slice(limit).map(render).join('')}</details>`:'');
}
function linked(item,caption=''){
  return `<button type="button" class="tp-link" data-do="peek" data-id="${h(item.id)}" title="查看 · ${h(item.title)}">
    ${I(kinds[item.kind],14)}<span>${h(item.title)}</span><small>${h(caption)}</small>${I('right',14)}</button>`;
}
function path(s,t,m){
  const flags=flagsOf(t),p=m.project;
  const context=[m.goal,m.plan,p].filter(Boolean).map(i=>i.title).join(' / ');
  return `<div class="tp-path">${p?`<a href="#item/${h(p.id)}" class="tp-project" title="${h(context)}">${art('folder',15)}<span>${h(p.title)}</span></a>`:
    `<span class="tp-independent">${t.parent?'所属项目不可用':'独立任务'}</span>`}
    <span class="tp-flags">${flags.important?'<span class="tp-important">'+art('flag',13)+'重要</span>':''}${flags.urgent?'<span>'+art('bolt',13)+'紧急</span>':''}</span>
    <span data-tp-deadline aria-live="polite">${statusMark(s,t,'due')}</span>
  </div>`;
}
function actions(s,t,m){
  if(t.archived)return '<p class="tp-note">已归档</p>';
  const done=t.state==='done',cancelled=t.state==='cancelled',blocked=!!m.blockedCount;
  const wait=blocked?'disabled title="请先完成前置任务"':'';
  const focusDisabled=!m.focus&&s.busy?'disabled title="另一项专注正在进行"':wait;
  const schedule=m.upcoming.length?'再排时段':'安排时段';
  return `<div class="tp-actions">
    ${cancelled?btn('state','更改状态','circle','primary',t.id):btn('toggle',done?'重新打开':'完成任务',done?'back':'check','primary',t.id,wait)}
    ${canArrange(t)?btn('timer',m.focus?'结束专注':'专注',m.focus?'stop':'play',m.focus?'tp-running':'',t.id,focusDisabled):''}
    ${canArrange(t)?btn('schedule',schedule,'calendar','',t.id,'title="选择开始时间和时长，加入日历"'):''}
    ${btn('edit','编辑','edit','',t.id,'title="编辑标题、所属项目和说明"')}
    ${iconBtn('taskmenu','more','更多任务操作',t.id,'tp-more')}
  </div>`;
}

function properties(t,m){
  if(t.archived)return '';
  const stage=stageOf(t);
  const stateOptions=Object.entries(stages).map(([key,name])=>
    m.blockedCount&&key!==stage&&['doing','done'].includes(key)
      ?`<option disabled value="${key}">${name} · 等待前置</option>`:option(key,name,stage)).join('');
  // Keep the four native fields in a single form so a change to several
  // properties can be checked and saved as one operation.
  return `<form class="peek-edit tp-fields" aria-label="快速修改任务">
    <h3>快速修改</h3>
    <label><span>状态</span><span class="tp-state"><select name="state" aria-label="状态">${stateOptions}</select>${I('down',13)}</span></label>
    <label><span>优先级</span><span class="tp-priority"><select name="priority" aria-label="优先级">${priorities.map((label,i)=>option(i,label,t.priority)).join('')}</select>${I('down',13)}</span></label>
    <label><span>截止</span><span class="tp-date">
      <input name="due" aria-label="期限" type="date" value="${h(t.due||'')}">
      <span aria-hidden="true"><span data-tp-date></span>${I('calendar',14)}</span>
    </span></label>
    <label><span>预估</span><span class="tp-minutes"><input type="number" name="estimate" aria-label="预估分钟" min="0" max="10000000" inputmode="numeric" value="${h(t.details.estimate||'')}" placeholder="未定"><span>分钟</span></span></label>
    <div class="tp-save" data-edit-actions hidden>
      <span>有未保存的更改</span>
      <button type="button" data-peek-reset class="btn text">放弃更改</button>
      <button class="btn primary" data-save type="submit" disabled>保存更改</button>
    </div>
  </form>`;
}

function booking(slot,s,edit){
  const title=dateText(slot.day,s.today)+' '+week(slot.day);
  const label=slot.time+' · '+slot.minutes+' 分钟';
  const text=`<span>${slot.day===s.today?'今天':h(title)}</span><strong>${h(label)}</strong>`;
  return edit
    ?`<button type="button" class="tp-booking" data-do="slotedit" data-id="${h(slot.id)}"
      aria-label="调整时段 · ${h(title+' '+label)}" title="调整时段 · ${h(slot.day+' '+label)}">${text}${I('edit',13)}</button>`
    :`<div class="tp-booking">${text}</div>`;
}
function planning(s,t,m){
  const {day,inDay,project,isNext,canSetNext,currentNext,upcoming,past}=m;
  const edit=canArrange(t),today=day===s.today;
  const target=today?'今日':dateText(day,s.today);
  const action=(inDay?'移出':'加入')+target+'计划';
  const planLabel=day+' · '+week(day);
  const planHint=inDay?'移出这一天的日计划，保留时段和截止日期':'加入这一天的日计划，不分配具体时间';
  const dayLine=edit||inDay?`<div class="tp-line" data-tp-day="${h(day)}">
    ${art('checklist',16)}<span>日计划</span><small title="${h(planLabel)}">${h(dateText(day,s.today)+' '+week(day))}</small>
    ${inDay?'<span class="tp-in">'+I('check',13)+'已加入</span>':''}
    ${edit?btn('putday',h(action),inDay?'':'plus','tp-inline'+(inDay?' tp-remove':''),t.id,
      'aria-pressed="'+inDay+'" aria-label="'+h(target+'计划')+'" title="'+h(planHint)+'"'):''}
    </div>`:'';
  const nextLine=project&&edit&&(canSetNext||isNext)?`<div class="tp-line">
    ${I('arrow',16)}<span>${isNext?'项目':'项目下一步'}</span>
    ${isNext?`<span class="tp-pinned">${I('check',14)}已是项目下一步</span>`:
      `<small title="${h(currentNext?'当前下一步 · '+currentNext:'尚未指定')}">${h(currentNext||'未指定')}</small>${
      btn('setnext','设为下一步','','tp-inline',t.id,'title="将这项任务指定为项目下一步，确认后替换原选择"')}`}
    </div>`:'';
  const timeLine=edit||upcoming.length?`<div class="tp-line">
    ${I('clock',16)}<span>日程</span><small>${upcoming.length?upcoming.length+' 个时段':'暂无后续时段'}</small>
    </div>${compact(upcoming,slot=>booking(slot,s,edit))}`:'';
  const morePlans=m.plans.filter(c=>!(c.unit==='day'&&c.first===day)&&!(c.unit==='week'&&c.first===monday(day)));
  const weekLine=m.inWeek?`<div class="tp-plan-note">${art('calendar',14)}已加入 ${dateText(monday(day),s.today)} 开始的周计划</div>`:'';
  const planLog=morePlans.length?`<details class="tp-extra"><summary>${I('down',13)}其他计划 · ${morePlans.length}</summary>${morePlans.map(c=>`<div class="tp-plan-note">${c.unit==='week'?'周计划 · 起于':'日计划 · '}${h(c.first)}</div>`).join('')}</details>`:'';
  const pastLog=past.length?`<details class="tp-extra tp-past"><summary>${I('down',13)}已过时段 · ${past.length}
    <span data-tp-current-status>${statusMark(s,t,'state')}</span></summary>${past.map(slot=>booking(slot,s,edit)).join('')}</details>`:'';
  const rows=dayLine+weekLine+nextLine+timeLine+planLog+pastLog;
  return rows?'<section class="tp-plan" aria-label="计划与日程">'+rows+'</section>':'';
}

function guide(m){
  return `<details class="tp-extra tp-guide">
    <summary>${I('down',13)}计划与日程说明</summary>
    <dl>
      <dt>日计划</dt><dd>选一天处理。移出计划仍会保留任务和已排的时段。</dd>
      ${m.project?'<dt>项目下一步</dt><dd>指定项目接下来要推进的一项任务。替换前会请你确认，前置关系不变。</dd>':''}
      <dt>日程</dt><dd>在日历里留出具体时间。同一任务可以安排多个时段。</dd>
      <dt>截止</dt><dd>最晚完成的日期。调整上面的安排不会改变它。</dd>
    </dl>
  </details>`;
}

function result(s,t){
  if(t.state!=='done'||t.archived)return '';
  const entry=taskOutcome(s,t),cta=taskResultButton(s,t);
  if(!entry&&!cta)return '';
  const completed=entry?.completedAt?'完成于 '+stamp(entry.completedAt,s.zone):'任务已完成';
  const body=entry?.restricted?'成果依据已受限':entry?.result||(t.details.resultRequired?'本次完成还需要补充成果':completed);
  return `<div class="tp-result">${I('check',15)}<span>${h(body)}</span>${cta}</div>`;
}

// Keep the workflow within reach even when a pasted note spans many lines.
// The full, unmodified text remains available in the same preview.
function summaryText(text){
  if(!text)return '';
  const full=`<p class="tp-note">${h(text)}</p>`;
  if(text.length<=72&&text.split(/\r?\n/,4).length<=3)return full;
  const excerpt=Array.from(text.trim().replace(/\s+/gu,' ')).slice(0,62).join('');
  return `<details class="tp-extra tp-long-note">
    <summary><span class="tp-excerpt">${h(excerpt)}…</span>
      <span class="tp-note-toggle">${I('down',13)}<span class="tp-show-note">展开备注</span><span class="tp-hide-note">收起备注</span></span>
    </summary>${full}</details>`;
}

export function taskPreview(s,v,t,{back=false}={}){
  const m=taskPreviewModel(s,v,t);
  if(!m)return '';
  const id=h(t.id),d=t.details;
  const blocked=m.before.filter(active),hidden=m.blockedCount-blocked.length;
  const visibleBefore=m.blockedCount?m.before.filter(item=>!active(item)):m.before;
  const predecessors=m.blockedCount?`<section class="tp-blocked">
    <strong>${art('lock',14)}等待 ${m.blockedCount} 项前置</strong>
    ${compact(blocked,item=>linked(item,stageLabel(item)))}
    ${hidden>0?'<small>另有 '+hidden+' 项前置不可见</small>':''}</section>`:'';
  const notes=s.activities.filter(x=>x.target===t.id&&(x.minutes||x.note)&&!x.private).slice(0,4);
  const history=notes.length?`<details class="tp-extra tp-log"><summary>${I('down',13)}最近活动 · ${notes.length}</summary>${
    notes.map(a=>`<div class="tp-log-row"><small>${h(dateText(a.day,s.today))} ${a.minutes?h(a.minutes)+' 分钟':''}</small>${h(a.note)}</div>`).join('')}</details>`:'';
  const note=d.summary||d.criterion||d.source||'';
  return `<header class="peek-title tp-head">
    ${back?iconBtn('peekback','back','返回上一条'):art('checklist',17)}
    <strong class="grow">任务预览</strong>
    ${t.archived?'':iconBtn('chatitem','ai','带着这项内容问助手',t.id)}
    <a class="btn icon" href="#item/${id}" title="打开完整页面" aria-label="打开完整页面">${I('expand',16)}</a>
    ${iconBtn('hidepeek','close','关闭预览')}
  </header><div class="peek-content tp-content">
    ${path(s,t,m)}<h2>${h(t.title)}</h2>
    ${summaryText(note)}
    ${predecessors}${actions(s,t,m)}${result(s,t)}
    ${properties(t,m)}${planning(s,t,m)}
    ${section('前置任务',compact(visibleBefore,item=>linked(item,stageLabel(item))),visibleBefore.length)}
    ${section('后续任务',compact(m.after,item=>linked(item,stageLabel(item))),m.after.length)}
    ${section('关联资料',compact(m.related,({item,role})=>linked(item,role==='关联'?labels[item.kind]:role)),m.related.length)}
    ${history}
    <footer>${t.archived?'':guide(m)}${d.owner?'<span>负责人 · '+h(d.owner)+'</span>':''}<span>更新于 ${h(stamp(t.updated,s.zone))}</span></footer>
  </div>`;
}
