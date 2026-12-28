import {deskServer,dailyPort} from './http.mjs';
import {Store} from './store.mjs';
import {exampleStoreClass,importExample,addWorkshopCases} from './example-data.mjs';
import {makeDesk} from '../public/dense.js';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,join,dirname,basename} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync,unlinkSync,lstatSync,mkdtempSync,realpathSync,renameSync,rmSync} from 'node:fs';
import {parseArgs} from 'node:util';

const defaultRoot=fileURLToPath(new URL('../data/personal/',import.meta.url));
const usage='用法：node server.mjs [--port 1-65535] [--root 工作区目录]';
const marker='example-workspace.json';
const exampleDay=makeDesk().today;
const stat=path=>lstatSync(path,{throwIfNoEntry:false});

function settings(args){
  const {values}=parseArgs({args,options:{port:{type:'string'},root:{type:'string'}}});
  const port=values.port===undefined?dailyPort:Number(values.port);
  if(values.port!==undefined&&!/^\d+$/.test(values.port)||port<1||port>65535||
     values.root!==undefined&&!values.root.trim())throw new Error(usage);
  return {port,root:resolve(values.root??defaultRoot)};
}

function lockWorkspace(root){
  mkdirSync(root,{recursive:true,mode:0o700});
  const file=join(root,'running.pid'),owner=String(process.pid);
  const prior=lstatSync(file,{throwIfNoEntry:false});
  if(prior?.isFile()&&prior.nlink===1&&prior.size<=16){
    const previous=readFileSync(file,'utf8'),pid=Number(previous);
    if(Number.isSafeInteger(pid)&&pid>0){
      try{process.kill(pid,0)}catch(error){
        if(error.code==='ESRCH'&&readFileSync(file,'utf8')===previous)unlinkSync(file);
      }
    }
  }
  writeFileSync(file,owner,{flag:'wx',mode:0o600});
  return ()=>{
    try{
      if(lstatSync(file,{throwIfNoEntry:false})?.isFile()&&readFileSync(file,'utf8')===owner)unlinkSync(file);
    }catch(error){console.warn('进程锁清理未完成',error.code)}
  };
}

// The example has a fixed planning date. Keep real timestamps for running
// timers and use their saved planning day when reporting the elapsed time.
class ExampleStore extends Store{
  today(){return exampleDay}
  report(unit,at){
    return this.snapshot(()=>{
      const report=super.report(unit,at);
      const timers=this.all("SELECT start_at,end_at FROM activity WHERE kind='timer' AND end_at IS NOT NULL AND day BETWEEN ? AND ?",report.first,report.last);
      const elapsed=timers.reduce((ms,t)=>ms+Math.max(0,Date.parse(t.end_at)-Date.parse(t.start_at)),0);
      const timerMinutes=Math.round(elapsed/60000);
      return {...report,timerMinutes,minutes:report.manualMinutes+timerMinutes};
    });
  }
}

// A directory supplied via --root is never an import target. Build a new
// sibling from bundled fictional data, then open it only after a full commit.
function initializeExample(root){
  const parent=dirname(root);
  const temp=mkdtempSync(join(parent,'.workbench-example-'));
  let installed=false;
  try{
    const ImportStore=exampleStoreClass(ExampleStore);
    // Give the fictional records a consistent date in the host timezone.
    // The reopened workspace always uses a real clock for subsequent edits.
    const importedAt=new Date(exampleDay+'T10:45:00').toISOString();
    const store=new ImportStore(temp,{port:0,now:()=>importedAt});
    try{
      store.transaction(()=>{
        const imported=importExample(store,makeDesk(),exampleDay);
        addWorkshopCases(store,imported);
        store.run("INSERT INTO meta(key,value) VALUES('example-day',?)",exampleDay);
      });
      writeFileSync(join(temp,marker),JSON.stringify({workspace:store.workspace,day:exampleDay}),
        {flag:'wx',mode:0o600,flush:true});
    }finally{store.close()}
    if(stat(root))throw Error('示例目录已存在，未覆盖。');
    renameSync(temp,root);
    installed=true;
  }finally{
    if(!installed&&dirname(temp)===parent&&basename(temp).startsWith('.workbench-example-')&&realpathSync(temp)===temp)
      rmSync(temp,{recursive:true,force:true,maxRetries:3});
  }
}

function checkExample(root){
  const dbPath=join(root,'desk.sqlite'),flag=join(root,marker);
  const validFile=path=>{const info=stat(path);return info?.isFile()&&info.nlink===1};
  if(!stat(root)?.isDirectory()||realpathSync(root)!==root||
     !validFile(flag)||stat(flag).size>256||!validFile(dbPath))throw Error('目录不是独立示例工作区。');
  for(const suffix of ['-wal','-shm','-journal']){
    if(stat(dbPath+suffix)&&!validFile(dbPath+suffix))throw Error('示例数据库日志不可用。');
  }
  for(const dir of ['Vault','Vault/Notes','body-versions','pending-body']){
    if(!stat(join(root,dir))?.isDirectory())throw Error('示例笔记目录不可用。');
  }
  const info=JSON.parse(readFileSync(flag,'utf8'));
  if(info.day!==exampleDay||typeof info.workspace!=='string')throw Error('示例标记已变更。');
  // An ordinary read-only SQLite connection may create a journal. Check the
  // original role and workspace first without writing to an existing folder.
  const url=pathToFileURL(dbPath);
  url.searchParams.set('immutable','1');
  const db=new DatabaseSync(url.href,{readOnly:true,allowExtension:false});
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    const get=key=>db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value;
    if(get('workspace')!==info.workspace||get('example-day')!==exampleDay)throw Error('示例工作区标识不匹配。');
  }finally{db.close()}
  return info.workspace;
}

export function createExampleStore(directory){
  const root=resolve(directory);
  if(root===dirname(root)||realpathSync(dirname(root))!==dirname(root))throw Error('示例目录不可用。');
  if(!stat(root))initializeExample(root);
  const expected=checkExample(root);
  const unlock=lockWorkspace(root);
  let store;
  try{
    store=new ExampleStore(root,{port:0});
    if(store.workspace!==expected)throw Error('示例工作区已变化。');
    store.example=true;
    process.once('exit',unlock);
    const close=store.close.bind(store);
    let closed=false;
    store.close=()=>{
      if(closed)return;
      closed=true;
      try{close()}finally{process.off('exit',unlock);unlock()}
    };
    return store;
  }catch(error){store?.close();unlock();throw error}
}

export async function start({extensions,calendarLayer,args=process.argv.slice(2)}={}){
  let config;
  try{config=settings(args)}
  catch{console.error(usage);process.exitCode=1;return}
  const {root,port}=config;
  let release;
  try{
    if(stat(join(root,marker))){
      console.error('不能把示例目录作为个人库启动。请用 --root 选择其他目录。');
      process.exitCode=1;return;
    }
    release=lockWorkspace(root);
  }
  catch(error){
    console.error(error.code==='EEXIST'?'此工作区已有服务或进程锁尚未解除。':'无法锁定工作区，请检查目录权限。');
    process.exitCode=1;return;
  }
  process.once('exit',release);
  let app,exampleStore;
  try{
    try{exampleStore=createExampleStore(root+'.example')}
    catch{console.warn('示例工作区不可用，已保留原目录。个人库仍可正常使用。')}
    app=deskServer({root,port,extensions,calendarLayer,exampleStore});
    const address=await app.listen();
    if(exampleStore)console.log('Daily Workbench  '+address+'/?example=1  示例工作区');
    console.log('个人工作区  '+address+'/');
  }catch(error){
    if(app)await app.close();
    else exampleStore?.close();
    process.off('exit',release);release();
    console.error(error.code==='EADDRINUSE'
      ? '端口 '+port+' 已占用。请用 node server.mjs --port '+(port===43131?43132:43131)+' 另选端口。'
      : '工作台启动失败，请检查目录权限和数据库版本。');
    process.exitCode=1;return;
  }
  const close=app.close;
  let stopping;
  const stop=()=>stopping??=close().finally(()=>{
    process.off('SIGINT',stop);process.off('SIGTERM',stop);
    process.off('exit',release);release();
  });
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  return {...app,close:stop};
}

if(import.meta.main)await start();
