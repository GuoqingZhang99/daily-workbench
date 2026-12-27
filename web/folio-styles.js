// Input comes from the server, but both names and text are checked again here.
// Neither HTML nor inline CSS taken from a database is ever interpreted.
const flags=new Set(['b','i','s','u','c']);
const colors=new Set('black white gray brown orange yellow green blue purple pink red teal indigo cyan'.split(' '));
const escape=s=>s.replace(/[&<>"']/g,key=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[key]));
function toText(v,depth=0){
  if(v==null||depth>12)return '';
  if(typeof v==='string'||typeof v==='number'||typeof v==='boolean')return String(v);
  if(Array.isArray(v))return v.map(x=>toText(x,depth+1)).join(', ');
  if(typeof v==='object'){
    if(v.start!=null)return toText(v.start,depth+1)+(v.end&&v.end!==v.start?' → '+toText(v.end,depth+1):'');
    return toText(v.title??v.name,depth+1);
  }
  return '';
}
function classes(styles){
  const list=new Set();
  let fg,bg;
  for(const tag of styles){
    if(typeof tag!=='string'||tag.length>32)continue;
    const key=tag.replace(/^grey(?=_background$|$)/,'gray');
    if(flags.has(key))list.add('fxs-'+key);
    else if(colors.has(key))fg='fxs-fg-'+key;
    else if(key.endsWith('_background')&&colors.has(key.slice(0,-11)))bg='fxs-bg-'+key.slice(0,-11);
  }
  if(fg)list.add(fg);
  if(bg)list.add(bg);
  return [...list].join(' ');
}
export function styledValue(plain,segments){
  const value=toText(plain),fallback=()=>escape(value);
  if(typeof plain!=='string'||!Array.isArray(segments)||!segments.length||segments.length>4096)return fallback();
  const html=[];
  let painted=false,at=0;
  for(const part of segments){
    if(typeof part?.text!=='string'||!Array.isArray(part.styles)||part.styles.length>32||
      !value.startsWith(part.text,at))return fallback();
    at+=part.text.length;
    const names=classes(part.styles),text=escape(part.text);
    if(names)painted=true;
    html.push(names?'<span class="'+names+'">'+text+'</span>':text);
  }
  if(at!==value.length||!painted)return fallback();
  return '<span class="fxs-value">'+html.join('')+'</span>';
}
