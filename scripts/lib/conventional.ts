/** Conventional Commits parsing and linting (https://www.conventionalcommits.org). */

export const TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'] as const;
export type CommitType = (typeof TYPES)[number];

export const MAX_HEADER_LENGTH = 100;

export interface ParsedCommit {
  type: CommitType;
  scopes: string[];
  breaking: boolean;
  subject: string;
}

const HEADER = /^(?<type>[a-z]+)(?:\((?<scope>[^()]*)\))?(?<bang>!)?: (?<subject>.*)$/;
const SCOPE = /^[a-z0-9][a-z0-9.-]*$/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: \S/m;

/** Parses a commit message, or returns null when its header is not conventional. */
export function parseCommit(message: string): ParsedCommit | null {
  const header = message.split('\n', 1)[0] as string;
  const match = HEADER.exec(header);
  if (!match?.groups) return null;
  const { type, scope, bang, subject } = match.groups as Record<string, string | undefined>;
  if (!TYPES.includes(type as CommitType)) return null;
  return {
    type: type as CommitType,
    scopes: scope === undefined ? [] : scope.split(',').map((s) => s.trim()),
    breaking: bang === '!' || BREAKING_FOOTER.test(message.slice(header.length)),
    subject: (subject as string).trim()
  };
}

/**
 * Problems with a commit message; empty when it follows the conventions:
 * the Conventional Commits header and body rules, a known type, lowercase
 * scopes, and a header of at most MAX_HEADER_LENGTH characters.
 */
export function lintMessage(message: string): string[] {
  const lines = message.replace(/\s+$/, '').split('\n');
  const header = lines[0] ?? '';
  const errors: string[] = [];
  const match = HEADER.exec(header);
  if (!match?.groups) {
    return [`header "${header}" is not "type(scope)!: subject"`];
  }
  const { type, scope } = match.groups as Record<string, string | undefined>;
  if (!TYPES.includes(type as CommitType)) errors.push(`type "${type}" is not one of ${TYPES.join(', ')}`);
  if (scope !== undefined) {
    const scopes = scope.split(',').map((s) => s.trim());
    for (const s of scopes) {
      if (!SCOPE.test(s)) errors.push(`scope "${s}" must be lowercase letters, digits, dots, or dashes`);
    }
  }
  if (header.length > MAX_HEADER_LENGTH) errors.push(`header is ${header.length} characters; the limit is ${MAX_HEADER_LENGTH}`);
  if (lines.length > 1 && lines[1] !== '') errors.push('the header must be followed by a blank line');
  return errors;
}

export type Bump = 'major' | 'minor' | 'patch';

/**
 * The release bump for a set of commits: breaking changes bump major,
 * features minor, and anything else patch. Null when there are no commits.
 */
export function bumpFor(messages: string[]): Bump | null {
  if (!messages.length) return null;
  let bump: Bump = 'patch';
  for (const message of messages) {
    const parsed = parseCommit(message);
    if (parsed?.breaking) return 'major';
    if (parsed?.type === 'feat') bump = 'minor';
  }
  return bump;
}

export interface Version {
  major: number;
  minor: number;
  patch: number;
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

export function parseVersion(text: string): Version | null {
  const match = VERSION.exec(text.trim());
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function formatVersion(v: Version): string {
  return `${v.major}.${v.minor}.${v.patch}`;
}

export function compareVersions(a: Version, b: Version): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

/** The first release. */
export const INITIAL_VERSION: Version = { major: 0, minor: 1, patch: 0 };

/**
 * Applies a bump. Before 1.0.0 a breaking change bumps minor, because
 * leaving 0.x should be a deliberate decision rather than a side effect of
 * a commit message.
 */
export function nextVersion(current: Version | null, bump: Bump): Version {
  if (!current) return INITIAL_VERSION;
  const level = current.major === 0 && bump === 'major' ? 'minor' : bump;
  if (level === 'major') return { major: current.major + 1, minor: 0, patch: 0 };
  if (level === 'minor') return { major: current.major, minor: current.minor + 1, patch: 0 };
  return { major: current.major, minor: current.minor, patch: current.patch + 1 };
}
