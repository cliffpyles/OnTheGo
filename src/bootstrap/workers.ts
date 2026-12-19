/**
 * Logs the Worker and SharedWorker objects a page creates: their messages
 * both ways, their errors, and whether they were terminated. Uncaught
 * worker errors also go to the Console tool.
 *
 * Optionally (a setting in the Workers tool) dedicated workers' console
 * output is forwarded too. That needs code inside the worker, so the worker
 * is started from a small wrapper script that patches `console` and then
 * loads the real script. The wrapper is a blob: URL, so inside the worker
 * `self.location` reports it; relative URLs in `importScripts`, `fetch`,
 * and `XMLHttpRequest` are resolved against the real script instead.
 */
import type { Capture, NewRecord, Unsubscribe, WorkerConsoleRecord, WorkerEntry, WorkerLog, WorkerMessage } from '../types.ts';

/** Messages kept per worker; older ones are dropped. */
export const WORKER_MESSAGE_LIMIT = 200;
/** Console calls kept per worker; older ones are dropped. */
export const WORKER_LOG_LIMIT = 200;

type WorkerWindow = Window & typeof globalThis;

export interface WorkerRecorder extends WorkerLog {
  add(entry: Omit<WorkerEntry, 'id'>): WorkerEntry;
  changed(entry: WorkerEntry): void;
}

export function createWorkerLog(options: { onListenerError?: (err: unknown) => void } = {}): WorkerRecorder {
  const entries: WorkerEntry[] = [];
  const listeners = new Set<(entry: WorkerEntry) => void>();
  let nextId = 1;
  const notify = (entry: WorkerEntry) => {
    for (const listener of Array.from(listeners)) {
      try {
        listener(entry);
      } catch (err) {
        options.onListenerError?.(err);
      }
    }
  };
  return {
    entries: () => entries.slice(),
    subscribe(listener): Unsubscribe {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    add(init) {
      const entry = { ...init, id: nextId++ };
      entries.push(entry);
      notify(entry);
      return entry;
    },
    changed: notify
  };
}

export function addWorkerLog(log: WorkerRecorder, entry: WorkerEntry, record: WorkerConsoleRecord): void {
  entry.logs.push(record);
  entry.logTotal++;
  if (entry.logs.length > WORKER_LOG_LIMIT) entry.logs.splice(0, entry.logs.length - WORKER_LOG_LIMIT);
  log.changed(entry);
}

export function addWorkerMessage(log: WorkerRecorder, entry: WorkerEntry, message: WorkerMessage): void {
  entry.messages.push(message);
  entry.total++;
  if (entry.messages.length > WORKER_MESSAGE_LIMIT) entry.messages.splice(0, entry.messages.length - WORKER_MESSAGE_LIMIT);
  log.changed(entry);
}

/** The label console records from a worker carry. */
export function workerLabel(entry: Pick<WorkerEntry, 'kind' | 'url' | 'name'>): string {
  const file = entry.url.split(/[?#]/)[0]?.split('/').pop() || entry.url;
  return (entry.kind === 'shared' ? 'shared worker: ' : 'worker: ') + (entry.name ? entry.name + ' (' + file + ')' : file);
}

/**
 * The script a dedicated worker starts from when its console is forwarded.
 * The first message it receives carries a MessagePort for the console
 * output; it is taken before the real script's listeners can see it.
 */
export function wrapperSource(scriptUrl: string, isModule: boolean): string {
  const body = `
var target = ${JSON.stringify(scriptUrl)};
var port = null;
var queue = [];
function clean(value) {
  try { structuredClone(value); return value; } catch (e) { try { return String(value); } catch (e2) { return '[unreadable]'; } }
}
function send(message) {
  if (!port) { queue.push(message); return; }
  try { port.postMessage(message); } catch (e) { /* the page is gone */ }
}
['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'].forEach(function (method) {
  var original = console[method];
  if (typeof original !== 'function') return;
  console[method] = function () {
    send({ type: 'console', method: method, args: Array.prototype.map.call(arguments, clean) });
    return original.apply(console, arguments);
  };
});
self.addEventListener('unhandledrejection', function (event) {
  send({ type: 'rejection', reason: clean(event.reason) });
});
var nativeClose = self.close;
self.close = function () {
  send({ type: 'closed' });
  return nativeClose.apply(self, arguments);
};
self.addEventListener('message', function init(event) {
  if (!event.data || event.data.__onthego !== 1) return;
  event.stopImmediatePropagation();
  self.removeEventListener('message', init);
  port = event.ports[0];
  // The panel pings to see whether the worker's event loop is free.
  port.onmessage = function (e) {
    if (e.data && e.data.type === 'ping') send({ type: 'pong', id: e.data.id });
  };
  queue.splice(0).forEach(send);
});
function resolve(url) { try { return new URL(url, target).href; } catch (e) { return url; } }
if (self.importScripts) {
  var nativeImport = self.importScripts;
  self.importScripts = function () { return nativeImport.apply(self, Array.prototype.map.call(arguments, resolve)); };
}
if (self.fetch) {
  var nativeFetch = self.fetch;
  self.fetch = function (input, init) {
    return nativeFetch.call(self, typeof input === 'string' || input instanceof URL ? resolve(String(input)) : input, init);
  };
}
if (self.XMLHttpRequest) {
  var nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    args[1] = resolve(String(url));
    return nativeOpen.apply(this, args);
  };
}
`;
  if (!isModule) return '(function () {' + body + '\nself.importScripts(target);\n})();\n';
  // Loading a module waits, and messages that arrive meanwhile would find no listener: hold them, then replay them.
  return body + `
var held = [];
function hold(event) {
  event.stopImmediatePropagation();
  held.push(event);
}
self.addEventListener('message', hold);
try {
  await import(target);
} finally {
  self.removeEventListener('message', hold);
  held.splice(0).forEach(function (event) {
    self.dispatchEvent(new MessageEvent('message', { data: event.data, ports: event.ports, origin: event.origin, lastEventId: event.lastEventId }));
  });
}
`;
}

export interface WorkerCaptureOptions {
  /** Where uncaught worker errors (and forwarded console output) go. */
  capture: Capture;
  /** Whether new dedicated workers should have their console forwarded (read at creation). */
  forwardConsole: () => boolean;
}

/** Replaces win.Worker and win.SharedWorker with versions that log. Returns a function that undoes it. */
export function installWorkerCapture(win: WorkerWindow, log: WorkerRecorder, options: WorkerCaptureOptions): () => void {
  const undo: Array<() => void> = [];
  const resolve = (url: unknown) => {
    try {
      return new URL(String(url), win.location.href).href;
    } catch {
      return String(url);
    }
  };
  const describe = (value: unknown): string => {
    if (value && typeof value === 'object' && 'message' in value) return String((value as { message: unknown }).message);
    try {
      return typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
    } catch {
      return String(value);
    }
  };
  const safely = (fn: () => void) => {
    try {
      fn();
    } catch {
      /* never let logging break the page */
    }
  };

  function track(target: EventTarget, entry: WorkerEntry, port: EventTarget | null): void {
    const messages = port ?? target;
    messages.addEventListener('message', (event) => safely(() => {
      addWorkerMessage(log, entry, { dir: 'received', time: Date.now(), data: (event as MessageEvent).data });
    }));
    target.addEventListener('error', (event) => safely(() => {
      const e = event as ErrorEvent;
      const message = e.message || 'The worker failed to load or start';
      entry.errors.push({ time: Date.now(), message, filename: e.filename || undefined, lineno: e.lineno || undefined, colno: e.colno || undefined });
      log.changed(entry);
      options.capture.add({
        type: 'error', level: 'error', message, filename: e.filename || entry.url, lineno: e.lineno, colno: e.colno, source: workerLabel(entry)
      } as NewRecord);
    }));
  }

  function stopped(entry: WorkerEntry, state: 'terminated' | 'closed'): void {
    entry.state = state;
    entry.endedAt = Date.now();
    delete entry.controls;
    log.changed(entry);
  }

  function forwarded(entry: WorkerEntry, data: unknown, pongs: Map<number, (ms: number) => void>): void {
    const message = data as { type?: string; method?: string; args?: unknown[]; reason?: unknown; id?: number };
    const source = workerLabel(entry);
    if (message.type === 'console' && Array.isArray(message.args)) {
      const method = String(message.method);
      const level = method === 'warn' || method === 'error' || method === 'info' || method === 'debug' ? method : 'log';
      addWorkerLog(log, entry, { time: Date.now(), method, level, args: message.args });
      options.capture.add({ type: 'console', method, level, args: message.args, source } as NewRecord);
    } else if (message.type === 'rejection') {
      entry.errors.push({ time: Date.now(), message: 'Unhandled rejection: ' + describe(message.reason) });
      log.changed(entry);
      options.capture.add({ type: 'rejection', level: 'error', reason: message.reason, source } as NewRecord);
    } else if (message.type === 'closed') {
      stopped(entry, 'closed');
    } else if (message.type === 'pong') {
      const done = pongs.get(message.id as number);
      pongs.delete(message.id as number);
      done?.(0);
    }
  }

  const NativeWorker = win.Worker;
  if (typeof NativeWorker === 'function') {
    const Wrapped = function Worker(this: unknown, url: string | URL, init?: WorkerOptions) {
      if (!new.target) throw new TypeError("Failed to construct 'Worker': Please use the 'new' operator.");
      const absolute = resolve(url);
      const isModule = init?.type === 'module';
      let worker: Worker | null = null;
      let wrapped = false;
      if (options.forwardConsole()) {
        try {
          const blobUrl = win.URL.createObjectURL(new win.Blob([wrapperSource(absolute, isModule)], { type: 'text/javascript' }));
          worker = Reflect.construct(NativeWorker, [blobUrl, init], (new.target as unknown) === Wrapped ? NativeWorker : new.target) as Worker;
          wrapped = true;
          // The worker has fetched its script once it can run; a minute is plenty.
          win.setTimeout(() => win.URL.revokeObjectURL(blobUrl), 60_000);
        } catch {
          worker = null;
        }
      }
      if (!worker) worker = Reflect.construct(NativeWorker, [url, init], (new.target as unknown) === Wrapped ? NativeWorker : new.target) as Worker;
      const instance = worker;
      safely(() => {
        const entry = log.add({
          kind: 'dedicated', url: absolute, name: init?.name ?? '', type: isModule ? 'module' : 'classic', time: Date.now(),
          state: 'running', errors: [], messages: [], total: 0, consoleForwarded: wrapped, logs: [], logTotal: 0
        });
        const post = NativeWorker.prototype.postMessage;
        const terminate = NativeWorker.prototype.terminate;
        const pongs = new Map<number, (ms: number) => void>();
        const channel = wrapped ? new win.MessageChannel() : null;
        let pingId = 0;
        entry.controls = {
          post: (data) => instance.postMessage(data),
          terminate: () => instance.terminate()
        };
        if (channel) {
          entry.controls.ping = () => new Promise<number>((resolveRoundTrip) => {
            const id = ++pingId;
            const sentAt = performance.now();
            pongs.set(id, () => resolveRoundTrip(performance.now() - sentAt));
            channel.port1.postMessage({ type: 'ping', id });
          });
        }
        Object.defineProperty(instance, 'postMessage', {
          configurable: true, writable: true,
          value: function postMessage(this: Worker, ...args: unknown[]) {
            (post as (...a: unknown[]) => void).apply(this, args);
            safely(() => addWorkerMessage(log, entry, { dir: 'sent', time: Date.now(), data: args[0] }));
          }
        });
        Object.defineProperty(instance, 'terminate', {
          configurable: true, writable: true,
          value: function terminateWorker(this: Worker) {
            terminate.call(this);
            safely(() => stopped(entry, 'terminated'));
          }
        });
        track(instance, entry, null);
        if (channel) {
          channel.port1.onmessage = (event) => safely(() => forwarded(entry, event.data, pongs));
          (post as (...a: unknown[]) => void).call(instance, { __onthego: 1 }, [channel.port2]);
        }
      });
      return instance;
    } as unknown as typeof Worker;
    Wrapped.prototype = NativeWorker.prototype;
    Object.setPrototypeOf(Wrapped, NativeWorker);
    win.Worker = Wrapped;
    undo.push(() => {
      if (win.Worker === Wrapped) win.Worker = NativeWorker;
    });
  }

  const NativeShared = win.SharedWorker;
  if (typeof NativeShared === 'function') {
    // Shared workers are shared by script URL, so they are never wrapped: their console stays theirs.
    const Wrapped = function SharedWorker(this: unknown, url: string | URL, init?: string | WorkerOptions) {
      if (!new.target) throw new TypeError("Failed to construct 'SharedWorker': Please use the 'new' operator.");
      const shared = Reflect.construct(NativeShared, [url, init], (new.target as unknown) === Wrapped ? NativeShared : new.target) as SharedWorker;
      safely(() => {
        const opts = typeof init === 'string' ? { name: init } : init;
        const entry = log.add({
          kind: 'shared', url: resolve(url), name: opts?.name ?? '', type: opts?.type === 'module' ? 'module' : 'classic', time: Date.now(),
          state: 'running', errors: [], messages: [], total: 0, consoleForwarded: false, logs: [], logTotal: 0
        });
        const port = shared.port;
        const post = MessagePort.prototype.postMessage;
        entry.controls = { post: (data) => port.postMessage(data) };
        Object.defineProperty(port, 'postMessage', {
          configurable: true, writable: true,
          value: function postMessage(this: MessagePort, ...args: unknown[]) {
            (post as (...a: unknown[]) => void).apply(this, args);
            safely(() => addWorkerMessage(log, entry, { dir: 'sent', time: Date.now(), data: args[0] }));
          }
        });
        track(shared, entry, port);
      });
      return shared;
    } as unknown as typeof SharedWorker;
    Wrapped.prototype = NativeShared.prototype;
    Object.setPrototypeOf(Wrapped, NativeShared);
    win.SharedWorker = Wrapped;
    undo.push(() => {
      if (win.SharedWorker === Wrapped) win.SharedWorker = NativeShared;
    });
  }

  // Messages between the page and its service workers, one entry per script.
  let container: ServiceWorkerContainer | undefined;
  try {
    container = win.navigator.serviceWorker;
  } catch {
    container = undefined;
  }
  const serviceEntries = new Map<string, WorkerEntry>();
  const serviceEntry = (worker: ServiceWorker | null | undefined): WorkerEntry => {
    const url = worker?.scriptURL || 'unknown service worker';
    let entry = serviceEntries.get(url);
    if (!entry) {
      entry = log.add({
        kind: 'service', url, name: '', type: 'classic', time: Date.now(), state: 'running',
        errors: [], messages: [], total: 0, consoleForwarded: false, logs: [], logTotal: 0
      });
      serviceEntries.set(url, entry);
    }
    return entry;
  };
  if (container) {
    const onMessage = (event: Event) => safely(() => {
      const e = event as MessageEvent;
      addWorkerMessage(log, serviceEntry(e.source as ServiceWorker | null), { dir: 'received', time: Date.now(), data: e.data });
    });
    container.addEventListener('message', onMessage);
    undo.push(() => container?.removeEventListener('message', onMessage));
    const proto = win.ServiceWorker?.prototype;
    const nativePost = proto?.postMessage;
    if (proto && typeof nativePost === 'function') {
      const postMessage = function postMessage(this: ServiceWorker, ...args: unknown[]) {
        (nativePost as (...a: unknown[]) => void).apply(this, args);
        const worker = this;
        safely(() => addWorkerMessage(log, serviceEntry(worker), { dir: 'sent', time: Date.now(), data: args[0] }));
      };
      proto.postMessage = postMessage as ServiceWorker['postMessage'];
      undo.push(() => {
        if (proto.postMessage === (postMessage as unknown)) proto.postMessage = nativePost;
      });
    }
  }

  return () => undo.forEach((fn) => fn());
}
