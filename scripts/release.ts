/**
 * Releases the current commit, computing the version from Conventional
 * Commits since the previous release.
 *   node scripts/release.ts [--dry-run] [--no-push]
 * Run it after the tests pass. It commits the version (README,
 * package.json) to main as "chore(release): X.Y.Z" and pushes it, then
 * tags a commit that adds the built dist on top. main never contains dist.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createGit } from './lib/git.ts';
import { describePlan, performRelease, planRelease } from './lib/release.ts';
import { updateLockfile, updatePackageJson, updateReadme } from './lib/version-files.ts';

const args = new Set(process.argv.slice(2));
const push = !args.has('--no-push');
const git = createGit(process.cwd());
const plan = planRelease(git);
console.log(describePlan(plan));

const rewrite = (file: string, update: (text: string, version: string) => string, version: string) => {
  if (existsSync(file)) writeFileSync(file, update(readFileSync(file, 'utf8'), version));
};

if (plan.release && !args.has('--dry-run')) {
  const result = performRelease(git, plan, {
    push,
    prepare(version) {
      rewrite('README.md', updateReadme, version);
      rewrite('package.json', updatePackageJson, version);
      rewrite('package-lock.json', updateLockfile, version);
    },
    build() {
      execFileSync(process.execPath, ['scripts/build.ts'], { stdio: 'inherit' });
    }
  });
  if (!result.released) console.log(`No release: ${result.reason}.`);
  else if (push) console.log(`Pushed ${result.releaseCommit.slice(0, 7)} to main and tagged ${result.tag}.`);
  else console.log(`Committed ${result.releaseCommit.slice(0, 7)} and tagged ${result.tag} locally (not pushed).`);
}
