import { lintMessage } from './conventional.ts';
import { readCommits, type Git } from './git.ts';

export interface LintResult {
  sha: string;
  header: string;
  errors: string[];
}

/** Lints every commit in range and returns the ones with problems. */
export function lintRange(git: Git, range: string): { checked: number; failures: LintResult[] } {
  const commits = readCommits(git, range);
  const failures = commits
    .map((commit) => ({ sha: commit.sha, header: commit.message.split('\n', 1)[0] as string, errors: lintMessage(commit.message) }))
    .filter((result) => result.errors.length > 0);
  return { checked: commits.length, failures };
}

export function formatReport(checked: number, failures: LintResult[]): string {
  if (!failures.length) return `All ${checked} commit${checked === 1 ? '' : 's'} follow Conventional Commits.`;
  const lines = [`${failures.length} of ${checked} commits do not follow Conventional Commits:`, ''];
  for (const failure of failures) {
    lines.push(`${failure.sha.slice(0, 7)} ${failure.header}`);
    for (const error of failure.errors) lines.push(`  - ${error}`);
  }
  lines.push('', 'Expected "type(scope)!: subject", for example "fix(console): keep history after a reload".');
  return lines.join('\n');
}
