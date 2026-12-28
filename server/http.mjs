import {Store} from './store.mjs';
import {CalendarLayer} from './google-layer.mjs';
import {ensureManagedView} from './markdown.mjs';
import {check} from './domain.mjs';
import {createDeskHttp} from './http-core.mjs';
export {dailyPort} from './http-core.mjs';

function modelRequest(data){
  const provider=data.provider??'ollama';
  check(provider==='ollama','仅支持本机 Ollama',403);
  return {provider,allowExternal:false};
}

export function deskServer({root,port,host,store,ai,connectGoogle=true,calendarLayer,extensions,exampleStore}={}){
  return createDeskHttp({host,port,exampleStore,open(){
    const s=store||new Store(root,{extensions,port:0});
    try{
      if(store&&extensions&&!s.extension)s.extension=extensions(s);
      if(exampleStore){
        check(exampleStore.workspace&&exampleStore.workspace!==s.workspace&&exampleStore.root!==s.root&&
          (!exampleStore.extension||exampleStore.extension!==s.extension)&&
          !exampleStore.demo&&!exampleStore.showcase,'示例库与个人库需要使用独立的工作区。');
      }
      return {store:s,folio:s.extension,includeFolioLog:true,ai,modelRequest,connections:true,
        calendar:calendarLayer||new CalendarLayer(s,{enabled:connectGoogle}),
        listening:actualPort=>ensureManagedView(s.bodies.root,actualPort)};
    }catch(error){
      if(!store)s.close();
      throw error;
    }
  }});
}
