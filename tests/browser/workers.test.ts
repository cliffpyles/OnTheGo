import { addWorkerMessage, createWorkerLog, type WorkerRecorder } from '../../src/bootstrap/workers.ts';
import { BUSY_AFTER, CONFIRM_TIMEOUT, consoleNote, createWorkersView, parseMessage, REDRAW_DELAY, SOURCE_LIMIT, stateLabel, TICK, type WorkersView, type WorkersViewOptions } from '../../src/tools/workers/view.ts';
import { addWorkerLog } from '../../src/bootstrap/workers.ts';
import { elapsed } from '../../src/shared/format.ts';
import type { WorkerEntry } from '../../src/types.ts';
import { destroyAllUi, setupUi } from '../helpers/setup-ui.ts';

const views: WorkersView[] = [];
afterEach(() => {
  while (views.length) views.pop()?.destroy();
  destroyAllUi();
});

function fakeRegistration(scope: string, fields: Partial<ServiceWorkerRegistration> = {}): ServiceWorkerRegistration {
  return {
    scope,
    active: { scriptURL: scope + 'sw.js', state: 'activated' } as ServiceWorker,
    waiting: null,
    installing: null,
    update: vi.fn(() => Promise.resolve()),
    unregister: vi.fn(() => Promise.resolve(true)),
    ...fields
  } as unknown as ServiceWorkerRegistration;
}

function setup(options: { log?: WorkerRecorder | null; sw?: Partial<ServiceWorkerContainer> | null; before?: Parameters<typeof setupUi>[0]; view?: WorkersViewOptions } = {}) {
  const log = options.log === undefined ? createWorkerLog() : options.log;
  const sw = options.sw === null ? undefined
    : options.sw instanceof EventTarget ? (options.sw as ServiceWorkerContainer)
    : ({ controller: null, getRegistrations: () => Promise.resolve([]), ...options.sw } as ServiceWorkerContainer);
  const harness = setupUi(options.before);
  let view!: WorkersView;
  harness.otg.register({
    id: 'workers',
    mount: (container, ctx) => {
      view = createWorkersView(container, ctx, log, sw, options.view);
      views.push(view);
    },
    show: () => view.show(),
    hide: () => view.hide()
  });
  harness.ui.open('workers');
  const panel = harness.ui.root.querySelector('.panel[data-tool="workers"]') as HTMLElement;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector(selector) as T;
  const $$ = (selector: string) => Array.from(panel.querySelectorAll<HTMLElement>(selector));
  const text = () => $('.wk-body').textContent ?? '';
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 300 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
    expect(check()).toBe(true);
  };
  return { ...harness, log: log as WorkerRecorder, view, panel, $, $$, text, until };
}

const addWorker = (log: WorkerRecorder, fields: Partial<WorkerEntry> = {}) => log.add({
  kind: 'dedicated', url: 'https://pen.example/js/worker.js', name: '', type: 'classic', time: Date.now(), state: 'running',
  errors: [], messages: [], total: 0, consoleForwarded: false, logs: [], logTotal: 0, ...fields
});
const flush = () => new Promise((r) => setTimeout(r, REDRAW_DELAY + 30));

describe('parseMessage', () => {
  it('reads JSON, or keeps the text', () => {
    expect([parseMessage('{"a":1}'), parseMessage('42'), parseMessage('hello')]).toEqual([{ a: 1 }, 42, 'hello']);
  });
});

describe('the workers list', () => {
  it('lists workers as they appear, with their kind, state, and counts', async () => {
    const h = setup();
    expect(h.text()).toContain('No workers yet.');
    const first = addWorker(h.log, { name: 'crunch' });
    addWorker(h.log, { kind: 'shared', url: 'https://pen.example/s.js', state: 'running' });
    addWorker(h.log, { type: 'module', url: 'https://pen.example/m.js', state: 'terminated', errors: [{ time: 0, message: 'x' }] });
    addWorkerMessage(h.log, first, { dir: 'sent', time: 0, data: 1 });
    await flush();
    expect(h.$$('.wk-row[data-id]').map((r) => [r.querySelector('.wk-name')?.textContent, r.querySelector('.wk-meta')?.textContent])).toEqual([
      ['crunch', 'dedicated · running · 1 message'],
      ['s.js', 'shared · running · 0 messages'],
      ['m.js', 'module · terminated · 0 messages · 1 error']
    ]);
    expect(h.$$('.wk-row.ended.failed')).toHaveLength(1);
  });

  it('turns console forwarding on and off', () => {
    const h = setup();
    const toggle = h.$('.wk-forward');
    // On by default.
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(h.text()).toContain('self.location is a blob: URL');
    toggle.click();
    expect([toggle.getAttribute('aria-pressed'), h.otg.settings('tool:workers').get('console', true)]).toEqual(['false', false]);
    expect(h.text()).toContain('Capture worker console is off');
    toggle.click();
    expect(h.otg.settings('tool:workers').get('console', false)).toBe(true);
  });

  it('explains when worker capture or service workers are unavailable', () => {
    const h = setup({ log: null, sw: null });
    expect(h.text()).toContain('Worker capture is off.');
    expect(h.text()).toContain('Service workers aren’t available on this page');
    expect(h.$('.wk-refresh').hidden).toBe(true);
  });
});

describe('a worker’s page', () => {
  it('shows details, errors, and messages, and sends and terminates', async () => {
    const h = setup();
    const sent: unknown[] = [];
    const terminate = vi.fn();
    const entry = addWorker(h.log, {
      name: 'crunch', consoleForwarded: true,
      errors: [{ time: new Date(2026, 0, 1, 9, 5, 7, 8).getTime(), message: 'boom', filename: 'https://pen.example/js/worker.js', lineno: 3, colno: 9 },
        { time: 0, message: 'no place', filename: 'https://pen.example/w.js', lineno: 4 }, { time: 0, message: 'nowhere' }],
      controls: { post: (data) => sent.push(data), terminate }
    });
    addWorkerMessage(h.log, entry, { dir: 'sent', time: 0, data: { job: 1 } });
    addWorkerMessage(h.log, entry, { dir: 'received', time: 0, data: 'done' });
    await flush();
    (h.$('.wk-row[data-id]')).click();
    const text = h.text();
    expect(h.$('.wk-title').textContent).toBe('crunch');
    expect(text).toContain('Namecrunch');
    expect(text).toContain('KindWorker (classic)');
    expect(text).toContain('ConsoleCaptured: shown here and in the Console tool.');
    expect(text).toContain('Errors (3)');
    expect(h.$('.wk-badge').textContent).toBe('Running');
    expect(text).toContain('09:05:07.008boom (worker.js:3:9)');
    expect(text).toContain('no place (w.js:4)');
    expect(text).toContain('Messages (2)');
    expect(h.$$('.wk-msg').map((m) => m.className)).toEqual(['wk-msg sent', 'wk-msg received']);
    expect(h.$('.wk-toolbar').hidden).toBe(true);

    const input = h.$<HTMLInputElement>('.wk-send-input');
    h.$('.wk-send').click();
    expect(sent).toEqual([]);
    input.value = '{"job":2}';
    h.$('.wk-send').click();
    expect([sent, input.value]).toEqual([[{ job: 2 }], '']);

    h.$('.wk-terminate').click();
    expect(h.$('.wk-terminate').textContent).toBe('Tap again to terminate');
    h.$('.wk-terminate').click();
    expect(terminate).toHaveBeenCalled();
    h.$('.wk-back').click();
    expect(h.$('.wk-toolbar').hidden).toBe(false);
  });

  it('resets an unconfirmed terminate, and reports a send that fails', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const h = setup();
      const entry = addWorker(h.log, { controls: { post: () => { throw new DOMException('could not be cloned'); }, terminate: () => {} } });
      h.view.open(entry.id);
      h.$('.wk-terminate').click();
      vi.advanceTimersByTime(CONFIRM_TIMEOUT);
      expect(h.$('.wk-terminate').textContent).toBe('Terminate');
      const input = h.$<HTMLInputElement>('.wk-send-input');
      input.value = 'x';
      h.$('.wk-send').click();
      expect(input.value).toBe('x');
      entry.controls!.post = () => { throw 'plain'; };
      h.$('.wk-send').click();
      expect(input.value).toBe('x');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the message being typed, and waits to redraw until the field loses focus', async () => {
    const h = setup();
    const entry = addWorker(h.log, { kind: 'shared', controls: { post: () => {} } });
    h.view.open(entry.id);
    expect(h.$('.wk-terminate')).toBeNull();
    const input = h.$<HTMLInputElement>('.wk-send-input');
    input.focus();
    input.value = 'typing';
    for (let i = 0; i < 3; i++) addWorkerMessage(h.log, entry, { dir: 'received', time: 0, data: i });
    await flush();
    expect(h.$$('.wk-msg')).toHaveLength(0);
    input.blur();
    expect(h.$$('.wk-msg')).toHaveLength(3);
    expect(h.$<HTMLInputElement>('.wk-send-input').value).toBe('typing');
  });

  it('says how many messages were dropped, and falls back to the list for an unknown worker', () => {
    const h = setup();
    const entry = addWorker(h.log, { state: 'terminated' });
    entry.messages.push({ dir: 'received', time: 0, data: 1 });
    entry.total = 300;
    h.view.open(entry.id);
    expect(h.text()).toContain('Messages (the last 1 of 300)');
    expect(h.$('.wk-badge').textContent).toBe('Terminated');
    expect(h.text()).toContain('Not captured: the worker started while Capture worker console was off.');
    expect(h.text()).toContain('Ran for');
    expect(h.$('.wk-send-input')).toBeNull();
    h.view.back();
    h.view.open(999);
    expect(h.text()).toContain('Workers');
    const quiet = addWorker(h.log);
    h.view.open(quiet.id);
    expect(h.text()).toContain('No messages yet.');
  });

  it('opens workers from the keyboard', async () => {
    const h = setup();
    addWorker(h.log, { name: 'kb' });
    await flush();
    const row = h.$('.wk-row[data-id]');
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(h.$('.wk-title').textContent).toBe('kb');
  });
});

describe('service workers', () => {
  it('lists registrations, marks the one controlling the page, and updates and unregisters', async () => {
    const reg = fakeRegistration('https://pen.example/');
    const other = fakeRegistration('https://pen.example/app/', {
      active: null, waiting: { scriptURL: 'https://pen.example/app/sw2.js', state: 'installed' } as ServiceWorker,
      installing: { scriptURL: 'https://pen.example/app/sw3.js', state: 'installing' } as ServiceWorker
    });
    const empty = fakeRegistration('https://pen.example/none/', { active: null });
    let regs = [reg, other, empty];
    const h = setup({ sw: { controller: { scriptURL: 'https://pen.example/sw.js' } as ServiceWorker, getRegistrations: () => Promise.resolve(regs) } });
    await h.until(() => h.text().includes('controls this page'));
    const rows = h.$$('.wk-row:not([data-id])');
    expect(rows.map((r) => r.querySelector('.wk-meta')?.textContent)).toEqual(['activated · controls this page', 'installing', 'no worker']);
    rows[1]?.click();
    expect(h.text()).toContain('Waitinghttps://pen.example/app/sw2.js (installed)');
    expect(h.text()).toContain('Installinghttps://pen.example/app/sw3.js (installing)');
    expect(h.text()).toContain('This pageControlled by https://pen.example/sw.js');
    h.$('.wk-back').click();
    h.$$('.wk-row:not([data-id])')[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    h.$$('.wk-row:not([data-id])')[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    expect(h.text()).toContain('Activehttps://pen.example/sw.js (activated)');
    h.$('.wk-update').click();
    expect(h.$('.wk-status').textContent).toBe('Checking for an update…');
    await h.until(() => h.$('.wk-status').textContent === 'Checked for an update.');
    expect(reg.update).toHaveBeenCalled();
    regs = [other];
    h.$('.wk-unregister').click();
    h.$('.wk-unregister').click();
    await h.until(() => !h.text().includes('activated · controls'));
    expect(reg.unregister).toHaveBeenCalled();
    expect(h.$('.wk-toolbar').hidden).toBe(false);
  });

  it('reports failures, and a registration that is gone', async () => {
    const reg = fakeRegistration('https://pen.example/', {
      update: () => Promise.reject(new Error('update failed')),
      unregister: () => Promise.reject(new Error('unregister failed'))
    });
    let regs: ServiceWorkerRegistration[] = [reg];
    const h = setup({ sw: { getRegistrations: () => Promise.resolve(regs) } });
    await h.until(() => h.$$('.wk-row:not([data-id])').length === 1);
    h.$$('.wk-row:not([data-id])')[0]?.click();
    h.$('.wk-update').click();
    await h.until(() => h.$('.wk-status').textContent === 'update failed');
    h.$('.wk-unregister').click();
    h.$('.wk-unregister').click();
    await h.until(() => h.$('.wk-status').textContent === 'unregister failed');
    regs = [];
    h.view.show();
    await h.until(() => h.text().includes('no longer registered'));
  });

  it('says when there are none, and shows errors reading them', async () => {
    let fail = false;
    const h = setup({ sw: { getRegistrations: () => (fail ? Promise.reject(new Error('denied')) : Promise.resolve([])) } });
    await h.until(() => h.text().includes('No service workers are registered'));
    fail = true;
    h.$('.wk-refresh').click();
    await h.until(() => h.text().includes('denied'));
  });

  it('ignores a slow answer once a newer one has arrived', async () => {
    let resolveSlow!: (regs: ServiceWorkerRegistration[]) => void;
    let rejectSlow!: (err: Error) => void;
    let calls = 0;
    const h = setup({
      sw: {
        getRegistrations: () => {
          calls++;
          if (calls === 2) return new Promise((resolve) => (resolveSlow = resolve));
          if (calls === 3) return new Promise((_, reject) => (rejectSlow = reject));
          return Promise.resolve([]);
        }
      }
    });
    await h.until(() => calls >= 1);
    h.$('.wk-refresh').click();
    h.$('.wk-refresh').click();
    h.$('.wk-refresh').click();
    await h.until(() => calls === 4);
    resolveSlow([fakeRegistration('https://late.example/')]);
    rejectSlow(new Error('late'));
    await new Promise((r) => setTimeout(r, 20));
    expect(h.text()).not.toContain('late.example');
    expect(h.text()).not.toContain('late');
  });
});

describe('live state', () => {
  it('says whether the worker is free, how long it has run, and when it last talked', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      let time = 1_000_000;
      let answer: ((ms: number) => void) | null = null;
      const h = setup({ view: { now: () => time } });
      const entry = addWorker(h.log, {
        time: time - 65_000, consoleForwarded: true,
        controls: { post: () => {}, ping: () => new Promise<number>((r) => { answer = r; }) }
      });
      addWorkerMessage(h.log, entry, { dir: 'received', time: time - 3000, data: 1 });
      h.view.open(entry.id);
      expect(h.$('.wk-live').textContent).toBe('Checking whether it’s free…');
      expect(h.$('.wk-uptime').textContent).toBe('1 min 5 s');
      expect(h.$('.wk-last').textContent).toBe('3 s ago (received)');
      // The ticker only runs while the tab is shown.
      h.view.show();
      expect(answer).not.toBeNull();
      answer!(4.4);
      await Promise.resolve();
      expect(h.$('.wk-live').textContent).toBe('Responsive: answered in 4 ms');
      expect(h.$('.wk-live').className).toBe('wk-live ok');
      answer = null;
      time += TICK;
      vi.advanceTimersByTime(TICK);
      expect(answer).not.toBeNull();
      time += BUSY_AFTER + 1500;
      vi.advanceTimersByTime(TICK);
      expect(h.$('.wk-live').textContent).toBe('Busy: hasn’t answered for 2 s');
      expect(h.$('.wk-live').className).toBe('wk-live warn');
      // A pong from before leaving the page is ignored.
      const stale = answer!;
      h.view.back();
      stale(1);
      h.view.hide();
      vi.advanceTimersByTime(TICK * 3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows captured console output, and explains when there is none', () => {
    const h = setup();
    const entry = addWorker(h.log, { consoleForwarded: true });
    addWorkerLog(h.log, entry, { time: 0, method: 'warn', level: 'warn', args: ['careful', { n: 1 }] });
    h.view.open(entry.id);
    expect(h.text()).toContain('Console (1)');
    const row = h.$('.wk-log');
    expect(row.className).toBe('wk-log warn');
    expect(row.querySelector('.wk-log-text')?.textContent).toBe('careful');
    expect(row.querySelector('.i-tree, .i-value')).toBeTruthy();
    entry.logs.length = 0;
    h.view.back();
    h.view.open(entry.id);
    expect(h.text()).toContain('No console output yet.');
    entry.logTotal = 250;
    entry.logs.push({ time: 0, method: 'log', level: 'log', args: ['x'] });
    h.view.back();
    h.view.open(entry.id);
    expect(h.text()).toContain('Console (the last 1 of 250)');
    const running = addWorker(h.log, { controls: { post: () => {} } });
    h.view.open(running.id);
    expect(h.text()).toContain('Whether it’s busy can only be checked for workers whose console is captured.');
    const closed = addWorker(h.log, { state: 'closed', endedAt: Date.now() });
    h.view.open(closed.id);
    expect(h.$('.wk-badge').textContent).toBe('Closed itself');
  });

  it('reads the script for the Source section', async () => {
    const responses: Record<string, () => Promise<Response>> = {
      'https://pen.example/js/worker.js': () => Promise.resolve(new Response('line one\nline two')),
      'https://pen.example/missing.js': () => Promise.resolve(new Response('', { status: 404, statusText: 'Not Found' })),
      'https://pen.example/plain.js': () => Promise.resolve(new Response('', { status: 500 })),
      'blob:https://pen.example/gone': () => Promise.reject(new TypeError('Failed to fetch')),
      'https://pen.example/big.js': () => Promise.resolve(new Response('x'.repeat(SOURCE_LIMIT + 10)))
    };
    const fetch = vi.fn((url: string) => responses[url]!()) as unknown as typeof window.fetch;
    const h = setup({ view: { fetch } });
    const show = async (url: string) => {
      const entry = addWorker(h.log, { url });
      h.view.open(entry.id);
      h.$('.wk-source-load').click();
      await h.until(() => !h.text().includes('Loading…'));
    };
    const blank = addWorker(h.log, { url: 'blob:https://pen.example/x' });
    h.view.open(blank.id);
    expect(h.text()).toContain('read again from its blob: URL.');
    await show('https://pen.example/js/worker.js');
    expect(h.$$('.wk-line').map((l) => l.textContent)).toEqual(['1line one\n', '2line two\n']);
    expect(h.$('.wk-source-load').textContent).toBe('Reload');
    await show('https://pen.example/missing.js');
    expect(h.text()).toContain('Couldn’t read the script: The server answered 404 Not Found.');
    await show('https://pen.example/plain.js');
    expect(h.text()).toContain('The server answered 500.');
    await show('blob:https://pen.example/gone');
    expect(h.text()).toContain('Failed to fetch (the page may have revoked its blob: URL).');
    await show('https://pen.example/big.js');
    expect(h.text()).toContain('Only the first');
  });

  it('describes states and console capture', () => {
    expect([stateLabel({ state: 'running' }), stateLabel({ state: 'terminated' }), stateLabel({ state: 'closed' })]).toEqual(['Running', 'Terminated', 'Closed itself']);
    expect(consoleNote({ kind: 'shared', consoleForwarded: false })).toContain('shared workers are shared by URL');
    expect(elapsed(-5)).toBe('0 s');
    expect(elapsed(125_000)).toBe('2 min 5 s');
    expect(elapsed(120_000)).toBe('2 min');
    expect(elapsed(3_600_000)).toBe('1 h');
    expect(elapsed(3_780_000)).toBe('1 h 3 min');
  });
});

describe('service worker pages', () => {
  it('lists messages, sends one to the active worker, and keeps service entries out of the workers list', async () => {
    const posted: unknown[] = [];
    const reg = fakeRegistration('https://pen.example/', {
      active: { scriptURL: 'https://pen.example/sw.js', state: 'activated', postMessage: (d: unknown) => posted.push(d) } as unknown as ServiceWorker
    });
    const h = setup({ sw: { getRegistrations: () => Promise.resolve([reg]) } });
    const messages = addWorker(h.log, { kind: 'service', url: 'https://pen.example/sw.js' });
    addWorkerMessage(h.log, messages, { dir: 'received', time: 0, data: { cached: 2 } });
    await h.until(() => h.$$('.wk-row:not([data-id])').length === 1);
    expect(h.$$('.wk-row[data-id]')).toHaveLength(0);
    expect(h.$('.wk-row .wk-meta').textContent).toBe('activated · 1 message');
    h.$('.wk-row').click();
    expect(h.text()).toContain('Messages (1)');
    expect(h.text()).toContain('This pageNot controlled');
    const input = h.$<HTMLInputElement>('.wk-send-input');
    input.value = '{"type":"ping"}';
    h.$('.wk-send').click();
    expect(posted).toEqual([{ type: 'ping' }]);
    expect(h.$('.wk-source-load')).toBeTruthy();
  });

  it('redraws when a worker changes state or the page gets a new controller', async () => {
    const installing = Object.assign(new EventTarget(), { scriptURL: 'https://pen.example/sw.js', state: 'installing' });
    const reg = Object.assign(new EventTarget(), fakeRegistration('https://pen.example/', { active: null, installing: installing as unknown as ServiceWorker }));
    const container = Object.assign(new EventTarget(), { controller: null, getRegistrations: vi.fn(() => Promise.resolve([reg])) });
    const h = setup({ sw: container as unknown as ServiceWorkerContainer });
    await h.until(() => h.text().includes('installing'));
    installing.state = 'activated';
    Object.assign(reg, { active: installing, installing: null });
    installing.dispatchEvent(new Event('statechange'));
    await h.until(() => h.$('.wk-row .wk-meta')?.textContent === 'activated');
    const calls = container.getRegistrations.mock.calls.length;
    container.dispatchEvent(new Event('controllerchange'));
    reg.dispatchEvent(new Event('updatefound'));
    await h.until(() => container.getRegistrations.mock.calls.length >= calls + 2);
  });
});

