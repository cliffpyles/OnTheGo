// @vitest-environment node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatReport, lintRange } from '../../../scripts/lib/commitlint.ts';
import { createGit, readCommits } from '../../../scripts/lib/git.ts';
import { describePlan, listReleaseTags, performRelease, planRelease, type Plan } from '../../../scripts/lib/release.ts';
import { removeTempRepos, tempRepo, type Repo } from '../../helpers/git-repo.ts';

afterEach(() => {
  removeTempRepos();
});

type Release = Extract<Plan, { release: true }>;

function project(): Repo {
  const repo = tempRepo();
  repo.commit('chore: initial commit', { 'package.json': '{\n  "name": "x",\n  "version": "0.0.0-development"\n}\n', '.gitignore': 'dist/\n' });
  return repo;
}

/** Release steps that write a fake build, recording what ran. */
function steps(repo: Repo, options: { push?: boolean; remote?: string; failBuild?: boolean } = {}) {
  const ran: string[] = [];
  return {
    ran,
    push: options.push ?? false,
    remote: options.remote,
    writeVersion(version: string) {
      ran.push('version ' + version);
      const file = join(repo.dir, 'package.json');
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as { version: string };
      pkg.version = version;
      writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
    },
    build() {
      ran.push('build');
      if (options.failBuild) throw new Error('build failed');
      mkdirSync(join(repo.dir, 'dist'), { recursive: true });
      writeFileSync(join(repo.dir, 'dist', 'bootstrap.js'), '/* built */');
    }
  };
}

function release(repo: Repo, options?: Parameters<typeof steps>[1]): Release {
  const plan = planRelease(repo.git);
  if (!plan.release) throw new Error('expected a release: ' + plan.reason);
  performRelease(repo.git, plan, steps(repo, options));
  return plan;
}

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

  it('sorts release tags newest version first', () => {
    const repo = project();
    release(repo);
    for (let i = 0; i < 10; i++) {
      repo.commit('fix: ' + i);
      release(repo);
    }
    expect(listReleaseTags(repo.git).slice(0, 3).map((t) => t.name)).toEqual(['v0.1.10', 'v0.1.9', 'v0.1.8']);
  });
});

describe('performRelease', () => {
  it('commits dist and the version on top of HEAD, tags it, and leaves main untouched', () => {
    const repo = project();
    repo.git(['config', 'user.name', 'Someone Else']);
    repo.commit('feat: x');
    const { head } = planRelease(repo.git) as Release;
    repo.git(['config', 'user.name', 'Test Author']);
    const s = steps(repo);
    const plan = planRelease(repo.git) as Release;
    performRelease(repo.git, plan, s);

    expect(s.ran).toEqual(['version 0.1.0', 'build']);
    expect(repo.git(['rev-parse', 'v0.1.0^{commit}^'])).toBe(head);
    expect(repo.git(['log', '-1', '--format=%s|%an|%ae|%cn', 'v0.1.0^{commit}'])).toBe('chore(release): 0.1.0|Someone Else|author@example.test|Someone Else');
    expect(repo.git(['cat-file', '-t', 'v0.1.0'])).toBe('tag');
    expect(repo.git(['show', 'v0.1.0:dist/bootstrap.js'])).toBe('/* built */');
    expect(JSON.parse(repo.git(['show', 'v0.1.0:package.json'])).version).toBe('0.1.0');

    // The checkout is back on main, which has neither dist nor the version.
    expect(repo.git(['symbolic-ref', '--short', 'HEAD'])).toBe('main');
    expect(repo.git(['rev-parse', 'HEAD'])).toBe(head);
    expect(repo.git(['ls-tree', '-r', '--name-only', 'HEAD'])).not.toContain('dist/bootstrap.js');
    expect(JSON.parse(readFileSync(join(repo.dir, 'package.json'), 'utf8')).version).toBe('0.0.0-development');
  });

  it('pushes only the tag', () => {
    const remote = tempRepo({ bare: true });
    const repo = project();
    repo.git(['remote', 'add', 'origin', remote.dir]);
    release(repo, { push: true });
    expect(remote.git(['tag', '--list'])).toBe('v0.1.0');
    expect(remote.git(['branch', '--list'])).toBe('');
    repo.git(['remote', 'add', 'other', remote.dir]);
    repo.commit('fix: x');
    release(repo, { push: true, remote: 'other' });
    expect(remote.git(['tag', '--list']).split('\n')).toEqual(['v0.1.0', 'v0.1.1']);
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
    expect(JSON.parse(readFileSync(join(repo.dir, 'package.json'), 'utf8')).version).toBe('0.0.0-development');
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
