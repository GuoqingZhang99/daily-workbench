// The public workspace always opens a new, local data folder on first run.
import {start} from './server/main.mjs';
import {extensions} from './server/extensions.mjs';

await start({extensions});
