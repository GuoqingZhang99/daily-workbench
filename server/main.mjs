import {deskServer,dailyPort} from './http.mjs';
import {startCompanion,companionReady} from '../design/apple/apple.mjs';
import {localDirectory} from './local-directory.mjs';
import {Store} from './store.mjs';
import {exampleStoreClass,importCurrentWorkspace,starterDay} from './example-data.mjs';
import {makeDesk} from '../public/dense.js';
import {fileURLToPath} from 'node:url';
import {resolve,join,dirname,basename} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync,unlinkSync,lstatSync,mkdtempSync,realpathSync,renameSync,rmSync} from 'node:fs';
import {parseArgs} from 'node:util';

const defaultRoot=fileURLToPath(new URL('../data/personal/',import.meta.url));
const usage='用法：node server.mjs [--port 1-65535] [--root 工作区目录]';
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

// Build the initial records as ordinary workspace writes. Only an absent
// destination can be initialized. An existing workspace, even an empty one,
// is always opened in place and will never be re-seeded during an upgrade.
export function initializeWorkspace(directory){
  const root=resolve(directory),parent=dirname(root);
  if(stat(root)){
    if(!stat(root).isDirectory())throw Error('工作区目录不可用。');
    return false;
  }
  mkdirSync(parent,{recursive:true,mode:0o700});
  const base=realpathSync(parent);
  const temp=mkdtempSync(join(base,'.workbench-init-'));
  let installed=false;
  try{
    const InitialStore=exampleStoreClass(Store);
    let stamp;
    const clock=time=>{stamp=Math.max(stamp??0,Date.parse(starterDay+'T'+time))};
    clock('16:39:46');
    const store=new InitialStore(temp,{port:0,now:()=>new Date(stamp++).toISOString()});
    try{
      store.transaction(()=>importCurrentWorkspace(store,makeDesk(),clock));
    }finally{store.close()}
    if(stat(root))throw Error('已有工作区，不覆盖。');
    renameSync(temp,root);
    installed=true;
    return true;
  }finally{
    if(!installed&&dirname(temp)===base&&basename(temp).startsWith('.workbench-init-')&&
       realpathSync(temp)===temp)rmSync(temp,{recursive:true,force:true,maxRetries:3});
  }
}

export async function start({extensions,calendarLayer,args=process.argv.slice(2)}={}){
  let config;
  try{config=settings(args)}
  catch{console.error(usage);process.exitCode=1;return}
  const {root,port}=config;
  let release;
  try{
    if(root===resolve(defaultRoot))localDirectory(dirname(root));
    initializeWorkspace(root);
    release=lockWorkspace(root);
  }
  catch(error){
    console.error(error.code==='EEXIST'?'此工作区已有服务或进程锁尚未解除。':'无法锁定工作区，请检查目录权限。');
    process.exitCode=1;return;
  }
  process.once('exit',release);
  let app;
  try{
    app=deskServer({root,port,extensions,calendarLayer,viewReady:port===dailyPort?companionReady:undefined});
    console.log('日常工作台  '+await app.listen()+'/');
  }catch(error){
    if(app)await app.close();
    process.off('exit',release);release();
    console.error(error.code==='EADDRINUSE'
      ? '端口 '+port+' 已占用。请检查工作台是否已启动，切换程序版本前请先停止旧服务。'
      : '工作台启动失败，请检查目录权限和数据库版本。');
    process.exitCode=1;return;
  }
  // Custom ports isolate independent workspaces. Never send such a session
  // to the default desk through its second presentation.
  const companion=port===dailyPort?await startCompanion():null;
  async function close(){
    try{await companion?.close()}finally{await app.close()}
  }
  let stopping;
  const stop=()=>stopping??=close().finally(()=>{
    process.off('SIGINT',stop);process.off('SIGTERM',stop);
    process.off('exit',release);release();
  });
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  return {...app,close:stop};
}

if(import.meta.main)await start();
