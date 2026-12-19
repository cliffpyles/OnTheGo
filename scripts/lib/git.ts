import { execFileSync } from 'node:child_process';

/**
 * Runs git with args and returns trimmed stdout. Throws on a non-zero exit
 * unless allowFailure is set, in which case it returns null.
 */
export interface Git {
  (args: string[]): string;
  (args: string[], options: { allowFailure: true }): string | null;
}

export function createGit(cwd: string): Git {
  return ((args: string[], options?: { allowFailure?: boolean }) => {
    try {
      return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    } catch (err) {
      if (options?.allowFailure) return null;
      const stderr = (err as { stderr?: string }).stderr?.trim();
      throw new Error(`git ${args.join(' ')} failed${stderr ? ': ' + stderr : ''}`);
    }
  }) as Git;
}

export interface Commit {
  sha: string;
  message: string;
}

const FIELD = '\x1f';
const RECORD = '\x1e';

/** Commits in a revision range (for example "HEAD" or "a..b"), newest first. */
export function readCommits(git: Git, range: string): Commit[] {
  const out = git(['log', `--format=%H${FIELD}%B${RECORD}`, range]);
  return out
    .split(RECORD)
    .map((record) => record.replace(/^\n+/, ''))
    .filter(Boolean)
    .map((record) => {
      const [sha, message = ''] = record.split(FIELD);
      return { sha: sha as string, message: message.trim() };
    });
}
