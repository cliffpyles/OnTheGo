import { installSocketCapture } from './sockets.ts';
import type { BodyPreview, NetworkEntry, NetworkLog, RequestState, Unsubscribe } from '../types.ts';

/** Requests kept in the log; older ones are dropped. */
export const NETWORK_LIMIT = 500;
/** Characters of body text kept per request and body. */
export const BODY_TEXT_LIMIT = 256 * 1024;

type NetWindow = Window & typeof globalThis;

// ---------------------------------------------------------------------------
// The log
// ---------------------------------------------------------------------------

/** An entry before the log assigns its id; it starts pending unless it says otherwise. */
export type NewEntry = Omit<NetworkEntry, 'id' | 'state'> & { state?: RequestState };

export interface NetworkRecorder extends NetworkLog {
  start(entry: NewEntry): NetworkEntry;
  update(entry: NetworkEntry, changes: Partial<NetworkEntry>): void;
}

export function createNetworkLog(options: { limit?: number; onListenerError?: (err: unknown) => void } = {}): NetworkRecorder {
  const limit = options.limit ?? NETWORK_LIMIT;
  const entries: NetworkEntry[] = [];
  const listeners = new Set<(entry: NetworkEntry) => void>();
  let nextId = 1;

  function notify(entry: NetworkEntry): void {
    for (const listener of Array.from(listeners)) {
      try {
        listener(entry);
      } catch (err) {
        options.onListenerError?.(err);
      }
    }
  }

  return {
    entries: () => entries.slice(),
    subscribe(listener): Unsubscribe {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start(init) {
      const entry: NetworkEntry = { state: 'pending', ...init, id: nextId++ };
      entries.push(entry);
      if (entries.length > limit) entries.splice(0, entries.length - limit);
      notify(entry);
      return entry;
    },
    update(entry, changes) {
      Object.assign(entry, changes);
      notify(entry);
    }
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function resolveUrl(url: unknown, base: string): string {
  try {
    return new URL(String(url), base).href;
  } catch {
    return String(url);
  }
}

/** Header pairs from a Headers object, an array of pairs, or a plain object. */
export function headerList(headers: unknown): Array<[string, string]> {
  if (!headers || typeof headers !== 'object') return [];
  try {
    if (typeof (headers as Headers).forEach === 'function' && !Array.isArray(headers)) {
      const out: Array<[string, string]> = [];
      (headers as Headers).forEach((value, name) => out.push([name, value]));
      return out;
    }
    if (Array.isArray(headers)) return headers.map((pair) => [String(pair[0]), String(pair[1])] as [string, string]);
    return Object.entries(headers as Record<string, unknown>).map(([name, value]) => [name, String(value)]);
  } catch {
    return [];
  }
}

/** Parses XMLHttpRequest.getAllResponseHeaders(). */
export function parseRawHeaders(raw: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const line of raw.split(/\r?\n/)) {
    const index = line.indexOf(':');
    if (index > 0) out.push([line.slice(0, index).trim().toLowerCase(), line.slice(index + 1).trim()]);
  }
  return out;
}

export function headerValue(headers: Array<[string, string]>, name: string): string | undefined {
  const lower = name.toLowerCase();
  return headers.find(([key]) => key.toLowerCase() === lower)?.[1];
}

/** The media type of a Content-Type value, lowercased and without parameters. */
export function mediaType(contentType: string | null | undefined): string {
  return (contentType || '').split(';')[0]?.trim().toLowerCase() ?? '';
}

/** Whether a media type is text that is worth showing. */
export function isTextual(type: string): boolean {
  if (!type || type === 'text/event-stream') return false;
  return type.startsWith('text/') || /[/+](json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|csv|yaml)$/.test(type);
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function textPreview(text: string, limit = BODY_TEXT_LIMIT): BodyPreview {
  const truncated = text.length > limit;
  return { text: truncated ? text.slice(0, limit) : text, size: byteLength(text), truncated };
}

/** Describes a request body without consuming it. */
export function describeBody(body: unknown): BodyPreview | null {
  if (body == null) return null;
  if (typeof body === 'string') return textPreview(body);
  if (body instanceof URLSearchParams) return textPreview(body.toString());
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const lines: string[] = [];
    body.forEach((value, name) => {
      lines.push(typeof value === 'string' ? `${name}=${value}` : `${name}=(file ${value.name || 'blob'}, ${value.size} bytes)`);
    });
    return { ...textPreview(lines.join('\n')), size: null, note: 'FormData' };
  }
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    return { text: null, size: body.size, truncated: false, note: 'Blob' + (body.type ? ` (${body.type})` : '') };
  }
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    return { text: null, size: (body as ArrayBuffer).byteLength, truncated: false, note: 'Binary data' };
  }
  if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) {
    return { text: null, size: null, truncated: false, note: 'Stream (not captured)' };
  }
  if (typeof Document !== 'undefined' && body instanceof Document) {
    return { ...textPreview(body.documentElement?.outerHTML ?? ''), note: 'Document' };
  }
  return textPreview(String(body));
}

/** Reads up to limit characters of text from a stream, then cancels it. */
export async function readText(stream: ReadableStream<Uint8Array>, limit = BODY_TEXT_LIMIT): Promise<BodyPreview> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
    if (text.length > limit) {
      reader.cancel().catch(() => {});
      return { text: text.slice(0, limit), size: null, truncated: true };
    }
  }
  text += decoder.decode();
  return { text, size, truncated: false };
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.name && err.name !== 'Error' ? `${err.name}: ${err.message}` : err.message;
  return String(err);
}

function isAbort(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError';
}

// ---------------------------------------------------------------------------
// fetch
// ---------------------------------------------------------------------------

/** What fetch(input, init) will send, worked out without consuming anything. */
function describeFetch(win: NetWindow, input: unknown, init: RequestInit | undefined) {
  const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
  const method = String(init?.method ?? request?.method ?? 'GET').toUpperCase();
  const url = resolveUrl(request ? request.url : input instanceof URL ? input.href : input, win.location.href);
  const headers = [...(request ? headerList(request.headers) : []), ...headerList(init?.headers)];
  return { request, method, url, headers };
}

async function responseBody(response: Response, type: string): Promise<BodyPreview> {
  const length = Number(response.headers.get('content-length'));
  const size = Number.isFinite(length) && response.headers.has('content-length') ? length : null;
  if (response.type === 'opaque' || response.type === 'opaqueredirect') {
    return { text: null, size: null, truncated: false, note: 'Opaque response (no-cors): the body is not readable' };
  }
  if (!response.body) return { text: '', size: 0, truncated: false };
  if (!isTextual(type)) {
    return { text: null, size, truncated: false, note: type ? `Not captured (${type})` : 'Not captured (no Content-Type)' };
  }
  const preview = await readText(response.clone().body as ReadableStream<Uint8Array>);
  return preview.truncated && size !== null ? { ...preview, size } : preview;
}

/** Wraps win.fetch so every request is logged. Returns a function that undoes it. */
export function installFetchCapture(win: NetWindow, log: NetworkRecorder): () => void {
  const native = win.fetch;
  if (typeof native !== 'function') return () => {};
  const perf = () => win.performance.now();

  const wrapped = function fetch(this: unknown, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    let entry: NetworkEntry | null = null;
    try {
      const { request, method, url, headers } = describeFetch(win, input, init);
      entry = log.start({
        kind: 'fetch', method, url, time: Date.now(), start: perf(), requestHeaders: headers,
        requestBody: init?.body != null ? describeBody(init.body) : null
      });
      if (init?.body == null && request?.body) {
        const target = entry;
        readText(request.clone().body as ReadableStream<Uint8Array>)
          .then((preview) => log.update(target, { requestBody: preview }))
          .catch(() => {});
      }
    } catch {
      entry = null;
    }

    const promise = native.call(this === win || this === undefined ? win : this, input, init);
    if (!entry) return promise;
    const current = entry;
    // Registered before the caller's handlers, so the body is cloned before the page reads it.
    promise.then(
      (response) => {
        try {
          const type = mediaType(response.headers.get('content-type'));
          log.update(current, {
            status: response.status,
            statusText: response.statusText,
            responseUrl: response.url && response.url !== current.url ? response.url : undefined,
            responseHeaders: headerList(response.headers),
            contentType: type,
            headersAt: perf()
          });
          responseBody(response, type).then(
            (body) => log.update(current, { state: 'done', responseBody: body, endAt: perf() }),
            (err) => log.update(current, {
              state: isAbort(err) ? 'aborted' : 'done',
              responseBody: { text: null, size: null, truncated: false, note: 'Reading the body failed: ' + errorText(err) },
              endAt: perf()
            })
          );
        } catch {
          /* never let logging break the page */
        }
      },
      (err) => {
        log.update(current, { state: isAbort(err) ? 'aborted' : 'error', error: errorText(err), endAt: perf() });
      }
    );
    return promise;
  };

  win.fetch = wrapped as typeof win.fetch;
  return () => {
    if (win.fetch === (wrapped as typeof win.fetch)) win.fetch = native;
  };
}

// ---------------------------------------------------------------------------
// XMLHttpRequest
// ---------------------------------------------------------------------------

interface XhrMeta {
  method: string;
  url: string;
  headers: Array<[string, string]>;
}

function xhrResponseBody(xhr: XMLHttpRequest, type: string): BodyPreview {
  const kind = xhr.responseType;
  if (kind === '' || kind === 'text') {
    return isTextual(type) || !type ? textPreview(xhr.responseText) : { text: null, size: byteLength(xhr.responseText), truncated: false, note: `Not captured (${type})` };
  }
  if (kind === 'json') {
    return xhr.response == null ? { text: null, size: null, truncated: false, note: 'Invalid JSON' } : textPreview(JSON.stringify(xhr.response));
  }
  if (kind === 'arraybuffer') return { text: null, size: (xhr.response as ArrayBuffer | null)?.byteLength ?? null, truncated: false, note: 'ArrayBuffer' };
  if (kind === 'blob') return { text: null, size: (xhr.response as Blob | null)?.size ?? null, truncated: false, note: 'Blob' };
  return { text: null, size: null, truncated: false, note: 'Document' };
}

/** Patches XMLHttpRequest so every request is logged. Returns a function that undoes it. */
export function installXhrCapture(win: NetWindow, log: NetworkRecorder): () => void {
  const Xhr = win.XMLHttpRequest;
  if (typeof Xhr !== 'function') return () => {};
  const proto = Xhr.prototype;
  const { open, send, setRequestHeader } = proto;
  const meta = new WeakMap<XMLHttpRequest, XhrMeta>();
  const perf = () => win.performance.now();

  proto.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    meta.set(this, { method: String(method).toUpperCase(), url: resolveUrl(url, win.location.href), headers: [] });
    return (open as (...args: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof proto.open;

  proto.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string) {
    meta.get(this)?.headers.push([name, String(value)]);
    return setRequestHeader.call(this, name, value);
  };

  proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const info = meta.get(this);
    if (!info) return send.call(this, body);
    const xhr = this;
    const entry = log.start({
      kind: 'xhr', method: info.method, url: info.url, time: Date.now(), start: perf(),
      requestHeaders: info.headers.slice(), requestBody: describeBody(body)
    });
    let failure: { state: 'error' | 'aborted'; error: string } | null = null;

    const headers = () => {
      if (entry.headersAt !== undefined) return;
      const responseHeaders = parseRawHeaders(xhr.getAllResponseHeaders());
      log.update(entry, {
        status: xhr.status,
        statusText: xhr.statusText,
        responseUrl: xhr.responseURL && xhr.responseURL !== entry.url ? xhr.responseURL : undefined,
        responseHeaders,
        contentType: mediaType(headerValue(responseHeaders, 'content-type')),
        headersAt: perf()
      });
    };
    const onState = () => {
      if (xhr.readyState >= 2) headers();
    };
    const onError = () => (failure = { state: 'error', error: 'Network error' });
    const onTimeout = () => (failure = { state: 'error', error: `Timed out after ${xhr.timeout} ms` });
    const onAbort = () => (failure = { state: 'aborted', error: 'Aborted' });
    const onEnd = () => {
      xhr.removeEventListener('readystatechange', onState);
      xhr.removeEventListener('error', onError);
      xhr.removeEventListener('timeout', onTimeout);
      xhr.removeEventListener('abort', onAbort);
      xhr.removeEventListener('loadend', onEnd);
      if (failure) {
        log.update(entry, { ...failure, endAt: perf() });
        return;
      }
      headers();
      let responseBody: BodyPreview;
      try {
        responseBody = xhrResponseBody(xhr, entry.contentType ?? '');
      } catch (err) {
        responseBody = { text: null, size: null, truncated: false, note: 'Not readable: ' + errorText(err) };
      }
      log.update(entry, { state: 'done', responseBody, endAt: perf() });
    };
    xhr.addEventListener('readystatechange', onState);
    xhr.addEventListener('error', onError);
    xhr.addEventListener('timeout', onTimeout);
    xhr.addEventListener('abort', onAbort);
    xhr.addEventListener('loadend', onEnd);

    try {
      return send.call(this, body);
    } catch (err) {
      failure = { state: 'error', error: errorText(err) };
      onEnd();
      throw err;
    }
  };

  return () => {
    proto.open = open;
    proto.send = send;
    proto.setRequestHeader = setRequestHeader;
  };
}

/** Starts logging fetch, XMLHttpRequest, WebSocket, and EventSource. */
export function installNetworkCapture(win: NetWindow, log: NetworkRecorder): () => void {
  const undoFetch = installFetchCapture(win, log);
  const undoXhr = installXhrCapture(win, log);
  const undoSockets = installSocketCapture(win, log);
  return () => {
    undoFetch();
    undoXhr();
    undoSockets();
  };
}
