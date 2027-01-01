// Palette and mode belong to the workspace. A layout can override only
// the accent. Colour never changes the project, task or calendar records.
const palettes = [
  ['original','原色'],['graphite','石墨'],['marine','海蓝'],['lagoon','湖青'],
  ['pine','松青'],['moss','苔绿'],['amber','琥珀'],['clay','陶土'],
  ['vermilion','朱砂'],['rose','玫瑰'],['plum','梅紫'],['iris','藤紫']
];
const modes = [['light', '日间'], ['dark', '夜间'], ['system', '跟随系统']];
const icons = {
  light:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M4.93 4.93l1.42 1.42M2 12h2m.93 7.07 1.42-1.42M12 22v-2m7.07-.93-1.42-1.42M22 12h-2m-.93-7.07-1.42 1.42"/>',
  dark:'<path d="M20.6 14.3A9 9 0 0 1 9.7 3.4a9 9 0 1 0 10.9 10.9Z"/>',
  system:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v3m-4 0h8"/>',
  palette:'<path d="M12 3a9 9 0 1 0 0 18c2.1 0 2-2 1.5-3.1-.6-1.6.3-3.4 2.3-3.4h1.9c2.2 0 3.3-1.8 3.3-3.7C21 6.7 17 3 12 3Z"/><path stroke-width="2.6" d="M6.9 13h.01M8.4 8.4h.01M13 6.8h.01M17 9.5h.01"/>',
  layer:'<path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  check:'<path d="m5 12 4 4L19 6"/>'
};
const icon = name => '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none">'+icons[name]+'</svg>';
const label = (options, key) => options.find(([v]) => v === key)?.[1];
function parse(raw,view){
  let value;
  try {value=JSON.parse(raw)} catch {}
  const palette=label(palettes,value?.palette)?value.palette:null;
  if(view)return {palette,row:view.rows?.includes(value?.row)?value.row:null};
  return {mode:label(modes,value?.mode)?value.mode:'light',palette:palette||'original'};
}
function paint(root,palette,mode,dark){
  root.dataset.wbPalette=palette;
  root.dataset.wbMode=mode;
  root.dataset.wbSurface=dark?'dark':'light';
  // Section pages share one accent in daylight too. The eight layouts keep
  // their own daylight colours when the original palette is selected.
  root.toggleAttribute('data-wb-tinted',dark||palette!=='original'||location.pathname==='/workspace-pane.html');
}

function createPicker(){
  const picker=document.createElement('dialog');
  picker.id='wb-picker';
  picker.setAttribute('aria-labelledby','wb-heading');
  // Only fixed UI labels enter the markup. Stored preferences are validated
  // against the catalog and only set button state.
  picker.innerHTML='<div class="wb-head"><strong id="wb-heading"></strong><span class="wb-current"></span><button type="button" data-wb-close aria-label="关闭配色面板">'+icon('close')+'</button></div>'+
    '<div class="wb-modes" role="group" aria-label="显示模式">'+modes.map(([key,name])=>
      '<button type="button" data-wb-choose-mode="'+key+'">'+icon(key)+name+'</button>').join('')+'</div>'+
    '<button type="button" data-wb-follow>'+icon('check')+'<span></span><span class="wb-global-color"></span></button>'+
    '<div class="wb-swatches" role="group" aria-label="工作台色系">'+palettes.map(([key,name])=>
      '<button type="button" data-wb-choose-palette="'+key+'"><span class="wb-swatch">'+icon('check')+'</span>'+name+'</button>').join('')+'</div>'+
    '<div class="wb-options"></div>'+
    '<div class="wb-foot"><span role="status" aria-live="polite"></span>'+
      '<button type="button" data-wb-inherit hidden>跟随全局</button>'+
      '<button type="button" data-wb-reset title="重置全局配色和明暗，保留各模板的独立配色">重置全局</button></div>'+
    '<button type="button" data-wb-switch></button>';
  picker.addEventListener('keydown',e=>e.stopPropagation());
  document.body.append(picker);
  return picker;
}

// The embedded workspace receives a validated, in-memory surface from the
// preview. Never merge it into the workspace's saved preferences.
let framePrefs;
export function applyFrameTheme(value){
  if(window===window.top||!label(palettes,value?.palette)||!label(modes,value?.mode))return false;
  framePrefs={palette:value.palette,mode:value.mode};
  if(active)active.apply();
  else paint(document.documentElement,value.palette,value.mode,value.mode==='dark'||value.mode==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
  return true;
}

function themeController(key){
  const media=window.matchMedia('(prefers-color-scheme: dark)');
  const clean=new AbortController(),signal=clean.signal,locals=new Map();
  let button,surface,picker,anchor,local,config,persisted=true;
  function load(view){
    let raw;
    try {raw=localStorage.getItem(view?key+'.'+view.id:key)} catch {persisted=false}
    return parse(raw,view);
  }
  let prefs=load();
  const dark=()=>{const {mode}=framePrefs||prefs;return mode==='dark'||(mode==='system'&&media.matches)};
  function choice(view){
    if(!locals.has(view.id))locals.set(view.id,load(view));
    return locals.get(view.id);
  }
  const current=()=>config.views().find(view=>view.selected);
  function reflect(){
    const globalName=label(palettes,prefs.palette)+' · '+label(modes,prefs.mode);
    if(surface){
      const next=dark()?'light':'dark';
      surface.title='切换到'+label(modes,next)+'模式';
      surface.setAttribute('aria-label',surface.title);
      surface.innerHTML=icon(next);
      surface.hidden=false;
    }
    if(button){
      button.title='全局外观 · '+globalName;
      button.setAttribute('aria-expanded',String(!!picker?.open&&!local));
    }
    if(!picker?.open)return;
    const view=current();
    if(local&&view?.id!==local.id){picker.close();return}
    const override=view&&choice(view).palette;
    const value=local?choice(view):prefs;
    const inherited=local&&!value.palette;
    picker.dataset.wbScope=local?'layout':'global';
    picker.dataset.wbPalette=value.palette||prefs.palette;
    picker.querySelector('#wb-heading').textContent=local?view.name+' · 本模板外观':'全局外观';
    const color=label(palettes,picker.dataset.wbPalette);
    picker.querySelector('.wb-current').textContent=color;
    picker.querySelector('.wb-modes').hidden=!!local;
    const follow=picker.querySelector('[data-wb-follow]');
    follow.hidden=!local;
    follow.setAttribute('aria-pressed',String(!!inherited));
    follow.querySelector('span').textContent=inherited?'跟随全局':'改为跟随全局';
    follow.querySelector('.wb-global-color').textContent=label(palettes,prefs.palette);
    for(const el of picker.querySelectorAll('[data-wb-choose-mode],[data-wb-choose-palette]')){
      const selected=el.dataset.wbChooseMode===prefs.mode||el.dataset.wbChoosePalette===picker.dataset.wbPalette;
      el.setAttribute('aria-pressed',String(selected));
    }
    for(const el of picker.querySelectorAll('[data-wb-row]')){
      el.setAttribute('aria-pressed',String(+el.dataset.wbRow===(value.row??view.rows[1])));
    }
    const effective=dark()?'夜间':'日间';
    const surfaceLabel=prefs.mode==='system'?'跟随系统 · '+effective:effective;
    let message=view?view.name+'跟随全局':'全局配色';
    if(local)message=inherited?'跟随全局':'仅用于'+view.name;
    message=!local&&override?view.name+'单独使用'+label(palettes,override):message+' · '+color+' · '+surfaceLabel;
    picker.querySelector('[role=status]').textContent=persisted?message:'浏览器未允许保存，仅本次生效';
    picker.querySelector('[data-wb-inherit]').hidden=!!local||!override;
    picker.querySelector('[data-wb-reset]').hidden=!!local;
    const link=picker.querySelector('[data-wb-switch]');
    link.hidden=!view;
    if(view){
      link.innerHTML=icon(local?'palette':'layer')+'<span></span><small></small>';
      link.querySelector('span').textContent=local?'全局外观':view.name+' · 本模板外观';
      link.querySelector('small').textContent=local?globalName:label(palettes,choice(view).palette)||'跟随全局';
    }
  }
  function apply(){
    const global=framePrefs||prefs;
    paint(document.documentElement,global.palette,global.mode,dark());
    for(const view of config.views()){
      const {root,rows}=view;
      const value=choice(view);
      root.dataset.wbLayout=view.id;
      paint(root,value.palette||global.palette,global.mode,dark());
      if(rows&&value.row)root.style.setProperty('--row',value.row+'px');
      else if(rows)root.style.removeProperty('--row');
    }
    reflect();
    config.onApply?.(global);
  }
  function position(){
    if(!picker?.open)return;
    const el=anchor?.isConnected&&anchor.getClientRects().length?anchor:button;
    const rect=el?.getBoundingClientRect(),box=picker.getBoundingClientRect();
    const offset=el?.ownerDocument.defaultView.frameElement?.getBoundingClientRect();
    const x=rect?rect.right+(offset?.left||0)-box.width:(innerWidth-box.width)/2;
    const y=rect?rect.bottom+(offset?.top||0)+7:(innerHeight-box.height)/2;
    picker.style.left=Math.max(8,Math.min(x,innerWidth-box.width-8))+'px';
    picker.style.top=Math.max(8,Math.min(y,innerHeight-box.height-8))+'px';
  }
  function choose(event){
    if(event.target===picker){
      const r=picker.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)picker.close();
      return;
    }
    const target=event.target.closest('button');
    if(!target)return;
    const data=target.dataset;
    if('wbClose' in data)return picker.close();
    if('wbSwitch' in data)return open(anchor,!local);
    if('look' in data){
      const saved=config.settings?.change(data.look,data.choice);
      if(saved===false)persisted=false;
      for(const el of target.parentElement.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el===target));
      reflect();position();return;
    }
    // Clearing an override from the global dialog only affects the visible
    // template. Keep its row spacing and every other template intact.
    const inherit='wbInherit' in data;
    const targetView=inherit?current():local;
    if(inherit&&!targetView)return;
    const value=targetView?choice(targetView):prefs;
    // Clicking the already active swatch must not silently pin a template.
    if(local&&!value.palette&&data.wbChoosePalette===prefs.palette)return;
    if(data.wbChoosePalette)value.palette=data.wbChoosePalette;
    else if(inherit||local&&'wbFollow' in data)value.palette=null;
    else if(local&&data.wbRow)value.row=+data.wbRow;
    else if(!local&&data.wbChooseMode)value.mode=data.wbChooseMode;
    else if(!local&&'wbReset' in data)prefs=parse(null);
    else return;
    save(targetView);
    if(inherit)picker.querySelector('[data-wb-choose-palette][aria-pressed=true]')?.focus({preventScroll:true});
  }
  function save(view){
    try {
      if(view)localStorage.setItem(key+'.'+view.id,JSON.stringify(choice(view)));
      else localStorage.setItem(key,JSON.stringify(prefs));
      persisted=true;
    } catch {persisted=false}
    apply();position();
  }
  function open(trigger,template=false){
    if(!picker){
      picker=createPicker();
      picker.addEventListener('close',()=>{anchor=null;local=null;reflect()});
      picker.addEventListener('click',choose);
    }
    anchor=trigger;
    local=template&&current();
    const options=picker.querySelector('.wb-options');
    options.replaceChildren();
    if(local?.rows){
      const row=document.createElement('div');
      row.setAttribute('role','group');row.setAttribute('aria-label','行高');
      row.innerHTML='<span>行高</span>'+local.rows.map((n,i)=>
        '<button type="button" data-wb-row="'+n+'" title="'+n+' 像素">'+['紧凑','标准','宽松'][i]+'</button>').join('');
      options.append(row);
    }
    if(!local)config.settings?.render(options);
    if(!picker.open)picker.showModal();
    reflect();position();
    picker.querySelector(local?'[data-wb-follow][aria-pressed=true],[data-wb-choose-palette][aria-pressed=true]':'[data-wb-choose-mode][aria-pressed=true]')?.focus({preventScroll:true});
  }
  media.addEventListener('change',()=>{if((framePrefs||prefs).mode==='system')apply()},{signal});
  window.addEventListener('resize',position,{signal});
  window.addEventListener('storage',e=>{
    if(e.key===null||e.key===key)prefs=parse(e.newValue);
    else if(!e.key.startsWith(key+'.'))return;
    if(e.key===null)locals.clear();
    else if(e.key!==key)locals.delete(e.key.slice(key.length+1));
    apply();
  },{signal});
  return {
    key,open,apply,
    mount(options){
      config=options;
      if(config.surface&&config.surface!==surface){
        surface=config.surface;
        surface.addEventListener('click',()=>{
          prefs.mode=dark()?'light':'dark';
          save();
        },{signal});
      }
      const el=config.button;
      if(el&&el!==button){
        button=el;button.type='button';button.setAttribute('data-wb-theme','');
        button.setAttribute('aria-label','全局外观');
        button.setAttribute('aria-haspopup','dialog');
        if(!button.children.length&&!button.textContent.trim())button.innerHTML=icon('palette');
        button.addEventListener('click',()=>open(button),{signal});
      }
      apply();
    },
    dispose(){clean.abort();picker?.remove()}
  };
}

// Header replacements reuse a controller. A different workspace gets new
// listeners and its own global preference and per-layout overrides.
let active;
export function mountTheme({button,surface,scope,preview=false,views=()=>[],settings,onApply}){
  const key='desk:'+(preview?'preview':String(scope))+':workbench-theme.v1';
  if(active?.key!==key){active?.dispose();active=themeController(key)}
  active.mount({button,surface,views,settings,onApply});
  return active;
}
export function openTheme(trigger,template=false){
  active?.open(trigger,template);
}
