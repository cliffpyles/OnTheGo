/**
 * Replaying requests: sends a logged fetch or XMLHttpRequest again through
 * the page's fetch, so the new request is logged like any other.
 */
import { h } from '../../shared/dom.ts';
import type { NetworkEntry } from '../../types.ts';

const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

export interface ReplayRequest {
  method: string;
  url: string;
  headers: Array<[string, string]>;
  body: string | null;
}

/** Why a request can't be sent again as it was, or null when it can. */
export function replayProblem(entry: NetworkEntry): string | null {
  if (entry.kind !== 'fetch' && entry.kind !== 'xhr') return 'Only fetch and XMLHttpRequest requests can be replayed.';
  const body = entry.requestBody;
  if (!body) return null;
  if (body.text === null || body.note) return 'The request body (' + (body.note ?? 'not captured') + ') can’t be sent again. Use Edit and resend to type a body.';
  if (body.truncated) return 'Only part of the request body was kept, so it can’t be sent again.';
  return null;
}

/** The request entry describes, as far as it was captured. */
export function requestOf(entry: NetworkEntry): ReplayRequest {
  const body = entry.requestBody;
  return {
    method: entry.method,
    url: entry.url,
    headers: entry.requestHeaders.slice(),
    body: body && body.text !== null && !body.note && !body.truncated ? body.text : null
  };
}

/** Parses "name: value" lines; lines without a name are skipped. */
export function parseHeaderLines(text: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const line of text.split(/\r?\n/)) {
    const index = line.indexOf(':');
    const name = (index < 0 ? '' : line.slice(0, index)).trim();
    if (name) out.push([name, line.slice(index + 1).trim()]);
  }
  return out;
}

export function headerLines(headers: Array<[string, string]>): string {
  return headers.map(([name, value]) => name + ': ' + value).join('\n');
}

const BODYLESS = new Set(['GET', 'HEAD']);

/**
 * Sends request with fetchFn. Returns the promise so callers can ignore it:
 * failures show up in the log like any other request.
 */
export function sendRequest(fetchFn: typeof fetch, request: ReplayRequest): Promise<unknown> {
  const method = request.method.trim().toUpperCase() || 'GET';
  const init: RequestInit = { method, headers: request.headers };
  if (request.body !== null && !BODYLESS.has(method)) init.body = request.body;
  try {
    return Promise.resolve(fetchFn(request.url, init)).catch(() => undefined);
  } catch {
    return Promise.resolve(undefined);
  }
}

export interface EditFormOptions {
  request: ReplayRequest;
  onSend(request: ReplayRequest): void;
  onCancel(): void;
}

/** A form for changing a request before sending it. */
export function editForm(options: EditFormOptions): HTMLElement {
  const { request } = options;
  const field = (label: string, control: HTMLElement) => h('label', { class: 'net-field' }, [h('span', null, label), control]);
  const method = h('input', { class: 'net-input', type: 'text', 'aria-label': 'Method', ...PLAIN_INPUT }) as HTMLInputElement;
  method.value = request.method;
  const url = h('input', { class: 'net-input', type: 'url', 'aria-label': 'URL', ...PLAIN_INPUT }) as HTMLInputElement;
  url.value = request.url;
  const headers = h('textarea', { class: 'net-input net-textarea', rows: '4', placeholder: 'name: value', 'aria-label': 'Headers', ...PLAIN_INPUT }) as HTMLTextAreaElement;
  headers.value = headerLines(request.headers);
  const body = h('textarea', { class: 'net-input net-textarea', rows: '6', 'aria-label': 'Body', ...PLAIN_INPUT }) as HTMLTextAreaElement;
  body.value = request.body ?? '';
  const send = h('button', { class: 'net-btn net-primary net-send', type: 'submit' }, 'Send');
  const cancel = h('button', { class: 'net-btn net-cancel', type: 'button', onclick: () => options.onCancel() }, 'Cancel');
  const form = h('form', { class: 'net-edit' }, [
    field('Method', method),
    field('URL', url),
    field('Headers', headers),
    field('Body', body),
    h('div', { class: 'net-note' }, 'GET and HEAD requests are sent without a body. The browser drops headers pages aren’t allowed to set.'),
    h('div', { class: 'net-actions' }, [send, cancel])
  ]);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    options.onSend({ method: method.value, url: url.value.trim(), headers: parseHeaderLines(headers.value), body: body.value === '' ? null : body.value });
  });
  return form;
}
