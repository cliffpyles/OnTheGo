import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGit, type Git } from '../../scripts/lib/git.ts';

const dirs: string[] = [];

export interface Repo {
  dir: string;
  git: Git;
  /** Commits (allowing empty commits) and returns the new sha. */
  commit(message: string, files?: Record<string, string>): string;
}

/** A throwaway git repository with a fixed identity and no global config. */
export function tempRepo(options: { bare?: boolean } = {}): Repo {
  const dir = mkdtempSync(join(tmpdir(), 'otg-git-'));
  dirs.push(dir);
  const git = createGit(dir);
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', ...(options.bare ? ['--bare'] : []), dir]);
  if (!options.bare) {
    git(['config', 'user.name', 'Test Author']);
    git(['config', 'user.email', 'author@example.test']);
    git(['config', 'commit.gpgsign', 'false']);
    git(['config', 'tag.gpgsign', 'false']);
  }
  return {
    dir,
    git,
    commit(message, files = {}) {
      for (const [name, content] of Object.entries(files)) {
        writeFileSync(join(dir, name), content);
        git(['add', name]);
      }
      git(['commit', '--quiet', '--allow-empty', '-m', message]);
      return git(['rev-parse', 'HEAD']);
    }
  };
}

export function removeTempRepos(): void {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true });
}
