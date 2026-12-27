// One vocabulary for the desk, overlays, boards and integrations.
// "question" and "backlog" are refinements of a waiting task; existing
// clients that only understand the base state still see it as unfinished.
export const stages=Object.freeze({open:'待办',doing:'进行中',question:'待澄清',waiting:'暂缓',backlog:'以后再做',done:'已完成',cancelled:'已取消'});
export const stageOf=t=>t.state==='waiting'&&['question','backlog'].includes(t.details?.stage)?t.details.stage:t.state;
export const stageLabel=t=>stages[stageOf(t)]||t.state;
export const quadrants=Object.freeze(['重要紧急','重要不紧急','紧急不重要','不紧急不重要']);
export function flagsOf(t){
 const q=t.details?.quadrant;
 return {important:q?quadrants.slice(0,2).includes(q):t.priority===3,urgent:q===quadrants[0]||q===quadrants[2]};
}
export const asQuadrant=({important,urgent})=>quadrants[(important?0:2)+(urgent?0:1)];
export const taskStep=(t,stage)=>({op:'task-stage',id:t.id,rev:t.rev,stage});
export const setFlag=(t,flag,value)=>({op:'task-flag',id:t.id,rev:t.rev,flag,value});
export function canArrange(t){
 return !!t&&!t.archived&&!t.details?.private&&!t.details?.trashedAt&&!['done','cancelled','closed'].includes(t.state)&&['task','project','book','note','life'].includes(t.kind)
}
