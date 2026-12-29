// A project is delivered by acceptance. A task is completed by its own state.
// Neither can change the recorded state of a plan or goal.
const parentKind={plan:'goal',project:'plan',task:'project'};
const visible=x=>x&&!x.details?.private&&!x.details?.trashedAt;
const counted=x=>visible(x)&&x.state!=='cancelled'&&(!x.archived||x.state==='done');
export const goalChild=x=>counted(x)&&Object.hasOwn(parentKind,x.kind);

function relations(s){
  const records=s.map||new Map(s.items.map(x=>[x.id,x]));
  const children=new Map(),supporters=new Map();
  function owner(item){
    const parent=records.get(item.parent);
    return counted(parent)&&parent.kind===parentKind[item.kind]?parent:null;
  }
  for(const item of records.values()){
    if(!goalChild(item))continue;
    const parent=owner(item);
    if(!parent)continue;
    if(!children.has(parent.id))children.set(parent.id,[]);
    children.get(parent.id).push(item);
  }
  for(const edge of s.edges||[]){
    if(edge.role!=='supports')continue;
    const item=records.get(edge.src),target=records.get(edge.dst);
    if(!goalChild(item)||!counted(target)||item.parent===target.id)continue;
    if(target.kind!=='goal'&&!(target.kind==='plan'&&item.kind!=='plan'))continue;
    if(!supporters.has(target.id))supporters.set(target.id,new Map());
    supporters.get(target.id).set(item.id,item);
  }
  return {records,children,supporters,owner};
}

function measures(projects,tasks){
  const ids=new Set(projects.map(p=>p.id));
  return {
    projects:projects.length,delivered:projects.filter(p=>p.state==='done').length,
    tasks:tasks.length,done:tasks.filter(t=>t.state==='done').length,
    planned:projects.reduce((sum,p)=>sum+(p.details?.estimate||0),0),
    completeEstimate:projects.length>0&&projects.every(p=>p.details?.estimate>0)&&
      tasks.every(t=>ids.has(t.parent))
  };
}

// Walk the primary tree first. Then follow incoming support links, retaining
// every distinct explanation even when its work has already been counted.
function aggregate(graph,roots){
  const seen=new Set(),projects=[],tasks=[],supports=[],borrowed=[];
  function visit(queue){
    for(const item of queue){
      if(!counted(item)||seen.has(item.id))continue;
      seen.add(item.id);
      if(item.kind==='project')projects.push(item);
      if(item.kind==='task')tasks.push(item);
      for(const child of graph.children.get(item.id)||[])queue.push(child);
      for(const source of graph.supporters.get(item.id)?.values()||[]){
        const path=[];
        for(let p=graph.owner(source);p;p=graph.owner(p))path.unshift(p);
        supports.push({item:source,target:item,path});
        borrowed.push(source);
      }
    }
  }
  visit(roots);
  const primary=measures(projects,tasks);
  visit(borrowed);
  const totals=supports.length?measures(projects,tasks):primary;
  const extra={projects:totals.projects-primary.projects,tasks:totals.tasks-primary.tasks};
  return {projects,tasks,primary,totals,supports,extra};
}

export function goalTotals(s,item){
  const graph=relations(s);
  return aggregate(graph,[graph.records.get(item?.id)]).totals;
}

export function goalModel(s){
  const graph=relations(s),byId=new Map();
  const lists={goal:[],plan:[],project:[]};
  for(const item of graph.records.values()){
    if(!Object.hasOwn(lists,item.kind)||!visible(item)||item.archived&&item.state!=='done')continue;
    if(!item.archived)lists[item.kind].push(item);
    const owner=graph.owner(item),parent=owner&&!owner.archived?owner:null;
    const children=counted(item)?graph.children.get(item.id)||[]:[];
    // Extra support never blocks closure. Only unfinished primary children
    // block it, as in the store's goal and plan state transitions.
    const blocking=children.filter(c=>c.state!=='done');
    byId.set(item.id,{item,parent,children,blocking,...aggregate(graph,[item])});
  }
  const {goal:goals,plan:plans,project:projects}=lists;
  const independent=item=>!byId.get(item.id).parent;
  const independentPlans=plans.filter(independent),independentProjects=projects.filter(independent);
  // Count the union, not the sum of the goals. Independent projects are part
  // of this overview; an unrelated standalone task belongs to the task page.
  const summary=aggregate(graph,[...goals,...independentPlans,...independentProjects]).totals;
  return {goals,plans,projects,independentPlans,independentProjects,summary,byId};
}
