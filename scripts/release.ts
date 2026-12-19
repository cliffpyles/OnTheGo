/**
 * Tags a release of the current commit, computing the version from
 * Conventional Commits since the previous release.
 *   node scripts/release.ts [--dry-run] [--no-push]
 * Run it after the tests pass. The tag points at a commit that adds the
 * built dist on top of HEAD; main itself never contains dist.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createGit } from './lib/git.ts';
import { describePlan, performRelease, planRelease } from './lib/release.ts';

const args = new Set(process.argv.slice(2));
const git = createGit(process.cwd());
const plan = planRelease(git);
console.log(describePlan(plan));

if (plan.release && !args.has('--dry-run')) {
  performRelease(git, plan, {
    push: !args.has('--no-push'),
    writeVersion(version) {
      const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
      pkg.version = version;
      writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
    },
    build() {
      execFileSync(process.execPath, ['scripts/build.ts'], { stdio: 'inherit' });
    }
  });
  console.log(args.has('--no-push') ? `Tagged ${plan.tag} locally (not pushed).` : `Pushed ${plan.tag}.`);
}
