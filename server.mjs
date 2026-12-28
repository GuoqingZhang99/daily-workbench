// Start the local workspace. Existing records always take precedence.
import {start} from './server/main.mjs';
import {extensions} from './server/extensions.mjs';

await start({extensions});
