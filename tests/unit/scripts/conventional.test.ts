// @vitest-environment node
import {
  bumpFor,
  compareVersions,
  formatVersion,
  INITIAL_VERSION,
  lintMessage,
  MAX_HEADER_LENGTH,
  nextVersion,
  parseCommit,
  parseVersion,
  TYPES
} from '../../../scripts/lib/conventional.ts';

describe('parseCommit', () => {
  it('reads type, scopes, breaking marker, and subject', () => {
    expect(parseCommit('feat(wrapper,console)!: add tabs\n\nbody')).toEqual({
      type: 'feat', scopes: ['wrapper', 'console'], breaking: true, subject: 'add tabs'
    });
    expect(parseCommit('fix: handle nulls')).toEqual({ type: 'fix', scopes: [], breaking: false, subject: 'handle nulls' });
  });

  it('treats a BREAKING CHANGE footer as breaking, but not the same words in the header', () => {
    expect(parseCommit('refactor(x): rename\n\nBREAKING CHANGE: params moved')?.breaking).toBe(true);
    expect(parseCommit('refactor(x): rename\n\nBREAKING-CHANGE: params moved')?.breaking).toBe(true);
    expect(parseCommit('docs: explain BREAKING CHANGE: usage')?.breaking).toBe(false);
    expect(parseCommit('docs: x\n\nsee BREAKING CHANGE: inline')?.breaking).toBe(false);
  });

  it('rejects unknown types and malformed headers', () => {
    expect(parseCommit('feature: x')).toBeNull();
    expect(parseCommit('Initial commit')).toBeNull();
    expect(parseCommit('fix:missing space')).toBeNull();
    expect(parseCommit('fix(a)(b): x')).toBeNull();
  });

  it('accepts every documented type', () => {
    for (const type of TYPES) expect(parseCommit(`${type}: x`)?.type).toBe(type);
  });
});

describe('lintMessage', () => {
  it('accepts conventional messages, with or without a body', () => {
    expect(lintMessage('feat(bootstrap)!: namespace params with otg.')).toEqual([]);
    expect(lintMessage('fix(wrapper,console): x\n\nBody text.\n\nBREAKING CHANGE: y\n')).toEqual([]);
    expect(lintMessage('chore(release): 1.2.3')).toEqual([]);
  });

  it('explains what is wrong', () => {
    expect(lintMessage('Initial commit')).toEqual(['header "Initial commit" is not "type(scope)!: subject"']);
    expect(lintMessage('feature: x')).toEqual([expect.stringContaining('type "feature" is not one of feat, fix')]);
    expect(lintMessage('fix(Wrapper, a b): x')).toEqual([
      'scope "Wrapper" must be lowercase letters, digits, dots, or dashes',
      'scope "a b" must be lowercase letters, digits, dots, or dashes'
    ]);
    expect(lintMessage('fix:    ')).toEqual(['header "fix:" is not "type(scope)!: subject"']);
    expect(lintMessage('fix: x\nno blank line')).toEqual(['the header must be followed by a blank line']);
  });

  it(`limits the header to ${MAX_HEADER_LENGTH} characters`, () => {
    const at = 'fix: ' + 'x'.repeat(MAX_HEADER_LENGTH - 5);
    expect(lintMessage(at)).toEqual([]);
    expect(lintMessage(at + 'y')).toEqual([`header is ${MAX_HEADER_LENGTH + 1} characters; the limit is ${MAX_HEADER_LENGTH}`]);
  });

  it('ignores trailing whitespace', () => {
    expect(lintMessage('fix: x\n\n\n')).toEqual([]);
    expect(lintMessage('')).toEqual(['header "" is not "type(scope)!: subject"']);
  });
});

describe('bumpFor', () => {
  it('is null with no commits', () => {
    expect(bumpFor([])).toBeNull();
  });

  it('bumps patch for anything that is not a feature or breaking', () => {
    expect(bumpFor(['fix: a', 'docs: b', 'chore: c', 'not conventional'])).toBe('patch');
  });

  it('bumps minor for a feature, and major for any breaking change', () => {
    expect(bumpFor(['fix: a', 'feat: b'])).toBe('minor');
    expect(bumpFor(['feat: b', 'fix!: a', 'feat: c'])).toBe('major');
    expect(bumpFor(['docs: x\n\nBREAKING CHANGE: y'])).toBe('major');
  });
});

describe('versions', () => {
  it('parses with or without a v, and rejects anything else', () => {
    expect(parseVersion('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(parseVersion(' 10.0.11 ')).toEqual({ major: 10, minor: 0, patch: 11 });
    expect(parseVersion('v1.2')).toBeNull();
    expect(parseVersion('v1.2.3-beta.1')).toBeNull();
    expect(parseVersion('version')).toBeNull();
  });

  it('formats and compares numerically', () => {
    expect(formatVersion({ major: 1, minor: 10, patch: 0 })).toBe('1.10.0');
    const v = (s: string) => parseVersion(s) as NonNullable<ReturnType<typeof parseVersion>>;
    expect(compareVersions(v('1.10.0'), v('1.9.9'))).toBeGreaterThan(0);
    expect(compareVersions(v('2.0.0'), v('10.0.0'))).toBeLessThan(0);
    expect(compareVersions(v('1.2.3'), v('1.2.3'))).toBe(0);
  });

  it('starts at 0.1.0', () => {
    expect(nextVersion(null, 'major')).toEqual(INITIAL_VERSION);
    expect(formatVersion(INITIAL_VERSION)).toBe('0.1.0');
  });

  it('bumps 1.x and later by the usual rules', () => {
    const one = { major: 1, minor: 4, patch: 2 };
    expect(nextVersion(one, 'major')).toEqual({ major: 2, minor: 0, patch: 0 });
    expect(nextVersion(one, 'minor')).toEqual({ major: 1, minor: 5, patch: 0 });
    expect(nextVersion(one, 'patch')).toEqual({ major: 1, minor: 4, patch: 3 });
  });

  it('keeps breaking changes in 0.x on a minor bump', () => {
    const zero = { major: 0, minor: 3, patch: 1 };
    expect(nextVersion(zero, 'major')).toEqual({ major: 0, minor: 4, patch: 0 });
    expect(nextVersion(zero, 'minor')).toEqual({ major: 0, minor: 4, patch: 0 });
    expect(nextVersion(zero, 'patch')).toEqual({ major: 0, minor: 3, patch: 2 });
  });
});
