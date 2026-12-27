import {mountTheme} from './workbench-theme.js';
import {layoutById} from './layout-catalog.js';
import {appearanceSettings} from './studio.js';

// The shell follows the workspace. Only the active home pane gets a local
// accent. Non-home screens never borrow the last visited home's override.
export function bindThemeEntry(s){
  const button=document.querySelector('[data-wb-theme]');
  if(!button)return;
  const mode=document.querySelector('.home-modes [data-mode][aria-current=page]')?.dataset.mode;
  const layout=layoutById.get(mode),root=document.querySelector('.main main');
  const views=()=>layout&&root?[{...layout,selected:true,root}]:[];
  for(const trigger of root?.querySelectorAll('[data-do=appearance]')||[]){
    trigger.title=layout?layout.name+' · 本模板外观':'全局外观';
    trigger.setAttribute('aria-label',trigger.title);
    trigger.setAttribute('aria-haspopup','dialog');
  }
  mountTheme({button,scope:s.workspace,views,settings:appearanceSettings(s)});
}
