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
 * A release has two commits:
 *   1. On main: "chore(release): X.Y.Z", which sets the version in the
 *      README and package.json. The tagged code therefore matches main.
 *   2. Only on the tag: the built dist on top of (1), tagged vX.Y.Z, so
 *      main never contains dist.
 */
const RELEASE_COMMIT = /^chore\(release\): (\d+\.\d+\.\d+)$/;

export function releaseCommitMessage(version: string): string {
  return `chore(release): ${version}`;
}

export function distCommitMessage(version: string): string {
  return `build(release): add dist for ${version}`;
}

/** The version a "chore(release): X.Y.Z" header names, or null for other commits. */
export function releaseCommitVersion(message: string): string | null {
  return RELEASE_COMMIT.exec(message.split('\n', 1)[0] as string)?.[1] ?? null;
}

export interface ReleaseTag {
  name: string;
  version: Version;
  /** The commit the dist commit sits on: the release commit on main, for releases made this way. */
  base: string;
  /** The commit CI tested: the parent of the release commit, or the base itself for older releases. */
  source: string;
}

export function listReleaseTags(git: Git): ReleaseTag[] {
  const names = git(['tag', '--list', 'v*']).split('\n').filter(Boolean);
  const tags: ReleaseTag[] = [];
  for (const name of names) {
    const version = parseVersion(name);
    if (!version) continue;
    const base = git(['rev-parse', '--verify', '--quiet', `${name}^{commit}^`], { allowFailure: true });
    if (!base) continue;
    const isReleaseCommit = releaseCommitVersion(git(['log', '-1', '--format=%s', base])) !== null;
    const source = isReleaseCommit ? git(['rev-parse', '--verify', '--quiet', `${base}^`], { allowFailure: true }) ?? base : base;
    tags.push({ name, version, base, source });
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
      /** HEAD is already the release commit (a rerun after the tag step failed): only build and tag. */
      prepared: boolean;
    };

/** Works out whether HEAD needs a release, and which version it gets. */
export function planRelease(git: Git): Plan {
  const head = git(['rev-parse', 'HEAD']);
  const tags = listReleaseTags(git);
  const existing = tags.find((tag) => tag.base === head || tag.source === head);
  if (existing) return { release: false, head, reason: `${head.slice(0, 7)} is already released as ${existing.name}` };

  const isAncestor = (sha: string) => git(['merge-base', '--is-ancestor', sha, head], { allowFailure: true }) !== null;
  // Tags are sorted newest version first, so this is the latest release in HEAD's history.
  // A release commit that was never pushed (--no-push) is not on the branch; its source is.
  let previous: ReleaseTag | null = null;
  let since: string | null = null;
  for (const tag of tags) {
    since = isAncestor(tag.base) ? tag.base : isAncestor(tag.source) ? tag.source : null;
    if (since) {
      previous = tag;
      break;
    }
  }
  const commits = readCommits(git, since ? `${since}..${head}` : head);

  // A release commit at HEAD with no tag means the main push worked and the tag step did not.
  const pending = releaseCommitVersion(commits[0]?.message ?? '');
  if (pending && !tags.some((tag) => formatVersion(tag.version) === pending)) {
    const changes = commits.slice(1).filter((c) => releaseCommitVersion(c.message) === null).map((c) => c.message);
    return {
      release: true, head, previous, commits: changes.length, bump: bumpFor(changes) ?? 'patch',
      version: pending, tag: 'v' + pending, prepared: true
    };
  }

  const changes = commits.filter((c) => releaseCommitVersion(c.message) === null).map((c) => c.message);
  if (!changes.length) return { release: false, head, reason: 'there are no changes since ' + (previous?.name ?? 'the start') };
  const bump = bumpFor(changes) as Bump;
  // Count from the highest version ever tagged, so a rewritten history never reuses a tag.
  const highest = tags[0]?.version ?? null;
  const version = formatVersion(nextVersion(highest, bump));
  return { release: true, head, previous, commits: changes.length, bump, version, tag: 'v' + version, prepared: false };
}

export function describePlan(plan: Plan): string {
  if (!plan.release) return `No release: ${plan.reason}.`;
  const commits = `${plan.commits} commit${plan.commits === 1 ? '' : 's'}`;
  const resume = plan.prepared ? ' Finishing a release whose tag was not created.' : '';
  if (!plan.previous) return `Releasing ${plan.tag} (first release in this history, ${commits}).${resume}`;
  return `Releasing ${plan.tag} (${plan.bump} bump from ${commits} since ${plan.previous.name}).${resume}`;
}

export interface ReleaseSteps {
  /** Writes the version into the tracked files that name it (README, package.json). */
  prepare(version: string): void;
  /** Builds dist. */
  build(): void;
  /** Push the release commit to the branch and the tag to the remote. */
  push: boolean;
  remote?: string;
  /** The branch the release commit goes to. Default: main. */
  branch?: string;
}

export type ReleaseResult =
  | { released: true; tag: string; releaseCommit: string; distCommit: string }
  | { released: false; reason: string };

/**
 * 1. Commits the version (README, package.json) on top of HEAD and pushes
 *    it to the branch. If the branch has moved on, it stops without a tag:
 *    the newer commits have their own run, which releases everything.
 * 2. Commits the built dist on top of that, tags it, and pushes the tag.
 * Both commits are credited to the author of the tested commit. The
 * checkout is restored afterwards.
 */
export function performRelease(git: Git, plan: Extract<Plan, { release: true }>, steps: ReleaseSteps): ReleaseResult {
  if (git(['status', '--porcelain', '--untracked-files=no'])) {
    throw new Error('The working tree has uncommitted changes; commit or stash them before releasing.');
  }
  const remote = steps.remote ?? 'origin';
  const branch = steps.branch ?? 'main';
  const [name, email] = git(['log', '-1', '--format=%an%x00%ae', plan.head]).split('\0');
  const identity = ['-c', `user.name=${name}`, '-c', `user.email=${email}`];
  const commit = (message: string) => git([...identity, 'commit', '--quiet', '--no-verify', '--no-gpg-sign', '-m', message]);
  const original = git(['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFailure: true }) || plan.head;

  git(['checkout', '--quiet', '--detach', plan.head]);
  try {
    let releaseCommit = plan.head;
    const pushed = !plan.prepared && steps.push ? findPushedReleaseCommit(git, plan, remote, branch) : null;
    if (pushed) {
      // A rerun after the tag step failed: the branch already has this release commit.
      git(['checkout', '--quiet', '--detach', pushed]);
      releaseCommit = pushed;
    } else if (!plan.prepared) {
      steps.prepare(plan.version);
      // Only tracked files: an untracked file lying around never ends up on main.
      git(['add', '--update']);
      commit(releaseCommitMessage(plan.version));
      releaseCommit = git(['rev-parse', 'HEAD']);
      if (steps.push) {
        // A plain push only fast-forwards, so it fails if the branch moved on.
        const result = git(['push', '--quiet', remote, `${releaseCommit}:refs/heads/${branch}`], { allowFailure: true });
        if (result === null) {
          return { released: false, reason: `${branch} has moved on since this commit; the run for the newer commits releases them` };
        }
      }
    }

    steps.build();
    git(['add', '--force', 'dist']);
    commit(distCommitMessage(plan.version));
    const distCommit = git(['rev-parse', 'HEAD']);
    git([...identity, 'tag', '--annotate', '--no-sign', plan.tag, '-m', plan.tag]);
    if (steps.push) git(['push', '--quiet', remote, `refs/tags/${plan.tag}`]);
    return { released: true, tag: plan.tag, releaseCommit, distCommit };
  } finally {
    git(['checkout', '--quiet', '--force', original]);
  }
}

/** The branch tip on the remote, if it is this plan's release commit on top of the tested commit. */
function findPushedReleaseCommit(git: Git, plan: Extract<Plan, { release: true }>, remote: string, branch: string): string | null {
  if (git(['fetch', '--quiet', remote, `refs/heads/${branch}`], { allowFailure: true }) === null) return null;
  const [sha, parent, subject] = git(['log', '-1', '--format=%H%x00%P%x00%s', 'FETCH_HEAD']).split('\0');
  return parent === plan.head && subject === releaseCommitMessage(plan.version) ? (sha as string) : null;
}
