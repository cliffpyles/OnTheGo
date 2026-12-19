import type { NetworkEntry } from '../../types.ts';

export { formatBytes, formatDuration } from '../../shared/format.ts';

/** A short name for a row (last path segment and query) and where it lives. */
export function splitUrl(url: string): { name: string; location: string } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { name: url, location: '' };
  }
  if (parsed.protocol === 'data:') return { name: url.length > 60 ? url.slice(0, 60) + '…' : url, location: 'data URL' };
  if (parsed.protocol === 'blob:') return { name: url.slice(url.lastIndexOf('/') + 1), location: 'blob URL' };
  const path = parsed.pathname;
  const slash = path.lastIndexOf('/');
  const file = path.slice(slash + 1);
  return {
    name: (file || parsed.host + path) + parsed.search,
    location: parsed.origin + (file ? path.slice(0, slash + 1) : '')
  };
}

/** Failed requests: network errors, aborts, and HTTP 4xx/5xx. */
export function isFailed(entry: NetworkEntry): boolean {
  return entry.state === 'error' || entry.state === 'aborted' || (entry.status ?? 0) >= 400;
}

/** The status column: the HTTP status, or what happened instead. */
export function statusLabel(entry: NetworkEntry): string {
  if (entry.state === 'error') return 'failed';
  if (entry.state === 'aborted') return 'aborted';
  if (entry.status === undefined) return '…';
  return String(entry.status);
}

/** Total time, or time to headers while the body is still loading. */
export function durationOf(entry: NetworkEntry): number | null {
  const end = entry.endAt ?? entry.headersAt;
  return end === undefined ? null : end - entry.start;
}
