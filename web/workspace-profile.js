// Pure data and query helpers, shared by the outer shell and the page renderer.
export const workspaceProfile=Object.freeze({
  route:'folio',title:'领域工作区',
  viewPorts:{regular:43130,apple:43218},
  viewNames:{regular:'正式版',apple:'Apple 版'},
  labels:{domains:'领域看板',monitor:'待跟进',rules:'规则与操作',database:'全部资料'},
  bookmarks:[],
  destinations:[['settings/google','连接 Google 日历','calendar'],['settings/ollama','设置本机模型','sparkles']],
  collectionAssistant:false,connections:true,
  lifeRecord:true,recordLabel:'在全景工作区查看',libraryLabel:'在全景工作区查看',reviewLabel:'复盘中心',
  async catalog(api){
    if(!(await api('/folio/status')).available)return null;
    return Promise.all([api('/folio/schema'),api('/folio')]);
  }
});
