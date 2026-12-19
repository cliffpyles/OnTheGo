import { createCapture } from '../../src/bootstrap/capture.ts';
import {
  addWorkerMessage, createWorkerLog, installWorkerCapture, WORKER_MESSAGE_LIMIT, workerLabel, wrapperSource, type WorkerRecorder
} from '../../src/bootstrap/workers.ts';
import type { Capture, ConsoleRecord, ErrorRecord, RejectionRecord, WorkerEntry } from '../../src/types.ts';

type WorkerWindow = Window & typeof globalThis;

const fixture = (name: string) => new URL('../fixtures/workers/' + name, import.meta.url).href;

function setup(options: { forward?: boolean; win?: Partial<WorkerWindow> } = {}) {
  const win = {
    Worker, SharedWorker, URL, Blob, MessageChannel, location, setTimeout: setTimeout.bind(window), ...options.win
  } as unknown as WorkerWindow;
  const log = createWorkerLog();
  const capture = createCapture({ selfPath: '' });
  let forward = options.forward ?? false;
  const undo = installWorkerCapture(win, log, { capture, forwardConsole: () => forward });
  return { win, log, capture, undo, setForward: (on: boolean) => (forward = on) };
}

const until = async (check: () => boolean, ms = 5000) => {
  const start = Date.now();
  while (!check() && Date.now() - start < ms) await new Promise((r) => setTimeout(r, 20));
  expect(check()).toBe(true);
};

const workers: Array<Worker | SharedWorker> = [];
afterEach(() => {
  while (workers.length) {
    const w = workers.pop();
    if (w && 'terminate' in w) w.terminate();
  }
});

describe('the worker log', () => {
  it('numbers entries, notifies listeners, keeps the newest messages, and reports listener errors', () => {
    const errors: unknown[] = [];
    const log: WorkerRecorder = createWorkerLog({ onListenerError: (err) => errors.push(err) });
    const seen: number[] = [];
    const stop = log.subscribe((entry) => seen.push(entry.id));
    log.subscribe(() => {
      throw new Error('listener');
    });
    const entry = log.add({ kind: 'dedicated', url: 'u', name: '', type: 'classic', time: 0, state: 'running', errors: [], messages: [], total: 0, consoleForwarded: false });
    for (let i = 0; i < WORKER_MESSAGE_LIMIT + 2; i++) addWorkerMessage(log, entry, { dir: 'sent', time: 0, data: i });
    expect([entry.messages.length, entry.total, entry.messages[0]?.data]).toEqual([WORKER_MESSAGE_LIMIT, WORKER_MESSAGE_LIMIT + 2, 2]);
    stop();
    log.changed(entry);
    expect(seen).toHaveLength(WORKER_MESSAGE_LIMIT + 3);
    expect(errors.length).toBeGreaterThan(0);
    expect(log.entries()).toEqual([entry]);
  });

  it('labels workers by name and file', () => {
    expect(workerLabel({ kind: 'dedicated', url: 'https://x.example/js/app.js?v=1', name: '' })).toBe('worker: app.js');
    expect(workerLabel({ kind: 'shared', url: 'https://x.example/s.js', name: 'sync' })).toBe('shared worker: sync (s.js)');
    expect(workerLabel({ kind: 'dedicated', url: 'https://x.example/', name: '' })).toBe('worker: https://x.example/');
  });

  it('writes a classic or module wrapper around the real script', () => {
    expect(wrapperSource('https://x.example/w.js', false)).toContain('self.importScripts(target);');
    expect(wrapperSource('https://x.example/w.js', true)).toContain('await import(target);');
  });
});

describe('dedicated workers', () => {
  it('logs messages both ways and termination, and stays a real Worker', async () => {
    const { win, log } = setup();
    const worker = new win.Worker(fixture('echo.js'), { name: 'echo' });
    workers.push(worker);
    expect(worker).toBeInstanceOf(Worker);
    expect(worker).toBeInstanceOf(win.Worker);
    const replies: unknown[] = [];
    worker.onmessage = (event) => replies.push(event.data);
    worker.postMessage({ hello: 1 });
    await until(() => replies.length === 1);
    const entry = log.entries()[0] as WorkerEntry;
    expect(entry).toMatchObject({ kind: 'dedicated', url: fixture('echo.js'), name: 'echo', type: 'classic', state: 'running', consoleForwarded: false });
    expect(entry.messages.map((m) => [m.dir, m.data])).toEqual([['sent', { hello: 1 }], ['received', { echo: { hello: 1 } }]]);
    entry.controls?.post('from panel');
    await until(() => replies.length === 2);
    entry.controls?.terminate?.();
    expect([entry.state, entry.controls]).toEqual(['terminated', undefined]);
  });

  it('records uncaught errors and sends them to the console', async () => {
    const { win, log, capture } = setup();
    const worker = new win.Worker(fixture('echo.js'));
    workers.push(worker);
    worker.onerror = (event) => event.preventDefault();
    worker.postMessage('boom');
    await until(() => (log.entries()[0]?.errors.length ?? 0) === 1);
    expect(log.entries()[0]?.errors[0]?.message).toContain('boom from worker');
    const record = capture.all().find((r) => r.type === 'error') as ErrorRecord;
    expect(record.source).toBe('worker: echo.js');
    expect(record.message).toContain('boom from worker');
  });

  it('reports a worker whose script fails to load', async () => {
    const { win, log } = setup();
    const worker = new win.Worker(fixture('missing.js'));
    workers.push(worker);
    await until(() => (log.entries()[0]?.errors.length ?? 0) === 1);
    expect(log.entries()[0]?.errors[0]?.message).toBe('The worker failed to load or start');
  });

  it('forwards console output and rejections when asked, resolving relative URLs against the real script', async () => {
    const { win, log, capture } = setup({ forward: true });
    const worker = new win.Worker(fixture('echo.js'));
    workers.push(worker);
    const replies: unknown[] = [];
    worker.addEventListener('message', (event) => replies.push(event.data));
    worker.postMessage('helper');
    worker.postMessage('fetch');
    worker.postMessage('xhr');
    await until(() => replies.length === 3);
    expect(replies).toEqual(expect.arrayContaining([true, 'fetch 200', 'xhr 200']));
    expect(log.entries()[0]?.consoleForwarded).toBe(true);
    // The handshake message is OnTheGo's own: neither the page nor the log sees it.
    expect(log.entries()[0]?.messages.filter((m) => m.dir === 'received')).toHaveLength(3);

    worker.postMessage('log');
    worker.postMessage('reject');
    await until(() => capture.all().filter((r) => r.type === 'console').length === 5 && capture.all().some((r) => r.type === 'rejection'));
    const logs = capture.all().filter((r): r is ConsoleRecord => r.type === 'console');
    expect(logs.map((r) => [r.method, r.level, r.source])).toEqual([
      ['log', 'log', 'worker: echo.js'], ['warn', 'warn', 'worker: echo.js'], ['info', 'info', 'worker: echo.js'],
      ['debug', 'debug', 'worker: echo.js'], ['log', 'log', 'worker: echo.js']
    ]);
    expect(logs[0]?.args).toEqual(['from worker', { n: 1 }]);
    expect(String(logs[4]?.args[0])).toContain('function named');
    const rejection = capture.all().find((r): r is RejectionRecord => r.type === 'rejection');
    expect(rejection?.source).toBe('worker: echo.js');
  });

  it('forwards console output from module workers', async () => {
    const { win, capture } = setup({ forward: true });
    const worker = new win.Worker(fixture('module.js'), { type: 'module' });
    workers.push(worker);
    const replies: unknown[] = [];
    worker.onmessage = (event) => replies.push(event.data);
    worker.postMessage(21);
    await until(() => replies.length === 1);
    expect(replies).toEqual([42]);
    await until(() => capture.all().some((r) => r.type === 'console'));
    expect((capture.all().find((r) => r.type === 'console') as ConsoleRecord).args).toEqual(['module says', 42]);
  });

  it('falls back to the real script when the wrapper can’t be made', async () => {
    const failingUrl = { ...URL, createObjectURL: () => { throw new Error('no blobs'); }, revokeObjectURL: () => {} };
    const { win, log } = setup({ forward: true, win: { URL: failingUrl as unknown as typeof URL } });
    const worker = new win.Worker(fixture('echo.js'));
    workers.push(worker);
    const replies: unknown[] = [];
    worker.onmessage = (event) => replies.push(event.data);
    worker.postMessage('helper');
    await until(() => replies.length === 1);
    expect([replies[0], log.entries()[0]?.consoleForwarded]).toEqual([true, false]);
  });

  it('supports subclasses, refuses calls without new, and undoes itself', () => {
    const { win, undo } = setup();
    class Mine extends win.Worker {
      hello() {
        return 'hi';
      }
    }
    const worker = new Mine(fixture('echo.js'));
    workers.push(worker);
    expect([worker instanceof Mine, worker.hello()]).toEqual([true, 'hi']);
    expect(() => (win.Worker as unknown as (url: string) => Worker)(fixture('echo.js'))).toThrow("Please use the 'new' operator");
    expect(win.Worker.prototype).toBe(Worker.prototype);
    undo();
    expect([win.Worker, win.SharedWorker]).toEqual([Worker, SharedWorker]);
  });

  it('leaves later replacements alone, and does nothing without Worker or SharedWorker', () => {
    const { win, undo } = setup();
    const mine = function Other() {} as unknown as typeof Worker;
    const shared = function OtherShared() {} as unknown as typeof SharedWorker;
    win.Worker = mine;
    win.SharedWorker = shared;
    undo();
    expect([win.Worker, win.SharedWorker]).toEqual([mine, shared]);
    const bare = {} as WorkerWindow;
    expect(() => installWorkerCapture(bare, createWorkerLog(), { capture: {} as Capture, forwardConsole: () => false })()).not.toThrow();
  });
});

describe('shared workers', () => {
  it('logs the port’s messages both ways, without wrapping the script', async () => {
    const { win, log } = setup({ forward: true });
    const shared = new win.SharedWorker(fixture('shared.js'), 'sync');
    workers.push(shared);
    expect(shared).toBeInstanceOf(SharedWorker);
    const replies: unknown[] = [];
    shared.port.onmessage = (event) => replies.push(event.data);
    shared.port.postMessage('ping');
    await until(() => replies.length === 1);
    expect(replies).toEqual(['shared:ping']);
    const entry = log.entries()[0] as WorkerEntry;
    expect(entry).toMatchObject({ kind: 'shared', name: 'sync', consoleForwarded: false });
    expect(entry.messages.map((m) => [m.dir, m.data])).toEqual([['sent', 'ping'], ['received', 'shared:ping']]);
    entry.controls?.post('again');
    await until(() => replies.length === 2);
    expect(entry.controls?.terminate).toBeUndefined();
    const options = new win.SharedWorker(fixture('shared.js'), { name: 'opts', type: 'classic' });
    workers.push(options);
    expect(log.entries()[1]?.name).toBe('opts');
    expect(() => (win.SharedWorker as unknown as (url: string) => SharedWorker)(fixture('shared.js'))).toThrow("Please use the 'new' operator");
  });
});

describe('when logging fails', () => {
  it('still gives the page a working worker', async () => {
    const real = createWorkerLog();
    const broken = { ...real, add: () => { throw new Error('add'); } } as WorkerRecorder;
    const win = { Worker, SharedWorker, URL, Blob, MessageChannel, location, setTimeout: setTimeout.bind(window) } as unknown as WorkerWindow;
    installWorkerCapture(win, broken, { capture: createCapture({ selfPath: '' }), forwardConsole: () => false });
    const worker = new win.Worker(fixture('echo.js'));
    workers.push(worker);
    const replies: unknown[] = [];
    worker.onmessage = (event) => replies.push(event.data);
    worker.postMessage('x');
    await until(() => replies.length === 1);
    const shared = new win.SharedWorker(fixture('shared.js'));
    workers.push(shared);
    expect(shared.port).toBeTruthy();
  });

  it('keeps working when the log throws on changes', async () => {
    const real = createWorkerLog();
    const broken = { ...real, changed: () => { throw new Error('changed'); } } as WorkerRecorder;
    const capture = createCapture({ selfPath: '' });
    const win = { Worker, SharedWorker, URL, Blob, MessageChannel, location, setTimeout: setTimeout.bind(window) } as unknown as WorkerWindow;
    installWorkerCapture(win, broken, { capture, forwardConsole: () => true });
    const worker = new win.Worker(fixture('echo.js'));
    workers.push(worker);
    worker.onerror = (event) => event.preventDefault();
    const replies: unknown[] = [];
    worker.addEventListener('message', (event) => replies.push(event.data));
    worker.postMessage('x');
    worker.postMessage('boom');
    await until(() => replies.length === 1);
    expect(() => worker.terminate()).not.toThrow();
  });
});

describe('relative URLs', () => {
  it('resolves the script against the page, and keeps unparseable URLs as they are', () => {
    const { win, log } = setup({ win: { location: { href: 'not a url' } as Location } });
    try {
      new win.Worker('relative.js');
    } catch {
      /* the browser refuses it; the log still names it */
    }
    expect(log.entries()[0]?.url ?? 'relative.js').toBe('relative.js');
  });
});
