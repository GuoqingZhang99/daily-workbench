import {h} from './ui.js';

function row(position,title,moving=false){
  if(!title)return '';
  const name=h(title);
  return `<li value="${h(position)}"${moving?' data-project-move-item':''}>
    <span class="pm-index">${h(position)}</span><span class="pm-title" title="${name}"${moving?' id="pm-source"':''}>${name}</span>
    ${moving?'<span class="pm-new">新位置</span>':''}</li>`;
}

// Positions and neighbors are supplied by the sorter. The dialog never
// resolves a record by its title or writes a project preference.
export function previewProjectMove(app,{item,near,after,from,to,total,beforeTitle,afterTitle,onConfirm,onCancel}){
  const before=beforeTitle||(after?near?.title:'');
  const next=afterTitle||(!after?near?.title:'');
  const html=`<div class="project-move" data-project-move-preview>
    <div class="pm-range" id="pm-range"><span>第 ${h(from)} 位</span><span>→</span><strong>第 ${h(to)} 位</strong>
      <small>当前可见 ${h(total)} 项</small></div>
    <ol aria-label="移动后的排列顺序">
      ${to>1?row(to-1,before):''}${row(to,item.title,true)}${to<total?row(to+1,next):''}
    </ol>
    <p id="pm-note">按当前显示顺序切换为手动，再移动此项。筛选隐藏的项目保持原位。取消不作更改。</p>
  </div>`;
  let submitted=false;
  app.editor.confirm('移动项目',html,async()=>{
    if(submitted)return false;
    submitted=true;
    try{
      const result=await onConfirm();
      if(result===false)submitted=false;
      return result;
    }catch(error){submitted=false;throw error}
  },'切换为手动并移动','confirm');
  const dialog=document.querySelector('#modal'),form=dialog.querySelector('#editor');
  const confirm=form.querySelector('[type=submit]');
  confirm.dataset.projectMoveConfirm='';
  confirm.setAttribute('aria-describedby','pm-source pm-range pm-note');
  form.querySelector('.modal-foot [data-do=dismiss]').dataset.projectMoveCancel='';
  // Escape and both dismiss buttons use the same native dialog close. Ignore
  // a close event queued by an earlier form in this shared dialog.
  function closed(){
    if(dialog.open&&form.isConnected)return;
    dialog.removeEventListener('close',closed);
    if(!submitted)onCancel();
  }
  dialog.addEventListener('close',closed);
  confirm.focus({preventScroll:true});
}
