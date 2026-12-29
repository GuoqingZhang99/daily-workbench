import {readFileSync} from 'node:fs';
import {Store} from './store.mjs';
import {CalendarLayer} from './google-layer.mjs';
import {ensureManagedView} from './markdown.mjs';
import {check} from './domain.mjs';
import {createDeskHttp} from './http-core.mjs';
export {dailyPort} from './http-core.mjs';

// Read once per process. The workspace revision need not change on upgrade.
const {version:release}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));

function modelRequest(data){
  const provider=data.provider??'ollama';
  check(provider==='ollama','仅支持本机 Ollama',403);
  return {provider,allowExternal:false};
}

export function deskServer({root,port,host,store,ai,connectGoogle=true,calendarLayer,extensions,viewReady}={}){
  return createDeskHttp({host,port,release,open(){
    const s=store||new Store(root,{extensions,port:0});
    try{
      if(store&&extensions&&!s.extension)s.extension=extensions(s);
      return {store:s,folio:s.extension,includeFolioLog:true,ai,modelRequest,connections:true,viewReady,
        calendar:calendarLayer||new CalendarLayer(s,{enabled:connectGoogle}),
        listening:actualPort=>ensureManagedView(s.bodies.root,actualPort)};
    }catch(error){
      if(!store)s.close();
      throw error;
    }
  }});
}
