/**
 * The files OnTheGo ships. Each entry is built into its own self-contained
 * classic script (IIFE) at the given output path inside dist/.
 */
export interface Entry {
  /** Source file, relative to the repository root. */
  input: string;
  /** Output file, relative to dist/. */
  output: string;
}

export const entries: Entry[] = [
  { input: 'src/bootstrap/index.ts', output: 'bootstrap.js' },
  { input: 'src/wrapper/index.ts', output: 'wrapper.js' },
  { input: 'src/tools/console/index.ts', output: 'tools/console.js' },
  { input: 'src/tools/elements/index.ts', output: 'tools/elements.js' },
  { input: 'src/tools/network/index.ts', output: 'tools/network.js' },
  { input: 'src/tools/storage/index.ts', output: 'tools/storage.js' },
  { input: 'src/tools/workers/index.ts', output: 'tools/workers.js' },
  { input: 'src/tools/info/index.ts', output: 'tools/info.js' }
];
