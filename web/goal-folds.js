// Store just a level and exceptions to that level. A newly added plan follows
// the chosen level, independently of which individual plans were toggled.
const memory=new Map();
const searches=new WeakMap();
const defaults=()=>({mode:'plans',ids:new Set(),directory:true});
const modes=['goals','plans','all'];

function read(key,valid,flat){
  const state=memory.get(key)??{prefs:defaults(),persistent:false,dirty:false};
  if(!key)return state;
  memory.set(key,state);
  // A failed write is newer than the last value in storage. Keep using the
  // in-page choice until a subsequent user action can save it successfully.
  if(!state.dirty){
    try{
      const raw=globalThis.localStorage.getItem(key);
      let data;
      try{data=JSON.parse(raw)}catch{/* malformed preferences use defaults */}
      const prefs=defaults();
      if(modes.includes(data?.mode)&&!(flat&&data.mode==='goals')){
        prefs.mode=data.mode;
        if(Array.isArray(data.ids))prefs.ids=new Set(data.ids.filter(id=>valid.has(id)));
        if(typeof data.directory==='boolean')prefs.directory=data.directory;
        if(typeof data.multiple==='boolean')prefs.multiple=data.multiple;
      }
      state.prefs=prefs;
      state.persistent=true;
    }catch{state.persistent=false}
  }
  for(const id of state.prefs.ids)if(!valid.has(id))state.prefs.ids.delete(id);
  return state;
}

function save(key,state){
  if(!key)return;
  const {mode,ids,directory,multiple}=state.prefs;
  try{
    if(!state.persistent)globalThis.localStorage.getItem(key);
    globalThis.localStorage.setItem(key,JSON.stringify({mode,ids:[...ids],directory,multiple}));
    state.persistent=true;
    state.dirty=false;
  }catch{
    state.persistent=false;
    state.dirty=true;
  }
}

// Search results are initially expanded. Restrict any manual changes to this
// view object and this exact filter; never serialize a search or filter value.
function temporary(v,key,prefs){
  const session=v.goalFoldSession||v;
  const query=String(v.goalQuery||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
  const filter=v.goalFilter==='all'?'':v.goalFilter||'',parent=v.goalParent||'';
  if(!query&&!filter&&!parent){searches.delete(session);return null}
  const scope=JSON.stringify([key,query,filter,parent]);
  const previous=searches.get(session);
  if(previous?.scope===scope)return previous.prefs;
  // Goal lists keep their density when changing the status filter. A search
  // still reveals matches without overwriting the saved expansion choices.
  const next=v.id==='targets'&&!query?{...prefs,ids:new Set(prefs.ids)}:
    {mode:'all',ids:new Set(),directory:prefs.directory};
  searches.set(session,{scope,prefs:next});
  return next;
}

export function goalFolds(s,v,m,visibleIds){
  const plans=v.id==='plans',overview=!v.id,targets=v.id==='targets';
  const page=v.id||'overview';
  const key=(plans||overview||targets)&&s.workspace?'desk:'+s.workspace+':goal-folds:v1:'+page:null;
  const goals=new Set(overview?m.goals.map(i=>i.id):[]);
  const valid=new Set(goals);
  if(targets)for(const goal of m.goals)valid.add(goal.id);
  if(overview||plans)for(const plan of m.plans)valid.add(plan.id);
  const visible=visibleIds==null?valid:new Set(Array.from(visibleIds).filter(id=>valid.has(id)));
  const state=read(key,valid,!overview),temp=temporary(v,key,state.prefs);
  // The overview knows the matching IDs when binding its buttons, but its
  // next paint reads the level before it has enumerated those rows.
  if(temp&&visibleIds!=null)temp.visible=visible;
  const hasGoals=overview&&m.goals.some(g=>(temp?.visible||visible).has(g.id));
  const prefs=()=>temp||state.prefs;
  // Existing plan preferences predate the mode switch and already showed
  // all plans. Apply that default on read, without persisting it on a fold.
  const multiple=()=>(plans||targets)&&(state.prefs.multiple??plans);
  const applies=(mode,id)=>mode==='all'||mode==='plans'&&goals.has(id);
  const open=id=>{
    if(!valid.has(id))return false;
    const p=temp&&(temp.visible||visible).has(id)?temp:state.prefs;
    return applies(p.mode,id)!==p.ids.has(id);
  };
  function set(id,value){
    if(!visible.has(id)||open(id)===value)return false;
    const p=prefs();
    if(applies(p.mode,id)===value)p.ids.delete(id);else p.ids.add(id);
    return true;
  }
  const commit=()=>{if(!temp)save(key,state)};
  return {
    open,
    get persistent(){return state.persistent},
    get multiple(){return multiple()},
    setMultiple(on){
      if(!(plans||targets)||typeof on!=='boolean'||on===multiple())return;
      state.prefs.multiple=on;
      save(key,state);
    },
    get directory(){return prefs().directory},
    get level(){
      const p=prefs();
      if(!p.ids.size)return !hasGoals&&p.mode==='goals'?'plans':p.mode;
      for(const mode of (hasGoals?modes:['plans','all'])){
        let same=true;
        for(const id of temp?.visible||visible)if(valid.has(id)&&open(id)!==applies(mode,id)){same=false;break}
        if(same)return mode;
      }
      return 'mixed';
    },
    toggle(id){
      if(set(id,!open(id)))commit();
    },
    setLevel(mode,ids){
      if(!modes.includes(mode))return;
      if(!overview&&mode==='goals')mode='plans';
      const targets=ids==null?visible:new Set(Array.from(ids).filter(id=>visible.has(id)));
      if(ids!=null&&!targets.size)return;
      if(targets.size===valid.size||temp&&targets.size===visible.size){
        const p=prefs();
        if(p.mode===mode&&!p.ids.size)return;
        p.mode=mode;p.ids.clear();commit();
      }else{
        let changed=false;
        for(const id of targets)if(set(id,applies(mode,id)))changed=true;
        if(changed)commit();
      }
    },
    setDirectory(value){
      if(targets||typeof value!=='boolean'||value===prefs().directory)return;
      prefs().directory=value;commit();
    },
    reveal(id){
      if(!visible.has(id))return;
      let changed=set(id,true);
      if(overview&&!goals.has(id)&&set(m.byId.get(id)?.parent?.id,true))changed=true;
      if(changed)commit();
    }
  };
}
