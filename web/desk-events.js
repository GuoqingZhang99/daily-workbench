// One HTTP/1 event stream per origin and workspace, including sidebar frames.
// Other pages get a revision hint only. Each still reads its own authenticated
// snapshot. Neither the channel nor the lock carries titles or credentials.
export function observeDesk({endpoint,workspace,api,renew,change,proposals,offline},env=globalThis){
  const name='desk:updates:'+endpoint+':'+workspace;
  const locks=env.window.navigator?.locks;
  const coordinated=!!(locks?.request&&env.BroadcastChannel);
  let stop;

  function start(){
    if(stop)return;
    let ended=false,channel,abort,release,stream,timer,last,revision;
    const receive=message=>{
      if(ended)return;
      if(message?.type==='change'&&Number.isSafeInteger(message.version)&&message.version>=0)
        change(message.version);
      if(message?.type==='proposals')proposals?.();
      if(message?.type==='offline')offline?.();
    };
    function publish(message){
      if(ended)return;
      if(message.type!=='proposals')last=message;
      channel?.postMessage(message);
      receive(message);
    }
    // A finite, authenticated read is safer than one stream per tab when
    // either coordination primitive is disabled or unavailable.
    async function poll(){
      if(ended)return;
      try{
        const next=await api('/events?once=1');
        if(ended)return;
        receive({type:'change',version:next.version});
        if(revision!==undefined&&revision!==next.proposals)receive({type:'proposals'});
        revision=next.proposals;
      }catch{receive({type:'offline'})}
      if(!ended)timer=env.setTimeout(poll,env.document.hidden?15000:3500);
    }
    async function recover(){
      if(ended)return;
      try{await renew();if(!ended)listen()}
      catch{if(!ended)timer=env.setTimeout(recover,4500)}
    }
    function listen(){
      stream=new env.EventSource(endpoint+'/events');
      stream.addEventListener('change',e=>publish({type:'change',version:Number(e.data)}));
      stream.addEventListener('proposals',()=>publish({type:'proposals'}));
      stream.onerror=()=>{
        publish({type:'offline'});
        // Browser retries connection interruptions. An expired session
        // terminates the EventSource permanently and needs one new session.
        if(!ended&&stream.readyState===2)timer=env.setTimeout(recover,2500);
      };
    }
    stop=()=>{
      ended=true;
      abort?.abort();
      channel?.close();
      stream?.close();
      if(timer!==undefined)env.clearTimeout(timer);
      release?.();
      stop=null;
    };
    if(!env.window.navigator)return listen();
    if(!coordinated)return void poll();
    try{
      abort=new env.AbortController();
      channel=new env.BroadcastChannel(name);
      channel.onmessage=({data})=>{
        if(data?.type==='join'){
          if(last&&!ended)channel.postMessage(last);
        }else receive(data);
      };
      channel.postMessage({type:'join'});
      locks.request(name,{signal:abort.signal},()=>{
        if(ended)return;
        const held=new Promise(done=>{release=done});
        listen();
        return held;
      }).catch(()=>{if(!ended){channel.close();poll()}});
    }catch{channel?.close();poll()}
  }
  const pause=()=>stop?.();
  const listeners=[[env.window,'pagehide',pause],[env.window,'pageshow',start],
    [env.document,'freeze',pause],[env.document,'resume',start]];
  for(const [host,type,fn] of listeners)host.addEventListener?.(type,fn);
  start();
  return {close(){
    pause();
    for(const [host,type,fn] of listeners)host.removeEventListener?.(type,fn);
  }};
}
