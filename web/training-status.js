// Shared by the fitness view, the review query and the life-record writer.
export const trainingCategory='健身训练';

export function isWorkout(item){
  const d=item?.details;
  return item?.kind==='life'&&!item.archived&&d?.category===trainingCategory&&
    Number.isSafeInteger(d.trainingMinutes)&&d.trainingMinutes>=1&&d.trainingMinutes<=1440;
}

// Legacy rows had no plan flag. Use the workspace date when last saved,
// so a future entry cannot become a workout merely because midnight passed.
const formats=new Map();
function savedDay(item,today,zone){
  for(const stamp of [item.updated,item.created]){
    if(typeof stamp!=='string'||!Number.isFinite(Date.parse(stamp)))continue;
    // A calendar date already denotes a local day, not midnight in UTC.
    if(/^\d{4}-\d\d-\d\d$/.test(stamp)){
      if(new Date(stamp).toISOString().slice(0,10)===stamp)return stamp;
      continue;
    }
    if(!formats.has(zone))formats.set(zone,new Intl.DateTimeFormat('en-CA',{
      timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'
    }));
    const parts=formats.get(zone).formatToParts(new Date(stamp));
    const {year,month,day}=Object.fromEntries(parts.map(p=>[p.type,p.value]));
    return year+'-'+month+'-'+day;
  }
  return today;
}

export function trainingStatus(item,today,zone='UTC'){
  if(!isWorkout(item)||!item.details.on)return null;
  const {on,trainingStatus:status}=item.details;
  if(on>today||status==='planned')return 'planned';
  if(status!=null)return status==='completed'?'completed':null;
  return on>savedDay(item,today,zone)?'planned':'completed';
}
