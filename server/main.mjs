import {deskServer,dailyPort} from './http.mjs';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync,unlinkSync,lstatSync} from 'node:fs';
import {parseArgs} from 'node:util';

const defaultRoot=fileURLToPath(new URL('../data/personal/',import.meta.url));
const usage='用法：node server.mjs [--port 1-65535] [--root 工作区目录]';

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

export async function start({extensions,calendarLayer,args=process.argv.slice(2)}={}){
  let config;
  try{config=settings(args)}
  catch{console.error(usage);process.exitCode=1;return}
  const {root,port}=config;
  let release;
  try{release=lockWorkspace(root)}
  catch(error){
    console.error(error.code==='EEXIST'?'此工作区已有服务或进程锁尚未解除。':'无法锁定工作区，请检查目录权限。');
    process.exitCode=1;return;
  }
  process.once('exit',release);
  let app;
  try{
    app=deskServer({root,port,extensions,calendarLayer});
    const address=await app.listen();
    console.log('Daily Workbench  '+address+'/');
  }catch(error){
    await app?.close();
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
