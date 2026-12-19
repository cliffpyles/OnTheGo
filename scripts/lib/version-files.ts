/**
 * Pure helpers that write a release version into the files that name it.
 * The release script runs them before committing "chore(release): X.Y.Z".
 */

const TAG_REFERENCE = /(?<![\w.])v\d+\.\d+\.\d+(?![\w-]|\.\d)/g;

/** Replaces every vX.Y.Z reference (CDN URLs, clone commands, archive names) with the new tag. */
export function updateReadme(text: string, version: string): string {
  return text.replace(TAG_REFERENCE, 'v' + version);
}

/** Sets the version in package.json text, keeping two-space formatting and a trailing newline. */
export function updatePackageJson(text: string, version: string): string {
  const pkg = JSON.parse(text) as { version?: string };
  pkg.version = version;
  return JSON.stringify(pkg, null, 2) + '\n';
}

/** Sets the root package's version in package-lock.json text (both places npm records it). */
export function updateLockfile(text: string, version: string): string {
  const lock = JSON.parse(text) as { version?: string; packages?: Record<string, { version?: string }> };
  lock.version = version;
  const root = lock.packages?.[''];
  if (root) root.version = version;
  return JSON.stringify(lock, null, 2) + '\n';
}
