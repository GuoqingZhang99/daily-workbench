import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {uid,hash,canonical,Problem,check,day,str,localDay,itemRow,listOf} from './domain.mjs';
import {mutate} from './writes.mjs';
import {report,summary} from './read.mjs';
import {BodyFiles} from './markdown.mjs';

const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');

export class Store {
  constructor(root,{now=()=>new Date().toISOString(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone,extensions,port}={}){
    mkdirSync(root,{recursive:true});
    this.root=root;this.demo=false;this.now=now;this.db=new DatabaseSync(join(root,'desk.sqlite'));
    try{
      check(this.get('PRAGMA user_version').user_version<=1,'此版本无法读取较新的工作区');
      this.db.exec(schema);
      this.run("INSERT OR IGNORE INTO meta VALUES ('zone',?), ('workspace',?)",zone,uid());
      this.zone=this.get("SELECT value FROM meta WHERE key='zone'").value;
      this.workspace=this.get("SELECT value FROM meta WHERE key='workspace'").value;
      this.onChange=()=>{};
      this.bodies=new BodyFiles(this,join(root,'Vault'),port);
      this.extension=extensions?.(this);
    }catch(error){this.db.close();throw error}
  }
  // Resolve per command so an extension attached after opening the store
  // participates in the same transaction as the native mutation.
  get observers(){return this.extension}
  get(sql,...args){return this.db.prepare(sql).get(...args)}
  all(sql,...args){return this.db.prepare(sql).all(...args)}
  run(sql,...args){return this.db.prepare(sql).run(...args)}
  today(){return localDay(this.now(),this.zone)}
  epoch(){return this.get('SELECT coalesce(max(version),0) AS n FROM event_batch').n}
  item(id){
    const row=itemRow(this.get('SELECT * FROM item WHERE id=?',str(id,100,true)));
    check(row,'找不到该条记录',404);return row;
  }
  record(id,op,description,{was=null,state=null,parent=null,when=null,effect=description}={}){
    const entry=this.run('INSERT INTO journal(at,day,actor,op,target,was,state,parent,description) VALUES(?,?,?,?,?,?,?,?,?)',
      this.now(),when||this.today(),this.actor,op,id,was,state,parent,description);
    this.effects.push({target:id,op,description:effect});
    return entry.lastInsertRowid;
  }
  commit(){
    const ids=[...new Set(this.effects.map(e=>e.target).filter(Boolean))];
    return this.run('INSERT INTO event_batch(at,actor,affected) VALUES(?,?,?)',this.now(),this.actor,JSON.stringify(ids)).lastInsertRowid;
  }
  // Keep the version and every result set in one synchronous SQLite snapshot.
  // A review saved during a write must see that batch's own changes.
  snapshot(read){
    if(this.db.isTransaction)return read();
    this.db.exec('BEGIN');
    try{return read()}
    finally{this.db.exec('ROLLBACK')}
  }
  transaction(fn,dry=false) {
    this.db.exec('BEGIN IMMEDIATE');
    try{const ret=fn();this.db.exec(dry?'ROLLBACK':'COMMIT');return ret}
    catch(e){this.db.exec('ROLLBACK');if(e instanceof Problem)throw e;
      if(e.message?.includes('UNIQUE constraint'))throw new Problem('同一对象或时段已存在，请刷新后再操作',409);
      throw e}
  }
  apply(actions,actor){
    this.actor=actor;this.effects=[];
    const result=[],alias=new Map();
    const reference=value=>{if(typeof value==='string'&&/^\$\d+$/.test(value)){
      check(alias.has(value),'批量操作引用了尚未创建的对象');return alias.get(value)}return value};
    for(const raw of listOf(actions,60)){
      check(raw&&typeof raw==='object','缺少操作');
      const a={...raw};
      for(const key of ['id','target','parent','source','project','nextId','feedback','book'])if(a[key])a[key]=reference(a[key]);
      if(a.links)a.links=listOf(a.links).map(reference);
      const hooks=this.observers;
      const before=hooks?.observeBefore?.(this,a);
      const entry=mutate(this,a,actor)||{};
      hooks?.observeAfter?.(this,a,before,entry);
      if(entry.id)alias.set('$'+result.length,entry.id);
      result.push(entry);
    }
    check(result.length,'请指定要进行的操作');
    return {result,effects:this.effects};
  }
  execute(input,actor='manual') {
    const {requestId,base,actions}=input;
    const key=str(requestId,120,true);
    const fingerprint=hash(canonical({actor,base,actions,proposal:input.proposal}));
    // Observe external saves *before* opening the write transaction and checking
    // its base. A pending proposal may also depend on text used in its context.
    if(input.proposal||Array.isArray(actions)&&actions.some(a=>
      (a?.op==='progress'||a?.op==='task-result')&&a.source||
      a?.op==='create'&&a.kind==='note'&&a.details?.excerpt))this.bodies.scan();
    const out=this.transaction(()=>{
      const prior=this.get('SELECT * FROM receipt WHERE request=?',key);
      if(prior){
        check(fingerprint===prior.digest,'请求号与上次内容不一致',409);
        return {...JSON.parse(prior.result),replay:true}
      }
      check(Number.isSafeInteger(base)&&base===this.epoch(),'工作区已更新。为避免覆盖刚才的变化，请刷新后核对。',409,{current:this.epoch()});
      let batch=actions;
      if(input.proposal){
        check(actor==='manual','只能由本人确认提案',403);
        const p=this.get("SELECT * FROM proposal WHERE id=? AND status='pending'",str(input.proposal,80,true));
        check(p&&p.epoch===base&&p.expires>this.now(),'提案已过期或上下文发生变化，请重新生成',409);
        batch=JSON.parse(p.actions);
        this.run("UPDATE proposal SET status='confirmed' WHERE id=?",p.id);
        actor='confirmed';
      }
      const response=this.apply(batch,actor);
      response.version=response.effects.length?this.commit():this.epoch();
      this.run('INSERT INTO receipt(request,digest,result) VALUES(?,?,?)',key,fingerprint,JSON.stringify(response));
      return response;
    });
    if(!out.replay&&out.effects.length)this.onChange(out.version);
    else if(!out.replay&&input.proposal)this.onChange(out.version,'proposals');
    return out;
  }
  propose(actions,origin='assistant',base=this.epoch()){
    if(Array.isArray(actions)&&actions.some(a=>(a?.op==='progress'||a?.op==='task-result')&&a.source))this.bodies.scan();
    check(base===this.epoch(),'项目刚刚更新，提议需要重新生成',409);
    for(const a of listOf(actions,15)){
      check(['create','update','state','next','progress','task-result','commit','slot','link','activity','decide'].includes(a.op),'此动作只允许手动执行',403);
      for(const k of ['id','target','parent','project','feedback','nextId','source',...(a.links||[]).map((_,i)=>'links.'+i)]){
        const id=k.startsWith('links.')?a.links[Number(k.split('.')[1])]:a[k];
        if(id&&!String(id).startsWith('$'))check(!this.item(id).details.private,'受限反馈不能被助手直接修改或引用',403);
      }
      if(a.op==='create')check(!a.id&&!a.details?.private&&a.kind!=='feedback','私人反馈须在收件箱手动保存',403);
      if(a.op==='update')check(a.archived===undefined&&a.parent===undefined,'归档和移动请在详情里完成',403);
    }
    const {effects}=this.transaction(()=>{
      const preview=this.apply(actions,'preview');
      // Pending previews must not disclose an implicit change to a restricted record.
      for(const effect of preview.effects){
        if(!effect.target)continue;
        const row=this.get('SELECT details FROM item WHERE id=?',effect.target);
        check(!row||!JSON.parse(row.details).private,'有一项关联操作需要在本人工作台中手动处理',403);
      }
      return preview;
    },true);
    const p={id:uid(),created:this.now(),expires:new Date(Date.parse(this.now())+15*60000).toISOString(),epoch:base,actions,summary:effects,origin};
    this.run('INSERT INTO proposal(id,created,expires,epoch,actions,summary,origin) VALUES(?,?,?,?,?,?,?)',
      p.id,p.created,p.expires,p.epoch,JSON.stringify(p.actions),JSON.stringify(p.summary),origin);
    this.onChange(base,'proposals');return p;
  }
  pending(){
    return this.all("SELECT * FROM proposal WHERE status='pending' AND expires>? ORDER BY created DESC LIMIT 30",this.now())
      .map(p=>({...p,actions:JSON.parse(p.actions),summary:JSON.parse(p.summary)}))
  }
  cancelProposal(id){
    this.run("UPDATE proposal SET status='cancelled',actions='[]',summary='[]' WHERE id=? AND status='pending'",str(id,120,true));
    this.onChange(this.epoch(),'proposals')
  }
  bodyChange(ids,updateIndex){
    if(!ids.length)return;
    const v=this.transaction(()=>{
      updateIndex?.();
      this.actor='markdown';this.effects=[];
      for(const id of ids)this.record(id,'body','笔记正文版本变化');
      return this.commit()
    });
    this.onChange(v)
  }
  state(at=this.today()){return this.snapshot(()=>summary(this,day(at)))}
  report(unit,at){return this.snapshot(()=>report(this,unit,at))}
  close(){this.db.close()}
}
