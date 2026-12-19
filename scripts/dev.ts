/**
 * Development loop: rebuilds dist/ on every change and serves the repository
 * root, so demo/index.html loads the freshly built files.
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const root = resolve(import.meta.dirname, '..');

spawn(process.execPath, [resolve(root, 'scripts/build.ts'), '--watch'], { stdio: 'inherit' });

const server = await createServer({
  root,
  configFile: false,
  server: { host: true, open: '/demo/index.html?otg.tools' }
});
await server.listen();
server.printUrls();
