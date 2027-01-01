import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {dailyPort,deskServer} from '../server/http.mjs';
import {initializeWorkspace} from '../server/main.mjs';
import {Store} from '../server/store.mjs';
import {extensions} from '../server/extensions.mjs';
import {makeDesk} from '../public/dense.js';

test('the base inputs are reusable and independent of the workspace clock',()=>{
  const demo=makeDesk();
  assert.equal(demo.today,'2026-12-26');
  assert.equal(new Date(demo.today+'T12:00:00Z').getUTCDay(),6);
  const tasks=demo.tasks.filter(task=>task.date===demo.today);
  assert.equal(tasks.filter(task=>!task.done).length,12);
  assert.equal(tasks.filter(task=>task.done).length,4);
  assert.equal(demo.slots.filter(slot=>slot.date===demo.today).length,9);
  assert.equal(demo.projects.length,12);
  const original=tasks[0].title;
  tasks[0].title='This change must remain in the first trial';
  assert.equal(makeDesk().tasks.find(task=>task.id===tasks[0].id).title,original);
});

test('starting data belongs to one editable workspace and is not restored on restart',t=>{
  const dir=mkdtempSync(join(tmpdir(),'workbench-first-')),root=join(dir,'personal');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.equal(initializeWorkspace(root),true);
  const store=new Store(root,{port:0});
  try{
    const s=store.state();
    assert.equal(s.items.length,137);
    assert.equal(s.items.filter(i=>i.kind==='project').length,16);
    assert.equal(s.slots.length,13);
    assert.equal(s.slots.filter(slot=>slot.day==='2026-12-27').length,11);
    assert.ok(!s.demo&&!s.example);
  }finally{store.close()}
  assert.equal(initializeWorkspace(root),false);
});

test('eight layouts and all personal page assets load from one loopback service',async t=>{
  assert.equal(dailyPort,43381);
  const root=mkdtempSync(join(tmpdir(),'workbench-release-'));
  const app=deskServer({root,port:0,extensions:store=>extensions(store,{dataRoot:root}),connectGoogle:false});
  t.after(async()=>{await app.close();rmSync(root,{recursive:true,force:true})});
  const origin=await app.listen(),get=path=>fetch(origin+'/'+path);
  const login=await fetch(origin+'/api/session',{headers:{'x-desk-client':'web'}});
  assert.equal(login.status,200);
  const session=await login.json();
  assert.equal(session.workbench,'daily-workbench');
  assert.equal(session.workspace,app.store.workspace);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const details=headers=>fetch(origin+'/api/home-details',{headers:{cookie,...headers}});
  assert.equal((await details({})).status,403);
  const initial=await details({'x-desk-token':session.csrf});
  assert.equal(initial.status,200);
  const home=await initial.json();
  assert.equal(home.workspace,session.workspace);
  assert.equal(home.example,false);
  assert.deepEqual(home.data,{execution:{currentId:'',byTask:{},orderByDay:{}},matters:[],entries:[]});
  const start=await get('');
  assert.equal(start.status,200);
  assert.match(await start.text(),/data-workspace-pane/);
  assert.match(start.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  const {views,app:assets}=JSON.parse(readFileSync(new URL('../server/assets.json',import.meta.url),'utf8'));
  for(const path of [...views,...assets.map(name=>name==='index.html'?'workspace-pane.html':name==='remarks.js'?'workspace-remarks.js':name)]){
    const res=await get(path);
    assert.equal(res.status,200,path);
    const content=await res.text();
    assert.ok(content.length>0,path);
    if(path.endsWith('.html')){
      for(const match of content.matchAll(/(?:src|href)=["']\.?\/?([A-Za-z0-9.-]+\.(?:js|css|svg))["']/g)){
        assert.equal((await get(match[1])).status,200,path+' → '+match[1]);
      }
    }
  }
  assert.equal(views.filter(p=>p.endsWith('.html')&&p!=='latest.html').length,8);
  for(const path of ['data/personal/desk.sqlite','server.mjs','server/assets.json','package.json','.git/config','server/assistant.mjs','README.md']){
    assert.equal((await get(path)).status,404,path);
  }
  assert.equal(app.store.state().items.length,0);
});
