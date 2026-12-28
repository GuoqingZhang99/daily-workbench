import {connectionsPanel,bindConnections} from './connections.js';
import {configureSettingsServices} from './settings-page.js';

configureSettingsServices({render:connectionsPanel,bind:bindConnections});
export const folioRoute='folio';
export const openFolioAssistant=null;
