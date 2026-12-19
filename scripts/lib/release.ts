import {
  bumpFor,
  compareVersions,
  formatVersion,
  nextVersion,
  parseVersion,
  type Bump,
  type Version
} from './conventional.ts';
import { readCommits, type Git } from './git.ts';

/**
 * Release tags point at a commit that adds the built dist on top of the
 * tested source commit (its "base"), so the dist never lands on main.
 */
export interface ReleaseTag {
  name: string;
  version: Version;
  /** The source commit the release was built from. */
  base: string;
}

export function listReleaseTags(git: Git): ReleaseTag[] {
  const names = git(['tag', '--list', 'v*']).split('\n').filter(Boolean);
  const tags: ReleaseTag[] = [];
  for (const name of names) {
    const version = parseVersion(name);
    if (!version) continue;
    const base = git(['rev-parse', '--verify', '--quiet', `${name}^{commit}^`], { allowFailure: true });
    if (base) tags.push({ name, version, base });
  }
  return tags.sort((a, b) => compareVersions(b.version, a.version));
}

export type Plan =
  | { release: false; head: string; reason: string }
  | {
      release: true;
      head: string;
      previous: ReleaseTag | null;
      commits: number;
      bump: Bump;
      version: string;
      tag: string;
    };

/** Works out whether HEAD needs a release, and which version it gets. */
export function planRelease(git: Git): Plan {
  const head = git(['rev-parse', 'HEAD']);
  const tags = listReleaseTags(git);
  const existing = tags.find((tag) => tag.base === head);
  if (existing) return { release: false, head, reason: `${head.slice(0, 7)} is already released as ${existing.name}` };

  const isAncestor = (sha: string) => git(['merge-base', '--is-ancestor', sha, head], { allowFailure: true }) !== null;
  // Tags are sorted newest version first, so this is the latest release in HEAD's history.
  const previous = tags.find((tag) => isAncestor(tag.base)) ?? null;
  const messages = readCommits(git, previous ? `${previous.base}..${head}` : head).map((c) => c.message);
  const bump = bumpFor(messages) as Bump;
  // Count from the highest version ever tagged, so a rewritten history never reuses a tag.
  const highest = tags[0]?.version ?? null;
  const version = formatVersion(nextVersion(highest, bump));
  return { release: true, head, previous, commits: messages.length, bump, version, tag: 'v' + version };
}

export function describePlan(plan: Plan): string {
  if (!plan.release) return `No release: ${plan.reason}.`;
  const commits = `${plan.commits} commit${plan.commits === 1 ? '' : 's'}`;
  if (!plan.previous) return `Releasing ${plan.tag} (first release in this history, ${commits}).`;
  return `Releasing ${plan.tag} (${plan.bump} bump from ${commits} since ${plan.previous.name}).`;
}

export interface ReleaseSteps {
  /** Sets the version that the build embeds (package.json). */
  writeVersion(version: string): void;
  /** Builds dist. */
  build(): void;
  push: boolean;
  remote?: string;
}

/**
 * Commits the built dist on top of the tested commit, tags it, and pushes
 * only the tag. The release commit is credited to the tested commit's author.
 * The checkout is restored afterwards.
 */
export function performRelease(git: Git, plan: Extract<Plan, { release: true }>, steps: ReleaseSteps): void {
  if (git(['status', '--porcelain', '--untracked-files=no'])) {
    throw new Error('The working tree has uncommitted changes; commit or stash them before releasing.');
  }
  const [name, email] = git(['log', '-1', '--format=%an%x00%ae', plan.head]).split('\0');
  const identity = ['-c', `user.name=${name}`, '-c', `user.email=${email}`];
  const original = git(['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFailure: true }) || plan.head;

  git(['checkout', '--quiet', '--detach', plan.head]);
  try {
    steps.writeVersion(plan.version);
    steps.build();
    git(['add', '--force', 'dist', 'package.json']);
    git([...identity, 'commit', '--quiet', '--no-verify', '-m', `chore(release): ${plan.version}`]);
    git([...identity, 'tag', '--annotate', plan.tag, '-m', plan.tag]);
    if (steps.push) git(['push', '--quiet', steps.remote ?? 'origin', `refs/tags/${plan.tag}`]);
  } finally {
    git(['checkout', '--quiet', '--force', original]);
  }
}
