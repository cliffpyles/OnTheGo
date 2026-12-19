import {
  BODY_TEXT_LIMIT,
  createNetworkLog,
  describeBody,
  headerList,
  headerValue,
  installFetchCapture,
  installNetworkCapture,
  installXhrCapture,
  isTextual,
  mediaType,
  NETWORK_LIMIT,
  parseRawHeaders,
  readText,
  resolveUrl,
  textPreview,
  type NetworkRecorder
} from '../../src/bootstrap/network.ts';
import type { NetworkEntry } from '../../src/types.ts';

type NetWindow = Window & typeof globalThis;
const BASE = 'https://pen.example/app/';

/** A window-like object whose fetch and XMLHttpRequest can be swapped without touching the real ones. */
function fakeWin(fetchImpl?: unknown, Xhr?: unknown): NetWindow {
  return {
    location: { href: BASE },
    performance,
    fetch: fetchImpl,
    XMLHttpRequest: Xhr
  } as unknown as NetWindow;
}

/** Resolves once the entry reaches a final state. */
function settled(log: NetworkRecorder, index = 0): Promise<NetworkEntry> {
  return new Promise((resolve) => {
    const check = () => {
      const entry = log.entries()[index];
      if (entry && entry.state !== 'pending' && (entry.responseBody !== undefined || entry.state !== 'done')) {
        stop();
        resolve(entry);
      }
    };
    const stop = log.subscribe(check);
    check();
  });
}

function stream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
}

const blobUrls: string[] = [];
function blobUrl(content: string, type: string): string {
  const url = URL.createObjectURL(new Blob([content], { type }));
  blobUrls.push(url);
  return url;
}

afterEach(() => {
  while (blobUrls.length) URL.revokeObjectURL(blobUrls.pop() as string);
});

describe('the log', () => {
  it('numbers entries, notifies on start and update, and keeps the newest ones', () => {
    const log = createNetworkLog({ limit: 2 });
    const seen: Array<[number, string]> = [];
    const stop = log.subscribe((entry) => seen.push([entry.id, entry.state]));
    const init = { kind: 'fetch' as const, method: 'GET', url: 'u', time: 0, start: 0, requestHeaders: [], requestBody: null };
    const first = log.start(init);
    log.update(first, { state: 'done' });
    log.start(init);
    log.start(init);
    expect(seen).toEqual([[1, 'pending'], [1, 'done'], [2, 'pending'], [3, 'pending']]);
    expect(log.entries().map((e) => e.id)).toEqual([2, 3]);
    stop();
    log.start(init);
    expect(seen).toHaveLength(4);
    expect(NETWORK_LIMIT).toBe(300);
  });

  it('keeps notifying when a listener throws, and reports the error', () => {
    const errors: unknown[] = [];
    const log = createNetworkLog({ onListenerError: (err) => errors.push(err) });
    const later = vi.fn();
    log.subscribe(() => {
      throw new Error('boom');
    });
    log.subscribe(later);
    log.start({ kind: 'xhr', method: 'GET', url: 'u', time: 0, start: 0, requestHeaders: [], requestBody: null });
    expect(later).toHaveBeenCalled();
    expect(errors).toEqual([new Error('boom')]);
    expect(() => createNetworkLog().subscribe(() => { throw new Error('x'); })).not.toThrow();
    const quiet = createNetworkLog();
    quiet.subscribe(() => {
      throw new Error('ignored');
    });
    expect(() => quiet.start({ kind: 'xhr', method: 'GET', url: 'u', time: 0, start: 0, requestHeaders: [], requestBody: null })).not.toThrow();
  });
});

describe('helpers', () => {
  it('resolves URLs against the page, keeping unparseable ones', () => {
    expect(resolveUrl('api/x?y=1', BASE)).toBe('https://pen.example/app/api/x?y=1');
    expect(resolveUrl(new URL('https://other.example/'), BASE)).toBe('https://other.example/');
    expect(resolveUrl('http://[bad', BASE)).toBe('http://[bad');
  });

  it('lists headers from Headers, pairs, and plain objects', () => {
    expect(headerList(new Headers({ 'X-A': '1' }))).toEqual([['x-a', '1']]);
    expect(headerList([['X-B', 2]])).toEqual([['X-B', '2']]);
    expect(headerList({ 'X-C': 3 })).toEqual([['X-C', '3']]);
    expect(headerList(undefined)).toEqual([]);
    expect(headerList('nope')).toEqual([]);
    const hostile = { forEach() { throw new Error('no'); } };
    expect(headerList(hostile)).toEqual([]);
  });

  it('parses raw XHR headers and finds values case-insensitively', () => {
    const headers = parseRawHeaders('Content-Type: text/html; charset=utf-8\r\nX-Multi: a: b\r\nbroken line\r\n');
    expect(headers).toEqual([['content-type', 'text/html; charset=utf-8'], ['x-multi', 'a: b']]);
    expect(headerValue(headers, 'Content-Type')).toBe('text/html; charset=utf-8');
    expect(headerValue(headers, 'missing')).toBeUndefined();
  });

  it('reads media types and decides what is text', () => {
    expect(mediaType('Application/JSON; charset=utf-8')).toBe('application/json');
    expect(mediaType(null)).toBe('');
    for (const type of ['text/plain', 'application/json', 'application/ld+json', 'image/svg+xml', 'application/javascript', 'application/x-www-form-urlencoded', 'text/csv']) {
      expect(isTextual(type)).toBe(true);
    }
    for (const type of ['', 'text/event-stream', 'image/png', 'application/octet-stream', 'video/mp4']) {
      expect(isTextual(type)).toBe(false);
    }
  });

  it('measures text in bytes and truncates long text', () => {
    expect(textPreview('héllo')).toEqual({ text: 'héllo', size: 6, truncated: false });
    expect(textPreview('abcdef', 3)).toEqual({ text: 'abc', size: 6, truncated: true });
  });

  it('describes every kind of request body without consuming it', () => {
    expect(describeBody(null)).toBeNull();
    expect(describeBody(undefined)).toBeNull();
    expect(describeBody('a=1')).toEqual({ text: 'a=1', size: 3, truncated: false });
    expect(describeBody(new URLSearchParams({ q: 'x y' }))?.text).toBe('q=x+y');
    const form = new FormData();
    form.append('name', 'Ada');
    form.append('upload', new File(['abc'], 'a.txt'));
    form.append('anon', new Blob(['xy']));
    expect(describeBody(form)).toMatchObject({ text: 'name=Ada\nupload=(file a.txt, 3 bytes)\nanon=(file blob, 2 bytes)', size: null, note: 'FormData' });
    expect(describeBody(new Blob(['abcd'], { type: 'image/png' }))).toEqual({ text: null, size: 4, truncated: false, note: 'Blob (image/png)' });
    expect(describeBody(new Blob(['ab']))?.note).toBe('Blob');
    expect(describeBody(new Uint8Array(5))).toMatchObject({ size: 5, note: 'Binary data' });
    expect(describeBody(new ArrayBuffer(7))).toMatchObject({ size: 7, note: 'Binary data' });
    expect(describeBody(stream(['x']))).toMatchObject({ text: null, note: 'Stream (not captured)' });
    const doc = document.implementation.createHTMLDocument('t');
    expect(describeBody(doc)).toMatchObject({ note: 'Document' });
    expect(describeBody(doc)?.text).toContain('<title>t</title>');
    expect(describeBody(42)?.text).toBe('42');
  });

  it('reads streamed text, decoding characters split across chunks', async () => {
    const bytes = new TextEncoder().encode('é');
    const split = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, 1));
        c.enqueue(bytes.slice(1));
        c.close();
      }
    });
    expect(await readText(split)).toEqual({ text: 'é', size: 2, truncated: false });
  });

  it('stops reading and cancels the stream past the limit', async () => {
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new TextEncoder().encode('xxxxxxxxxx'));
      },
      cancel() {
        cancelled = true;
      }
    });
    const preview = await readText(endless, 25);
    expect(preview).toEqual({ text: 'x'.repeat(25), size: null, truncated: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(cancelled).toBe(true);
  });
});

describe('fetch capture', () => {
  it('logs a request and its response, and hands the page the same unread response', async () => {
    const response = new Response('{"ok":true}', { status: 201, statusText: 'Created', headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    const native = vi.fn(async () => response);
    const win = fakeWin(native);
    const log = createNetworkLog();
    installFetchCapture(win, log);

    const result = await win.fetch('items', { method: 'post', headers: { 'X-Token': 'abc' }, body: '{"a":1}' });
    expect(result).toBe(response);
    expect(await result.json()).toEqual({ ok: true });
    expect(native).toHaveBeenCalledWith('items', { method: 'post', headers: { 'X-Token': 'abc' }, body: '{"a":1}' });

    const entry = await settled(log);
    expect(entry).toMatchObject({
      kind: 'fetch', method: 'POST', url: 'https://pen.example/app/items', state: 'done', status: 201, statusText: 'Created',
      requestHeaders: [['X-Token', 'abc']], requestBody: { text: '{"a":1}', size: 7, truncated: false },
      responseHeaders: [['content-type', 'application/json; charset=utf-8']], contentType: 'application/json',
      responseBody: { text: '{"ok":true}', size: 11, truncated: false }
    });
    expect(entry.responseUrl).toBeUndefined();
    expect(entry.headersAt).toBeGreaterThanOrEqual(entry.start);
    expect(entry.endAt).toBeGreaterThanOrEqual(entry.headersAt as number);
  });

  it('reads method, URL, headers, and body from a Request', async () => {
    const native = vi.fn(async () => new Response(null, { status: 204 }));
    const win = fakeWin(native);
    const log = createNetworkLog();
    installFetchCapture(win, log);
    const request = new Request('https://api.example/v1/x', { method: 'PUT', headers: { 'X-R': '1' }, body: 'from request' });
    await win.fetch(request, { headers: { 'X-I': '2' } });
    const entry = await settled(log);
    // The browser adds a Content-Type for string bodies.
    expect(entry).toMatchObject({
      method: 'PUT', url: 'https://api.example/v1/x',
      requestHeaders: [['content-type', 'text/plain;charset=UTF-8'], ['x-r', '1'], ['X-I', '2']]
    });
    expect(entry.responseBody).toEqual({ text: '', size: 0, truncated: false });
    await vi.waitFor(() => expect(log.entries()[0]?.requestBody?.text).toBe('from request'));
    expect(request.bodyUsed).toBe(false);
  });

  it('accepts URL objects and defaults to GET', async () => {
    const win = fakeWin(vi.fn(async () => new Response('')));
    const log = createNetworkLog();
    installFetchCapture(win, log);
    await win.fetch(new URL('https://x.example/a'));
    expect(log.entries()[0]).toMatchObject({ method: 'GET', url: 'https://x.example/a', requestBody: null });
  });

  it('notes a redirect, and skips bodies that are binary, streamed, untyped, or opaque', async () => {
    // Bytes, not strings: a string body gets text/plain automatically.
    const make = (text: string | null, type: string | null, extra: Partial<Response> = {}) => {
      const body = text === null ? null : new TextEncoder().encode(text);
      const r = new Response(body, { headers: type ? { 'Content-Type': type, 'Content-Length': '4' } : {} });
      return Object.defineProperties(r, Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { value: v }])));
    };
    const responses = [
      make('PNG!', 'image/png', { url: 'https://cdn.example/final.png' } as Partial<Response>),
      make('data', 'text/event-stream'),
      make('????', null),
      make(null, null, { type: 'opaque' } as Partial<Response>)
    ];
    const win = fakeWin(vi.fn(async () => responses.shift()));
    const log = createNetworkLog();
    installFetchCapture(win, log);
    for (let i = 0; i < 4; i++) await win.fetch('f' + i);
    const entries = await Promise.all([0, 1, 2, 3].map((i) => settled(log, i)));
    expect(entries[0]?.responseUrl).toBe('https://cdn.example/final.png');
    expect(entries.map((e) => e.responseBody)).toEqual([
      { text: null, size: 4, truncated: false, note: 'Not captured (image/png)' },
      { text: null, size: 4, truncated: false, note: 'Not captured (text/event-stream)' },
      { text: null, size: null, truncated: false, note: 'Not captured (no Content-Type)' },
      { text: null, size: null, truncated: false, note: 'Opaque response (no-cors): the body is not readable' }
    ]);
  });

  it('keeps only the start of long bodies, with the size from Content-Length', async () => {
    const long = 'a'.repeat(BODY_TEXT_LIMIT + 10);
    const responses = [
      new Response(long, { headers: { 'Content-Type': 'text/plain', 'Content-Length': String(long.length) } }),
      new Response(long, { headers: { 'Content-Type': 'text/plain' } })
    ];
    const win = fakeWin(vi.fn(async () => responses.shift()));
    const log = createNetworkLog();
    installFetchCapture(win, log);
    await win.fetch('a');
    await win.fetch('b');
    const [withLength, without] = await Promise.all([settled(log, 0), settled(log, 1)]);
    expect(withLength.responseBody).toMatchObject({ size: long.length, truncated: true });
    expect(withLength.responseBody?.text).toHaveLength(BODY_TEXT_LIMIT);
    expect(without.responseBody).toMatchObject({ size: null, truncated: true });
  });

  it('records network errors and aborts, and still rejects for the page', async () => {
    const failures = [new TypeError('Failed to fetch'), new DOMException('The user aborted a request.', 'AbortError'), 'weird'];
    const win = fakeWin(vi.fn(async () => {
      throw failures.shift();
    }));
    const log = createNetworkLog();
    installFetchCapture(win, log);
    await expect(win.fetch('a')).rejects.toThrow('Failed to fetch');
    await expect(win.fetch('b')).rejects.toThrow('aborted');
    await expect(win.fetch('c')).rejects.toBe('weird');
    expect(log.entries().map((e) => [e.state, e.error])).toEqual([
      ['error', 'TypeError: Failed to fetch'],
      ['aborted', 'AbortError: The user aborted a request.'],
      ['error', 'weird']
    ]);
    expect(log.entries().every((e) => e.endAt !== undefined)).toBe(true);
  });

  it('records a body that fails or is aborted while being read', async () => {
    const failing = (err: unknown) => new Response(new ReadableStream({
      start(c) {
        c.error(err);
      }
    }), { headers: { 'Content-Type': 'text/plain' } });
    const responses = [failing(new TypeError('network changed')), failing(new DOMException('stop', 'AbortError'))];
    const win = fakeWin(vi.fn(async () => responses.shift()));
    const log = createNetworkLog();
    installFetchCapture(win, log);
    await win.fetch('a').catch(() => {});
    await win.fetch('b').catch(() => {});
    const [broken, aborted] = await Promise.all([settled(log, 0), settled(log, 1)]);
    expect(broken).toMatchObject({ state: 'done', responseBody: { note: 'Reading the body failed: TypeError: network changed' } });
    expect(aborted.state).toBe('aborted');
  });

  it('never breaks fetch when logging fails', async () => {
    const response = new Response('ok');
    const win = fakeWin(vi.fn(async () => response));
    const log = createNetworkLog();
    vi.spyOn(log, 'start').mockImplementation(() => {
      throw new Error('log broke');
    });
    installFetchCapture(win, log);
    expect(await win.fetch('a')).toBe(response);

    const broken = { status: 200, headers: { get() { throw new Error('headers broke'); } } } as unknown as Response;
    const win2 = fakeWin(vi.fn(async () => broken));
    const log2 = createNetworkLog();
    installFetchCapture(win2, log2);
    expect(await win2.fetch('b')).toBe(broken);
    expect(log2.entries()[0]?.state).toBe('pending');
  });

  it('calls fetch with the window as this unless the page passes another receiver', async () => {
    const receivers: unknown[] = [];
    const native = vi.fn(async function (this: unknown) {
      receivers.push(this);
      return new Response('');
    });
    const win = fakeWin(native);
    installFetchCapture(win, createNetworkLog());
    const detached = win.fetch;
    await detached('a');
    await win.fetch('b');
    const other = {};
    await win.fetch.call(other, 'c');
    expect(receivers).toEqual([win, win, other]);
  });

  it('undoes itself, and does nothing without fetch', () => {
    const native = vi.fn();
    const win = fakeWin(native);
    const undo = installFetchCapture(win, createNetworkLog());
    expect(win.fetch).not.toBe(native);
    undo();
    expect(win.fetch).toBe(native);
    const replaced = vi.fn();
    const undo2 = installFetchCapture(win, createNetworkLog());
    win.fetch = replaced as unknown as typeof fetch;
    undo2();
    expect(win.fetch).toBe(replaced);
    expect(() => installFetchCapture(fakeWin(undefined), createNetworkLog())()).not.toThrow();
  });

  it('works with the real fetch', async () => {
    const win = fakeWin(window.fetch.bind(window));
    const log = createNetworkLog();
    installFetchCapture(win, log);
    const url = blobUrl('{"real":1}', 'application/json');
    const response = await win.fetch(url);
    expect(await response.json()).toEqual({ real: 1 });
    const entry = await settled(log);
    expect(entry).toMatchObject({ status: 200, contentType: 'application/json', responseBody: { text: '{"real":1}' } });

    const controller = new AbortController();
    const pending = win.fetch(blobUrl('x', 'text/plain'), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow();
    expect((await settled(log, 1)).state).toBe('aborted');
  });
});

/** A scriptable stand-in for XMLHttpRequest. */
class FakeXhr extends EventTarget {
  static next: (xhr: FakeXhr, body: unknown) => void = () => {};
  readyState = 0;
  status = 0;
  statusText = '';
  responseURL = '';
  responseType: XMLHttpRequestResponseType = '';
  response: unknown = '';
  timeout = 0;
  rawHeaders = '';
  opened: unknown[] = [];
  sentHeaders: Array<[string, string]> = [];
  get responseText(): string {
    if (this.responseType !== '' && this.responseType !== 'text') throw new DOMException('wrong type', 'InvalidStateError');
    return String(this.response);
  }
  open(...args: unknown[]) {
    this.opened = args;
    this.readyState = 1;
  }
  setRequestHeader(name: string, value: string) {
    this.sentHeaders.push([name, value]);
  }
  getAllResponseHeaders() {
    return this.rawHeaders;
  }
  send(body?: unknown) {
    FakeXhr.next(this, body);
  }
  respond(status: number, headers: string, response: unknown, type: XMLHttpRequestResponseType = '') {
    this.status = status;
    this.statusText = status === 200 ? 'OK' : 'Not Found';
    this.rawHeaders = headers;
    this.responseType = type;
    this.readyState = 2;
    this.dispatchEvent(new Event('readystatechange'));
    this.response = response;
    this.readyState = 4;
    this.dispatchEvent(new Event('readystatechange'));
    this.dispatchEvent(new Event('load'));
    this.dispatchEvent(new Event('loadend'));
  }
  fail(type: 'error' | 'abort' | 'timeout') {
    this.readyState = 4;
    this.dispatchEvent(new Event(type));
    this.dispatchEvent(new Event('loadend'));
  }
}

describe('XMLHttpRequest capture', () => {
  let log: NetworkRecorder;
  let undo: () => void;
  const Xhr = FakeXhr as unknown as typeof XMLHttpRequest;

  beforeEach(() => {
    log = createNetworkLog();
    undo = installXhrCapture(fakeWin(undefined, FakeXhr), log);
  });

  afterEach(() => {
    undo();
    FakeXhr.next = () => {};
  });

  it('logs the request, headers, response, and timing', () => {
    FakeXhr.next = (xhr) => xhr.respond(200, 'Content-Type: application/json\r\nX-Id: 7\r\n', '{"a":1}');
    const xhr = new Xhr();
    xhr.open('post', 'save', true);
    xhr.setRequestHeader('X-Csrf', 't');
    xhr.send('{"b":2}');
    expect((xhr as unknown as FakeXhr).opened).toEqual(['post', 'save', true]);
    expect((xhr as unknown as FakeXhr).sentHeaders).toEqual([['X-Csrf', 't']]);
    expect(log.entries()[0]).toMatchObject({
      kind: 'xhr', method: 'POST', url: 'https://pen.example/app/save', state: 'done', status: 200, statusText: 'OK',
      requestHeaders: [['X-Csrf', 't']], requestBody: { text: '{"b":2}' },
      responseHeaders: [['content-type', 'application/json'], ['x-id', '7']], contentType: 'application/json',
      responseBody: { text: '{"a":1}', size: 7, truncated: false }
    });
  });

  it('notes a redirect', () => {
    FakeXhr.next = (xhr) => {
      xhr.responseURL = 'https://pen.example/app/final';
      xhr.respond(200, 'Content-Type: text/plain\r\n', 'x');
    };
    const xhr = new Xhr();
    xhr.open('GET', 'start');
    xhr.send();
    expect(log.entries()[0]?.responseUrl).toBe('https://pen.example/app/final');
  });

  it('describes each response type', () => {
    const cases: Array<[XMLHttpRequestResponseType, unknown, string]> = [
      ['', 'plain', ''],
      ['text', 'PNG', 'image/png'],
      ['json', { j: 1 }, 'application/json'],
      ['json', null, 'application/json'],
      ['arraybuffer', new ArrayBuffer(3), 'application/octet-stream'],
      ['arraybuffer', null, ''],
      ['blob', new Blob(['ab']), 'image/png'],
      ['blob', null, ''],
      ['document', null, 'text/html']
    ];
    for (const [type, response, contentType] of cases) {
      FakeXhr.next = (xhr) => xhr.respond(200, contentType ? `Content-Type: ${contentType}\r\n` : '', response, type);
      const xhr = new Xhr();
      xhr.open('GET', 'x');
      xhr.send();
    }
    expect(log.entries().map((e) => e.responseBody)).toEqual([
      { text: 'plain', size: 5, truncated: false },
      { text: null, size: 3, truncated: false, note: 'Not captured (image/png)' },
      { text: '{"j":1}', size: 7, truncated: false },
      { text: null, size: null, truncated: false, note: 'Invalid JSON' },
      { text: null, size: 3, truncated: false, note: 'ArrayBuffer' },
      { text: null, size: null, truncated: false, note: 'ArrayBuffer' },
      { text: null, size: 2, truncated: false, note: 'Blob' },
      { text: null, size: null, truncated: false, note: 'Blob' },
      { text: null, size: null, truncated: false, note: 'Document' }
    ]);
  });

  it('records errors, timeouts, and aborts', () => {
    for (const type of ['error', 'timeout', 'abort'] as const) {
      FakeXhr.next = (xhr) => {
        xhr.timeout = 50;
        xhr.fail(type);
      };
      const xhr = new Xhr();
      xhr.open('GET', type);
      xhr.send();
    }
    expect(log.entries().map((e) => [e.state, e.error])).toEqual([
      ['error', 'Network error'],
      ['error', 'Timed out after 50 ms'],
      ['aborted', 'Aborted']
    ]);
  });

  it('records a send that throws, and rethrows it', () => {
    FakeXhr.next = () => {
      throw new DOMException('not opened', 'InvalidStateError');
    };
    const xhr = new Xhr();
    xhr.open('GET', 'x');
    expect(() => xhr.send()).toThrow('not opened');
    expect(log.entries()[0]).toMatchObject({ state: 'error', error: 'InvalidStateError: not opened' });
  });

  it('notes a response body it cannot read', () => {
    FakeXhr.next = (xhr) => {
      Object.defineProperty(xhr, 'responseText', { get() { throw new Error('gone'); } });
      xhr.respond(200, 'Content-Type: text/plain\r\n', 'x');
    };
    const xhr = new Xhr();
    xhr.open('GET', 'x');
    xhr.send();
    expect(log.entries()[0]?.responseBody?.note).toBe('Not readable: gone');
  });

  it('logs each send of a reused request once, and ignores sends before open', () => {
    FakeXhr.next = (xhr) => xhr.respond(200, '', 'a');
    const xhr = new Xhr();
    FakeXhr.next = () => {};
    xhr.send();
    expect(log.entries()).toHaveLength(0);
    FakeXhr.next = (x) => x.respond(200, '', 'a');
    xhr.open('GET', 'one');
    xhr.send();
    xhr.open('GET', 'two');
    xhr.send();
    expect(log.entries().map((e) => [e.url.split('/').pop(), e.state])).toEqual([['one', 'done'], ['two', 'done']]);
  });

  it('undoes the patch, and does nothing without XMLHttpRequest', () => {
    const patched = FakeXhr.prototype.open;
    undo();
    const original = FakeXhr.prototype.open;
    expect(original).not.toBe(patched);
    undo = installXhrCapture(fakeWin(undefined, FakeXhr), log);
    expect(FakeXhr.prototype.open).not.toBe(original);
    expect(() => installXhrCapture(fakeWin(), createNetworkLog())()).not.toThrow();
  });

  it('works with the real XMLHttpRequest', async () => {
    undo();
    const RealXhr = class extends XMLHttpRequest {};
    const realLog = createNetworkLog();
    const undoReal = installXhrCapture(fakeWin(undefined, RealXhr), realLog);
    const xhr = new RealXhr();
    await new Promise((resolve) => {
      xhr.open('GET', blobUrl('real text', 'text/plain'));
      xhr.send();
      // Registered after send, so it runs after OnTheGo's own listener.
      xhr.addEventListener('loadend', resolve);
    });
    undoReal();
    undo = installXhrCapture(fakeWin(undefined, FakeXhr), log);
    expect(realLog.entries()[0]).toMatchObject({ state: 'done', status: 200, contentType: 'text/plain', responseBody: { text: 'real text' } });
  });
});

describe('installNetworkCapture', () => {
  it('patches and restores both fetch and XMLHttpRequest', () => {
    const native = vi.fn();
    const Xhr = class extends FakeXhr {};
    const { send } = Xhr.prototype;
    const win = fakeWin(native, Xhr);
    const undo = installNetworkCapture(win, createNetworkLog());
    expect(win.fetch).not.toBe(native);
    expect(Xhr.prototype.send).not.toBe(send);
    undo();
    expect(win.fetch).toBe(native);
    expect(Xhr.prototype.send).toBe(send);
  });
});
