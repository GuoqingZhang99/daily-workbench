import {check} from './domain.mjs';
import {runAssistant} from './assistant-core.mjs';
import {rankPlans} from './planning-advice.mjs';
import {complete} from './ollama.mjs';
export {capabilities,configure} from './ollama.mjs';

export async function ask(store,input,options={}){
  check(input&&typeof input==='object','缺少请求');
  check(input.provider==null||input.provider==='ollama','只支持本机 Ollama。',403);
  return runAssistant(store,input,{provider:'ollama',complete,
    readBodies:options.readBodies!==false,signal:options.signal});
}

export function planningAdvice(store,input,options={}){
  return rankPlans(store,input,{complete,signal:options.signal});
}
