import {index,projectInfo} from './ui.js';
import {projectDependencies} from './project-dependencies.js';
import {projectProgress,projectTimeline} from './project-progress.js';
import {projectAppointments,taskAppointments} from './project-schedule.js';
import {followupModel} from './project-followups.js';
import {nextModel} from './project-next.js';
import {contextModel} from './project-context.js';

function record(s,id,kind){
  const item=s.map.get(id);
  return item?.kind===kind&&!item.details.private&&!item.details.trashedAt?item:null;
}

// A detail view belongs to one snapshot. Never retain a previously opened
// project object or select an item by title. List views use progressByProject
// instead of paying for a dependency graph and a timeline for every project.
export function projectModel(state,p,now=new Date()){
  const s=state.map instanceof Map?state:index({edges:[],bodies:[],activities:[],progress:[],...state});
  const project=record(s,typeof p==='string'?p:p?.id,'project');
  if(!project)return null;
  const plan=record(s,project.parent,'plan');
  const goal=plan?record(s,plan.parent,'goal'):null;
  const graph=projectDependencies(s,project);
  const updates=projectProgress(s,project,graph);
  const timeline=projectTimeline(s,project,updates);
  const next=nextModel(s,project,graph);
  // Resolve both pointers through their owning project. The timeline also
  // applies source visibility and revision checks to historical confirmations.
  const current=timeline.find(e=>e.kind==='manual'&&e.current);
  const source=current?.sourceItem??null;
  const info={...projectInfo(s,project),fact:current?.record,changed:!!current?.changed,
    next:next.selected?.task.title||next.text||''};
  const appointments=projectAppointments(s,project,now);
  const taskTimes=taskAppointments(s,project,now,appointments);
  const followups=followupModel(s,project,updates);
  let context;
  return {
    project,plan,goal,info,graph,updates,timeline,next,appointments,taskTimes,followups,
    source,unavailable:!!current?.restricted,linked:!!source,
    // One context per detail. Resolving it never fetches optional collections.
    get context(){return context??=contextModel(s,project)}
  };
}
