/**
 * Builds every entry into dist/ as a standalone IIFE.
 *
 * Vite's library mode cannot emit several entries as IIFE from one build
 * (IIFE output has no code splitting), so each entry gets its own build.
 * Pass --watch to rebuild on change.
 */
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { build, type InlineConfig } from 'vite';
import { entries } from './entries.ts';

const root = resolve(import.meta.dirname, '..');
const outDir = resolve(root, 'dist');
const watch = process.argv.includes('--watch');

rmSync(outDir, { recursive: true, force: true });

for (const entry of entries) {
  const config: InlineConfig = {
    root,
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir,
      emptyOutDir: false,
      target: 'es2020',
      minify: false,
      sourcemap: false,
      watch: watch ? {} : null,
      lib: {
        entry: resolve(root, entry.input),
        formats: ['iife'],
        name: 'OnTheGoBundle',
        fileName: () => entry.output
      }
    }
  };
  await build(config);
  console.log('built dist/' + entry.output);
}
