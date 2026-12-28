import {createHash} from 'node:crypto';

// Hash the module bodies the browser actually receives. Only the live
// parent can use the API. The eight layout frames communicate via the parent.
export function previewPolicy(name,html='',live=false){
  const scripts=["'self'"];
  for(const [,source] of html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)){
    const digest=createHash('sha256').update(source.replace(/\r\n?/g,'\n')).digest('base64');
    scripts.push("'sha256-"+digest+"'");
  }
  const shell=name==='latest.html';
  return "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src "+scripts.join(' ')+
    "; img-src 'self' data:; font-src 'self' data:; connect-src "+(shell&&live?"'self'":"'none'")+
    "; base-uri 'none'; form-action 'none'; object-src 'none'"+
    (shell?"; frame-src 'self'; frame-ancestors 'none'":"; frame-src 'none'; frame-ancestors 'self'");
}
