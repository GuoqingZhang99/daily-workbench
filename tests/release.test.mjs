import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deskServer} from '../server/http.mjs';
import {extensions} from '../server/extensions.mjs';
import {makeDesk} from '../public/dense.js';

test('all trials start on Saturday 26 December with a full example day',()=>{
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

test('eight layouts and all personal page assets load from one loopback service',async t=>{
  const root=mkdtempSync(join(tmpdir(),'workbench-release-'));
  const app=deskServer({root,port:0,extensions:store=>extensions(store,{dataRoot:root}),connectGoogle:false});
  t.after(async()=>{await app.close();rmSync(root,{recursive:true,force:true})});
  const origin=await app.listen(),get=path=>fetch(origin+'/'+path);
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
