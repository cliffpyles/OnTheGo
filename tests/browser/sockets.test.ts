import { createNetworkLog, type NetworkRecorder } from '../../src/bootstrap/network.ts';
import {
  describeData, installEventSourceCapture, installSocketCapture, installWebSocketCapture, MESSAGE_LIMIT, MESSAGE_TEXT_LIMIT
} from '../../src/bootstrap/sockets.ts';

type SocketWindow = Window & typeof globalThis;

/** Stands in for the browser's WebSocket: no network, events fired by the test. */
class FakeWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  url: string;
  protocol = '';
  readyState = 0;
  sent: unknown[] = [];
  protocols?: string | string[];
  constructor(url: string | URL, protocols?: string | string[]) {
    super();
    this.protocols = protocols;
    this.url = new URL(String(url), 'wss://socket.example/').href;
  }
  send(data: unknown) {
    if (this.readyState !== 1) throw new DOMException('Still in CONNECTING state.', 'InvalidStateError');
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event('close'), { code: 1000, reason: 'bye', wasClean: true }));
  }
  open(protocol = 'chat') {
    this.readyState = 1;
    this.protocol = protocol;
    this.dispatchEvent(new Event('open'));
  }
  receive(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

/** Stands in for the browser's EventSource. */
class FakeEventSource extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  url: string;
  readyState = 0;
  constructor(url: string | URL) {
    super();
    this.url = new URL(String(url), 'https://pen.example/').href;
  }
  close() {
    this.readyState = 2;
  }
  emit(type: string, data: string, lastEventId = '') {
    this.dispatchEvent(new MessageEvent(type, { data, lastEventId }));
  }
}

function setup() {
  const win = { WebSocket: FakeWebSocket, EventSource: FakeEventSource, performance } as unknown as SocketWindow;
  const log = createNetworkLog();
  const undo = installSocketCapture(win, log);
  return { win, log, undo };
}
const only = (log: NetworkRecorder) => log.entries()[0]!;

describe('describeData', () => {
  it('keeps text, and describes binary data without reading it', () => {
    expect(describeData('héllo')).toEqual({ text: 'héllo', size: 6, truncated: false });
    const long = describeData('x'.repeat(MESSAGE_TEXT_LIMIT + 5));
    expect([long.text?.length, long.truncated, long.size]).toEqual([MESSAGE_TEXT_LIMIT, true, MESSAGE_TEXT_LIMIT + 5]);
    expect(describeData(new Blob(['abc']))).toEqual({ text: null, size: 3, truncated: false, note: 'Blob' });
    expect(describeData(new ArrayBuffer(4))).toEqual({ text: null, size: 4, truncated: false, note: 'ArrayBuffer' });
    expect(describeData(new Uint16Array(2))).toEqual({ text: null, size: 4, truncated: false, note: 'Uint16Array' });
    expect(describeData(12)).toEqual({ text: '12', size: null, truncated: false });
  });
});

describe('WebSocket capture', () => {
  it('logs the connection, its messages both ways, and how it closed', () => {
    const { win, log } = setup();
    const ws = new win.WebSocket('/live', ['chat']) as unknown as FakeWebSocket;
    expect(ws).toBeInstanceOf(FakeWebSocket);
    expect(ws).toBeInstanceOf(win.WebSocket);
    expect(win.WebSocket.OPEN).toBe(1);
    expect(ws.protocols).toEqual(['chat']);
    expect(only(log)).toMatchObject({ kind: 'websocket', url: 'wss://socket.example/live', state: 'pending', socket: { total: 0 } });
    expect(() => ws.send('too early')).toThrow('CONNECTING');
    ws.open();
    expect(only(log)).toMatchObject({ status: 101, socket: { protocol: 'chat' } });
    ws.send('ping');
    ws.receive('pong');
    ws.receive(new ArrayBuffer(8));
    expect(ws.sent).toEqual(['ping']);
    expect(only(log).socket?.messages.map((m) => [m.dir, m.text, m.note])).toEqual([
      ['sent', 'ping', undefined], ['received', 'pong', undefined], ['received', null, 'ArrayBuffer']
    ]);
    ws.close();
    expect(only(log)).toMatchObject({ state: 'done', socket: { closed: { code: 1000, reason: 'bye', clean: true } } });
    expect(only(log).socket?.controls).toBeUndefined();
  });

  it('lets the panel send and close while the connection is open', () => {
    const { win, log } = setup();
    const ws = new win.WebSocket('wss://socket.example/a') as unknown as FakeWebSocket;
    ws.open();
    only(log).socket?.controls?.send?.('from the panel');
    expect(ws.sent).toEqual(['from the panel']);
    only(log).socket?.controls?.close();
    expect(ws.readyState).toBe(3);
  });

  it('marks failed connections, and keeps only the newest messages', () => {
    const { win, log } = setup();
    const ws = new win.WebSocket('wss://socket.example/b') as unknown as FakeWebSocket;
    ws.open();
    for (let i = 0; i < MESSAGE_LIMIT + 3; i++) ws.receive(String(i));
    expect([only(log).socket?.messages.length, only(log).socket?.total, only(log).socket?.messages[0]?.text]).toEqual([MESSAGE_LIMIT, MESSAGE_LIMIT + 3, '3']);
    ws.dispatchEvent(new Event('error'));
    ws.dispatchEvent(Object.assign(new Event('close'), { code: 1006, reason: '', wasClean: false }));
    expect(only(log)).toMatchObject({ state: 'error', socket: { closed: { code: 1006, clean: false } } });
  });

  it('undoes itself, and does nothing without WebSocket', () => {
    const { win, undo } = setup();
    undo();
    expect(win.WebSocket).toBe(FakeWebSocket);
    expect(() => installWebSocketCapture({} as SocketWindow, createNetworkLog())()).not.toThrow();
    // Leaves a WebSocket someone else installed later alone.
    const other = setup();
    const replacement = class extends FakeWebSocket {};
    other.win.WebSocket = replacement as unknown as typeof WebSocket;
    other.undo();
    expect(other.win.WebSocket).toBe(replacement);
  });

  it('never lets a logging failure reach the page', () => {
    const real = createNetworkLog();
    const broken = { ...real, update: () => { throw new Error('update'); } } as NetworkRecorder;
    const win = { WebSocket: FakeWebSocket, EventSource: FakeEventSource, performance } as unknown as SocketWindow;
    installSocketCapture(win, broken);
    const ws = new win.WebSocket('wss://socket.example/c') as unknown as FakeWebSocket;
    expect(() => {
      ws.open();
      ws.send('x');
      ws.receive('y');
      ws.dispatchEvent(new Event('error'));
      ws.close();
    }).not.toThrow();
    expect(ws.sent).toEqual(['x']);
    const es = new win.EventSource('/s') as unknown as FakeEventSource;
    expect(() => {
      es.addEventListener('tick', () => {});
      es.emit('tick', '1');
      es.dispatchEvent(new Event('open'));
      es.dispatchEvent(new Event('error'));
      es.close();
    }).not.toThrow();
  });
});

describe('EventSource capture', () => {
  it('logs the connection and its messages, including named events the page listens for', () => {
    const { win, log } = setup();
    const es = new win.EventSource('/stream') as unknown as FakeEventSource;
    expect(es).toBeInstanceOf(FakeEventSource);
    expect(only(log)).toMatchObject({ kind: 'eventsource', url: 'https://pen.example/stream', state: 'pending' });
    es.readyState = 1;
    es.dispatchEvent(new Event('open'));
    expect(only(log)).toMatchObject({ status: 200 });
    const seen: string[] = [];
    es.addEventListener('price', (e) => seen.push((e as MessageEvent).data));
    es.addEventListener('price', () => {});
    es.addEventListener('open', () => {});
    es.emit('message', 'hello', '1');
    es.emit('price', '42');
    es.emit('unwatched', 'nobody listens');
    expect(seen).toEqual(['42']);
    expect(only(log).socket?.messages.map((m) => [m.event, m.text, m.lastEventId])).toEqual([
      [undefined, 'hello', '1'], ['price', '42', undefined]
    ]);
  });

  it('notes reconnects, marks failures, and records closing', () => {
    const { win, log } = setup();
    const es = new win.EventSource('/a') as unknown as FakeEventSource;
    es.dispatchEvent(new Event('error'));
    expect(only(log)).toMatchObject({ state: 'pending', error: 'The connection dropped; the browser is reconnecting' });
    es.dispatchEvent(new Event('open'));
    expect(only(log).error).toBeUndefined();
    es.readyState = 2;
    es.dispatchEvent(new Event('error'));
    expect(only(log)).toMatchObject({ state: 'error', error: 'The connection failed' });
    es.close();
    expect(only(log).state).toBe('error');

    const second = new win.EventSource('/b') as unknown as FakeEventSource;
    log.entries()[1]?.socket?.controls?.close();
    expect(second.readyState).toBe(2);
    expect(log.entries()[1]).toMatchObject({ state: 'done', socket: { closed: { reason: 'Closed by the page' } } });
  });

  it('undoes itself, and does nothing without EventSource', () => {
    const { win, undo } = setup();
    undo();
    expect(win.EventSource).toBe(FakeEventSource);
    expect(() => installEventSourceCapture({} as SocketWindow, createNetworkLog())()).not.toThrow();
    const other = setup();
    const replacement = class extends FakeEventSource {};
    other.win.EventSource = replacement as unknown as typeof EventSource;
    other.undo();
    expect(other.win.EventSource).toBe(replacement);
  });

  it('works with the browser’s real classes', () => {
    const win = { WebSocket, EventSource, performance } as unknown as SocketWindow;
    const log = createNetworkLog();
    const undo = installSocketCapture(win, log);
    const es = new win.EventSource('/no-such-stream');
    const ws = new win.WebSocket('ws://127.0.0.1:9/');
    expect([es instanceof EventSource, ws instanceof WebSocket]).toEqual([true, true]);
    expect(log.entries().map((e) => e.kind)).toEqual(['eventsource', 'websocket']);
    es.close();
    ws.close();
    undo();
  });
});
