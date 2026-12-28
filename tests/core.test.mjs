import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {get} from 'node:http';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {start} from '../server/main.mjs';
import {deskServer} from '../server/http.mjs';
import {Store} from '../server/store.mjs';
import {restoreBackup} from '../server/restore.mjs';
import {ensureManagedView} from '../server/markdown.mjs';
import {extensions} from '../server/extensions.mjs';

function temporary(t){
  const base=realpathSync(tmpdir());
  const dir=mkdtempSync(join(base,'daily-workbench-test-'));
  t.after(()=>{
    assert.equal(realpathSync(dir),dir);
    assert.equal(dirname(dir),base);
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  return dir;
}

async function open(root,options={}){
  const app=deskServer({root,port:0,calendarLayer:{close(){}},...options});
  try{
    const url=await app.listen();
    const res=await fetch(url+'/api/session',{headers:{'x-desk-client':'web'}});
    assert.equal(res.status,200);
    const {csrf,daily,demo,workspace}=await res.json();
    assert.equal(daily,true);
    assert.equal(demo,false);
    const cookie=res.headers.get('set-cookie');
    assert.match(cookie,/HttpOnly; SameSite=Strict/);
    const headers={cookie:cookie.split(';')[0],'x-desk-token':csrf,'content-type':'application/json'};
    const request=(path,body,extra={},method=body===undefined?'GET':'POST')=>
      fetch(url+'/api/'+path,{method,headers:{...headers,...extra},body:JSON.stringify(body)});
    const api=async(...args)=>{
      const result=await request(...args);
      const text=await result.text();
      assert.equal(result.status,200,args[0]+' '+text);
      return JSON.parse(text);
    };
    const write=actions=>api('command',{requestId:randomUUID(),base:app.store.epoch(),actions});
    return {...app,url,workspace,request,api,write};
  }catch(error){await app.close();throw error}
}

test('the local session authorizes browser writes and serves only approved web assets',async t=>{
  const root=temporary(t);
  assert.throws(()=>deskServer({root,host:'0.0.0.0'}));
  const app=await open(root);
  try{
    const shell=await fetch(app.url+'/');
    assert.equal(shell.status,200);
    assert.equal(shell.headers.get('x-frame-options'),'DENY');
    assert.match(shell.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    const pane=await fetch(app.url+'/workspace-pane.html',{method:'HEAD'});
    assert.equal(pane.status,200);
    assert.equal(pane.headers.get('x-frame-options'),'SAMEORIGIN');
    assert.match(pane.headers.get('content-security-policy'),/connect-src 'self'/);
    assert.equal(await pane.text(),'');
    for(const file of ['server/main.mjs','data/personal/desk.sqlite','running.pid','package.json','%2e%2e%2fdesk.sqlite'])
      assert.equal((await fetch(app.url+'/'+file)).status,404,file);
    assert.equal((await fetch(app.url+'/api/session')).status,403);
    assert.equal((await fetch(app.url+'/api/state')).status,401);
    const wrongHost=await new Promise((resolve,reject)=>{
      get(app.url+'/',{headers:{host:'example.invalid'}},response=>{
        response.resume();resolve(response.statusCode);
      }).on('error',reject);
    });
    assert.equal(wrongHost,403);
    assert.equal((await app.request('state',undefined,{origin:'https://example.invalid'})).status,403);
    const command={base:0,requestId:randomUUID(),actions:[{op:'create',kind:'task',title:'Draft'}]};
    assert.equal((await app.request('command',command,{'x-desk-token':''})).status,403);
    assert.equal((await app.request('command',command,{'content-type':'text/plain'})).status,415);
    assert.equal((await app.request('ask',{provider:'remote',message:'test'})).status,403);
    assert.equal((await app.request('ollama',{action:'connect'},{'x-desk-token':''})).status,403);
    assert.equal((await app.request('google-calendar/connect',{}, {origin:'https://example.invalid'})).status,403);
    assert.deepEqual(await app.api('folio/status'),{available:false,mode:'builtin'});
    assert.deepEqual((await app.api('state')).items,[]);
  }finally{await app.close()}
});

test('preview, extension writes, event stream, revision checks and retries share one transaction',async t=>{
  const extensions=s=>({
    prefix:'/api/folio',
    route(path,verb,params,data,owner){return {path,verb,scope:params.get('scope'),owner:!!owner,workspace:s.workspace}},
    observeBefore(store){return store.get('SELECT count(*) AS n FROM item').n},
    observeAfter(store,a,before){
      store.run("INSERT OR REPLACE INTO folio_settings VALUES('example',?)",JSON.stringify({before,op:a.op}));
    }
  });
  const app=await open(temporary(t),{extensions});
  try{
    assert.deepEqual(await app.api('folio/test?scope=notes'),
      {path:'/api/folio/test',verb:'GET',scope:'notes',owner:true,workspace:app.workspace});
    assert.equal((await app.request('folio/test',{}, {'x-desk-token':''})).status,403);
    const actions=[{op:'create',kind:'project',title:'Guide',details:{estimate:1}},
      {op:'create',kind:'task',parent:'$0',title:'Proofread'}];
    const trial=await app.api('preview',{base:0,actions});
    assert.equal(trial.effects.length,2);
    assert.equal(app.store.epoch(),0);
    assert.equal(app.store.get('SELECT * FROM folio_settings'),undefined);
    const events=await app.request('events');
    const reader=events.body.getReader();
    try{
      assert.match(Buffer.from((await reader.read()).value).toString(),/event: change\ndata: 0/);
      const cmd={base:0,actions,requestId:randomUUID()};
      const reply=await app.api('command',cmd);
      assert.equal(reply.version,1);
      assert.match(Buffer.from((await reader.read()).value).toString(),/event: change\ndata: 1/);
      assert.equal((await app.api('command',cmd)).replay,true);
      assert.equal((await app.request('command',{...cmd,requestId:randomUUID()})).status,409);
      assert.equal((await app.request('command',{...cmd,actions:[actions[0]]})).status,409);
      const delta=await app.api('changes?after=0&seq=0&workspace='+app.workspace);
      assert.equal(delta.mode,'delta');
      assert.equal(delta.parts.items.rows.length,2);
      const insight=await app.api('insight?id='+reply.result[0].id);
      assert.equal(insight.original.built,1);
      assert.equal(insight.tasks[0].id,reply.result[1].id);
      const exported=await app.api('export');
      assert.deepEqual(JSON.parse(exported.extension.settings[0].config),{before:1,op:'create'});
    }finally{await reader.cancel()}
  }finally{await app.close()}
});

test('markdown revisions survive restart, reject stale writes and restore into a separate workspace',async t=>{
  const dir=temporary(t),root=join(dir,'personal'),restored=join(dir,'restored');
  const app=await open(root);
  let route,id,first,backup;
  try{
    const result=await app.write([{op:'create',kind:'note',title:'Draft'}]);
    id=result.result[0].id;
    route='bodies/'+id;
    first=await app.api(route,{text:'Revision one',hash:null},{},'PUT');
    const location=join(root,'Vault',first.file);
    assert.match(readFileSync(location,'utf8'),/body_id: /);
    appendFileSync(location,' + external edit');
    assert.equal((await app.request(route,{text:'Stale',hash:first.hash},{},'PUT')).status,409);
    const second=await app.api(route);
    assert.equal(second.text,'Revision one + external edit');
    assert.equal(second.versions.length,2);
    assert.equal((await app.api(route+'?version='+first.hash)).text,'Revision one');
    const view=join(root,'Vault','Managed notes.base');
    assert.ok(readFileSync(view,'utf8').includes(app.url+'/'));
    ensureManagedView(join(root,'Vault'),8123);
    assert.match(readFileSync(view,'utf8'),/127\.0\.0\.1:8123\//);
    appendFileSync(view,'\n# custom note\n');
    const localOnly=randomUUID();
    await app.api('pair',{name:localOnly,scope:'agent'});
    app.store.propose([{op:'create',kind:'task',title:localOnly}]);
    app.store.run("INSERT INTO meta VALUES('preferences',?)",localOnly);
    app.store.run("INSERT INTO folio_settings VALUES('test',?)",JSON.stringify({active:true}));
    backup=await app.api('backup',{});
    assert.equal(backup.revisions,2);
    assert.equal(backup.bodies,1);
    assert.ok(!readFileSync(join(backup.path,'desk.sqlite')).includes(localOnly));
    const data=await app.api('export');
    assert.equal(data.texts[0].text,second.text);
    assert.ok(!JSON.stringify(data).includes(localOnly));
  }finally{await app.close()}
  const again=await open(root);
  try{
    assert.equal(again.workspace,app.workspace);
    assert.equal((await again.api(route)).text,'Revision one + external edit');
    assert.match(readFileSync(join(root,'Vault','Managed notes.base'),'utf8'),/# custom note/);
    assert.throws(()=>restoreBackup(backup.path,root),error=>error.code===409);
    const info=restoreBackup(backup.path,restored);
    assert.equal(info.sourceVersion,backup.version);
    assert.notEqual(info.workspace,app.workspace);
    const recovered=new Store(restored);
    try{
      assert.equal(recovered.bodies.read(id).text,'Revision one + external edit');
      assert.equal(recovered.bodies.version(id,first.hash),'Revision one');
      assert.equal(recovered.pending().length,0);
      assert.equal(recovered.get("SELECT value FROM meta WHERE key='preferences'"),undefined);
      assert.equal(recovered.get('SELECT count(*) AS n FROM receipt').n,0);
      assert.equal(recovered.get("SELECT config FROM folio_settings WHERE name='test'").config,'{"active":true}');
    }finally{recovered.close()}
    appendFileSync(join(backup.path,'texts',id+'-'+first.hash+'.md'),'unexpected');
    assert.throws(()=>restoreBackup(backup.path,join(dir,'invalid')),error=>error.code===409);
    assert.equal(existsSync(join(dir,'invalid')),false);
  }finally{await again.close()}
});

test('paired devices cannot confirm proposals, read private feedback, change integrations or bypass revocation',async t=>{
  const ai={ask(store,input,access){
    assert.equal(input.provider,'ollama');
    return {readBodies:access.readBodies,proposal:store.propose([{op:'create',kind:'task',title:input.message}])};
  }};
  const app=await open(temporary(t),{ai});
  try{
    const secret=randomUUID();
    await app.write([{op:'create',kind:'feedback',title:secret},
      {op:'create',kind:'task',title:'Public',details:{summary:secret}}]);
    const device=await app.api('pair',{scope:'agent',name:'Local assistant'});
    const headers={authorization:'Bearer '+device.token};
    const visible=await app.api('state',undefined,headers);
    assert.equal(visible.deviceScope,'agent');
    assert.equal(visible.items.length,1);
    assert.ok(!JSON.stringify(visible).includes(secret));
    for(const name of ['export','devices','paths','google-calendar/status','folio/status','capabilities','changes','events'])
      assert.equal((await app.request(name,undefined,headers)).status,403,name);
    for(const name of ['command','backup','ollama','google-calendar/connect','tasks-out'])
      assert.equal((await app.request(name,{},headers)).status,403,name);
    const ask=await app.api('ask',{message:'New draft'},headers);
    assert.equal(ask.readBodies,false);
    assert.equal(app.store.epoch(),1);
    const body={id:ask.proposal.id,base:1,requestId:randomUUID()};
    assert.equal((await app.request('confirm',body,headers)).status,403);
    assert.equal((await app.api('confirm',body)).version,2);
    const another=await app.api('ask',{message:'Discard'});
    await app.api('cancel',{id:another.proposal.id});
    assert.equal((await app.request('confirm',{id:another.proposal.id,base:2,requestId:randomUUID()})).status,409);
    await app.api('revoke',{id:device.id});
    assert.equal((await app.request('state',undefined,headers)).status,401);
    const notes=await app.api('pair',{scope:'obsidian',name:'Notes'});
    const bridge={authorization:'Bearer '+notes.token};
    assert.equal((await app.request('command',{actions:[null]},bridge)).status,400);
    const actions=[{op:'create',kind:'note',title:'Blocked'}];
    assert.equal((await app.request('command',{base:2,requestId:randomUUID(),actions},bridge)).status,403);
    const allowed=[{op:'create',kind:'task',title:'From notes'}];
    assert.equal((await app.api('command',{base:2,requestId:randomUUID(),actions:allowed},bridge)).version,3);
  }finally{await app.close()}
});

test('offline task edits require a matching issue record and an explicit local commit',async t=>{
  const app=await open(temporary(t));
  try{
    await app.write([{op:'create',kind:'task',title:'Original'}]);
    const packet=await app.api('tasks-out',{});
    const {id,rev}=packet.items[0];
    const input={format:'desk-edits-v1',workspace:packet.workspace,packetId:packet.packetId,
      edits:[{id,rev,changes:{state:'done'}}]};
    assert.equal((await app.request('tasks-in',{...input,workspace:randomUUID()})).status,409);
    const proposal=await app.api('tasks-in',input);
    assert.equal(proposal.rows[0].conflict,false);
    assert.equal(app.store.item(id).state,'open');
    await app.write(proposal.rows[0].actions);
    assert.equal(app.store.item(id).state,'done');
    assert.equal((await app.api('tasks-in',input)).rows[0].conflict,true);
    const editor=await app.request('offline-editor');
    assert.equal(editor.status,200);
    assert.match(editor.headers.get('content-disposition'),/attachment/);
    assert.match(await editor.text(),/desk-edits-v1/);
  }finally{await app.close()}
});

test('an optional collection shares the workspace version, confirmation and backup history',async t=>{
  const dataRoot=temporary(t),dir=join(dataRoot,'extensions','panorama');
  const options={extensions:store=>extensions(store,{dataRoot})};
  const root=join(dataRoot,'personal'),dest=join(dataRoot,'recovered');
  const plain=await open(root,options);
  try{
    assert.equal((await plain.api('folio/status')).mode,'builtin');
  }finally{await plain.close()}
  mkdirSync(dir,{recursive:true});
  const schema=[{id:'90',name:'Materials',title:'Label',properties:[
    {name:'Label',type:'title'},{name:'Color',type:'text'}]}];
  for(const [name,value] of Object.entries({schema,expressions:{},templates:{}}))
    writeFileSync(join(dir,name+'.json'),JSON.stringify(value),{flag:'wx'});
  const app=await open(root,options);
  let id;
  try{
    assert.equal((await app.api('folio/status')).available,true);
    const command={op:'create',db:'90',fields:{Label:'Pencil',Color:'Blue'}};
    const {token}=await app.api('folio/preview',{base:0,command});
    assert.equal(app.store.epoch(),0);
    assert.deepEqual((await app.api('folio')).rows['90'],[]);
    const result=await app.api('folio/confirm',{token});
    id=result.result.open;
    assert.equal(result.version,1);
    assert.equal((await app.api('folio/confirm',{token})).replay,true);
    const delta=await app.api('changes?after=0&seq=0&workspace='+app.workspace);
    assert.equal(delta.mode,'delta');
    assert.equal(delta.history[0].op,'folio');
    const {extension}=await app.api('export');
    assert.equal(extension.folio[0].id,id);
    assert.equal(extension.log.length,1);
    const backup=await app.api('backup',{});
    restoreBackup(backup.path,dest);
  }finally{await app.close()}
  const recovered=await open(dest,options);
  try{
    assert.notEqual(recovered.workspace,app.workspace);
    assert.equal((await recovered.api('folio/record?id='+id)).row.fields.Color,'Blue');
    assert.equal((await recovered.api('folio')).history.length,1);
    assert.equal(existsSync(join(dest,'extensions')),false);
  }finally{await recovered.close()}
});

test('the launcher checks its arguments, refuses a second owner and releases locks on failure and shutdown',async t=>{
  const dir=temporary(t),root=join(dir,'temporary workspace'),lock=join(root,'running.pid');
  const original=process.exitCode;
  const warnings=t.mock.method(console,'error',()=>{});
  const occupied=await open(join(dir,'occupied'));
  const port=String(occupied.server.address().port);
  const run=number=>start({args:['--root',root,'--port',number],calendarLayer:{close(){}}});
  try{
    try{
      assert.equal(await run('0'),undefined);
      assert.equal(existsSync(root),false);
      assert.equal(await run(port),undefined);
      assert.equal(existsSync(lock),false);
      assert.match(warnings.mock.calls[1].arguments[0],/端口.*已占用/);
    }finally{await occupied.close()}
    const app=await run(port);
    assert.ok(app);
    try{
      assert.equal(readFileSync(lock,'utf8'),String(process.pid));
      assert.equal(await run(port),undefined);
      assert.match(warnings.mock.calls[2].arguments[0],/进程锁/);
      assert.equal(readFileSync(lock,'utf8'),String(process.pid));
      assert.equal(app.server.listening,true);
    }finally{await app.close()}
    assert.equal(existsSync(lock),false);
    writeFileSync(lock,'invalid',{flag:'wx'});
    assert.equal(await run(port),undefined);
    assert.equal(readFileSync(lock,'utf8'),'invalid');
  }finally{process.exitCode=original}
});
