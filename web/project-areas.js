// Native project context uses only records the viewer can already see.
// An optional collection package never expands access to project sources.
import {names} from './ui.js';
import {stageLabel} from './task-state.js';

function present({x,attr,sourceLink}){
  const i=x.item,d=i.details;
  let metrics;
  if(i.kind==='book')metrics=attr('作者',d.author)+attr('状态',names[i.state])+
    attr('阅读位置',(d.position||0)+' / '+(d.pages||'未定')+' '+(d.unit||'页'));
  else if(i.kind==='task')metrics=attr('状态',stageLabel(i))+attr('期限',i.due)+
    attr('预计用时',d.estimate?d.estimate+' 分钟':'');
  else metrics=attr('日期',d.on);
  return {metrics,links:sourceLink('record',i.id,'在全景工作区查看','expand')};
}

export const projectAreas={
  study:['study','关联笔记','note','还没有关联笔记。'],
  additional:['life','生活记录','home','还没有关联生活记录。'],
  lifeGroup:'life',present
};
