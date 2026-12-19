/**
 * Publishes the demo in codepen/ to the CodePen Pen named by
 * CODEPEN_DEMO_PEN_ID, using the CODEPEN_API_KEY API key.
 *   node scripts/codepen-deploy.ts [--version X.Y.Z] [--dir codepen] [--dry-run]
 * Every vX.Y.Z reference in the HTML is set to the release, so the Pen
 * loads that release's bootstrap.js. Without --version it uses the newest
 * release tag. --dry-run prints what would be sent and calls nothing.
 */
import { parseArgs } from 'node:util';
import { createGit } from './lib/git.ts';
import { collectFiles, deployPen } from './lib/codepen.ts';
import { updateReadme } from './lib/version-files.ts';

const { values } = parseArgs({
  options: {
    version: { type: 'string' },
    dir: { type: 'string', default: 'codepen' },
    'dry-run': { type: 'boolean', default: false }
  }
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const newestTag = () => createGit(process.cwd())(['tag', '--list', 'v*', '--sort=-v:refname']).split('\n')[0];
const version = (values.version ?? newestTag() ?? '').replace(/^v/, '');
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`No release version to publish (got "${version}"). Pass --version X.Y.Z.`);

const files = collectFiles(values.dir as string).map((file) =>
  file.path.endsWith('.html') ? { ...file, content: updateReadme(file.content, version) } : file
);
const label = `OnTheGo v${version}`;

if (values['dry-run']) {
  console.log(`Would publish ${files.length} files as "${label}":`);
  for (const file of files) console.log(`  ${file.path} (${file.content.length} characters)`);
  process.exit(0);
}

const apiKey = process.env.CODEPEN_API_KEY;
const penId = process.env.CODEPEN_DEMO_PEN_ID;
if (!apiKey || !penId) fail('Set CODEPEN_API_KEY and CODEPEN_DEMO_PEN_ID to publish the demo.');

// GitHub masks each secret's exact value in the log. The Pen id also goes into
// request paths URL-encoded, so mask that form too in case it ever differs.
// deployPen redacts its own messages as well; this is the second line of defense.
if (process.env.GITHUB_ACTIONS === 'true' && encodeURIComponent(penId) !== penId) {
  console.log(`::add-mask::${encodeURIComponent(penId)}`);
}

try {
  const result = await deployPen({ apiKey, penId, files, label, log: (message) => console.log(message) });
  // The log is public on a public repository, so it names no Pen URL or id.
  console.log(`Published ${label}: wrote ${result.written.length} files` + (result.deleted.length ? `, deleted ${result.deleted.length}` : '') + '.');
} catch (err) {
  fail(`Could not publish the demo: ${(err as Error).message}`);
}
