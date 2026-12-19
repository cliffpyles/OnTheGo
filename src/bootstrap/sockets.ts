/**
 * Logs WebSocket and EventSource connections and their messages. The
 * constructors are replaced with subclasses, so `instanceof`, the static
 * constants, and the page's own listeners keep working.
 */
import type { NetworkEntry, SocketInfo, SocketMessage } from '../types.ts';
import type { NetworkRecorder } from './network.ts';

/** Messages kept per connection; older ones are dropped. */
export const MESSAGE_LIMIT = 500;
/** Characters of text kept per message. */
export const MESSAGE_TEXT_LIMIT = 32 * 1024;

type SocketWindow = Window & typeof globalThis;

/** What a message's data looks like in the log, without reading binary data. */
export function describeData(data: unknown): Pick<SocketMessage, 'text' | 'size' | 'truncated' | 'note'> {
  if (typeof data === 'string') {
    const truncated = data.length > MESSAGE_TEXT_LIMIT;
    return { text: truncated ? data.slice(0, MESSAGE_TEXT_LIMIT) : data, size: new TextEncoder().encode(data).length, truncated };
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) return { text: null, size: data.size, truncated: false, note: 'Blob' };
  if (data instanceof ArrayBuffer) return { text: null, size: data.byteLength, truncated: false, note: 'ArrayBuffer' };
  if (ArrayBuffer.isView(data)) return { text: null, size: data.byteLength, truncated: false, note: data.constructor.name };
  return { text: String(data), size: null, truncated: false };
}

/** Adds a message to a connection's entry, dropping the oldest beyond the limit. */
export function addMessage(log: NetworkRecorder, entry: NetworkEntry, message: SocketMessage): void {
  const info = entry.socket as SocketInfo;
  info.messages.push(message);
  info.total++;
  if (info.messages.length > MESSAGE_LIMIT) info.messages.splice(0, info.messages.length - MESSAGE_LIMIT);
  log.update(entry, {});
}

function newSocketEntry(win: SocketWindow, kind: 'websocket' | 'eventsource', url: string) {
  return {
    kind, method: 'GET', url, time: Date.now(), start: win.performance.now(), requestHeaders: [], requestBody: null,
    socket: { protocol: '', messages: [], total: 0 } as SocketInfo
  };
}

/** Wraps a callback so a logging failure never reaches the page. */
function safely<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  return (...args) => {
    try {
      fn(...args);
    } catch {
      /* never let logging break the page */
    }
  };
}

/** Replaces win.WebSocket with a subclass that logs. Returns a function that undoes it. */
export function installWebSocketCapture(win: SocketWindow, log: NetworkRecorder): () => void {
  const Native = win.WebSocket;
  if (typeof Native !== 'function') return () => {};
  const entries = new WeakMap<WebSocket, NetworkEntry>();
  const perf = () => win.performance.now();

  class WebSocket extends Native {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      const entry = log.start(newSocketEntry(win, 'websocket', this.url));
      entries.set(this, entry);
      const socket = entry.socket as SocketInfo;
      socket.controls = { send: (text) => this.send(text), close: () => this.close() };
      this.addEventListener('open', safely(() => {
        socket.protocol = this.protocol;
        log.update(entry, { status: 101, statusText: 'Switching Protocols', headersAt: perf() });
      }));
      this.addEventListener('message', safely((event: MessageEvent) => {
        addMessage(log, entry, { dir: 'received', time: Date.now(), ...describeData(event.data) });
      }));
      this.addEventListener('error', safely(() => {
        log.update(entry, { state: 'error', error: 'The connection failed or was closed with an error' });
      }));
      this.addEventListener('close', safely((event: CloseEvent) => {
        socket.closed = { code: event.code, reason: event.reason, clean: event.wasClean };
        delete socket.controls;
        log.update(entry, { state: entry.state === 'error' ? 'error' : 'done', endAt: perf() });
      }));
    }

    override send(data: Parameters<InstanceType<typeof Native>['send']>[0]): void {
      super.send(data);
      const entry = entries.get(this);
      if (entry) safely(() => addMessage(log, entry, { dir: 'sent', time: Date.now(), ...describeData(data) }))();
    }
  }

  win.WebSocket = WebSocket as typeof win.WebSocket;
  return () => {
    if (win.WebSocket === (WebSocket as typeof win.WebSocket)) win.WebSocket = Native;
  };
}

const EVENT_SOURCE_OWN_TYPES = new Set(['open', 'error']);

/** Replaces win.EventSource with a subclass that logs. Returns a function that undoes it. */
export function installEventSourceCapture(win: SocketWindow, log: NetworkRecorder): () => void {
  const Native = win.EventSource;
  if (typeof Native !== 'function') return () => {};
  const perf = () => win.performance.now();
  const watchers = new WeakMap<EventSource, (type: string) => void>();
  const entries = new WeakMap<EventSource, NetworkEntry>();

  class EventSource extends Native {
    constructor(url: string | URL, init?: EventSourceInit) {
      super(url, init);
      const entry = log.start(newSocketEntry(win, 'eventsource', this.url));
      entries.set(this, entry);
      const socket = entry.socket as SocketInfo;
      socket.controls = { close: () => this.close() };
      const watched = new Set<string>();
      const watch = (type: string) => {
        if (watched.has(type) || EVENT_SOURCE_OWN_TYPES.has(type)) return;
        watched.add(type);
        // Added with the native method, so this doesn't loop back through watch().
        nativeAdd.call(this, type, safely((event: Event) => {
          const message = event as MessageEvent;
          addMessage(log, entry, {
            dir: 'received', time: Date.now(), ...describeData(message.data),
            event: type === 'message' ? undefined : type, lastEventId: message.lastEventId || undefined
          });
        }));
      };
      watchers.set(this, watch);
      // Named events only arrive for types someone listens to, so they are watched as the page adds listeners.
      watch('message');
      nativeAdd.call(this, 'open', safely(() => {
        log.update(entry, { status: 200, statusText: 'OK', headersAt: entry.headersAt ?? perf(), state: 'pending', error: undefined });
      }));
      nativeAdd.call(this, 'error', safely(() => {
        if (this.readyState === Native.CLOSED) {
          socket.closed = {};
          delete socket.controls;
          log.update(entry, { state: 'error', error: 'The connection failed', endAt: perf() });
        } else {
          log.update(entry, { error: 'The connection dropped; the browser is reconnecting' });
        }
      }));
    }

    override close(): void {
      const wasOpen = this.readyState !== Native.CLOSED;
      super.close();
      if (!wasOpen) return;
      const entry = entries.get(this) as NetworkEntry;
      safely(() => {
        const socket = entry.socket as SocketInfo;
        socket.closed = { reason: 'Closed by the page' };
        delete socket.controls;
        log.update(entry, { state: 'done', endAt: perf() });
      })();
    }
  }

  // Defined outside the class body: the DOM typings' overloads can't be overridden as a method.
  const nativeAdd = Native.prototype.addEventListener as (this: EventSource, ...args: unknown[]) => void;
  Object.defineProperty(EventSource.prototype, 'addEventListener', {
    configurable: true,
    writable: true,
    value: function addEventListener(this: EventSource, type: string, ...rest: unknown[]) {
      safely(() => watchers.get(this)?.(String(type)))();
      return nativeAdd.call(this, type, ...rest);
    }
  });

  win.EventSource = EventSource as typeof win.EventSource;
  return () => {
    if (win.EventSource === (EventSource as typeof win.EventSource)) win.EventSource = Native;
  };
}

/** Starts logging WebSocket and EventSource connections. */
export function installSocketCapture(win: SocketWindow, log: NetworkRecorder): () => void {
  const undoWs = installWebSocketCapture(win, log);
  const undoEs = installEventSourceCapture(win, log);
  return () => {
    undoWs();
    undoEs();
  };
}
