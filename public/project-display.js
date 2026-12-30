// The input is already in the user's manual order. Ties preserve it, and
// missing deadlines and projects with no progress denominator stay last.
const titles=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const stages=new Map(['待启动','进行中','等待','已完成','已取消'].map((name,i)=>[name,i]));
const fields={
  title:p=>p.title,
  state:p=>stages.get(p.state),
  done:p=>p.done,
  progress:p=>p.total>0?p.done/p.total:null,
  due:p=>p.due||null
};

export function sortProjects(items,key,direction=1){
  if(!Object.hasOwn(fields,key))return [...items];
  const value=fields[key];
  return [...items].sort((a,b)=>{
    const x=value(a),y=value(b);
    if(x==null||y==null)return Number(x==null)-Number(y==null);
    return direction*(key==='title'?titles.compare(x,y):x<y?-1:x>y?1:0);
  });
}

// Compact layouts share the same choices. The selection lives only in the
// current layout and does not replace the user's manual ordering.
const choices=[['','默认顺序'],['progress','进度 ↑'],['progress-desc','进度 ↓'],['due','截止 ↑'],['due-desc','截止 ↓']];
export function projectSortControl(value=''){
  const options=choices.map(([key,label])=>`<option value="${key}"${value===key?' selected':''}>${label}</option>`);
  return `<select id="project-sort" data-project-sort aria-label="项目排序">${options.join('')}</select>`;
}
export function sortProjectsByChoice(items,value=''){
  const [key,dir]=value.split('-');
  return sortProjects(items,key,dir==='desc'?-1:1);
}
