/**
 * Checks that commits follow Conventional Commits.
 *   node scripts/commitlint.ts [range]   (default: every commit reachable from HEAD)
 */
import { formatReport, lintRange } from './lib/commitlint.ts';
import { createGit } from './lib/git.ts';

const range = process.argv[2] ?? 'HEAD';
const { checked, failures } = lintRange(createGit(process.cwd()), range);
console.log(formatReport(checked, failures));
if (failures.length) process.exitCode = 1;
