import {DatabaseSync} from 'node:sqlite';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,utimesSync,writeFileSync} from 'node:fs';
import {check,hash,uid,Problem} from './domain.mjs';
import {readHomeDetails} from './home-details.mjs';

const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');
const format='local-project-desk-backup/1';
const extraTables=['folio','folio_link','folio_settings','folio_log','folio_runs','task_result','reading_unit','home_details'];
const tables=['meta','item','edge','progress','slot','commitment','baseline','review','activity','body','journal','event_batch',...extraTables];
const idPattern=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const digestPattern=/^[a-f0-9]{64}$/;
const single=(db,sql,...params)=>db.prepare(sql).get(...params);
const epoch=db=>single(db,'SELECT coalesce(max(version),0) AS n FROM event_batch').n;
const metadata=(db,key)=>single(db,'SELECT value FROM meta WHERE key=?',key)?.value;
const writeNew=(file,data)=>writeFileSync(file,data,{flag:'wx',mode:0o600,flush:true});
const verify=(ok,message)=>check(ok,message,409);

function under(root,path){
  const r=relative(root,path);
  return !isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep);
}
function directory(path){
  const resolved=resolve(path);
  verify(existsSync(resolved)&&lstatSync(resolved).isDirectory()&&relative(resolved,realpathSync(resolved))==='',
    '请选择已存在的本地目录，不能通过符号链接访问');
  return resolved;
}
function folder(parent,name){
  const p=join(parent,name);
  if(!existsSync(p))mkdirSync(p,{mode:0o700});
  return directory(p);
}
function fresh(path){
  try{mkdirSync(path,{mode:0o700})}
  catch(e){if(e.code==='EEXIST')throw new Problem('目标已存在，空目录也不会覆盖',409);throw e}
  return directory(path);
}
function safeFile(path,maxBytes=Infinity){
  const st=lstatSync(path,{throwIfNoEntry:false});
  verify(st?.isFile()&&st.nlink===1&&st.size<=maxBytes&&relative(path,realpathSync(path))==='',
    '备份文件缺失、超出大小限制或指向其他位置');
  return st;
}
function bodyName(file){
  verify(typeof file==='string'&&file.toLowerCase().endsWith('.md'),'正文路径格式无效');
  const parts=file.split(/[\\/]/);
  for(const part of parts){
    verify(part&&!/^[.]|[. ]$|[<>:"|?*\x00-\x1F]|^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part),'正文有不安全路径');
  }
  return parts.join('/');
}
function objectName(id,digest){
  verify(typeof id==='string'&&idPattern.test(id)&&typeof digest==='string'&&digestPattern.test(digest),'正文标识或指纹无效');
  return id+'-'+digest+'.md';
}
function textBytes(file,id,digest) {
  safeFile(file,1024*1024);
  const bytes=readFileSync(file);
  const header=/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(bytes.toString('utf8'));
  const ids=[...(header?.[1]||'').matchAll(/^body_id:[ \t]*["']?([a-f0-9-]+)["']?[ \t]*\r?$/gmi)];
  verify(ids.length===1&&ids[0][1]===id&&hash(bytes)===digest,'正文被修改、损坏或归属不同，已停止操作');
  return bytes;
}
function validDb(db){
  verify(single(db,'PRAGMA user_version').user_version===1,'工作区数据版本不兼容');
  verify(single(db,'PRAGMA integrity_check').integrity_check==='ok','数据库完整性校验失败');
  verify(!single(db,'PRAGMA foreign_key_check'),'数据库含失效关联');
  verify(idPattern.test(metadata(db,'workspace'))&&metadata(db,'zone'),'缺少工作区标识或时区');
  verify(!single(db,"SELECT 1 FROM body b LEFT JOIN item i ON b.target=i.id WHERE i.id IS NULL OR i.kind NOT IN ('book','note','life') OR b.status<>'ok'"),
    '正文有重复标识、缺失或格式冲突，请先处理后再备份');
}

// Foreign keys alone cannot prove that a completion and its supplementary
// results refer to the same task. Check the rebuilt archive, whose schema is
// ours, including when the source predates the optional task_result table.
function checkResultHistory(db){
  verify(!single(db,`SELECT 1 FROM journal j LEFT JOIN task_result r ON r.seq=j.seq
    WHERE j.op='task-result' AND r.seq IS NULL LIMIT 1`),'任务成果历史不完整');
  verify(!single(db,`SELECT 1 FROM task_result r
    JOIN journal j ON j.seq=r.seq JOIN journal c ON c.seq=r.completion
    JOIN item t ON t.id=r.task LEFT JOIN item src ON src.id=r.source
    WHERE t.kind<>'task' OR j.op<>'task-result' OR j.target IS NOT r.task
      OR c.op<>'state' OR c.state IS NOT 'done' OR c.target IS NOT r.task
      OR EXISTS (SELECT 1 FROM journal u WHERE u.target=r.task AND u.op='state'
        AND u.seq>r.completion AND u.seq<r.seq)
      OR (r.source IS NOT NULL AND (src.kind NOT IN ('note','book','life')
        OR json_extract(src.details,'$.private')=1))
    LIMIT 1`),'任务成果与完成记录或引用来源不匹配');
}

// Validate the unfiltered history on our rebuilt schema. An old workspace
// may have no home row, but every saved home has one even after a reset.
function checkHomeHistory(db){
  let home;
  try{home=readHomeDetails(db)}
  catch(error){
    if(!(error instanceof Problem))throw error;
    throw new Problem('首页数据检查失败。'+error.message,409);
  }
  verify(home.rev>0||!single(db,"SELECT 1 FROM journal WHERE op='home-details' LIMIT 1"),
    '首页跟进或执行记录缺失');
}

// Build the archive from this application's schema. Never replay a backup's SQL text.
// No pages belonging to device keys, proposal drafts or retry receipts enter the archive.
function copyData(source,restore=false){
  const target=new DatabaseSync(':memory:');
  try{
    target.exec(schema);
    target.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
    source.exec('BEGIN');
    try {
      validDb(source);
      const defined=source.prepare("SELECT name,type FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','view','trigger')").all();
      verify(defined.every(r=>r.type==='table'&&[...tables,'device','proposal','receipt'].includes(r.name)),
        '工作区包含未适配的表，请先确认备份范围');
      for(const table of tables){
        if(extraTables.includes(table)&&!defined.some(r=>r.name===table))continue;
        const columns=target.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name);
        const from=source.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name);
        verify(columns.join(',')===from.join(','),'数据列与本版本不匹配');
        const insert=target.prepare('INSERT INTO '+table+' VALUES('+columns.map(()=>'?').join(',')+')');
        for(const row of source.prepare('SELECT * FROM '+table+' ORDER BY rowid').iterate()){
          if(table==='meta'&&!['zone','workspace'].includes(row.key))continue;
          if(table==='body')row.file=bodyName(row.file).split('/').join(sep);
          insert.run(...columns.map(k=>row[k]));
        }
      }
    }finally{source.exec('ROLLBACK')}
    if(restore){
      target.prepare("UPDATE meta SET value=? WHERE key='workspace'").run(uid());
      target.prepare("INSERT INTO event_batch(at,actor,affected) VALUES(?,'restore','[]')").run(new Date().toISOString());
    }
    target.exec('COMMIT');
    validDb(target);
    checkResultHistory(target);
    checkHomeHistory(target);
    verify(!single(target,`SELECT 1 FROM reading_unit u JOIN activity a ON a.id=u.activity_id
      JOIN item i ON i.id=a.target WHERE a.kind<>'reading' OR i.kind<>'book' LIMIT 1`),
      '阅读单位与活动或书籍不匹配');
    return target;
  }catch(e){target.close();throw e}
}
function saveDatabase(db,dir){
  const path=join(dir,'desk.sqlite');
  verify(!lstatSync(path,{throwIfNoEntry:false}),'拒绝覆盖现有数据库');
  db.prepare('VACUUM INTO ?').run(path);
  const bytes=safeFile(path).size;
  const checkFile=new DatabaseSync(path,{readOnly:true,allowExtension:false});
  try {
    validDb(checkFile);
    verify(epoch(db)===epoch(checkFile)&&metadata(db,'workspace')===metadata(checkFile,'workspace'),'写入快照时工作区版本不符');
  }finally{checkFile.close()}
  return {bytes,hash:hash(readFileSync(path))};
}
function bodyList(db){
  const seen=new Set();
  return db.prepare('SELECT target,file,hash,rev FROM body ORDER BY target').all().map(row=>{
    const file=bodyName(row.file),key=file.normalize('NFC').toLowerCase();
    verify(!seen.has(key),'两个正文文件的路径冲突');
    seen.add(key);
    objectName(row.target,row.hash);
    return {...row,file};
  });
}

export function checkEvidence(db,files){
  for(const r of db.prepare(`SELECT source,source_hash FROM progress WHERE source_hash IS NOT NULL
    UNION SELECT source,source_hash FROM task_result WHERE source_hash IS NOT NULL`).iterate()){
    verify(files.has(objectName(r.source,r.source_hash)),'项目进展或任务成果引用的历史正文修订缺失');
  }
  // A saved quotation refers to a revision, even if its book was later edited or archived.
  for(const r of db.prepare(`SELECT json_extract(details,'$.excerpt.book') AS book,
    json_extract(details,'$.excerpt.hash') AS digest FROM item
    WHERE kind='note' AND json_type(details,'$.excerpt')='object'`).iterate()){
    verify(files.has(objectName(r.book,r.digest)),'笔记摘录引用的历史正文修订缺失');
  }
}

export function takeBackup(s){
  const root=directory(s.root);
  verify(directory(s.bodies.root)===join(root,'Vault')&&directory(s.bodies.history)===join(root,'body-versions'),
    '工作区正文或历史目录不匹配');
  const changes=s.bodies.scan();
  verify(!changes.length,'检测到外部正文变更。请查看工作台的新版本后重新备份');
  const db=copyData(s.db);
  try{
    const version=epoch(db),created=new Date().toISOString(),bodies=bodyList(db);
    const ids=new Set(bodies.map(b=>b.target));
    const revisions=new Map();
    for(const entry of readdirSync(s.bodies.history,{withFileTypes:true})){
      const m=/^([a-f0-9-]{36})-([a-f0-9]{64})\.md$/.exec(entry.name);
      if(!m||!ids.has(m[1]))continue;
      const path=join(s.bodies.history,entry.name);
      revisions.set(entry.name,{target:m[1],hash:m[2],path,mtime:Math.floor(safeFile(path).mtimeMs)});
    }
    for(const b of bodies){
      const path=join(s.bodies.root,b.file),name=objectName(b.target,b.hash);
      textBytes(path,b.target,b.hash);
      if(!revisions.has(name))revisions.set(name,{target:b.target,hash:b.hash,path,mtime:Math.floor(safeFile(path).mtimeMs)});
    }
    checkEvidence(db,revisions);
    const parent=folder(root,'backups');
    const path=fresh(join(parent,created.replace(/[:.]/g,'-')+'-'+uid()));
    const texts=folder(path,'texts');
    const database=saveDatabase(db,path);
    const files=[];
    for(const [name,r] of revisions){
      const bytes=textBytes(r.path,r.target,r.hash);
      writeNew(join(texts,name),bytes);
      textBytes(join(texts,name),r.target,r.hash);
      files.push({target:r.target,hash:r.hash,bytes:bytes.length,mtime:r.mtime});
    }
    // If an uncoordinated editor changed a file while the archive was being
    // assembled, the directory stays unsealed and cannot be restored.
    for(const b of bodies)textBytes(join(s.bodies.root,b.file),b.target,b.hash);
    verify(epoch(s.db)===version,'工作区已变更，请重新生成备份');
    const manifest={format,created,version,workspace:metadata(db,'workspace'),database,bodies,files};
    const text=JSON.stringify(manifest,null,2)+'\n';
    writeNew(join(path,'manifest.json'),text);
    return {path,version,created,bodies:bodies.length,revisions:files.length,
      bytes:database.bytes+Buffer.byteLength(text)+files.reduce((sum,r)=>sum+r.bytes,0)};
  }finally{db.close()}
}

function inspectArchive(dir) {
  const manifestPath=join(dir,'manifest.json'),dbPath=join(dir,'desk.sqlite');
  safeFile(manifestPath,128*1024*1024);
  let data;
  try{data=JSON.parse(readFileSync(manifestPath,'utf8'))}
  catch{throw new Problem('清单无法读取，备份可能未完成',409)}
  verify(data?.format===format&&Array.isArray(data.bodies)&&Array.isArray(data.files),'清单格式或版本不匹配');
  for(const suffix of ['-wal','-shm','-journal'])verify(!lstatSync(dbPath+suffix,{throwIfNoEntry:false}),'快照旁存在额外日志，不能还原');
  verify(safeFile(dbPath).size===data.database?.bytes&&hash(readFileSync(dbPath))===data.database.hash,'数据库快照指纹不符');
  const archive=new DatabaseSync(dbPath,{readOnly:true,allowExtension:false});
  let db;
  try{
    archive.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    verify(metadata(archive,'workspace')===data.workspace&&epoch(archive)===data.version,'工作区或备份版本不同');
    verify(JSON.stringify(bodyList(archive))===JSON.stringify(data.bodies),'正文清单与数据库不一致');
    db=copyData(archive,true);
  }finally{archive.close()}
  try{
    const texts=directory(join(dir,'texts')),seen=new Set(),ids=new Set(data.bodies.map(b=>b.target));
    for(const r of data.files){
      const name=objectName(r?.target,r?.hash);
      verify(ids.has(r.target)&&!seen.has(name)&&Number.isSafeInteger(r.mtime)&&r.mtime>=0&&r.mtime<8640000000000000,'正文修订清单无效');
      verify(textBytes(join(texts,name),r.target,r.hash).length===r.bytes,'正文长度与清单不同');
      seen.add(name);
    }
    for(const b of data.bodies)verify(seen.has(objectName(b.target,b.hash)),'缺少当前正文修订');
    checkEvidence(db,seen);
    return {texts,db,data};
  }catch(e){db.close();throw e}
}

export function restoreBackup(source,destination){
  check(typeof source==='string'&&source.trim()&&typeof destination==='string'&&destination.trim(),'请提供备份目录与新的还原目录');
  const dir=directory(source),dest=resolve(destination),parent=directory(dirname(dest));
  verify(!under(dir,dest)&&!lstatSync(dest,{throwIfNoEntry:false}),'目标已存在或位于备份内部，请指定新目录');
  for(let p=parent;;p=dirname(p)){
    verify(!existsSync(join(p,'desk.sqlite'))&&!existsSync(join(p,'.obsidian')),'还原目录不能放在现有工作区或 Vault 内');
    if(p===dirname(p))break;
  }
  const {data,db,texts}=inspectArchive(dir);
  try{
    const path=fresh(dest),vault=folder(path,'Vault'),history=folder(path,'body-versions');
    for(const r of data.files){
      const name=objectName(r.target,r.hash),output=join(history,name);
      writeNew(output,textBytes(join(texts,name),r.target,r.hash));
      utimesSync(output,r.mtime/1000,r.mtime/1000);
    }
    for(const b of data.bodies){
      const parts=bodyName(b.file).split('/'),base=parts.pop();
      let sub=vault;
      for(const part of parts)sub=folder(sub,part);
      const output=join(sub,base);
      writeNew(output,textBytes(join(history,objectName(b.target,b.hash)),b.target,b.hash));
      textBytes(output,b.target,b.hash);
    }
    saveDatabase(db,path);
    return {path,workspace:metadata(db,'workspace'),version:epoch(db),sourceVersion:data.version,
      bodies:data.bodies.length,revisions:data.files.length};
  } finally{db.close()}
}
