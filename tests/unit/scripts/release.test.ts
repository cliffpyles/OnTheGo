// @vitest-environment node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatReport, lintRange } from '../../../scripts/lib/commitlint.ts';
import { createGit, readCommits } from '../../../scripts/lib/git.ts';
import {
  describePlan,
  distCommitMessage,
  listReleaseTags,
  performRelease,
  planRelease,
  releaseCommitMessage,
  releaseCommitVersion,
  type Plan,
  type ReleaseResult
} from '../../../scripts/lib/release.ts';
import { removeTempRepos, tempRepo, type Repo } from '../../helpers/git-repo.ts';

afterEach(() => {
  removeTempRepos();
});

type Release = Extract<Plan, { release: true }>;

function project(): Repo {
  const repo = tempRepo();
  repo.commit('chore: initial commit', {
    'package.json': '{\n  "name": "x",\n  "version": "0.0.0-development"\n}\n',
    'README.md': 'Use v0.0.0.\n',
    '.gitignore': 'dist/\n'
  });
  return repo;
}

/** Release steps that write a fake build, recording what ran. */
function steps(repo: Repo, options: { push?: boolean; remote?: string; branch?: string; failBuild?: boolean } = {}) {
  const ran: string[] = [];
  return {
    ran,
    push: options.push ?? false,
    remote: options.remote,
    branch: options.branch,
    prepare(version: string) {
      ran.push('prepare ' + version);
      const file = join(repo.dir, 'package.json');
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as { version: string };
      pkg.version = version;
      writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
      writeFileSync(join(repo.dir, 'README.md'), `Use v${version}.\n`);
      // An untracked file must not end up in the release commit.
      writeFileSync(join(repo.dir, 'stray.txt'), 'stray');
    },
    build() {
      ran.push('build');
      if (options.failBuild) throw new Error('build failed');
      mkdirSync(join(repo.dir, 'dist'), { recursive: true });
      writeFileSync(join(repo.dir, 'dist', 'bootstrap.js'), '/* built */');
    }
  };
}

function release(repo: Repo, options?: Parameters<typeof steps>[1]): Release & { result: ReleaseResult } {
  const plan = planRelease(repo.git);
  if (!plan.release) throw new Error('expected a release: ' + plan.reason);
  const result = performRelease(repo.git, plan, steps(repo, options));
  return { ...plan, result };
}

/** A project whose main is pushed to a bare remote, as in CI. */
function published(): { repo: Repo; remote: Repo } {
  const remote = tempRepo({ bare: true });
  const repo = project();
  repo.git(['remote', 'add', 'origin', remote.dir]);
  repo.git(['push', '--quiet', 'origin', 'main']);
  return { repo, remote };
}

const readJson = (text: string) => JSON.parse(text) as { version: string };

describe('createGit', () => {
  it('returns trimmed output, and throws with git’s message on failure', () => {
    const repo = project();
    expect(repo.git(['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(() => repo.git(['rev-parse', 'no-such-ref'])).toThrow(/^git rev-parse no-such-ref failed: .*no-such-ref/s);
    expect(repo.git(['rev-parse', '--verify', '--quiet', 'no-such-ref'], { allowFailure: true })).toBeNull();
  });

  it('throws without a message when git fails silently or cannot start', () => {
    const repo = project();
    repo.commit('fix: second');
    // --is-ancestor exits 1 with no output when the answer is no.
    expect(() => repo.git(['merge-base', '--is-ancestor', 'HEAD', 'HEAD~1'])).toThrow(/^git merge-base --is-ancestor HEAD HEAD~1 failed$/);
    const missing = createGit(join(repo.dir, 'does-not-exist'));
    expect(() => missing(['status'])).toThrow(/^git status failed$/);
  });
});

describe('readCommits', () => {
  it('lists commits newest first, with full multi-line messages', () => {
    const repo = project();
    const sha = repo.commit('feat: second\n\nBody line.\n\nBREAKING CHANGE: yes');
    const commits = readCommits(repo.git, 'HEAD');
    expect(commits.map((c) => c.message)).toEqual(['feat: second\n\nBody line.\n\nBREAKING CHANGE: yes', 'chore: initial commit']);
    expect(commits[0]?.sha).toBe(sha);
    expect(readCommits(repo.git, 'HEAD..HEAD')).toEqual([]);
  });
});

describe('lintRange', () => {
  it('reports commits that break the conventions', () => {
    const repo = project();
    const bad = repo.commit('Update stuff');
    repo.commit('fix(ui): ok');
    const { checked, failures } = lintRange(repo.git, 'HEAD');
    expect(checked).toBe(3);
    expect(failures).toEqual([{ sha: bad, header: 'Update stuff', errors: ['header "Update stuff" is not "type(scope)!: subject"'] }]);
    const report = formatReport(checked, failures);
    expect(report).toContain('1 of 3 commits do not follow Conventional Commits:');
    expect(report).toContain(`${bad.slice(0, 7)} Update stuff\n  - header`);
  });

  it('reports success', () => {
    expect(formatReport(1, [])).toBe('All 1 commit follow Conventional Commits.');
    expect(formatReport(2, [])).toBe('All 2 commits follow Conventional Commits.');
  });
});

describe('planRelease', () => {
  it('makes the first release 0.1.0', () => {
    const repo = project();
    repo.commit('feat!: big change');
    const plan = planRelease(repo.git) as Release;
    expect(plan).toMatchObject({ release: true, previous: null, commits: 2, bump: 'major', version: '0.1.0', tag: 'v0.1.0' });
    expect(describePlan(plan)).toBe('Releasing v0.1.0 (first release in this history, 2 commits).');
  });

  it('bumps from the previous release using only the commits since it', () => {
    const repo = project();
    release(repo);
    repo.commit('fix: one');
    let plan = planRelease(repo.git) as Release;
    expect(plan).toMatchObject({ commits: 1, bump: 'patch', version: '0.1.1' });
    expect(describePlan(plan)).toBe('Releasing v0.1.1 (patch bump from 1 commit since v0.1.0).');
    release(repo);
    repo.commit('feat: two');
    repo.commit('docs: three');
    plan = planRelease(repo.git) as Release;
    expect(plan).toMatchObject({ commits: 2, bump: 'minor', version: '0.2.0', previous: expect.objectContaining({ name: 'v0.1.1' }) });
    expect(describePlan(plan)).toBe('Releasing v0.2.0 (minor bump from 2 commits since v0.1.1).');
  });

  it('skips a commit that is already released', () => {
    const repo = project();
    const { head } = release(repo);
    const plan = planRelease(repo.git);
    expect(plan).toEqual({ release: false, head, reason: `${head.slice(0, 7)} is already released as v0.1.0` });
    expect(describePlan(plan)).toBe(`No release: ${head.slice(0, 7)} is already released as v0.1.0.`);
  });

  it('never reuses a version after history is rewritten', () => {
    const repo = project();
    release(repo);
    repo.commit('feat: x');
    release(repo);
    // Rewrite history so neither release is an ancestor any more.
    repo.git(['checkout', '--quiet', '--orphan', 'rewritten']);
    // Different content, so this cannot hash to the original root commit.
    repo.commit('chore: initial commit', { 'README.md': 'rewritten\n' });
    const plan = planRelease(repo.git) as Release;
    expect(plan).toMatchObject({ previous: null, commits: 1, version: '0.2.1' });
  });

  it('ignores tags that are not versions or that point at a root commit', () => {
    const repo = project();
    repo.git(['tag', 'v1.0.0']);
    repo.git(['tag', 'vnext']);
    repo.git(['tag', 'other']);
    expect(listReleaseTags(repo.git)).toEqual([]);
    repo.commit('fix: x');
    expect(planRelease(repo.git)).toMatchObject({ version: '0.1.0' });
  });

  it('sorts release tags newest version first, by number', () => {
    const repo = project();
    // Tags on commits that have a parent, created directly: sorting does not need full releases.
    for (const version of ['0.1.9', '0.1.10', '0.2.0', '0.1.8']) {
      repo.commit('fix: ' + version);
      repo.git(['tag', '--annotate', '--no-sign', 'v' + version, '-m', 'v' + version]);
    }
    expect(listReleaseTags(repo.git).map((t) => t.name)).toEqual(['v0.2.0', 'v0.1.10', 'v0.1.9', 'v0.1.8']);
  });
});

describe('release commit messages', () => {
  it('recognises only chore(release) headers with a version', () => {
    expect(releaseCommitMessage('1.2.3')).toBe('chore(release): 1.2.3');
    expect(distCommitMessage('1.2.3')).toBe('build(release): add dist for 1.2.3');
    expect(releaseCommitVersion('chore(release): 1.2.3\n\nbody')).toBe('1.2.3');
    expect(releaseCommitVersion('chore(release): next')).toBeNull();
    expect(releaseCommitVersion('chore: 1.2.3')).toBeNull();
    expect(releaseCommitVersion('')).toBeNull();
  });
});

describe('planRelease with release commits', () => {
  it('does not count release commits as changes', () => {
    const { repo } = published();
    release(repo, { push: true });
    repo.git(['pull', '--quiet', '--ff-only', 'origin', 'main']);
    expect(repo.git(['log', '-1', '--format=%s'])).toBe('chore(release): 0.1.0');
    // HEAD is the release commit itself: already released.
    expect(planRelease(repo.git)).toMatchObject({ release: false, reason: expect.stringContaining('already released as v0.1.0') });
    repo.commit('chore(release): 9.9.9');
    // An untagged release commit at HEAD is a release still to finish.
    expect(planRelease(repo.git)).toMatchObject({ release: true, prepared: true, version: '9.9.9', commits: 0, bump: 'patch' });
  });

  it('reports no changes when only release commits follow the last release', () => {
    const { repo } = published();
    release(repo, { push: true });
    repo.git(['pull', '--quiet', '--ff-only', 'origin', 'main']);
    // A release commit for a version that already has a tag is not pending.
    repo.commit('chore(release): 0.1.0');
    const plan = planRelease(repo.git);
    expect(plan).toMatchObject({ release: false, reason: 'there are no changes since v0.1.0' });
    expect(describePlan(plan)).toBe('No release: there are no changes since v0.1.0.');
  });

  it('plans the rest of a release whose release commit is HEAD', () => {
    const repo = project();
    release(repo);
    repo.commit('feat: a');
    repo.commit('chore(release): 0.2.0');
    const plan = planRelease(repo.git) as Release;
    expect(plan).toMatchObject({ prepared: true, version: '0.2.0', commits: 1, bump: 'minor', previous: expect.objectContaining({ name: 'v0.1.0' }) });
    expect(describePlan(plan)).toBe('Releasing v0.2.0 (minor bump from 1 commit since v0.1.0). Finishing a release whose tag was not created.');
  });

  it('records the tested commit as the source of each tag', () => {
    const repo = project();
    const { head } = release(repo);
    const [tag] = listReleaseTags(repo.git);
    expect(tag?.source).toBe(head);
    expect(tag?.base).toBe(repo.git(['rev-parse', 'v0.1.0^{commit}^']));
    expect(tag?.base).not.toBe(head);
  });
});

describe('performRelease', () => {
  it('commits the version on top of HEAD, then tags dist on top of that, crediting the tested commit’s author', () => {
    const repo = project();
    repo.git(['config', 'user.name', 'Someone Else']);
    repo.commit('feat: x');
    repo.git(['config', 'user.name', 'Test Author']);
    const s = steps(repo);
    const plan = planRelease(repo.git) as Release;
    const result = performRelease(repo.git, plan, s);

    expect(s.ran).toEqual(['prepare 0.1.0', 'build']);
    const releaseCommit = repo.git(['rev-parse', 'v0.1.0^{commit}^']);
    expect(result).toEqual({ released: true, tag: 'v0.1.0', releaseCommit, distCommit: repo.git(['rev-parse', 'v0.1.0^{commit}']) });
    expect(repo.git(['rev-parse', `${releaseCommit}^`])).toBe(plan.head);
    expect(repo.git(['log', '-1', '--format=%s|%an|%ae|%cn', releaseCommit])).toBe('chore(release): 0.1.0|Someone Else|author@example.test|Someone Else');
    expect(repo.git(['log', '-1', '--format=%s|%an|%cn', 'v0.1.0^{commit}'])).toBe('build(release): add dist for 0.1.0|Someone Else|Someone Else');
    expect(repo.git(['diff-tree', '--no-commit-id', '--name-only', '-r', releaseCommit]).split('\n')).toEqual(['README.md', 'package.json']);
    expect(repo.git(['cat-file', '-t', 'v0.1.0'])).toBe('tag');
    expect(repo.git(['show', 'v0.1.0:dist/bootstrap.js'])).toBe('/* built */');
    expect(readJson(repo.git(['show', 'v0.1.0:package.json'])).version).toBe('0.1.0');
    expect(repo.git(['show', 'v0.1.0:README.md'])).toBe('Use v0.1.0.');
    expect(repo.git(['ls-tree', '-r', '--name-only', releaseCommit])).not.toContain('dist/bootstrap.js');

    // Without a push, the local checkout is back where it was.
    expect(repo.git(['symbolic-ref', '--short', 'HEAD'])).toBe('main');
    expect(repo.git(['rev-parse', 'HEAD'])).toBe(plan.head);
    expect(readJson(readFileSync(join(repo.dir, 'package.json'), 'utf8')).version).toBe('0.0.0-development');
  });

  it('pushes the release commit to main before pushing the tag', () => {
    const { repo, remote } = published();
    const { result } = release(repo, { push: true });
    if (!result.released) throw new Error(result.reason);
    expect(remote.git(['rev-parse', 'main'])).toBe(result.releaseCommit);
    expect(remote.git(['tag', '--list'])).toBe('v0.1.0');
    expect(remote.git(['show', 'main:README.md'])).toBe('Use v0.1.0.');
    expect(remote.git(['ls-tree', '-r', '--name-only', 'main'])).not.toContain('dist/bootstrap.js');

    // The next release builds on the pushed release commit.
    repo.git(['pull', '--quiet', '--ff-only', 'origin', 'main']);
    repo.commit('fix: y');
    const next = release(repo, { push: true });
    expect(next).toMatchObject({ version: '0.1.1', commits: 1, previous: expect.objectContaining({ name: 'v0.1.0' }) });
    expect(remote.git(['tag', '--list']).split('\n')).toEqual(['v0.1.0', 'v0.1.1']);
    expect(remote.git(['log', '--format=%s', 'main']).split('\n')).toEqual([
      'chore(release): 0.1.1', 'fix: y', 'chore(release): 0.1.0', 'chore: initial commit'
    ]);
  });

  it('uses the named remote and branch', () => {
    const { repo, remote } = published();
    repo.git(['remote', 'add', 'other', remote.dir]);
    repo.git(['push', '--quiet', 'other', 'main:trunk']);
    release(repo, { push: true, remote: 'other', branch: 'trunk' });
    expect(remote.git(['log', '-1', '--format=%s', 'trunk'])).toBe('chore(release): 0.1.0');
    expect(remote.git(['log', '-1', '--format=%s', 'main'])).toBe('chore: initial commit');
  });

  it('stops without a tag when main has moved on', () => {
    const { repo, remote } = published();
    const other = tempRepo();
    other.git(['remote', 'add', 'origin', remote.dir]);
    other.git(['pull', '--quiet', 'origin', 'main']);
    other.commit('fix: newer');
    other.git(['push', '--quiet', 'origin', 'HEAD:main']);

    const s = steps(repo, { push: true });
    const result = performRelease(repo.git, planRelease(repo.git) as Release, s);
    expect(result).toEqual({ released: false, reason: 'main has moved on since this commit; the run for the newer commits releases them' });
    expect(s.ran).toEqual(['prepare 0.1.0']);
    expect(remote.git(['tag', '--list'])).toBe('');
    expect(remote.git(['log', '-1', '--format=%s', 'main'])).toBe('fix: newer');
    expect(repo.git(['symbolic-ref', '--short', 'HEAD'])).toBe('main');
  });

  it('finishes a release on a rerun when the build failed after main was pushed', () => {
    const { repo, remote } = published();
    const plan = planRelease(repo.git) as Release;
    expect(() => performRelease(repo.git, plan, steps(repo, { push: true, failBuild: true }))).toThrow('build failed');
    const releaseCommit = remote.git(['rev-parse', 'main']);
    expect(remote.git(['log', '-1', '--format=%s', 'main'])).toBe('chore(release): 0.1.0');
    expect(remote.git(['tag', '--list'])).toBe('');

    // A rerun of the same workflow starts again from the tested commit.
    const rerun = planRelease(repo.git) as Release;
    expect(rerun).toMatchObject({ head: plan.head, version: '0.1.0', prepared: false });
    const s = steps(repo, { push: true });
    const result = performRelease(repo.git, rerun, s);
    expect(s.ran).toEqual(['build']);
    expect(result).toMatchObject({ released: true, tag: 'v0.1.0', releaseCommit });
    expect(remote.git(['rev-parse', 'main'])).toBe(releaseCommit);
    expect(remote.git(['rev-parse', 'v0.1.0^{commit}^'])).toBe(releaseCommit);
    // And a third run sees the commit as released.
    expect(planRelease(repo.git)).toMatchObject({ release: false, reason: expect.stringContaining('already released as v0.1.0') });
  });

  it('finishes a release when run on the release commit itself', () => {
    const { repo, remote } = published();
    expect(() => performRelease(repo.git, planRelease(repo.git) as Release, steps(repo, { push: true, failBuild: true }))).toThrow();
    repo.git(['pull', '--quiet', '--ff-only', 'origin', 'main']);
    const plan = planRelease(repo.git) as Release;
    expect(plan).toMatchObject({ prepared: true, version: '0.1.0', previous: null });
    const s = steps(repo, { push: true });
    expect(performRelease(repo.git, plan, s)).toMatchObject({ released: true, releaseCommit: plan.head });
    expect(s.ran).toEqual(['build']);
    expect(remote.git(['rev-parse', 'v0.1.0^{commit}^'])).toBe(plan.head);
  });

  it('makes a new release commit when the remote branch cannot be fetched', () => {
    const repo = project();
    repo.git(['remote', 'add', 'origin', join(repo.dir, 'missing-remote')]);
    const s = steps(repo, { push: true });
    const result = performRelease(repo.git, planRelease(repo.git) as Release, s);
    // The push fails too, so nothing is tagged.
    expect(result).toMatchObject({ released: false });
    expect(s.ran).toEqual(['prepare 0.1.0']);
    expect(repo.git(['tag', '--list'])).toBe('');
  });

  it('refuses to run with uncommitted changes', () => {
    const repo = project();
    writeFileSync(join(repo.dir, 'package.json'), '{}');
    const plan = planRelease(repo.git) as Release;
    expect(() => performRelease(repo.git, plan, steps(repo))).toThrow(/uncommitted changes/);
    expect(repo.git(['tag', '--list'])).toBe('');
  });

  it('restores the checkout and tags nothing when the build fails', () => {
    const repo = project();
    const plan = planRelease(repo.git) as Release;
    expect(() => performRelease(repo.git, plan, steps(repo, { failBuild: true }))).toThrow('build failed');
    expect(repo.git(['tag', '--list'])).toBe('');
    expect(repo.git(['symbolic-ref', '--short', 'HEAD'])).toBe('main');
    expect(repo.git(['rev-parse', 'HEAD'])).toBe(plan.head);
    expect(readJson(readFileSync(join(repo.dir, 'package.json'), 'utf8')).version).toBe('0.0.0-development');
  });

  it('returns to a detached HEAD when it started on one', () => {
    const repo = project();
    const head = repo.git(['rev-parse', 'HEAD']);
    repo.git(['checkout', '--quiet', '--detach']);
    release(repo);
    expect(repo.git(['symbolic-ref', '--quiet', 'HEAD'], { allowFailure: true })).toBeNull();
    expect(repo.git(['rev-parse', 'HEAD'])).toBe(head);
    // dist leaves with the release commit; a local build recreates it.
    expect(existsSync(join(repo.dir, 'dist'))).toBe(false);
  });
});
