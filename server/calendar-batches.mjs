import {check} from './domain.mjs';

// A single automatic refresh can reach this process from several tabs. Never
// put the shared answer in SQLite, exports, logs or a disk cache.
const shareMs=3000;
export function busyOnly({start,end,timeZone,events}){
  return {start,end,timeZone,events:events.map(e=>({
    id:e.id,date:e.date,start:e.start,end:e.end,allDay:e.allDay,busy:e.busy,
    readOnly:true,source:'Google 日历',
    title:e.title===''?'':e.busy===false?'Google 日历 · 空闲':'Google 日历 · 已占用'
  }))};
}

// Clients supply a browser session, a stable key for the requested data and
// an optional check for a replaced transport. Manual reads never use a cache.
export class CalendarBatches{
  #batches=new Set();
  #sequence=0;
  #closed=false;
  #now;
  constructor(now=()=>Date.now()){this.#now=now}
  #discard(batch){
    clearTimeout(batch.timer);
    this.#batches.delete(batch);
  }
  #copy(batch,data){
    check(!this.#closed&&!batch.failed,'日历连接已中断，请重试',409);
    return structuredClone(data);
  }
  clearSession(session){
    for(const b of this.#batches)if(b.session===session){
      b.failed=true;
      this.#discard(b);
    }
  }
  close(){
    this.#closed=true;
    for(const b of this.#batches)this.#discard(b);
  }
  async read({session,key,automatic=false,current},load){
    check(!this.#closed,'日历连接已关闭',409);
    const previous=[...this.#batches].find(b=>!b.superseded&&b.session===session&&b.key===key);
    if(previous){
      if(automatic===true&&(!current||current(previous))&&this.#now()<previous.until)return this.#copy(previous,await previous.request);
      // Explicit refreshes always go upstream. A pending read superseded here
      // cannot populate a later batch, even if it completes after the refresh.
      if(previous.timer)this.#discard(previous);
      else previous.superseded=true;
    }
    const batch={session,key,sequence:++this.#sequence,until:Infinity};
    batch.request=load(automatic===true?batch:null);
    if(automatic===true)this.#batches.add(batch);
    try{
      const answer=await batch.request;
      if(automatic!==true)return answer;
      if(batch.superseded)this.#discard(batch);
      else if(this.#batches.has(batch)){
        // Bound retained results when the user moves rapidly between dates.
        const settled=[...this.#batches].filter(b=>b.timer);
        if(settled.length>=8)this.#discard(settled[0]);
        batch.until=this.#now()+shareMs;
        batch.timer=setTimeout(()=>this.#discard(batch),shareMs);
        batch.timer.unref();
      }
      return this.#copy(batch,answer);
    }catch(error){
      // Discard earlier results in this session without clearing a newer
      // recovery that already finished while the failed read was in flight.
      for(const b of this.#batches){
        if(b.session!==session||b.sequence>batch.sequence)continue;
        if(b!==batch&&!b.timer&&!b.superseded)continue;
        b.failed=true;
        this.#discard(b);
      }
      throw error;
    }
  }
}
