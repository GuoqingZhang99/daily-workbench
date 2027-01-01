import {hash} from './domain.mjs';
import {BodyFiles as CoreBodyFiles,ensureManagedView as syncView,managedViewPort} from './markdown-core.mjs';

// A non-default listener follows --port. A default launch migrates only
// the previous release's exact two-link template, never a custom port.
const legacyViewHash='5b3bff3ddffd3135f291da8ef237a51cf30243c29b32ef36ad688c11a772085c';
function mayReplace(previous,forPort,target){
  if(target!==managedViewPort)return true;
  // The core already required byte equality with the installed template.
  // A Windows checkout may have converted both factory files to CRLF.
  return hash(forPort(previous).toString('utf8').replaceAll('\r\n','\n'))===legacyViewHash;
}

export function ensureManagedView(dir,port){
  syncView(dir,port,mayReplace);
}
export class BodyFiles extends CoreBodyFiles {
  constructor(store,dir,port){super(store,dir,port,mayReplace)}
}
