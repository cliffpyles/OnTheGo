// @vitest-environment node
import { categoryOf, clockTime, durationOf, formatBytes, formatDuration, isCached, isFailed, splitUrl, statusLabel, typeLabel } from '../../../src/tools/network/format.ts';
import type { NetworkEntry } from '../../../src/types.ts';

const entry = (fields: Partial<NetworkEntry>): NetworkEntry => ({
  id: 1, kind: 'fetch', method: 'GET', url: 'https://x.example/', time: 0, start: 100,
  requestHeaders: [], requestBody: null, state: 'pending', ...fields
});

describe('formatBytes', () => {
  it('uses B, kB, and MB with 1000-byte units', () => {
    expect([formatBytes(null), formatBytes(undefined), formatBytes(0), formatBytes(999), formatBytes(1000), formatBytes(1550), formatBytes(2_500_000)])
      .toEqual(['–', '–', '0 B', '999 B', '1.0 kB', '1.6 kB', '2.5 MB']);
  });
});

describe('formatDuration', () => {
  it('shows milliseconds under a second and seconds above', () => {
    expect([formatDuration(null), formatDuration(undefined), formatDuration(0.4), formatDuration(999.4), formatDuration(1234)])
      .toEqual(['', '', '0 ms', '999 ms', '1.23 s']);
  });
});

describe('splitUrl', () => {
  it('names a request by its file and query, located by origin and directory', () => {
    expect(splitUrl('https://api.example/v1/users?page=2')).toEqual({ name: 'users?page=2', location: 'https://api.example/v1/' });
  });

  it('names directory URLs by host and path', () => {
    expect(splitUrl('https://api.example/v1/')).toEqual({ name: 'api.example/v1/', location: 'https://api.example' });
    expect(splitUrl('https://api.example/?q=1')).toEqual({ name: 'api.example/?q=1', location: 'https://api.example' });
  });

  it('shortens data URLs and names blob URLs by id', () => {
    const data = 'data:application/json,' + 'x'.repeat(100);
    expect(splitUrl(data)).toEqual({ name: data.slice(0, 60) + '…', location: 'data URL' });
    expect(splitUrl('data:,hi')).toEqual({ name: 'data:,hi', location: 'data URL' });
    expect(splitUrl('blob:https://pen.example/1234-abcd')).toEqual({ name: '1234-abcd', location: 'blob URL' });
  });

  it('keeps unparseable URLs whole', () => {
    expect(splitUrl('not a url')).toEqual({ name: 'not a url', location: '' });
  });
});

describe('status', () => {
  it('treats network errors, aborts, and HTTP 4xx and 5xx as failures', () => {
    expect(isFailed(entry({ state: 'error' }))).toBe(true);
    expect(isFailed(entry({ state: 'aborted' }))).toBe(true);
    expect(isFailed(entry({ state: 'done', status: 404 }))).toBe(true);
    expect(isFailed(entry({ state: 'done', status: 500 }))).toBe(true);
    expect(isFailed(entry({ state: 'done', status: 304 }))).toBe(false);
    expect(isFailed(entry({ state: 'done', status: 0 }))).toBe(false);
    expect(isFailed(entry({}))).toBe(false);
  });

  it('labels the status column', () => {
    expect(statusLabel(entry({}))).toBe('…');
    expect(statusLabel(entry({ state: 'done' }))).toBe('–');
    expect(statusLabel(entry({ status: 200 }))).toBe('200');
    expect(statusLabel(entry({ state: 'error' }))).toBe('failed');
    expect(statusLabel(entry({ state: 'aborted', status: 200 }))).toBe('aborted');
  });

  it('measures to the end, or to the headers while the body loads', () => {
    expect(durationOf(entry({}))).toBeNull();
    expect(durationOf(entry({ headersAt: 130 }))).toBe(30);
    expect(durationOf(entry({ headersAt: 130, endAt: 180 }))).toBe(80);
  });
});

describe('categories', () => {
  const timing = (initiator: string, fields = {}) => ({
    initiator, protocol: '', transferSize: 10, encodedSize: 10, decodedSize: 10, phases: null, ...fields
  });
  const resource = (url: string, initiator = 'other') => entry({ kind: 'resource', url, timing: timing(initiator) });

  it('puts requests in the chip they belong to', () => {
    expect(categoryOf(entry({ kind: 'xhr' }))).toBe('fetch');
    expect(categoryOf(entry({ kind: 'document' }))).toBe('doc');
    expect([categoryOf(entry({ kind: 'websocket' })), categoryOf(entry({ kind: 'eventsource' }))]).toEqual(['ws', 'ws']);
    expect(['a.mjs', 'b.css', 'c.JPG', 'd.woff2', 'e.mp4', 'f.html', 'g'].map((name) => categoryOf(resource('https://x.example/' + name + '?v=1'))))
      .toEqual(['js', 'css', 'img', 'font', 'media', 'doc', 'other']);
    expect(['script', 'img', 'image', 'video', 'iframe', 'link', 'css'].map((i) => categoryOf(resource('https://x.example/x', i))))
      .toEqual(['js', 'img', 'img', 'media', 'doc', 'other', 'other']);
    expect(categoryOf(entry({ kind: 'resource', url: 'not a url' }))).toBe('other');
  });

  it('labels the type column', () => {
    expect([entry({}), entry({ kind: 'xhr' }), entry({ kind: 'document' }), resource('https://x.example/a', 'img'), entry({ kind: 'resource' })].map(typeLabel))
      .toEqual(['fetch', 'xhr', 'document', 'img', 'resource']);
  });

  it('spots resources served from the cache', () => {
    expect(isCached(entry({ timing: timing('img', { transferSize: 0 }) }))).toBe(true);
    expect(isCached(entry({ timing: timing('img') }))).toBe(false);
    expect(isCached(entry({ timing: timing('img', { transferSize: 0, decodedSize: 0 }) }))).toBe(false);
    expect(isCached(entry({}))).toBe(false);
  });
});

describe('clockTime', () => {
  it('shows the time of day to the millisecond', () => {
    expect(clockTime(new Date(2026, 0, 2, 3, 4, 5, 6).getTime())).toBe('03:04:05.006');
    expect(clockTime(new Date(2026, 0, 2, 23, 59, 59, 999).getTime())).toBe('23:59:59.999');
  });
});
