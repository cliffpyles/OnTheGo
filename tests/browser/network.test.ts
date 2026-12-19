import { BODY_TEXT_LIMIT, createNetworkLog, type NetworkRecorder, type NewEntry } from '../../src/bootstrap/network.ts';
import { createNetworkView, MAX_ROWS, pageMarkers, shiftEntry, SOCKET_REDRAW, spanOf, TIMELINE_TICK, type NetworkView, type NetworkViewOptions } from '../../src/tools/network/view.ts';
import type { NetworkPreservation, PreservedItem } from '../../src/tools/network/preserve.ts';
import { pointer } from '../helpers/setup-ui.ts';
import type { NetworkEntry, ResourceTiming, SocketMessage } from '../../src/types.ts';
import { destroyAllUi, setupUi, type UiHarness } from '../helpers/setup-ui.ts';

interface Harness extends UiHarness {
  log: NetworkRecorder;
  view: NetworkView;
  panel: HTMLElement;
  $<T extends Element = HTMLElement>(selector: string): T;
  $$(selector: string): HTMLElement[];
  visibleRows(): string[];
  request(fields?: Partial<NewEntry>): NetworkEntry;
}

const views: NetworkView[] = [];

function setup(options: { log?: NetworkRecorder | null; before?: (log: NetworkRecorder) => void; fetch?: () => typeof fetch } & Omit<NetworkViewOptions, 'fetch'> = {}): Harness {
  const log = options.log === undefined ? createNetworkLog() : options.log;
  if (log) options.before?.(log);
  const harness = setupUi();
  let view!: NetworkView;
  harness.otg.register({
    id: 'network',
    mount: (container, ctx) => {
      view = createNetworkView(container, ctx, log, {
        fetch: options.fetch, preservation: options.preservation, timeOrigin: options.timeOrigin, now: options.now
      });
      views.push(view);
    }
  });
  harness.ui.open('network');
  const panel = harness.ui.root.querySelector('.panel[data-tool="network"]') as HTMLElement;
  const $ = <T extends Element = HTMLElement>(selector: string) => {
    const found = panel.querySelector<T>(selector);
    if (!found) throw new Error('No element for ' + selector);
    return found;
  };
  const $$ = (selector: string) => Array.from(panel.querySelectorAll<HTMLElement>(selector));
  return {
    ...harness,
    log: log as NetworkRecorder,
    view,
    panel,
    $,
    $$,
    visibleRows: () => $$('.net-row:not(.filtered) .net-name').map((n) => n.textContent ?? ''),
    request: (fields = {}) => (log as NetworkRecorder).start({
      kind: 'fetch', method: 'GET', url: 'https://api.example/v1/items', time: Date.parse('2026-12-19T12:00:00Z'),
      start: 1000, requestHeaders: [], requestBody: null, ...fields
    })
  };
}

const timing = (initiator: string, fields: Partial<ResourceTiming> = {}): ResourceTiming => ({
  initiator, protocol: 'h2', transferSize: 1300, encodedSize: 1000, decodedSize: 4000,
  phases: { redirect: 0, dns: 5, connect: 10, tls: 4, waiting: 30, download: 12 }, ...fields
});

const done = (fields: Partial<NetworkEntry> = {}): Partial<NetworkEntry> => ({
  state: 'done', status: 200, statusText: 'OK', contentType: 'application/json',
  responseHeaders: [['content-type', 'application/json']], headersAt: 1040, endAt: 1100,
  responseBody: { text: '{"items":[1,2]}', size: 15, truncated: false }, ...fields
});

afterEach(() => {
  while (views.length) views.pop()?.destroy();
  destroyAllUi();
});

describe('request list', () => {
  it('explains how to turn capture on when there is no log', () => {
    const h = setup({ log: null });
    expect(h.panel.textContent).toContain('Network capture is off. Add "network" to the otg.tools parameter');
    expect(() => {
      h.view.open(1);
      h.view.back();
      h.view.destroy();
    }).not.toThrow();
  });

  it('starts empty, then shows requests logged before and after it opened', () => {
    const h = setup({
      before: (log) => log.start({ kind: 'xhr', method: 'POST', url: 'https://api.example/v1/early', time: 0, start: 0, requestHeaders: [], requestBody: null })
    });
    expect(h.visibleRows()).toEqual(['early']);
    h.request();
    expect(h.visibleRows()).toEqual(['early', 'items']);
    expect(h.$$('.net-empty')).toHaveLength(0);

    const empty = setup();
    expect(empty.$('.net-empty').textContent).toContain('No requests yet');
    expect(empty.$('.net-summary').textContent).toBe('0 requests · 0 B');
  });

  it('shows status, method, name, time, location, size, and kind, and updates a row as the request progresses', () => {
    const h = setup();
    const entry = h.request({ url: 'https://api.example/v1/items?page=2' });
    const cells = () => {
      const row = h.$('.net-row');
      return ['status', 'method', 'name', 'time', 'loc', 'size'].map((c) => row.querySelector('.net-' + c)?.textContent);
    };
    expect(cells()).toEqual(['…', 'GET', 'items?page=2', '', 'https://api.example/v1/', 'fetch']);
    expect(h.$('.net-row').classList.contains('pending')).toBe(true);
    expect(h.$('.net-summary').textContent).toBe('1 request · 0 B · 1 pending');
    h.log.update(entry, { status: 200, headersAt: 1040 });
    expect(cells()[3]).toBe('40 ms');
    h.log.update(entry, done());
    expect(cells()).toEqual(['200', 'GET', 'items?page=2', '100 ms', 'https://api.example/v1/', '15 B · fetch']);
    expect(h.$$('.net-row')).toHaveLength(1);
    expect(h.$('.net-row').title).toBe('https://api.example/v1/items?page=2');
    expect(h.$('.net-summary').textContent).toBe('1 request · 15 B');
  });

  it('highlights failed requests', () => {
    const h = setup();
    h.log.update(h.request(), done({ status: 404 }));
    h.log.update(h.request(), { state: 'error', error: 'TypeError: Failed to fetch', endAt: 1003 });
    h.log.update(h.request(), { state: 'aborted', error: 'Aborted' });
    expect(h.$$('.net-row').map((r) => [r.classList.contains('failed'), r.querySelector('.net-status')?.textContent]))
      .toEqual([[true, '404'], [true, 'failed'], [true, 'aborted']]);
  });

  it('filters by category, failure, and URL text', () => {
    const h = setup();
    h.log.update(h.request({ url: 'https://api.example/users' }), done());
    h.log.update(h.request({ kind: 'xhr', url: 'https://api.example/Orders' }), done({ status: 500 }));
    h.request({ kind: 'resource', url: 'https://cdn.example/app.css', state: 'done', timing: timing('link') });
    const chip = (kind: string) => h.$(`.net-chip[data-kind="${kind}"]`);
    chip('css').click();
    expect(h.visibleRows()).toEqual(['app.css']);
    expect(chip('css').getAttribute('aria-pressed')).toBe('true');
    expect(chip('all').getAttribute('aria-pressed')).toBe('false');
    expect(h.$('.net-summary').textContent).toBe('1 of 3 requests · 0 B');
    chip('fetch').click();
    expect(h.visibleRows()).toEqual(['users', 'Orders']);
    expect(chip('fetch').textContent).toBe('Fetch/XHR');
    chip('failed').click();
    expect(h.visibleRows()).toEqual(['Orders']);
    chip('all').click();
    const filter = h.$<HTMLInputElement>('.net-filter');
    filter.value = '  API.EXAMPLE/ ';
    filter.dispatchEvent(new Event('input'));
    expect(h.visibleRows()).toEqual(['users', 'Orders']);
    // New and updated rows respect the filter.
    h.request({ url: 'https://elsewhere.example/x' });
    h.request({ url: 'https://api.example/new' });
    expect(h.visibleRows()).toEqual(['users', 'Orders', 'new']);
  });

  it('clears the list without bringing old requests back when they update', () => {
    const h = setup();
    const old = h.request();
    h.$('.net-clear').click();
    expect(h.$$('.net-row')).toHaveLength(0);
    expect(h.$('.net-empty')).toBeTruthy();
    h.log.update(old, done());
    expect(h.$$('.net-row')).toHaveLength(0);
    h.request({ url: 'https://api.example/fresh' });
    expect(h.visibleRows()).toEqual(['fresh']);
    h.$('.net-clear').click();
    h.$('.net-clear').click();
    expect(h.$('.net-summary').textContent).toBe('0 requests · 0 B');
  });

  it('clears an empty list', () => {
    const h = setup();
    expect(() => h.$('.net-clear').click()).not.toThrow();
  });

  it(`keeps at most ${MAX_ROWS} rows`, () => {
    const log = createNetworkLog({ limit: MAX_ROWS + 10 });
    const h = setup({ log });
    for (let i = 0; i < MAX_ROWS + 5; i++) h.request({ url: 'https://api.example/r' + i });
    expect(h.$$('.net-row')).toHaveLength(MAX_ROWS);
    expect(h.$('.net-row .net-name').textContent).toBe('r5');
  });

  it('stops updating after destroy', () => {
    const h = setup();
    h.view.destroy();
    h.request();
    expect(h.$$('.net-row')).toHaveLength(0);
  });
});

describe('request details', () => {
  it('opens from a row and returns to the list', () => {
    const h = setup();
    h.log.update(h.request(), done());
    h.$('.net-row').click();
    expect(h.$('[data-view="list"]').hidden).toBe(true);
    expect(h.$('.net-detail').hidden).toBe(false);
    expect(h.$('.net-detail-title').textContent).toBe('GET items');
    h.$('.net-back').click();
    expect(h.$('[data-view="list"]').hidden).toBe(false);
    expect(h.$('.net-detail').hidden).toBe(true);
    expect(h.$('.net-detail').textContent).toBe('');
  });

  it('ignores clicks outside rows and unknown ids', () => {
    const h = setup();
    h.request();
    h.$('.net-list').click();
    h.view.open(999);
    expect(h.$('.net-detail').hidden).toBe(true);
  });

  it('shows general facts, headers, and bodies', () => {
    const h = setup();
    const entry = h.request({
      method: 'POST', requestHeaders: [['X-Token', 'abc']],
      requestBody: { text: 'name=Ada', size: 8, truncated: false, note: 'FormData' }
    });
    h.log.update(entry, done({ responseUrl: 'https://api.example/v2/items', responseHeaders: [['content-type', 'application/json'], ['x-id', '7']] }));
    h.view.open(entry.id);
    const facts = Object.fromEntries(Array.from((h.$$('.net-section')[0] as HTMLElement).querySelectorAll('.net-kv')).map((kv) => [kv.querySelector('.k')?.textContent, kv.querySelector('.v')?.textContent]));
    expect(facts).toMatchObject({
      URL: 'https://api.example/v1/items', 'Final URL': 'https://api.example/v2/items', Method: 'POST', Status: '200 OK',
      Type: 'fetch', 'Content type': 'application/json', Waiting: '40 ms', Total: '100 ms', Size: '15 B'
    });
    expect(facts.Started).toBe(new Date(entry.time).toLocaleTimeString());
    const titles = h.$$('.net-section-title > span:first-child').map((s) => s.textContent);
    expect(titles).toEqual(['General', 'Request headers', 'Request body', 'Response headers', 'Response body']);
    expect(h.panel.textContent).toContain('X-Tokenabc');
    expect(h.panel.textContent).toContain('x-id7');
    expect(h.panel.textContent).toContain('FormData · 8 B');
    expect(h.$$('.net-section')[2]?.querySelector('.net-pre')?.textContent).toBe('name=Ada');
    expect(h.panel.textContent).toContain('cookies and the user agent');
    expect(h.panel.textContent).toContain('Cross-origin responses only show the headers the server exposes');
  });

  it('shows JSON bodies as an expandable tree, with a raw view', () => {
    const h = setup();
    const entry = h.request();
    h.log.update(entry, done());
    h.view.open(entry.id);
    const toggle = () => h.$('.net-section:last-child .net-btn');
    expect(h.$('.net-section:last-child .net-tree')).toBeTruthy();
    expect(h.$('.net-section:last-child .net-tree').textContent).toContain('items');
    expect(toggle().textContent).toBe('Raw');
    toggle().click();
    expect(h.$('.net-section:last-child .net-pre').textContent).toBe('{"items":[1,2]}');
    expect(toggle().textContent).toBe('Parsed');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    toggle().click();
    expect(h.$('.net-section:last-child .net-tree')).toBeTruthy();
  });

  it('shows plain, empty, truncated, and uncaptured bodies', () => {
    const h = setup();
    const show = (body: NonNullable<NetworkEntry['responseBody']>) => {
      const entry = h.request();
      h.log.update(entry, done({ responseBody: body }));
      h.view.open(entry.id);
      return h.$('.net-section:last-child');
    };
    expect(show({ text: '<p>hi</p>', size: 9, truncated: false }).querySelector('.net-pre')?.textContent).toBe('<p>hi</p>');
    expect(show({ text: '', size: 0, truncated: false }).querySelector('.net-pre')?.textContent).toBe('(empty)');
    const truncated = show({ text: '{"a":', size: BODY_TEXT_LIMIT * 2, truncated: true });
    expect(truncated.querySelector('.net-tree')).toBeNull();
    expect(truncated.textContent).toContain('Only the first part of the body was kept.');
    const skipped = show({ text: null, size: null, truncated: false, note: 'Not captured (image/png)' });
    expect(skipped.textContent).toBe('Response bodyNot captured (image/png)');
    const nothing = show({ text: null, size: null, truncated: false });
    expect(nothing.textContent).toBe('Response body');
  });

  it('shows pending and failed requests', () => {
    const h = setup();
    const pending = h.request({ kind: 'xhr', url: 'https://' + location.host + '/same-origin' });
    h.view.open(pending.id);
    const status = () => h.$$('.net-kv').find((kv) => kv.querySelector('.k')?.textContent === 'Status') as HTMLElement;
    expect(status().textContent).toBe('StatusPending');
    expect(h.panel.textContent).toContain('TypeXMLHttpRequest');
    expect(h.$$('.net-section-title > span:first-child').map((s) => s.textContent)).toEqual(['General', 'Request headers']);
    expect(h.panel.textContent).toContain('Request headersNone');

    h.log.update(pending, { state: 'error', error: 'Network error', endAt: 1500 });
    expect(status().textContent).toBe('Status–');
    expect(status().classList.contains('net-error')).toBe(true);
    expect(h.panel.textContent).toContain('ErrorNetwork error');
    expect(h.panel.textContent).toContain('Total500 ms');

    const aborted = h.request();
    h.log.update(aborted, { state: 'aborted', error: 'Aborted' });
    h.view.open(aborted.id);
    expect(h.panel.textContent).toContain('AbortedAborted');
  });

  it('omits the cross-origin note for same-origin requests and copes with odd URLs', () => {
    const h = setup();
    const same = h.request({ url: location.origin + '/api' });
    h.log.update(same, done({ responseHeaders: [] }));
    h.view.open(same.id);
    expect(h.panel.textContent).not.toContain('Cross-origin');
    expect(h.panel.textContent).toContain('Response headersNone');
    const odd = h.request({ url: 'not a url' });
    h.log.update(odd, done({ statusText: '' }));
    h.view.open(odd.id);
    expect(h.panel.textContent).not.toContain('Cross-origin');
    expect(h.panel.textContent).toContain('Status200');
  });

  it('updates the open request live and keeps the scroll position', () => {
    const h = setup();
    const entry = h.request({ requestHeaders: Array.from({ length: 40 }, (_, i) => ['x-h' + i, String(i)] as [string, string]) });
    h.view.open(entry.id);
    const detail = h.$('.net-detail');
    detail.scrollTop = 200;
    h.log.update(entry, done());
    expect(h.panel.textContent).toContain('Status200 OK');
    expect(detail.scrollTop).toBe(200);
    // Updates to other requests leave the open one alone.
    const other = h.request();
    h.log.update(other, done({ status: 500 }));
    expect(h.$('.net-detail-title').textContent).toBe('GET items');
    expect(h.panel.textContent).toContain('Status200 OK');
  });
});

describe('resources the page loads', () => {
  const resource = (h: Harness, url: string, start: number, fields: Partial<NewEntry> = {}) => h.request({
    kind: 'resource', url, start, state: 'done', endAt: start + 50, headersAt: start + 30,
    responseBody: { text: null, size: 1000, truncated: false, note: 'Loaded by the page: the body isn’t visible to scripts' },
    timing: timing('script'), ...fields
  });

  it('lists resources in the order they started, with their size, cache, and initiator', () => {
    const h = setup();
    h.request({ url: 'https://api.example/late', start: 500 });
    resource(h, 'https://cdn.example/app.js', 100);
    resource(h, 'https://cdn.example/logo.png', 200, { timing: timing('img', { transferSize: 0 }) });
    resource(h, 'https://cdn.example/zz', 900, { status: 404, timing: timing('other') });
    expect(h.visibleRows()).toEqual(['app.js', 'logo.png', 'late', 'zz']);
    expect(h.$$('.net-row .net-size').map((n) => n.textContent)).toEqual(['1.0 kB · script', '1.0 kB · cache · img', 'fetch', '1.0 kB · other']);
    expect(h.$$('.net-row .net-status').map((n) => n.textContent)).toEqual(['–', '–', '…', '404']);
    h.$('.net-chip[data-kind="img"]').click();
    expect(h.visibleRows()).toEqual(['logo.png']);
    h.$('.net-chip[data-kind="other"]').click();
    expect(h.visibleRows()).toEqual(['zz']);
  });

  it('shows the timing breakdown and sizes of a resource, without headers', () => {
    const h = setup();
    h.view.open(resource(h, 'https://cdn.example/app.js', 100).id);
    const text = h.$('.net-detail').textContent ?? '';
    expect(text).toContain('TypeLoaded by the page (script)');
    expect(text).toContain('DNS lookup5 ms');
    expect(text).not.toContain('Redirects');
    expect(text).toContain('Protocolh2');
    expect(text).toContain('Transferred1.3 kB');
    expect(text).toContain('Body1.0 kB (4.0 kB decoded)');
    expect(text).not.toContain('Request headers');
  });

  it('says when the timing is hidden or the file came from the cache, and names the document', () => {
    const h = setup();
    const cached = resource(h, 'https://cdn.example/font.woff2', 100, {
      kind: 'document', timing: timing('navigation', { phases: null, transferSize: 0, encodedSize: 10, decodedSize: 10, protocol: '' })
    });
    h.view.open(cached.id);
    const text = h.$('.net-detail').textContent ?? '';
    expect(text).toContain('TypeThe page itself');
    expect(text).toContain('no Timing-Allow-Origin header');
    expect(text).toContain('TransferredFrom the cache');
    expect(text).toContain('Body10 B');
    expect(text).not.toContain('Protocol');
  });
});

describe('replaying requests', () => {
  /** A fetch that logs like the page's wrapped one, and records what it was asked to send. */
  function loggingFetch(get: () => NetworkRecorder, sent: Array<[string, RequestInit]>) {
    return () => ((url: string, init: RequestInit) => {
      sent.push([url, init]);
      get().start({
        kind: 'fetch', method: String(init.method), url, time: 0, start: 5000,
        requestHeaders: init.headers as Array<[string, string]>, requestBody: null
      });
      return Promise.resolve(new Response(''));
    }) as unknown as typeof fetch;
  }

  it('sends a request again and opens the new one', () => {
    const sent: Array<[string, RequestInit]> = [];
    let log!: NetworkRecorder;
    const h = setup({ fetch: loggingFetch(() => log, sent) });
    log = h.log;
    const first = h.request({ method: 'POST', requestHeaders: [['x-id', '7']], requestBody: { text: '{"a":1}', size: 7, truncated: false } });
    h.log.update(first, done());
    h.view.open(first.id);
    h.$('.net-replay').click();
    expect(sent).toEqual([['https://api.example/v1/items', { method: 'POST', headers: [['x-id', '7']], body: '{"a":1}' }]]);
    expect(h.log.entries()).toHaveLength(2);
    expect(h.$('.net-detail').textContent).toContain('URLhttps://api.example/v1/items');
    expect(h.$('.net-detail').textContent).toContain('StatusPending');
  });

  it('explains why a request can’t be replayed as it was', () => {
    const h = setup();
    h.view.open(h.request({ method: 'POST', requestBody: { text: null, size: 3, truncated: false, note: 'Blob' } }).id);
    expect(h.$<HTMLButtonElement>('.net-replay').disabled).toBe(true);
    expect(h.$('.net-replay-note').textContent).toContain('The request body (Blob) can’t be sent again');
  });

  it('has no replay buttons for files the page loaded', () => {
    const h = setup();
    h.view.open(h.request({ kind: 'resource', state: 'done', timing: timing('img') }).id);
    expect(h.$$('.net-replay')).toEqual([]);
  });

  it('edits a request before sending it, and cancels back to the details', () => {
    const sent: Array<[string, RequestInit]> = [];
    let log!: NetworkRecorder;
    const h = setup({ fetch: loggingFetch(() => log, sent) });
    log = h.log;
    const first = h.request();
    h.view.open(first.id);
    h.$('.net-edit-btn').click();
    expect(h.$('.net-detail-title').textContent).toBe('Edit and resend');
    // Updates to the request don't throw away the form.
    h.log.update(first, done());
    expect(h.$$('.net-edit')).toHaveLength(1);
    h.$('.net-cancel').click();
    expect(h.$('.net-detail').textContent).toContain('Status200 OK');

    h.$('.net-edit-btn').click();
    h.$<HTMLInputElement>('input[aria-label="Method"]').value = 'PUT';
    h.$<HTMLTextAreaElement>('textarea[aria-label="Headers"]').value = 'x-a: 1';
    h.$<HTMLTextAreaElement>('textarea[aria-label="Body"]').value = 'new';
    h.$('.net-send').click();
    expect(sent).toEqual([['https://api.example/v1/items', { method: 'PUT', headers: [['x-a', '1']], body: 'new' }]]);
    expect(h.$('.net-detail-title').textContent).toBe('PUT items');
  });

  it('stays on the request when the replay wasn’t logged', () => {
    const h = setup({ fetch: () => (() => Promise.resolve(new Response(''))) as unknown as typeof fetch });
    const first = h.request();
    h.view.open(first.id);
    h.$('.net-replay').click();
    expect(h.$('.net-detail-title').textContent).toBe('GET items');
  });

  it('uses the page’s fetch by default', () => {
    const real = window.fetch;
    const fake = vi.fn(() => Promise.resolve(new Response('')));
    window.fetch = fake as unknown as typeof fetch;
    try {
      const h = setup();
      h.view.open(h.request().id);
      h.$('.net-replay').click();
      expect(fake).toHaveBeenCalledWith('https://api.example/v1/items', { method: 'GET', headers: [] });
    } finally {
      window.fetch = real;
    }
  });
});

describe('WebSocket and EventSource connections', () => {
  const socketEntry = (h: Harness, fields: Partial<NewEntry> = {}) => h.request({
    kind: 'websocket', url: 'wss://socket.example/live', start: 2000, socket: { protocol: '', messages: [], total: 0 }, ...fields
  });
  const message = (dir: 'sent' | 'received', text: string | null, extra: Partial<SocketMessage> = {}): SocketMessage => ({
    dir, time: new Date(2026, 11, 19, 14, 3, 9, 42).getTime(), text, size: text === null ? 8 : text.length, truncated: false, ...extra
  });
  const flush = () => new Promise((r) => setTimeout(r, SOCKET_REDRAW + 20));

  it('lists connections under WS with their message count', () => {
    const h = setup();
    h.request();
    const ws = socketEntry(h);
    socketEntry(h, { kind: 'eventsource', url: 'https://api.example/stream', start: 2100 });
    ws.socket!.messages.push(message('sent', 'hi'));
    ws.socket!.total = 1;
    h.log.update(ws, { status: 101 });
    h.$('.net-chip[data-kind="ws"]').click();
    expect(h.visibleRows()).toEqual(['live', 'stream']);
    expect(h.$$('.net-row:not(.filtered) .net-size').map((n) => n.textContent)).toEqual(['1 message · websocket', '0 messages · eventsource']);
    expect(h.$$('.net-row:not(.filtered) .net-status').map((n) => n.textContent)).toEqual(['101', '…']);
  });

  it('shows messages as they arrive, and sends and closes while open', async () => {
    const h = setup();
    const sent: string[] = [];
    const closed = vi.fn();
    const ws = socketEntry(h);
    const socket = ws.socket!;
    socket.controls = { send: (text) => sent.push(text), close: closed };
    h.view.open(ws.id);
    expect(h.$('.net-detail').textContent).toContain('StatusConnecting');
    expect(h.$('.net-messages').textContent).toContain('No messages yet.');
    expect(h.$('.net-detail').textContent).not.toContain('Request headers');

    socket.protocol = 'chat';
    socket.messages.push(message('sent', '{"op":"subscribe"}'), message('received', null, { note: 'ArrayBuffer' }));
    socket.total = 2;
    h.log.update(ws, { status: 101, statusText: 'Switching Protocols', headersAt: 2050 });
    // Redraws are batched.
    expect(h.$('.net-messages').textContent).toContain('No messages yet.');
    await flush();
    expect(h.$('.net-detail').textContent).toContain('Protocolchat');
    expect(h.$('.net-detail').textContent).toContain('Connected after50 ms');
    expect(h.$('.net-section-title', ).textContent).toBe('General');
    expect(h.$$('.net-msg').map((m) => [m.className, m.querySelector('.net-msg-dir')?.textContent, m.querySelector('.net-msg-time')?.textContent]))
      .toEqual([['net-msg sent', '↑', '14:03:09.042'], ['net-msg received', '↓', '14:03:09.042']]);
    expect(h.$$('.net-msg')[1]?.textContent).toContain('ArrayBuffer · 8 B');

    const input = h.$<HTMLInputElement>('.net-msg-input');
    input.value = 'hello';
    h.$('.net-msg-send').click();
    expect([sent, input.value]).toEqual([['hello'], '']);
    h.$('.net-msg-send').click();
    expect(sent).toEqual(['hello']);
    input.value = 'kept while redrawing';
    socket.messages.push(message('received', 'x'.repeat(400)));
    socket.total = 3;
    h.log.update(ws, {});
    await flush();
    expect(h.$<HTMLInputElement>('.net-msg-input').value).toBe('kept while redrawing');
    const long = h.$$('.net-msg')[2] as HTMLElement;
    long.click();
    expect(long.classList.contains('expanded')).toBe(true);
    h.log.update(ws, {});
    await flush();
    expect(h.$$('.net-msg')[2]?.classList.contains('expanded')).toBe(true);
    h.$$('.net-msg')[2]?.click();
    expect(h.$$('.net-msg')[2]?.classList.contains('expanded')).toBe(false);

    h.$('.net-socket-close').click();
    expect(closed).toHaveBeenCalled();
  });

  it('reports a send that fails, and hides the controls once closed', async () => {
    const h = setup();
    const ws = socketEntry(h);
    ws.socket!.controls = { send: () => { throw new DOMException('Still in CONNECTING state.'); }, close: () => {} };
    h.view.open(ws.id);
    const input = h.$<HTMLInputElement>('.net-msg-input');
    input.value = 'too early';
    h.$('.net-msg-send').click();
    expect(input.value).toBe('too early');
    ws.socket!.controls.send = () => { throw 'plain'; };
    h.$('.net-msg-send').click();
    expect(input.value).toBe('too early');

    delete ws.socket!.controls;
    ws.socket!.closed = { code: 1006, reason: '', clean: false };
    h.log.update(ws, { state: 'error', error: 'The connection failed or was closed with an error', endAt: 2600, headersAt: 2100 });
    await flush();
    expect(h.$('.net-socket-controls').hidden).toBe(true);
    const text = h.$('.net-detail').textContent ?? '';
    expect(text).toContain('Closed1006 (not cleanly)');
    expect(text).toContain('Open for500 ms');
    expect(h.$('.net-row .net-status').textContent).toBe('failed');
  });

  it('says how many messages were dropped, and names EventSource events', () => {
    const h = setup();
    const es = socketEntry(h, { kind: 'eventsource', url: 'https://api.example/stream', state: 'done' });
    es.socket!.messages.push(message('received', 'up', { event: 'price', lastEventId: '7' }), message('received', ''));
    es.socket!.total = 600;
    es.socket!.closed = { reason: 'Closed by the page' };
    h.view.open(es.id);
    expect(h.$$('.net-msg-form')).toEqual([]);
    expect(h.$('.net-messages .net-section-title').textContent).toBe('Messages (the last 2 of 600)');
    expect(h.$$('.net-msg-event').map((e) => e.textContent)).toEqual(['price']);
    expect(h.$('.net-msg-id').textContent).toBe('id 7');
    expect(h.$$('.net-msg-text').map((e) => e.textContent)).toEqual(['up', '(empty)']);
    expect(h.$('.net-detail').textContent).toContain('ClosedClosed by the page');
    expect(h.$('.net-detail').textContent).toContain('Status–');
    h.view.back();
    es.socket!.closed = {};
    h.view.open(es.id);
    expect(h.$('.net-detail').textContent).toContain('ClosedClosed');
  });

  it('stops redrawing a connection once you leave it', async () => {
    const h = setup();
    const ws = socketEntry(h);
    h.view.open(ws.id);
    h.log.update(ws, {});
    h.view.back();
    await flush();
    expect(h.$('.net-detail').hidden).toBe(true);
    h.view.open(ws.id);
    h.log.update(ws, {});
    h.view.destroy();
    await flush();
  });
});

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));

function fakePreservation(items: PreservedItem[], on = true): NetworkPreservation & { cleared: number[] } {
  let enabled = on;
  const cleared: number[] = [];
  return {
    cleared,
    enabled: () => enabled,
    setEnabled: (next) => void (enabled = next),
    previous: () => items,
    clear: (through) => void cleared.push(through),
    save: () => {},
    discardSaved: () => {}
  };
}

describe('timeline', () => {
  it('filters the list to the range dragged on the timeline, and clears it', async () => {
    const h = setup({ now: () => 5000 });
    const early = h.request({ url: 'https://a.example/early', start: 100 });
    h.log.update(early, done({ headersAt: 150, endAt: 300 }));
    const late = h.request({ url: 'https://a.example/late', start: 3000 });
    h.log.update(late, done({ headersAt: 3100, endAt: 3500 }));
    await nextFrame();
    const tl = h.$('.net-tl');
    const box = tl.getBoundingClientRect();
    const end = 3500 * 1.03;
    const x = (t: number) => box.left + (t / end) * box.width;
    pointer(tl, 'pointerdown', x(2000), 30);
    pointer(tl, 'pointermove', x(2000) + 10, 30);
    pointer(tl, 'pointermove', x(3400), 30);
    pointer(tl, 'pointerup', x(3400), 30);
    expect(h.visibleRows()).toEqual(['late']);
    await nextFrame();
    expect(h.$('.net-range-text').textContent).toMatch(/^ · 2\.\d+ s – 3\.\d+ s$/);
    expect(h.$('.net-range-clear').hidden).toBe(false);
    expect(h.$('.net-summary').textContent).toContain('1 of 2 requests');
    h.$('.net-range-clear').click();
    expect(h.visibleRows()).toEqual(['early', 'late']);
    await nextFrame();
    expect(h.$('.net-range-clear').hidden).toBe(true);
  });

  it('places each row on the shared axis, and moves pending rows on as time passes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let time = 2000;
    const h = setup({ now: () => time });
    const pending = h.request({ url: 'https://a.example/slow', start: 1000 });
    await nextFrame();
    const row = h.$(`.net-row[data-id="${pending.id}"]`);
    expect([row.style.getPropertyValue('--s'), row.style.getPropertyValue('--e')]).toEqual(['1000', '2000']);
    const list = h.$('.net-list');
    expect(list.style.getPropertyValue('--t0')).toBe('0');
    expect(Number(list.style.getPropertyValue('--span'))).toBeCloseTo(2060, 0);
    const bar = row.querySelector('.net-wf-bar') as HTMLElement;
    expect(bar.getBoundingClientRect().width).toBeGreaterThan(0);
    time = 3000;
    vi.advanceTimersByTime(TIMELINE_TICK);
    await nextFrame();
    expect(h.$(`.net-row[data-id="${pending.id}"]`).style.getPropertyValue('--e')).toBe('3000');
    h.log.update(pending, done({ headersAt: 1500, endAt: 3000 }));
    await nextFrame();
    expect(h.$(`.net-row[data-id="${pending.id}"]`).style.getPropertyValue('--w')).toBe('25%');
    vi.advanceTimersByTime(TIMELINE_TICK * 2);
    vi.useRealTimers();
  });

  it('can be hidden, which also clears the range', () => {
    const h = setup();
    h.request();
    const toggle = h.$('.net-timeline-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    expect([h.$('.net-tl').hidden, toggle.getAttribute('aria-pressed')]).toEqual([true, 'false']);
    expect(h.otg.settings('tool:network').get('timeline', true)).toBe(false);
    toggle.click();
    expect(h.$('.net-tl').hidden).toBe(false);
  });

  it('works out spans, shifted entries and page markers', () => {
    const entry = { start: 10, headersAt: 20, endAt: undefined, kind: 'fetch', url: 'https://x/', state: 'pending' } as unknown as NetworkEntry;
    expect(spanOf(entry, 50)).toMatchObject({ start: 10, headers: 20, end: 50, category: 'fetch', failed: false });
    expect(spanOf({ ...entry, endAt: 5 }, 50).end).toBe(10);
    expect(shiftEntry({ ...entry, endAt: 30 }, -1, -100)).toMatchObject({ id: -1, start: -90, headersAt: -80, endAt: -70 });
    expect(shiftEntry(entry, -2, 5).endAt).toBeUndefined();
    const perf = { getEntriesByType: () => [{ domContentLoadedEventEnd: 120, loadEventEnd: 300 }] } as unknown as Performance;
    expect(pageMarkers(perf).map((m) => [m.label, m.time])).toEqual([['DOMContentLoaded', 120], ['Load', 300]]);
    expect(pageMarkers({ getEntriesByType: () => [{ domContentLoadedEventEnd: 0, loadEventEnd: 0 }] } as unknown as Performance)).toEqual([]);
    expect(pageMarkers({ getEntriesByType: () => [] } as unknown as Performance)).toEqual([]);
    expect(pageMarkers({ getEntriesByType: () => { throw new Error('x'); } } as unknown as Performance)).toEqual([]);
    expect(pageMarkers(undefined)).toEqual([]);
  });
});

describe('preserve log', () => {
  const earlier = (id: number, url: string, start: number): PreservedItem => ({
    kind: 'entry',
    entry: { id, kind: 'fetch', method: 'GET', url, time: 0, start, requestHeaders: [], requestBody: null, state: 'done', status: 200, endAt: start + 50 }
  });

  it('shows requests from earlier pages first, each page after a line, and the toggle', () => {
    const keeper = fakePreservation([
      { kind: 'page', url: 'https://pen.example/one', time: Date.parse('2026-12-19T12:00:00Z'), timeOrigin: 1000 },
      earlier(4, 'https://api.example/first', 10),
      { kind: 'page', url: 'https://pen.example/two', time: Date.parse('2026-12-19T12:00:05Z'), timeOrigin: 6000 },
      earlier(9, 'https://api.example/second', 20)
    ]);
    const h = setup({ preservation: keeper, timeOrigin: 10000 });
    h.request({ url: 'https://api.example/live', start: 5 });
    const order = Array.from(h.$('.net-list').children).map((el) =>
      el.classList.contains('net-nav') ? (el.querySelector('.net-nav-text') as HTMLElement).textContent : (el.querySelector('.net-name') as HTMLElement).textContent);
    expect(order).toEqual(['Navigated to https://pen.example/one', 'first', 'Navigated to https://pen.example/two', 'second', 'Navigated to ' + location.href, 'live']);
    const first = h.$$('.net-row.preserved')[0] as HTMLElement;
    expect(first.style.getPropertyValue('--s')).toBe(String(10 - 9000));
    first.click();
    expect(h.$('.net-detail-title').textContent).toBe('GET first');
    h.view.back();

    const toggle = h.$('.net-preserve');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    expect([toggle.getAttribute('aria-pressed'), keeper.enabled()]).toEqual(['false', false]);

    h.$('.net-clear').click();
    expect(h.$$('.net-nav')).toHaveLength(0);
    expect(h.$$('.net-row')).toHaveLength(0);
    expect(keeper.cleared).toEqual([h.log.entries()[0]?.id]);
  });

  it('has no lines when nothing was kept, and no toggle without preservation', () => {
    const h = setup({ preservation: fakePreservation([], false) });
    expect(h.$$('.net-nav')).toHaveLength(0);
    expect(h.$('.net-preserve').getAttribute('aria-pressed')).toBe('false');
    destroyAllUi();
    expect(setup().$$('.net-preserve')).toHaveLength(0);
  });
});

