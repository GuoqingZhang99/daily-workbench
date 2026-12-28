// Pure rules shared by the two local transports and the model picker. The
// sentinel is outside the model-name grammar. It never reaches the provider.
export const autoModel='@auto';
const cloud=/(?:^|[:/._-])cloud(?:$|[:/._-])/i;
const nonChat=/(?:^|[:/._-])(?:embed(?:s|der|ding|dings)?|rerank(?:er)?)(?:$|[:/._-])/i;
const localName=/^(?:[a-z0-9_.-]+:\d{1,5}\/)?(?:[a-z0-9_][a-z0-9_.-]*\/)*[a-z0-9_][a-z0-9_.-]*(?::[a-z0-9_][a-z0-9_.-]*)?$/i;

export function chatName(name){
  return typeof name==='string'&&name.length<=512&&localName.test(name)&&
    !cloud.test(name)&&!nonChat.test(name)&&!/:local$/i.test(name);
}

export function localDescriptor(row){
  return !!row&&![row,row.details].some(part=>part&&
    (part.remote_host||part.remote_model||part.cloud||part.remote))&&
    !cloud.test(row.details?.parent_model||'')&&!nonChat.test(row.details?.parent_model||'');
}

// The same tag twice, even under a different case, cannot identify a
// specific local model reliably. Treat an explicit capability list as final.
export function chatCandidates(rows){
  const tags=new Map();
  for(const row of rows){
    if(!chatName(row?.name))continue;
    const key=row.name.toLowerCase();
    const usable=!tags.has(key)&&localDescriptor(row)&&(!row.model||row.model===row.name)&&
      (!row.capabilities||Array.isArray(row.capabilities)&&row.capabilities.includes('completion'));
    tags.set(key,usable?row:null);
  }
  return [...tags.values()].filter(Boolean);
}

// Use only the current instruction for routing. A title, previous reply or
// quoted note cannot silently change the model for a structured operation.
const analysis=/综述|总览|概览|综合|深入|分析|比较|对比|权衡|评估|推理|风险|复盘|瓶颈|归因|优先级建议|梳理|解释原因|\b(?:analy[sz]e|analysis|compare|tradeoffs?|retrospective|overview)\b/i;
const summary=/总结|汇总|小结|报告|回顾|摘要|概述|(?:最新|当前|项目.{0,16})进[展度]|进[展度](?:如何|怎么样)|\bsummari[sz]e\b/i;
const project=/项目|进展|进度|里程碑|下一步|本周|上周|本月|季度|\b(?:project|progress|weekly|monthly)\b/i;
const quick=['qwen3.5:9b','qwen3-vl:8b'];
const deep=['qwen3.6:27b-q4_K_M','qwen3.5:27b-q4_K_M','qwen3.5:35b','qwen3:30b-a3b'];

export function localModel(models,{requested=autoModel,preferred,mode='answer',request=''}={}){
  // Manual choices must either match a verified local tag or fail.
  if(requested!==autoModel)return models.includes(requested)&&chatName(requested)?requested:'';
  const available=models.filter(chatName);
  const complex=mode==='summary'||mode==='answer'&&(analysis.test(request)||summary.test(request)&&project.test(request));
  const preferredTags=complex?deep:quick;
  for(const name of preferredTags){
    const match=available.find(m=>m.toLowerCase()===name.toLowerCase());
    if(match)return match;
  }
  return available.includes(preferred)?preferred:available[0]||'';
}

export function localChoice(models,selected,defaultModel=autoModel){
  const model=selected||defaultModel;
  const options=[[autoModel,'自动 · 按任务'],...models.map(name=>[name,name])];
  if(model!==autoModel&&!models.includes(model)){
    return {provider:'ollama',model:'',options:[['','请重新选择模型'],...options],
      label:'选择本机模型',hint:'原模型已不可用，请重新选择。'};
  }
  return {provider:'ollama',model,options,label:'选择本机模型',
    hint:model===autoModel?'按任务选择本机模型 · 回复显示实际模型':'仅本机 Ollama · 引用笔记时读取正文节选'};
}
