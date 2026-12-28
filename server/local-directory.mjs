import {existsSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';

// Protect generated files in a fresh clone, without shipping anyone's
// local rules or modifying Git configuration. Never edit an existing rule.
export function localDirectory(path){
  mkdirSync(path,{recursive:true,mode:0o700});
  if(!existsSync(join(dirname(path),'.git'))||!lstatSync(path).isDirectory())return;
  try{writeFileSync(join(path,'.gitignore'),'*\n',{flag:'wx',mode:0o600})}
  catch(error){if(error.code!=='EEXIST')throw error}
}
