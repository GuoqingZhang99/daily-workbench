// Project cards and rows present the same facts and commands. The compact
// workspace tiles and the timeline have separate presentations.
import {I,h,btn,iconBtn,active,fmt,stamp,names,projectGrip,projectSortNote} from './ui.js';
import {projectPriorityButton} from './project-priority.js';

const columns=['优先级','项目','状态','截止','任务进度','进展与依据','下一步','待办','操作'];
export const projectColumns=()=>'<div class="project-columns">'+columns.map(x=>'<span>'+x+'</span>').join('')+'</div>';

function projectDates(row){
  const {p,warning,deadline}=row;
  const day=(date,cls,what)=>`<time class="${cls}" datetime="${h(date)}" title="${what} ${h(date)}">${h(date.slice(5).replace('-','/'))}</time>`;
  const start=p.start?day(p.start,'sd-start','开始'):'';
  const end=p.due?day(p.due,'sd-deadline','截止'):'';
  const period=[p.start?'开始 '+p.start:'',p.due?'截止 '+p.due:'未设截止'].filter(Boolean).join(' · ');
  return `<span class="sd-period" data-timing="${h(deadline)}" aria-label="${h(period)}" title="${h(period)}">
    <span class="sd-dates">${start}${end||'<span class="sd-no-date">未定</span>'}</span>
    ${warning||''}</span>`;
}

function taskProgress({p,list,planned,done}){
  const total=list.length,percent=total?Math.round(100*done/total):0;
  const stages=p.details.milestones||[],hit=stages.filter(t=>t.completed).length;
  const progress=total?'任务完成 '+done+'/'+total+' · '+percent+'%':'未拆分任务';
  const expectation=planned?'预定 '+planned+' 项':'未设置预定任务数';
  const meta=[progress,expectation,stages.length?'里程碑 '+hit+'/'+stages.length:''].filter(Boolean).join(' · ');
  return `<div class="sd-metrics" title="${h(meta)}" aria-label="${h(meta)}">
    <div class="sd-progress">
      <span class="sd-count">${total?done+' / '+total+' 项':'未拆分'}</span>
      ${total?`<span class="sd-meter" aria-hidden="true"><span style="--percent:${percent}%"></span></span><strong>${percent}%</strong>`:''}
    </div>
    ${planned&&planned!==total?`<span class="sd-expected">${expectation}</span>`:''}
    ${stages.length?`<span class="sd-milestones" title="里程碑 ${hit}/${stages.length}">${I('flag',12)}${hit}/${stages.length}</span>`:''}
  </div>`;
}

function latest(s,row){
  const {p,fact,automatic,autoAt,activityLabel}=row;
  const source=s.map.get(fact?.source);
  const proof=fact?[stamp(fact.confirmed,s.zone),fact.evidence,
    source&&!source.details.private&&source.title!==fact.evidence?source.title:''].filter(Boolean).join(' · '):'';
  // Never attach a manual confirmation or its evidence to a newer task event.
  const task=automatic&&(!fact||autoAt>fact.confirmed);
  const standard=!task&&!fact&&!!p.details.criterion;
  const label=task?'动态':standard?'标准':'进展';
  const text=task?activityLabel:fact?.result||p.details.criterion||'';
  const evidence=task?stamp(autoAt,s.zone)+' · 任务动态':proof;
  const full=[automatic,fact?'手动确认 · '+fact.result:standard?'验收标准 · '+text:text,proof].filter(Boolean).join('\n');
  return {text,label,evidence,full,standard};
}

const projectLink=(p,cls,title,body)=>`<a class="${cls}" href="#item/${h(p.id)}" title="${h(title)}">${body}</a>`;
function outcome(row,info){
  const {p,sortBasis,changed,needsProgress,quietStart}=row;
  const {text,label,evidence,full,standard}=info;
  const review=active(p)&&changed?projectLink(p,'sd-review','依据已变化，查看并复查','复查依据'):'';
  const prompt=needsProgress&&!quietStart?btn('progress','补进展','','sd-add-progress',p.id,'title="未确认进展"'):'';
  return `<div class="sd-outcome"${standard?' data-standard':''}${quietStart?' data-upcoming':''}>
    ${projectSortNote(sortBasis)}
    <div class="sd-result-row">
      ${text?`<span class="sd-field">${label}</span><p class="sd-project-result" title="${h(full)}">${h(text)}</p>`:''}
      ${!text&&!prompt?`<span class="sd-empty-result">${quietStart?'计划 '+fmt(p.start)+' 开始':'暂无进展'}</span>`:''}
      ${prompt}${review}
    </div>
    ${evidence?`<span class="sd-proof" title="${h(full)}">${h(evidence)}</span>`:''}
  </div>`;
}

function nextAction(row){
  const {p,next,execution,finished,pending,needsNext}=row;
  const open=active(p);
  const waiting=pending?pending+' 项待补成果':finished?execution?.status:'';
  const gate=open&&waiting?projectLink(p,'sd-gate',waiting,h(waiting)):'';
  const value=next&&open?btn('nextstep','<span>'+h(next)+'</span>','','sd-next',p.id,
    'title="'+h('指定下一步 · '+next)+'" aria-label="'+h('下一步 · '+next)+'"'):needsNext?
    btn('nextstep','指定下一步','plus','sd-set-next',p.id,'title="待指定下一步"'):'';
  return `<div class="sd-next-slot">
    ${gate}${value?`<div class="sd-next-line">${needsNext?'':`<span class="sd-field">${I('arrow',13)}下一步</span>`}${value}</div>`:''}
    ${!open?`<span class="sd-closed">${p.state==='done'?'已验收':'已取消'}</span>`:''}
  </div>`;
}

function checklist(row){
  const {p,list,done,planned}=row,tasks=list.filter(active);
  const extra=planned?' · 预定 '+planned+' 项':'';
  const caption='项目任务 · '+tasks.length+' 项未完成';
  const period=[p.start?'开始 '+p.start:'',p.due?'截止 '+p.due:''].filter(Boolean).join(' · ');
  return `<details class="sd-items" data-section="project-${h(p.id)}">
    <summary title="${caption}" aria-label="${caption}"><span>待办 </span>${tasks.length}</summary>
    <div class="sd-checklist">
      <div class="sd-check-summary"><span>完成 ${done} / ${list.length} 项${extra}</span><span>${h(period)}</span></div>
      ${tasks.map(x=>`<div class="sd-step"><button type="button" data-do="toggle" data-id="${h(x.id)}" aria-label="在项目内完成 ${h(x.title)}">${I('circle',16)}</button><a href="#item/${h(x.id)}">${h(x.title)}</a><small>${x.due?fmt(x.due):''}</small></div>`).join('')}
      ${active(p)?btn('create','添加关联任务','plus','text','task','data-parent="'+h(p.id)+'"'):''}
    </div>
  </details>`;
}

export function projectSurface(s,row,view){
  const {p,manual,colorSlot,needsProgress,quietStart}=row;
  const seed=[...p.id].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
  const hue=(165+150*colorSlot+seed%11-5)%360;
  const state=names[p.state]||p.state;
  const edit=active(p)&&(!needsProgress||quietStart)?
    iconBtn('progress','edit',quietStart?'补进展':'更新进展',p.id):'';
  return `<article class="sd-project ${view==='list'?'ps-row':'ps-card'}" data-project="${h(p.id)}" draggable="true"
    style="--project-hue:${hue};--project-shade:${(seed%11-5)/100}">
    ${projectGrip(p,manual)}
    ${projectPriorityButton(p)}
    <div class="sd-project-title"><a class="project-card" href="#item/${h(p.id)}" draggable="false"><strong title="${h(p.title)}">${h(p.title)}</strong></a></div>
    <button type="button" class="sd-state" data-do="state" data-id="${h(p.id)}" data-state="${h(p.state)}"
      aria-label="更改项目状态 · ${h(p.title)} · 当前${h(state)}" title="更改项目状态"><i aria-hidden="true"></i>${h(state)}</button>
    ${projectDates(row)}
    ${taskProgress(row)}
    ${outcome(row,latest(s,row))}
    ${nextAction(row)}
    ${checklist(row)}
    <div class="sd-project-actions">${edit}${row.calendar}${iconBtn('peek','peek','查看项目 '+p.title,p.id)}</div>
  </article>`;
}
