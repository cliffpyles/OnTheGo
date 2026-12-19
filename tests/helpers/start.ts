import { boot } from '../../src/bootstrap/boot.ts';
import type { OnTheGoApi } from '../../src/types.ts';

/** Boots OnTheGo and fails the test if it did not start (no otg.tools). */
export function start(env: Parameters<typeof boot>[0]): OnTheGoApi {
  const api = boot(env);
  if (!api) throw new Error('OnTheGo did not start');
  return api;
}
