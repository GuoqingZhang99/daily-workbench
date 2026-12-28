import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
export {previewPolicy} from './preview-policy.mjs';

const views = fileURLToPath(new URL('../public/', import.meta.url));
const app = fileURLToPath(new URL('../web/', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('./assets.json',import.meta.url),'utf8'));
const files = new Map();
for(const name of manifest.views)files.set(name,join(views,name));
for(const name of manifest.app){
  const key=name==='index.html'?'workspace-pane.html':name==='remarks.js'?'workspace-remarks.js':name;
  if(files.has(key))throw Error('Duplicate asset name: '+key);
  files.set(key,join(app,name));
}
export function dailyFile(name){return files.get(name)}
