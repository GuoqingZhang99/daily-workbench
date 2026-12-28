import {createAssistant} from './assistant-core.js';
import {localChoice} from './model-routing.js';

const adapter={
  source:origin=>origin==='ollama'?'本机 Ollama':'',
  nativeRecord:(s,v)=>s.map.has(v.id)&&(v.folio?.mode==='builtin'||
    !!v.folio?.record?.native&&v.folio.record.id===v.id),
  folioTip:'可以询问工作台里的任务、项目和笔记。扩展包独有的记录无法引用。',
  restrictedRecord:()=>'该记录来自本地扩展包，不会提供给模型。',
  selection(c,selected){
    if(c.enabled&&c.online&&c.defaultModel&&c.models.includes(c.defaultModel)){
      return localChoice(c.models,selected,c.defaultModel);
    }
    const connect=c.unavailable?'连接检查失败，去设置':
      !c.enabled?'去设置连接 Ollama':!c.online?'Ollama 离线，去设置':'模型不可用，去设置';
    return {connect,hint:'连接本机 Ollama 后可发送。草稿保留在本页。'};
  }
};

export function assistant(app){return createAssistant(app,adapter)}
