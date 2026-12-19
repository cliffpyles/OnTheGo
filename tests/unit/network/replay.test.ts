import { editForm, headerLines, parseHeaderLines, replayProblem, requestOf, sendRequest } from '../../../src/tools/network/replay.ts';
import type { BodyPreview, NetworkEntry } from '../../../src/types.ts';

const entry = (fields: Partial<NetworkEntry> = {}): NetworkEntry => ({
  id: 1, kind: 'fetch', method: 'POST', url: 'https://api.example/items', time: 0, start: 0,
  requestHeaders: [['content-type', 'application/json']], requestBody: null, state: 'done', ...fields
});
const body = (fields: Partial<BodyPreview> = {}): BodyPreview => ({ text: '{"a":1}', size: 7, truncated: false, ...fields });

describe('replayProblem', () => {
  it('allows fetch and XHR requests whose body was captured whole', () => {
    expect(replayProblem(entry())).toBeNull();
    expect(replayProblem(entry({ kind: 'xhr', requestBody: body() }))).toBeNull();
  });

  it('explains what stops a replay', () => {
    expect(replayProblem(entry({ kind: 'resource' }))).toBe('Only fetch and XMLHttpRequest requests can be replayed.');
    expect(replayProblem(entry({ requestBody: body({ text: null, note: 'Blob' }) }))).toContain('The request body (Blob) can’t be sent again');
    expect(replayProblem(entry({ requestBody: body({ text: null }) }))).toContain('(not captured)');
    expect(replayProblem(entry({ requestBody: body({ note: 'FormData' }) }))).toContain('(FormData)');
    expect(replayProblem(entry({ requestBody: body({ truncated: true }) }))).toBe('Only part of the request body was kept, so it can’t be sent again.');
  });
});

describe('requestOf', () => {
  it('copies the request, with its body when it can be sent again', () => {
    const e = entry({ requestBody: body() });
    const request = requestOf(e);
    expect(request).toEqual({ method: 'POST', url: 'https://api.example/items', headers: [['content-type', 'application/json']], body: '{"a":1}' });
    expect(request.headers).not.toBe(e.requestHeaders);
    expect(requestOf(entry({ requestBody: body({ truncated: true }) })).body).toBeNull();
    expect(requestOf(entry()).body).toBeNull();
  });
});

describe('header lines', () => {
  it('parses name: value lines and writes them back', () => {
    expect(parseHeaderLines('Accept: text/html\r\n\n: nameless\nno colon\nX-Empty:\n  X-Url : https://a.example:8080 ')).toEqual([
      ['Accept', 'text/html'], ['X-Empty', ''], ['X-Url', 'https://a.example:8080']
    ]);
    expect(headerLines([['a', '1'], ['b', '2']])).toBe('a: 1\nb: 2');
  });
});

describe('sendRequest', () => {
  it('sends the method, headers, and body, leaving the body off GET and HEAD', async () => {
    const fetchFn = vi.fn(() => Promise.resolve(new Response('')));
    await sendRequest(fetchFn as unknown as typeof fetch, { method: ' post ', url: 'u', headers: [['a', '1']], body: 'x' });
    await sendRequest(fetchFn as unknown as typeof fetch, { method: 'get', url: 'u', headers: [], body: 'x' });
    await sendRequest(fetchFn as unknown as typeof fetch, { method: '', url: 'u', headers: [], body: null });
    expect(fetchFn.mock.calls).toEqual([
      ['u', { method: 'POST', headers: [['a', '1']], body: 'x' }],
      ['u', { method: 'GET', headers: [] }],
      ['u', { method: 'GET', headers: [] }]
    ]);
  });

  it('swallows failures, which the log shows anyway', async () => {
    await expect(sendRequest((() => Promise.reject(new TypeError('bad'))) as unknown as typeof fetch, { method: 'GET', url: 'u', headers: [], body: null })).resolves.toBeUndefined();
    await expect(sendRequest((() => { throw new TypeError('sync'); }) as unknown as typeof fetch, { method: 'GET', url: 'u', headers: [], body: null })).resolves.toBeUndefined();
  });
});

describe('editForm', () => {
  it('fills in the request and sends the edited one', () => {
    const onSend = vi.fn();
    const onCancel = vi.fn();
    const form = editForm({ request: { method: 'POST', url: 'https://a.example/', headers: [['x', '1']], body: 'hi' }, onSend, onCancel }) as HTMLFormElement;
    const [method, url] = Array.from(form.querySelectorAll('input'));
    const [headers, text] = Array.from(form.querySelectorAll('textarea'));
    expect([method?.value, url?.value, headers?.value, text?.value]).toEqual(['POST', 'https://a.example/', 'x: 1', 'hi']);
    url!.value = ' https://b.example/ ';
    headers!.value = 'y: 2';
    text!.value = '';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(onSend).toHaveBeenCalledWith({ method: 'POST', url: 'https://b.example/', headers: [['y', '2']], body: null });
    (form.querySelector('.net-cancel') as HTMLButtonElement).click();
    expect(onCancel).toHaveBeenCalled();
    expect(editForm({ request: { method: 'GET', url: 'u', headers: [], body: null }, onSend, onCancel }).querySelectorAll('textarea')[1]?.value).toBe('');
  });
});
