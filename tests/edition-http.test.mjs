// Exercise both workspaces at one ephemeral port. All data is synthetic;
// neither the live user directory nor a credential provider is required.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {createDeskHttp} from '../server/http-core.mjs';
import {Store} from '../server/store.mjs';

async function fixture(t,example=true){
  const parent=realpathSync(tmpdir()),root=mkdtempSync(join(parent,'desk-http-test-'));
  const personal=new Store(join(root,'personal'),{zone:'UTC',now:()=>new Date('2027-04-01T08:00:00Z').toISOString()});
  const exampleStore=example?new Store(join(root,'example'),{zone:'UTC',now:()=>new Date('2026-12-26T09:00:00Z').toISOString()}):null;
  const called=[];
  const calendar={
    get(options){called.push('calendar');return {mode:'live',options,events:[]}},
    status(){called.push('status');return {connected:true}},
    connect(){called.push('connect')},
  };
  const ai={
    ask(){called.push('ask');return {ok:true}},
    configure(){called.push('configure')},
    capabilities(){called.push('capabilities');return {online:true}}
  };
  const app=createDeskHttp({port:0,exampleStore,open:()=>({
    store:personal,connections:true,calendar,ai,modelRequest:()=>({provider:'ollama'}),
    folio:{prefix:'/api/folio',route(){called.push('folio');return {available:true}}}
  })});
  t.after(async()=>{
    await app.close();
    assert.equal(dirname(realpathSync(root)),parent);
    assert.match(basename(root),/^desk-http-test-[\w-]+$/);
    rmSync(root,{recursive:true,force:true,maxRetries:3});
  });
  const origin=await app.listen();
  async function login(sample){
    const api=origin+(sample?'/example/api':'/api');
    const res=await fetch(api+'/session',{headers:{'x-desk-client':'web'}});
    assert.equal(res.status,200);
    const session=await res.json(),cookie=res.headers.get('set-cookie');
    assert.equal(session.daily,true);
    assert.equal(session.demo,false);
    assert.equal(!!session.example,!!sample);
    assert.equal(session.workspace,(sample?exampleStore:personal).workspace);
    assert.ok(cookie.startsWith((sample?'desk_example_':'desk_')+new URL(origin).port+'='));
    assert.ok(cookie.includes('HttpOnly; SameSite=Strict; Path='+(sample?'/example/api/':'/')+';'));
    const headers={cookie:cookie.split(';')[0],'x-desk-token':session.csrf,'content-type':'application/json'};
    const request=(path,body,extra={},method=body===undefined?'GET':'POST')=>
      fetch(api+path,{method,body:JSON.stringify(body),headers:{...headers,...extra}});
    const get=async(...args)=>{
      const response=await request(...args);
      assert.equal(response.status,200,args[0]);
      return response.json();
    };
    return {headers,request,get,session};
  }
  return {origin,login,personal,exampleStore,called};
}

test('shared shell selects an explicit example, keeps template CSP separate and fails closed without one',async t=>{
  const {origin}=await fixture(t);
  for(const [path,sample] of [['/',false],['/latest.html',false],['/?example=1',true],['/latest.html?example=1',true]]){
    const response=await fetch(origin+path),html=await response.text(),csp=response.headers.get('content-security-policy');
    assert.equal(response.status,200);
    const tag=html.match(/<html\b[^>]*>/)[0];
    assert.match(tag,/\bdata-live-desk\b/);
    assert.match(tag,/\bdata-example-available\b/);
    assert.equal(tag.includes('data-example-desk'),sample);
    assert.match(csp,/connect-src 'self'/);
    assert.match(csp,/frame-ancestors 'none'/);
    for(const [,script] of html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)){
      const digest=createHash('sha256').update(script.replace(/\r\n?/g,'\n')).digest('base64');
      assert.ok(csp.includes("'sha256-"+digest+"'"));
    }
  }
  const child=await fetch(origin+'/atlas.html?desk=1');
  assert.match(child.headers.get('content-security-policy'),/connect-src 'none'/);
  assert.doesNotMatch(await child.text(),/<html\b[^>]*\sdata-live-desk\b/);
  assert.equal((await fetch(origin+'/?example=1&example=1')).status,400);
  const single=await fixture(t,false);
  assert.doesNotMatch((await (await fetch(single.origin+'/')).text()).match(/<html\b[^>]*>/)[0],/data-example/);
  for(const route of ['/?example=1','/latest.html?example=1','/example/api/session','/example/api/state'])
    assert.equal((await fetch(single.origin+route)).status,404);
});

test('two tabs have separate session keys, projections, revisions, note bodies and records',async t=>{
  const {origin,login,personal,exampleStore}=await fixture(t);
  const owner=await login(false),sample=await login(true);
  assert.notEqual(owner.session.csrf,sample.session.csrf);
  assert.notEqual(owner.session.workspace,sample.session.workspace);
  const both={cookie:owner.headers.cookie+'; '+sample.headers.cookie};
  const command={requestId:randomUUID(),base:0,actions:[{op:'create',kind:'note',title:'计划'}]};
  for(const [client,other] of [[owner,sample],[sample,owner]]){
    assert.equal((await client.request('/state',undefined,other.headers)).status,401);
    const wrong={...both,'x-desk-token':other.session.csrf};
    assert.equal((await client.request('/state?desk=1',undefined,wrong)).status,403);
    assert.equal((await client.request('/command',command,wrong)).status,403);
    assert.equal((await client.request('/state',undefined,{origin:'https://example.invalid'})).status,403);
    assert.equal((await client.request('/state',undefined,{'sec-fetch-site':'cross-site'})).status,403);
    assert.equal((await client.request('/events',undefined,other.headers)).status,401);
  }
  const ownerNote=(await owner.get('/command',command,{...both,origin})).result[0].id;
  assert.equal(exampleStore.epoch(),0);
  const trialNote=(await sample.get('/command',command,{...both,origin})).result[0].id;
  assert.notEqual(ownerNote,trialNote);
  for(const [client,own,foreign,text] of [[sample,trialNote,ownerNote,'示例正文'],[owner,ownerNote,trialNote,'工作正文']]){
    assert.equal((await client.request('/bodies/'+foreign,undefined,both)).status,404);
    await client.get('/bodies/'+own,{text,hash:null},both,'PUT');
    const projection=await client.get('/state?desk=1',undefined,both);
    const state=await client.get('/state',undefined,both);
    for(const data of [state,projection]){
      assert.equal(data.workspace,client.session.workspace);
      assert.equal(data.demo,false);assert.equal(!!data.example,client===sample);
      assert.equal(data.today,client===sample?'2026-12-26':'2027-04-01');
      assert.deepEqual(data.items.map(row=>row.id),[own]);
    }
    assert.deepEqual(projection.noteBodies,{[own]:text});
    assert.ok(!Object.hasOwn(state,'noteBodies'));
  }
  assert.notEqual(personal.workspace,exampleStore.workspace);
});

test('example never looks up an external provider, personal extension, export path or pairing',async t=>{
  const {login,personal,exampleStore,called}=await fixture(t);
  const sample=await login(true),owner=await login(false);
  const pair=await owner.get('/pair',{scope:'obsidian',name:'本机测试'});
  assert.equal((await sample.request('/state',undefined,{authorization:'Bearer '+pair.token})).status,401);
  for(const path of ['/paths','/export','/offline-editor'])
    assert.equal((await sample.request(path)).status,403,path);
  for(const path of ['/ask','/ollama','/google-calendar/connect','/google-calendar/cancel','/google-calendar/disconnect',
    '/pair','/revoke','/backup','/tasks-out','/tasks-in','/scan','/folio/assist'])
    assert.equal((await sample.request(path,{name:'测试'})).status,403,path);
  assert.deepEqual(await sample.get('/devices'),{devices:[]});
  assert.equal((await sample.get('/capabilities')).online,false);
  assert.equal((await sample.get('/google-calendar/status')).enabled,false);
  assert.equal((await sample.get('/google-calendar')).mode,'off');
  assert.equal((await sample.get('/folio/status')).available,false);
  assert.deepEqual(called,[]);
  assert.equal(personal.epoch(),0);assert.equal(exampleStore.epoch(),0);
  assert.equal((await owner.get('/capabilities')).online,true);
  assert.equal((await owner.get('/folio/status')).available,true);
  const live=await owner.get('/google-calendar?start=2027-04-01&end=2027-04-08&titles=1&auto=1');
  assert.deepEqual(live.options,{start:'2027-04-01',end:'2027-04-08',titles:true,automatic:true});
  assert.deepEqual(called,['capabilities','folio','calendar']);
});

test('interleaved updates only notify subscribers of the matching workspace',{timeout:7000},async t=>{
  const {login,personal,exampleStore}=await fixture(t);
  const owner=await login(false),sample=await login(true);
  const read=async client=>{
    const response=await client.request('/events');
    assert.equal(response.status,200);
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending='';
    async function next(){
      while(!pending.includes('\n\n')){
        const {done,value}=await reader.read();
        assert.equal(done,false);
        pending+=value;
      }
      const i=pending.indexOf('\n\n'),msg=pending.slice(0,i);
      pending=pending.slice(i+2);
      return Number(msg.match(/data: (\d+)/)[1]);
    }
    assert.equal(await next(),0);
    return {next,close:()=>reader.cancel()};
  };
  const a=await read(owner),b=await read(sample);
  try{
    personal.onChange(14);exampleStore.onChange(31);
    assert.deepEqual(await Promise.all([a.next(),b.next()]),[14,31]);
    exampleStore.onChange(32);personal.onChange(15);
    assert.deepEqual(await Promise.all([a.next(),b.next()]),[15,32]);
  }finally{await Promise.all([a.close(),b.close()])}
});
