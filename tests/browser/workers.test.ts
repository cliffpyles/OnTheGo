import { addWorkerMessage, createWorkerLog, type WorkerRecorder } from '../../src/bootstrap/workers.ts';
import { CONFIRM_TIMEOUT, createWorkersView, parseMessage, REDRAW_DELAY, type WorkersView } from '../../src/tools/workers/view.ts';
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

function setup(options: { log?: WorkerRecorder | null; sw?: Partial<ServiceWorkerContainer> | null; before?: Parameters<typeof setupUi>[0] } = {}) {
  const log = options.log === undefined ? createWorkerLog() : options.log;
  const sw = options.sw === null ? undefined : ({ controller: null, getRegistrations: () => Promise.resolve([]), ...options.sw } as ServiceWorkerContainer);
  const harness = setupUi(options.before);
  let view!: WorkersView;
  harness.otg.register({
    id: 'workers',
    mount: (container, ctx) => {
      view = createWorkersView(container, ctx, log, sw);
      views.push(view);
    },
    show: () => view.show()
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
  errors: [], messages: [], total: 0, consoleForwarded: false, ...fields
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
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(h.text()).toContain('Turn on Forward worker console');
    toggle.click();
    expect([toggle.getAttribute('aria-pressed'), h.otg.settings('tool:workers').get('console', false)]).toEqual(['true', true]);
    expect(h.text()).toContain('self.location is a blob: URL');
    toggle.click();
    expect(h.otg.settings('tool:workers').get('console', true)).toBe(false);
  });

  it('explains when worker capture or service workers are unavailable', () => {
    const h = setup({ log: null, sw: null });
    expect(h.text()).toContain('Worker capture is off.');
    expect(h.text()).toContain('Service workers aren’t available on this page');
    expect(h.$('.wk-refresh')).toBeNull();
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
    expect(text).toContain('ConsoleForwarded to the Console tool');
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
    expect(h.text()).toContain('StateTerminated');
    expect(h.text()).toContain('ConsoleNot forwarded');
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
    expect(rows.map((r) => r.querySelector('.wk-meta')?.textContent)).toEqual(['activated · controls this page', 'installed', 'no worker']);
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
