// Only the server selects the store for this document. In particular a
// hash, an iframe query or a value in browser storage cannot switch it.
export function isExample(){
  if(typeof document==='undefined')return false;
  const owner=typeof window!=='undefined'&&window.parent&&window.parent!==window
    ?window.parent.document:document;
  return owner?.documentElement?.hasAttribute('data-example-desk')===true;
}

export const apiRoot=()=>isExample()?'/example/api':'/api';

// Only these failures happen before the server reads the request body.
// In particular a provider denial, a conflict or an interrupted save must
// never re-run a command or an inference.
export function sessionRejected(status,body){
  return status===401&&body?.error==='请刷新工作台或重新连接设备'||
    status===403&&['会话已变化，请刷新','请刷新后读取个人工作台','请刷新后读取个人日历'].includes(body?.error);
}

export function singleSession(load){
  let pending;
  return ()=>pending??=load().finally(()=>{pending=undefined});
}
