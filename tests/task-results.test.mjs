import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join,dirname,basename} from 'node:path';
import {mkdtempSync,realpathSync,rmSync,renameSync,existsSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {Store} from '../server/store.mjs';
import {takeBackup,restoreBackup} from '../server/backup.mjs';
import {restrictedState} from '../server/read.mjs';
import {changes} from '../server/changes.mjs';
import {applyChanges} from '../web/changes.js';

const day='2026-12-27';
const create=(kind,title,options={})=>({op:'create',kind,title,...options});
const state=(id,state='done')=>({op:'state',id,state});
const result=(id,text='报价为 180 元',extra={})=>({op:'task-result',id,result:text,...extra});
const closeProject=id=>({...state(id),accept:true,reason:'印厂确认受理'});
const serialized=input=>JSON.parse(JSON.stringify(input));
function fixture(t){
  const temp=realpathSync(tmpdir()),dir=mkdtempSync(join(temp,'task-results-'));
  const active=new Set();
  function open(path=dir){
    const store=new Store(path,{zone:'UTC',now:()=>day+'T12:00:00Z'});
    active.add(store);
    return store;
  }
  t.after(()=>{
    for(const s of active)s.close();
    assert.equal(realpathSync(dir),dir);assert.equal(dirname(dir),temp);
    assert.match(basename(dir),/^task-results-[\w-]+$/);
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  const s=open(join(dir,'workspace'));
  const packet=actions=>({actions,requestId:randomUUID(),base:s.epoch()});
  const run=(...actions)=>s.execute(packet(actions)).result;
  const [project,task,source,normal,feedback]=run(
    create('project','讲义印刷'),create('task','确认 36 份报价',{parent:'$0',details:{resultRequired:true}}),
    create('note','报价单'),create('task','校对文件',{parent:'$0'}),create('feedback','未授权资料'),
    {op:'progress',project:'$0',result:'已收到第一版报价',source:'$2',evidence:'30 份'}
  ).map(x=>x.id);
  return {s,run,packet,project,task,normal,source,feedback,dir,open,stop(db){db.close();active.delete(db)}};
}

test('each supplementary result binds to a single completion, preserving corrections and the manual conclusion',t=>{
  const {s,project,task,normal,source,run,packet}=fixture(t);
  const before=s.state();
  const body=s.bodies.save(source,'180 元，含装订',null);
  const command=packet([state(task),result(task,'首次报价',{evidence:'正式报价单',source}),state(normal)]);
  const first=s.execute(command);
  assert.equal(s.execute(command).replay,true);
  assert.equal(s.epoch(),command.base+1);
  const [last,r,done]=s.state().taskUpdates;
  assert.deepEqual([done.kind,r.kind,last.kind],['done','result','done']);
  assert.equal(done.task,task);assert.equal(done.project,project);
  assert.equal(done.day,day);assert.equal(done.at,last.at);
  assert.equal(r.completion,done.id);assert.equal(r.source,source);
  assert.equal(r.sourceHash,body.hash);assert.equal(r.sourceRev,s.item(source).rev);
  assert.equal(first.result[1].resultId,r.id);
  const rev=s.item(task).rev;
  run(result(task,'更正为 180 元',{completion:done.id}));
  assert.equal(s.item(task).rev,rev);
  assert.deepEqual(s.state().progress,before.progress);
  assert.equal(s.item(project).details.progressId,before.progress[0].id);
  assert.equal(s.state().taskUpdates[0].completion,done.id);
  assert.equal(s.state().taskUpdates[1].kind,'done');
  assert.equal(s.report('day',day).actual.length,2);
  run(state(task,'open'));
  assert.equal(s.state().taskUpdates[0].kind,'reopened');
  assert.throws(()=>run(result(task)),/先完成/);
  run({op:'task-stage',id:task,stage:'done'});
  assert.notEqual(s.state().taskUpdates[0].completion,done.id);
  assert.throws(()=>run(result(task,'过时',{completion:done.id})),e=>e.code===409);
  assert.throws(()=>run(closeProject(project)),/补充任务成果/);
  run(result(task),closeProject(project));
  assert.equal(s.item(project).state,'done');
  assert.equal(s.state().taskUpdates.length,7);
  assert.equal(s.state().taskUpdates[0].task,task);
  assert.equal(s.state().taskUpdates.some(e=>e.task===project),false);
});

test('long task histories are independent of the 250 journal limit and both delta modes agree',t=>{
  const {s,run,project,task,normal}=fixture(t);
  let prior=serialized(s.state());
  function compare(...actions){
    run(...actions);
    const next=serialized(s.state());
    for(const seq of [undefined,prior.history[0].seq]){
      const patch=serialized(changes(s,{workspace:s.workspace,after:prior.version,seq}));
      assert.equal(patch.mode,'delta');
      assert.deepEqual(applyChanges(prior,patch),next);
    }
    prior=next;
  }
  compare(state(task),result(task),state(normal,'doing'));
  const completion=prior.taskUpdates[1].id;
  for(let i=0;i<5;i++)compare(...Array.from({length:52},(_,j)=>({op:'update',id:normal,title:'版本 '+(52*i+j)})));
  assert.equal(prior.history.length,250);
  assert.equal(prior.history.some(x=>x.op==='task-result'||x.op==='state'),false);
  assert.equal(prior.taskUpdates[0].completion,completion);
  compare(result(task,'复核完毕',{completion}));
  compare(state(task,'cancelled'));
  assert.equal(prior.taskUpdates[0].kind,'cancelled');
  compare(state(task,'waiting'),{op:'task-stage',id:task,stage:'question'});
  assert.equal(prior.taskUpdates[0].kind,'reopened');
  compare(state(task),result(task),state(normal),closeProject(project));
  assert.equal(prior.taskUpdates.length,8);
  assert.equal(new Set(prior.taskUpdates.map(x=>x.id)).size,8);
});

test('required outcomes follow current ownership, with explicit handling for archived and recycled tasks',t=>{
  const {s,project,task,normal,run}=fixture(t);
  const [other]=run(create('project','补印'),state(normal),state(task),result(task));
  const original=s.state().taskUpdates[0];
  run({op:'update',id:task,parent:other.id});
  assert.equal(s.state().taskUpdates[0].project,project);
  assert.throws(()=>run(closeProject(other.id)),/补充任务成果/);
  run(closeProject(project),result(task,'补印报价'));
  assert.equal(s.state().taskUpdates[0].project,other.id);
  assert.equal(s.state().taskUpdates[0].completion,original.completion);
  run(state(task,'open'),state(task),{op:'update',id:task,archived:true});
  assert.throws(()=>run(closeProject(other.id)),/已归档/);
  assert.throws(()=>run(result(task)),/归档/);
  run({op:'update',id:task,archived:false},{op:'task-trash',id:task,rev:s.item(task).rev+1},closeProject(other.id));
  assert.equal(s.item(other.id).state,'done');
});

test('manual task flags are validated, copied on repeat, and the outcome is never copied',t=>{
  const {s,task,normal,project,run}=fixture(t);
  assert.throws(()=>run({op:'update',id:task,details:{resultRequired:'false'}}),/开关/);
  assert.throws(()=>run({op:'update',id:project,details:{resultRequired:true}}),/专用操作/);
  assert.throws(()=>s.propose([{op:'update',id:task,details:{resultRequired:false}}]),e=>e.code===403);
  run({op:'update',id:task,details:{followUp:true}},state(task),result(task));
  const [copied]=run({op:'repeat',id:task,day:day});
  assert.equal(s.item(copied.id).details.followUp,true);
  assert.equal(s.item(copied.id).details.resultRequired,true);
  assert.equal(s.state().taskUpdates.some(x=>x.task===copied.id),false);
  run({op:'update',id:copied.id,details:{resultRequired:false,followUp:false}},state(copied.id),state(normal),closeProject(project));
  assert.equal(s.item(copied.id).details.followUp,false);
});

test('proposing an outcome and follow-up requires confirmation and cannot leak task results to paired devices',t=>{
  const {s,task,project,source,feedback,normal,run,packet}=fixture(t);
  const command=[state(task),result(task,'报价为 180 元',{source,evidence:'本地确认单'}),
    create('task','跟进交货日期',{parent:project,details:{followUp:true},links:[task]})];
  const before=s.state();
  const preview=s.propose(command,'ollama');
  assert.equal(s.state().taskUpdates.length,0);assert.equal(s.epoch(),before.version);
  assert.match(preview.summary[1].description,/180 元/);
  s.cancelProposal(preview.id);
  assert.deepEqual(s.state(),before);
  const stale=s.propose(command,'ollama');
  run({op:'update',id:normal,title:'重新校对'});
  assert.throws(()=>s.execute({...packet([]),proposal:stale.id}),e=>e.code===409);
  assert.equal(s.state().taskUpdates.length,0);
  const confirmed=s.propose(command,'ollama');
  const confirm={...packet([]),proposal:confirmed.id};
  s.execute(confirm);
  assert.equal(s.execute(confirm).replay,true);
  const stateAfter=s.state();
  assert.equal(stateAfter.taskUpdates[0].actor,'confirmed');
  assert.equal(stateAfter.taskUpdates[0].task,task);
  assert.equal(stateAfter.taskUpdates.length,2);
  assert.equal(stateAfter.items.filter(t=>t.details.followUp).length,1);
  assert.ok(!JSON.stringify(restrictedState(stateAfter)).includes('180 元'));
  assert.ok(!Object.hasOwn(restrictedState(stateAfter),'taskUpdates'));
  assert.throws(()=>s.propose([result(task,'不允许',{source:feedback})]),e=>e.code===403);
  assert.throws(()=>s.execute(packet([result(task)]),'obsidian'),e=>e.code===403);
});

test('invalid sources, stale signatures and empty text never create partial completions',t=>{
  const {s,task,source,normal,feedback,project,run,packet}=fixture(t);
  for(const x of [feedback,normal,project]){
    assert.throws(()=>run(state(task),result(task,'非法来源',{source:x})),/来源|引用/);
    assert.equal(s.item(task).state,'open');
  }
  assert.throws(()=>run(state(task),result(task,' ')),/必填/);
  assert.throws(()=>run(state(task),result(task,'超'.repeat(1401))),/超长/);
  assert.throws(()=>run(state(task),result(task,'数字',{evidence:'很'.repeat(801)})),/超长/);
  const first=s.bodies.save(source,'正文版本',null);
  const old=packet([state(task),result(task,'最新报价',{source})]);
  appendFileSync(join(s.bodies.root,first.file),'更新');
  assert.throws(()=>s.execute(old),e=>e.code===409);
  assert.equal(s.item(task).state,'open');
  assert.equal(s.state().taskUpdates.length,0);
});

test('backup verifies previous result evidence and restores its exact completion and source revision',t=>{
  const {s,task,normal,project,dir,open,run}=fixture(t);
  const [newNote]=run(create('note','独立版本'));
  const original=s.bodies.save(newNote.id,'报价单第一版',null);
  run(state(task),result(task,'已确认',{source:newNote.id}),state(normal));
  const revised=s.bodies.save(newNote.id,'第二版',original.hash);
  const snapshot=takeBackup(s),destination=join(dir,'restore');
  restoreBackup(snapshot.path,destination);
  const restored=open(destination);
  assert.deepEqual(restored.state().taskUpdates,s.state().taskUpdates);
  assert.equal(restored.bodies.version(newNote.id,original.hash),'报价单第一版');
  assert.equal(restored.bodies.read(newNote.id).hash,revised.hash);
  restored.execute({base:restored.epoch(),requestId:randomUUID(),actions:[closeProject(project)]});
  const revision=newNote.id+'-'+original.hash+'.md';
  for(const parent of [s.bodies.history,join(snapshot.path,'texts')]){
    assert.ok(existsSync(join(parent,revision)));
    renameSync(join(parent,revision),join(parent,'missing-'+revision));
  }
  assert.throws(()=>takeBackup(s),/历史正文修订缺失/);
  assert.throws(()=>restoreBackup(snapshot.path,join(dir,'invalid')),/缺失/);
});

test('legacy workspace and backup without an outcome table keep original completion markers',t=>{
  const {s,task,run,dir,open,stop}=fixture(t);
  run(state(task));
  s.db.exec('DROP TABLE task_result');
  const backup=takeBackup(s);
  stop(s);
  const resumed=open(join(dir,'workspace'));
  const next=resumed.state().taskUpdates;
  assert.equal(next[0].kind,'done');
  restoreBackup(backup.path,join(dir,'restored'));
  const restored=open(join(dir,'restored'));
  assert.deepEqual(restored.state().taskUpdates,next);
  for(const current of [resumed,restored]){
    current.execute({base:current.epoch(),requestId:randomUUID(),actions:[result(task)]});
    assert.equal(current.state().taskUpdates[0].completion,next[0].id);
  }
});

test('backup cannot silently associate a result with a previous completion, a different task, or a missing row',t=>{
  const {s,run,task,normal}=fixture(t);
  run(state(task),state(normal),state(task,'open'),state(task),result(task));
  const [latest,current,,foreign,old]=s.state().taskUpdates;
  for(const completion of [old.seq,foreign.seq]){
    s.run('UPDATE task_result SET completion=? WHERE seq=?',completion,latest.seq);
    assert.throws(()=>takeBackup(s),/成果与完成记录/);
  }
  s.run('UPDATE task_result SET completion=? WHERE seq=?',current.seq,latest.seq);
  assert.ok(takeBackup(s).path);
  s.run('DELETE FROM task_result WHERE seq=?',latest.seq);
  assert.throws(()=>takeBackup(s),/成果历史不完整/);
});
