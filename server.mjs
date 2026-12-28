// The launcher keeps the example and the user's workspace in separate stores.
import {start} from './server/main.mjs';
import {extensions} from './server/extensions.mjs';

await start({extensions});
