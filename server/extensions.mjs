import { Problem } from './domain.mjs';
import { readPackage } from './folio-pack.mjs';
import { FolioService } from './folio-service.mjs';

// dataRoot is an optional host setting for isolated installations and tests.
// It cannot be set from a request. Definitions are read once on server startup.
export function extensions(store, { dataRoot } = {}) {
  const { pack, reason } = readPackage(dataRoot);
  const service = pack && new FolioService(store, pack);
  const status = Object.freeze({ available: !!service, mode: service ? 'package' : 'builtin', reason });
  return {
    prefix: '/api/folio',
    route(path, verb, params, data, owner) {
      if (verb === 'GET' && path === '/api/folio/status') return status;
      if (!service) throw new Problem(reason || '未配置本地扩展包。', 404);
      return service.route(path, verb, params, data, owner);
    },
    tick() { service?.expire(); },
    // Native records are read on demand. No writes or schedules are installed.
    observeBefore() { return null; },
    observeAfter() {}
  };
}
