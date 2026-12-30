import {once} from 'node:events';

// Some systems allocate ephemeral ports starting at 1024. Binding can succeed
// even though Fetch will reject every browser and Node request to that port.
// https://fetch.spec.whatwg.org/#port-blocking
const blocked=new Set([1719,1720,1723,2049,3659,4045,4190,5060,5061,6000,6566,
  6665,6666,6667,6668,6669,6679,6697,10080]);

export async function listenForBrowser(server,port,host,{exclusive=false,signal}={}){
  // A fixed port always belongs to the caller. Never silently move a service
  // or retry a bind error. Only return an unusable random allocation to the OS.
  for(let attempt=0;attempt<12;attempt++){
    // The owner can close an obsolete callback before 'listening' or while
    // we release a blocked port. Never bind again after cancellation.
    signal?.throwIfAborted();
    server.listen({port,host,exclusive});
    await once(server,'listening',{signal});
    const actual=server.address().port;
    if(port!==0||actual>=1024&&!blocked.has(actual))return actual;
    await new Promise(resolve=>server.close(resolve));
  }
  throw Error('无法分配浏览器可用的临时端口。');
}
