import {mkdirSync,readFileSync,writeFileSync,readdirSync,realpathSync,lstatSync,existsSync,copyFileSync,constants,unlinkSync,renameSync,openSync,closeSync,fstatSync,writeSync,fsyncSync,ftruncateSync} from 'node:fs';
import {join,relative,dirname,sep,isAbsolute} from 'node:path';
import {check,hash,uid,editableBody,str,Problem} from './domain.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxBytes=1024*1024;
const searchCacheUnits=8*1024*1024;
const editorText=text=>text.replace(/\r\n?/g,'\n');
const publish=(from,to)=>copyFileSync(from,to,constants.COPYFILE_EXCL);
function parse(raw){
  const parts=/^(\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$))([\s\S]*)$/.exec(raw);
  if(!parts)return null;
  const matches=[...parts[1].matchAll(/^body_id:[ \t]*["']?([a-f0-9-]+)["']?[ \t]*\r?$/gmi)];
  if(matches.length!==1||!uuid.test(matches[0][1]))return null;
  return {id:matches[0][1],front:parts[1],text:parts[2],hash:hash(raw)};
}
function confined(root,path){
  const rel=relative(root,path);
  return !!rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep);
}

export const managedViewPort=43381;

// Follow the actual listener. Only refresh an unmodified bundled view.
export function ensureManagedView(dir,port=managedViewPort,mayReplace){
  check(Number.isInteger(port)&&port>=1&&port<=65535,'工作台端口无效');
  const view=new URL('../integrations/obsidian/Managed%20notes.base',import.meta.url);
  const dest=join(dir,'Managed notes.base');
  if(!existsSync(view))return;
  const prior=lstatSync(dest,{throwIfNoEntry:false});
  if(prior&&(!prior.isFile()||prior.nlink!==1))return;
  const template=readFileSync(view,'utf8');
  const forPort=n=>Buffer.from(template.replaceAll('127.0.0.1:'+managedViewPort+'/','127.0.0.1:'+n+'/'));
  const expected=forPort(port);
  if(!prior){writeFileSync(dest,expected,{flag:'wx'});return}
  if(prior.size>Buffer.byteLength(template))return;
  const old=readFileSync(dest);
  if(old.equals(expected))return;
  const previous=Number(old.toString('utf8').match(/127\.0\.0\.1:(\d{1,5})\//)?.[1]);
  if(!previous||previous>65535||!old.equals(forPort(previous)))return;
  if(mayReplace&&!mayReplace(previous,forPort,port))return;
  const fd=openSync(dest,constants.O_RDWR|(constants.O_NOFOLLOW||0));
  try{
    const opened=fstatSync(fd);
    if(!opened.isFile()||opened.nlink!==1||opened.dev!==prior.dev||opened.ino!==prior.ino||!readFileSync(fd).equals(old))return;
    // For equal-width ports change only the differing digits in place.
    if(old.length===expected.length){
      for(let i=0;i<old.length;i++)if(old[i]!==expected[i]){
        check(writeSync(fd,expected,i,1,i)===1,'工作台索引端口未写入');
      }
    }else{
      check(writeSync(fd,expected,0,expected.length,0)===expected.length,'工作台索引端口未写入');
      ftruncateSync(fd,expected.length);
    }
    fsyncSync(fd);
  }finally{closeSync(fd)}
}

export class BodyFiles {
  constructor(store,dir,port=managedViewPort,mayReplace){
    this.s=store;this.root=dir;
    this.history=join(store.root,'body-versions');
    this.staging=join(store.root,'pending-body');
    for(const d of [dir,join(dir,'Notes'),this.history,this.staging]){
      mkdirSync(d,{recursive:true});check(!lstatSync(d).isSymbolicLink(),'正文目录不得使用链接');
    }
    this.root=realpathSync(dir);
    // Native realpath resolves a whole file in one request and can return
    // different casing for the workspace's parent directories on Windows.
    this.nativeRoot=realpathSync.native(this.root);
    if(port)ensureManagedView(this.root,port,mayReplace);
    this.recover();this.scan();
  }
  recover(){
    for(const f of readdirSync(this.staging).filter(n=>n.endsWith('.pending'))){
      const path=join(this.staging,f);
      if(lstatSync(path).isSymbolicLink())continue;
      let info;try{info=JSON.parse(readFileSync(path,'utf8'))}catch{continue}
      const old=path+'.old',to=join(this.root,info.file||'');
      if(!confined(this.root,to)||!existsSync(dirname(to))||realpathSync(dirname(to))!==dirname(to))continue;
      if(!existsSync(to)&&existsSync(old)&&!lstatSync(old).isSymbolicLink())publish(old,to);
      if(existsSync(to))renameSync(path,path+'.resolved');
    }
  }
  markdown(file,singleLink=false){
    const path=join(this.root,file);
    if(!confined(this.root,path))return null;
    const st=lstatSync(path,{throwIfNoEntry:false});
    if(!st?.isFile()||singleLink&&st.nlink!==1||st.size>maxBytes||
      realpathSync.native(path)!==join(this.nativeRoot,file))return null;
    return parse(readFileSync(path,'utf8'));
  }
  remember(id,parsed) {
    const dest=join(this.history,id+'-'+parsed.hash+'.md');
    if(!existsSync(dest))writeFileSync(dest,parsed.front+parsed.text,{flag:'wx'});
  }
  scan(){
    const s=this.s,byId=new Map();
    const walk=dir=>{
      for(const entry of readdirSync(dir,{withFileTypes:true})){
        if(entry.name.startsWith('.')||entry.isSymbolicLink())continue;
        const p=join(dir,entry.name);
        if(entry.isDirectory()){if(realpathSync(p)===p)walk(p);continue}
        if(!entry.isFile()||!entry.name.toLowerCase().endsWith('.md'))continue;
        const file=relative(this.root,p);
        let doc;try{doc=this.markdown(file)}catch{continue}
        if(!doc)continue;
        if(!byId.has(doc.id))byId.set(doc.id,[]);
        byId.get(doc.id).push({file,doc});
      }
    };
    walk(this.root);
    const known=new Map(s.all('SELECT * FROM body').map(b=>[b.target,b]));
    const rows=[],moves=new Map(),reserved=new Set(),unbound=new Set();
    for(const id of new Set([...known.keys(),...byId.keys()])){
      const old=known.get(id),found=byId.get(id)||[],{file,doc}=found[0]||{};
      if(!old&&!s.get("SELECT 1 FROM item WHERE id=? AND kind IN ('book','life','note')",id))continue;
      const status=found.length>1?'duplicate':!doc?(old&&existsSync(join(this.root,old.file))?'invalid':'missing'):'ok';
      const name=status==='ok'?file:old?.file||file;
      const row={id,old,doc,status,name};
      rows.push(row);
      if(name!==old?.file)moves.set(name,row);
      else if(status!=='ok')reserved.add(name);
    }
    // An unresolved ID keeps its last path. Follow blocked moves backwards,
    // leaving complete swaps and chains ending at a free path intact.
    for(const path of reserved){
      const row=moves.get(path);
      if(!row)continue;
      if(!row.old){unbound.add(row.id);continue}
      row.status='invalid';row.name=row.old.file;
      reserved.add(row.name);
    }
    const updates=rows.filter(({id,old,status,doc,name})=>!unbound.has(id)&&
      (!old||old.status!==status||status==='ok'&&(old.hash!==doc.hash||old.file!==name)));
    for(const row of updates)if(row.status==='ok')this.remember(row.id,row.doc);
    const changed=updates.map(row=>row.id);
    s.bodyChange(changed,()=>{
      // SQLite checks UNIQUE(file) on each row. Vacate moving paths inside
      // the transaction before assigning the final names. No file is moved.
      for(const {id,old,name} of updates)if(old&&old.file!==name)
        s.run("UPDATE body SET file='.'||target WHERE target=?",id);
      for(const {id,old,doc,status,name} of updates)
        s.run(`INSERT INTO body VALUES (?,?,?,1,?,?) ON CONFLICT(target) DO UPDATE SET
          hash=excluded.hash,file=excluded.file,status=excluded.status,rev=body.rev+1,updated=excluded.updated`,
          id,name,status==='ok'?doc.hash:old?.hash||'',status,s.now());
    });
    this.unbound=unbound;
    return changed;
  }
  indexedText(row,singleLink=false){
    check(!this.unbound.has(row.target),'正文路径与另一份记录冲突，请先在本地核对标识。',409,{status:'invalid'});
    check(row.status==='ok','正文缺失、重复或头部不完整。请在本地保留正确的一份。',409,{status:row.status});
    const doc=this.markdown(row.file,singleLink);
    check(doc&&doc.id===row.target&&doc.hash===row.hash,'正文已由其他编辑器修改，请比较后再保存。',409);
    return doc.text;
  }
  read(id){
    const i=this.s.item(id);check(editableBody(i),'该对象无 Markdown 正文');
    const row=this.s.get('SELECT * FROM body WHERE target=?',id);
    if(!row&&!this.unbound.has(id))return {target:id,text:'',status:'new',hash:null,rev:0};
    return {...row,text:this.indexedText(row??{target:id})};
  }
  validateExcerpt({book,position,start,end,hash},links){
    const item=this.s.item(book);
    check(item.kind==='book'&&!item.archived&&!item.details.private&&!item.details.trashedAt,'请选择可用的来源书籍');
    check(links?.includes(book),'摘录笔记需关联来源书籍');
    check(!item.details.pages||position<=item.details.pages,'摘录位置超过书籍总量');
    const row=this.s.get('SELECT * FROM body WHERE target=?',book);
    check(row&&row.hash===hash,'书籍正文尚未保存或版本已变，请重新选择原文。',409);
    // Textarea offsets count UTF-16 units after line endings become LF.
    const text=editorText(this.indexedText(row,true)),quote=text.slice(start,end);
    check(end<=text.length&&quote.isWellFormed()&&quote.trim(),'请选择书籍原文中的完整文字');
  }
  async search(query,closed){
    const needle=editorText(str(query,200,true)).toLowerCase();
    check(needle.isWellFormed(),'搜索文字无效');
    if(closed?.())return null;
    // Search the existing body index only. Never rescan the vault for a keystroke.
    const rows=this.s.all(`SELECT i.id AS target,b.file,b.status,b.hash FROM item i LEFT JOIN body b ON b.target=i.id
      WHERE i.kind IN ('book','note','life') AND i.archived=0
      AND coalesce(json_extract(i.details,'$.private'),0)=0 AND json_extract(i.details,'$.trashedAt') IS NULL
      AND (b.target IS NOT NULL OR i.id IN (SELECT value FROM json_each(?)))`,JSON.stringify([...this.unbound]));
    const version=this.s.epoch(),ids=[],next=new Map();
    let skipped=0,yieldAt=performance.now()+8,remaining=searchCacheUnits;
    for(const row of rows){
      if(performance.now()>=yieldAt){
        await new Promise(resolve=>setImmediate(resolve));
        if(closed?.())return null;
        check(this.s.epoch()===version,'工作区已更新，请重新搜索。',409);
        yieldAt=performance.now()+8;
      }
      try{
        // A cached revision can rule out a match. Check a possible hit
        // against the current file before disclosing even its identifier.
        let text=row.status==='ok'&&!this.unbound.has(row.target)?this.searchTexts?.get(row.hash):undefined;
        if(text===undefined||text.includes(needle)){
          text=editorText(this.indexedText(row,true)).toLowerCase();
          if(text.includes(needle))ids.push(row.target);
        }
        if(text.length<=remaining){next.set(row.hash,text);remaining-=text.length}
      }catch(error){
        if(!(error instanceof Problem&&error.code===409)&&!error.syscall)throw error;
        skipped++;
      }
    }
    this.searchTexts=next;
    return {ids,skipped};
  }
  save(id,text,expected){
    check(typeof text==='string'&&Buffer.byteLength(text)<=maxBytes,'正文过长，请拆成多篇笔记');
    this.scan();
    const now=this.read(id),i=this.s.item(id);
    check(now.hash===expected,'正文已改变，请保留草稿并查看最新版本。',409);
    const old=now.file?this.markdown(now.file):null;
    const file=now.file||join('Notes',i.id+'.md');
    const front=old?.front||['---','body_id: '+i.id,'title: '+JSON.stringify(i.title),'kind: '+i.kind,'created: '+JSON.stringify(i.created),'---',''].join('\n');
    const raw=front+text,path=join(this.root,file);
    check(Buffer.byteLength(raw)<=maxBytes,'正文与文件头合计超过 1 MiB，请拆成多篇笔记');
    check(confined(this.root,path)&&realpathSync(dirname(path))===dirname(path),'正文路径不允许写入');
    const temp=join(this.staging,uid()+'.pending'),tmp=temp+'.new',prev=temp+'.old';
    writeFileSync(tmp,raw,{flag:'wx'});
    writeFileSync(temp,JSON.stringify({file,expected,next:hash(raw)}),{flag:'wx'});
    try{
      if(old){
        check(old.id===id&&old.hash===expected,'保存前发现内容变化',409);
        renameSync(path,prev);
        check(!lstatSync(prev).isSymbolicLink()&&hash(readFileSync(prev))===expected,'另一处刚刚改过正文，请重新载入。',409);
      }
      // An editor may have recreated the destination. Never replace that new file.
      publish(tmp,path);
      unlinkSync(tmp);
      check(this.markdown(file)?.hash===hash(raw),'落盘校验失败，请检查两份正文。',409);
      this.scan();
      if(existsSync(prev))renameSync(prev,join(this.history,id+'-'+uid()+'.previous'));
      unlinkSync(temp);
      return this.read(id)
    }catch(err){
      if(existsSync(prev)&&!existsSync(path)&&!lstatSync(prev).isSymbolicLink())publish(prev,path);
      if(err.code==='EEXIST')check(false,'路径已由另一编辑器占用，已保留两份内容。',409);
      throw err;
    }
  }
  versions(id){
    const i=this.s.item(id);check(editableBody(i),'无正文');
    return readdirSync(this.history).filter(x=>x.startsWith(id+'-')&&x.endsWith('.md')).map(x=>{
      const p=join(this.history,x),st=lstatSync(p);
      return {hash:x.slice(id.length+1,-3),date:st.mtime.toISOString(),size:st.size}
    }).sort((a,b)=>b.date.localeCompare(a.date))
  }
  version(id,h){
    check(uuid.test(id)&&/^[a-f0-9]{64}$/.test(h),'无效修订');
    const file=join(this.history,id+'-'+h+'.md');
    check(existsSync(file)&&!lstatSync(file).isSymbolicLink(),'历史正文不存在',404);
    const doc=parse(readFileSync(file,'utf8'));
    check(doc?.id===id&&doc.hash===h,'修订内容与标识不符',409);return doc.text;
  }
}
