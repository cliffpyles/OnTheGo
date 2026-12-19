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
  if (entry.status === undefined) return entry.state === 'pending' ? '…' : '–';
  return String(entry.status);
}

/** Total time, or time to headers while the body is still loading. */
export function durationOf(entry: NetworkEntry): number | null {
  const end = entry.endAt ?? entry.headersAt;
  return end === undefined ? null : end - entry.start;
}

export type Category = 'fetch' | 'doc' | 'js' | 'css' | 'img' | 'font' | 'media' | 'ws' | 'other';

const BY_EXTENSION: Array<[RegExp, Category]> = [
  [/\.(m?js|cjs)$/, 'js'],
  [/\.css$/, 'css'],
  [/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|apng|jxl)$/, 'img'],
  [/\.(woff2?|ttf|otf|eot)$/, 'font'],
  [/\.(mp4|webm|ogv|mov|m4v|mp3|m4a|aac|oga|ogg|opus|wav|flac|vtt)$/, 'media'],
  [/\.(html?|xhtml)$/, 'doc']
];

const BY_INITIATOR: Record<string, Category> = {
  script: 'js',
  img: 'img',
  image: 'img',
  input: 'img',
  video: 'media',
  audio: 'media',
  track: 'media',
  iframe: 'doc',
  frame: 'doc',
  navigation: 'doc'
};

/** Which filter chip a request belongs to: from how it was made, then its file extension, then its initiator. */
export function categoryOf(entry: NetworkEntry): Category {
  if (entry.kind === 'fetch' || entry.kind === 'xhr') return 'fetch';
  if (entry.kind === 'document') return 'doc';
  if (entry.kind === 'websocket' || entry.kind === 'eventsource') return 'ws';
  let path = '';
  try {
    path = new URL(entry.url).pathname.toLowerCase();
  } catch {
    path = '';
  }
  for (const [pattern, category] of BY_EXTENSION) if (pattern.test(path)) return category;
  return BY_INITIATOR[entry.timing?.initiator ?? ''] ?? 'other';
}

/** The type column: fetch, xhr, or what started a resource load. */
export function typeLabel(entry: NetworkEntry): string {
  if (entry.kind === 'document') return 'document';
  if (entry.kind === 'resource') return entry.timing?.initiator ?? 'resource';
  return entry.kind;
}

/** Whether a resource came from the browser's cache (nothing was transferred, but there was a body). */
export function isCached(entry: NetworkEntry): boolean {
  return !!entry.timing && entry.timing.transferSize === 0 && entry.timing.decodedSize > 0;
}

/** A time of day to the millisecond, 24-hour: "14:03:09.042". */
export function clockTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3);
}
