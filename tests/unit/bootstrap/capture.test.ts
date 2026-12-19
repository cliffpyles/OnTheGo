import {
  BUFFER_LIMIT,
  cleanStack,
  consoleRecord,
  createCapture,
  installConsoleCapture,
  installErrorCapture,
  type ConsoleState
} from '../../../src/bootstrap/capture.ts';
import type { ErrorRecord, RejectionRecord, ResourceErrorRecord } from '../../../src/types.ts';

const freshState = (): ConsoleState => ({ counters: {}, timers: {} });
const noStack = () => 'STACK';

describe('cleanStack', () => {
  it('removes frames from the given script and the bare Error header', () => {
    const stack = [
      'Error',
      '    at record (https://cdn/otg/bootstrap.js:10:5)',
      '    at main (https://pen/page.js:3:1)'
    ].join('\n');
    expect(cleanStack(stack, 'https://cdn/otg/bootstrap.js')).toBe('at main (https://pen/page.js:3:1)');
  });

  it('keeps everything when no script path is known, and handles empty input', () => {
    expect(cleanStack('a\nb', '')).toBe('a\nb');
    expect(cleanStack(undefined, 'x')).toBe('');
    expect(cleanStack('', 'x')).toBe('');
  });
});

describe('createCapture', () => {
  it('assigns increasing ids and timestamps and returns copies of the buffer', () => {
    const capture = createCapture();
    const a = capture.add({ type: 'onthego', level: 'info', message: 'a' });
    const b = capture.add({ type: 'onthego', level: 'info', message: 'b' });
    expect(b.id).toBe(a.id + 1);
    expect(typeof a.time).toBe('number');
    const all = capture.all();
    all.pop();
    expect(capture.all()).toHaveLength(2);
  });

  it('keeps only the most recent records beyond the limit', () => {
    const capture = createCapture({ limit: 3 });
    for (let i = 0; i < 5; i++) capture.add({ type: 'onthego', level: 'info', message: String(i) });
    expect(capture.all().map((r) => (r as { message: string }).message)).toEqual(['2', '3', '4']);
  });

  it('uses a 1000-record default limit', () => {
    expect(BUFFER_LIMIT).toBe(1000);
  });

  it('notifies subscribers until they unsubscribe, and unsubscribing twice is harmless', () => {
    const capture = createCapture();
    const seen: number[] = [];
    const off = capture.subscribe((r) => seen.push(r.id));
    capture.add({ type: 'onthego', level: 'info', message: 'x' });
    off();
    off();
    capture.add({ type: 'onthego', level: 'info', message: 'y' });
    expect(seen).toEqual([1]);
  });

  it('isolates a failing listener and reports it', () => {
    const onListenerError = vi.fn();
    const capture = createCapture({ onListenerError });
    const after = vi.fn();
    capture.subscribe(() => {
      throw new Error('boom');
    });
    capture.subscribe(after);
    capture.add({ type: 'onthego', level: 'info', message: 'x' });
    expect(after).toHaveBeenCalledOnce();
    expect(onListenerError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }));
  });

  it('reports handling while listeners run, and inside quietly()', () => {
    const capture = createCapture();
    let during = false;
    capture.subscribe(() => {
      during = capture.isHandling();
    });
    capture.add({ type: 'onthego', level: 'info', message: 'x' });
    expect(during).toBe(true);
    expect(capture.isHandling()).toBe(false);
    expect(capture.quietly(() => capture.isHandling())).toBe(true);
    expect(() =>
      capture.quietly(() => {
        throw new Error('x');
      })
    ).toThrow();
    expect(capture.isHandling()).toBe(false);
  });

  it('cleans stacks with its own script path', () => {
    const capture = createCapture({ selfPath: 'https://cdn/b.js' });
    expect(capture.cleanStack('at x (https://cdn/b.js:1:1)\nat y (p.js:1:1)')).toBe('at y (p.js:1:1)');
  });
});

describe('consoleRecord', () => {
  it('maps methods to levels and attaches stacks only to warnings, errors and traces', () => {
    const state = freshState();
    expect(consoleRecord('log', [1], state, () => 0, noStack)).toEqual({
      type: 'console', method: 'log', level: 'log', args: [1]
    });
    expect(consoleRecord('info', [], state, () => 0, noStack)?.level).toBe('info');
    expect(consoleRecord('debug', [], state, () => 0, noStack)?.level).toBe('debug');
    expect(consoleRecord('warn', ['w'], state, () => 0, noStack)).toMatchObject({ level: 'warn', stack: 'STACK' });
    expect(consoleRecord('error', ['e'], state, () => 0, noStack)).toMatchObject({ level: 'error', stack: 'STACK' });
    expect(consoleRecord('log', ['l'], state, () => 0, noStack)?.stack).toBeUndefined();
  });

  it('shows nothing for a passing assert and prefixes a failing one, keeping format strings working', () => {
    const state = freshState();
    expect(consoleRecord('assert', [true, 'x'], state, () => 0, noStack)).toBeNull();
    expect(consoleRecord('assert', [false, 'got %s', 'y'], state, () => 0, noStack)).toMatchObject({
      level: 'error', args: ['Assertion failed: got %s', 'y']
    });
    expect(consoleRecord('assert', [0, { a: 1 }], state, () => 0, noStack)?.args).toEqual([
      'Assertion failed', { a: 1 }
    ]);
  });

  it('counts per label and resets', () => {
    const state = freshState();
    expect(consoleRecord('count', [], state, () => 0, noStack)?.args).toEqual(['default: 1']);
    expect(consoleRecord('count', ['clicks'], state, () => 0, noStack)?.args).toEqual(['clicks: 1']);
    expect(consoleRecord('count', ['clicks'], state, () => 0, noStack)?.args).toEqual(['clicks: 2']);
    expect(consoleRecord('countReset', ['clicks'], state, () => 0, noStack)).toBeNull();
    expect(consoleRecord('count', ['clicks'], state, () => 0, noStack)?.args).toEqual(['clicks: 1']);
  });

  it('measures timers and warns about missing or duplicate ones', () => {
    const state = freshState();
    let t = 100;
    const now = () => t;
    expect(consoleRecord('time', ['load'], state, now, noStack)).toBeNull();
    expect(consoleRecord('time', ['load'], state, now, noStack)).toMatchObject({
      level: 'warn', args: ["Timer 'load' already exists"]
    });
    t = 112.5;
    expect(consoleRecord('timeLog', ['load', 'step'], state, now, noStack)?.args).toEqual(['load: 12.500 ms', 'step']);
    t = 150;
    expect(consoleRecord('timeEnd', ['load', 'ignored'], state, now, noStack)?.args).toEqual(['load: 50.000 ms']);
    expect(consoleRecord('timeEnd', ['load'], state, now, noStack)).toMatchObject({
      level: 'warn', args: ["Timer 'load' does not exist"]
    });
    expect(consoleRecord('timeLog', [], state, now, noStack)?.args).toEqual(["Timer 'default' does not exist"]);
  });

  it('fills in default labels for trace and group', () => {
    const state = freshState();
    expect(consoleRecord('trace', [], state, () => 0, noStack)).toMatchObject({ args: ['console.trace'], stack: 'STACK' });
    expect(consoleRecord('trace', ['here'], state, () => 0, noStack)?.args).toEqual(['here']);
    expect(consoleRecord('group', [], state, () => 0, noStack)?.args).toEqual(['console.group']);
    expect(consoleRecord('groupCollapsed', ['g'], state, () => 0, noStack)?.args).toEqual(['g']);
  });
});

describe('installConsoleCapture', () => {
  function setup() {
    const original = { log: vi.fn(), warn: vi.fn(), count: vi.fn() };
    const target = { ...original } as unknown as Console;
    const capture = createCapture();
    const native = installConsoleCapture(target, capture, { now: () => 0, stack: () => 'S' });
    return { original, target, capture, native };
  }

  it('records each call and still calls the original with the same arguments', () => {
    const { original, target, capture } = setup();
    target.log('hello', 42);
    expect(original.log).toHaveBeenCalledWith('hello', 42);
    expect(capture.all()).toMatchObject([{ type: 'console', method: 'log', args: ['hello', 42] }]);
  });

  it('returns the original methods and skips methods the console lacks', () => {
    const { original, native } = setup();
    expect(native.log).toBe(original.log);
    expect(native.table).toBeUndefined();
  });

  it('does not record calls made while a record is being handled (no feedback loops)', () => {
    const { original, target, capture } = setup();
    capture.subscribe(() => target.log('from listener'));
    target.warn('outer');
    expect(capture.all()).toHaveLength(1);
    expect(original.log).toHaveBeenCalledWith('from listener');
  });

  it('still calls the original when building a record throws', () => {
    const { original, target, capture } = setup();
    const evil = {
      toString() {
        throw new Error('no');
      }
    };
    target.count(evil as unknown as string);
    expect(original.count).toHaveBeenCalledWith(evil);
    expect(capture.all()).toHaveLength(0);
  });

  it('uses performance.now and real stacks by default', () => {
    const target = { warn: vi.fn() } as unknown as Console;
    const capture = createCapture();
    installConsoleCapture(target, capture);
    target.warn('w');
    expect(capture.all()[0]).toMatchObject({ level: 'warn', stack: expect.any(String) });
  });
});

describe('installErrorCapture', () => {
  function setup() {
    const win = new EventTarget() as unknown as Window;
    const capture = createCapture();
    installErrorCapture(win, capture);
    return { win, capture };
  }

  it('records uncaught errors with their location', () => {
    const { win, capture } = setup();
    const error = new TypeError('bad');
    win.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught TypeError: bad', filename: 'p.js', lineno: 3, colno: 9, error }));
    expect(capture.all()[0] as ErrorRecord).toMatchObject({
      type: 'error', level: 'error', message: 'Uncaught TypeError: bad', filename: 'p.js', lineno: 3, colno: 9, error
    });
  });

  it('records failed resource loads from elements', () => {
    const { win, capture } = setup();
    const img = document.createElement('img');
    img.src = 'https://pen/missing.png';
    const event = new Event('error');
    Object.defineProperty(event, 'target', { value: img });
    win.dispatchEvent(event);
    expect(capture.all()[0] as ResourceErrorRecord).toMatchObject({
      type: 'resource-error', tag: 'img', url: 'https://pen/missing.png'
    });
  });

  it('uses href for links and an empty URL when there is none', () => {
    const { win, capture } = setup();
    for (const el of [Object.assign(document.createElement('link'), { href: 'https://pen/s.css' }), document.createElement('video')]) {
      const event = new Event('error');
      Object.defineProperty(event, 'target', { value: el });
      win.dispatchEvent(event);
    }
    expect(capture.all().map((r) => (r as ResourceErrorRecord).url)).toEqual(['https://pen/s.css', '']);
  });

  it("ignores OnTheGo's own scripts, which the loader reports itself", () => {
    const { win, capture } = setup();
    const script = document.createElement('script');
    script.setAttribute('data-onthego', 'console');
    const event = new Event('error');
    Object.defineProperty(event, 'target', { value: script });
    win.dispatchEvent(event);
    expect(capture.all()).toHaveLength(0);
  });

  it('records unhandled promise rejections', () => {
    const { win, capture } = setup();
    const event = new Event('unhandledrejection');
    Object.defineProperty(event, 'reason', { value: 'nope' });
    win.dispatchEvent(event);
    expect(capture.all()[0] as RejectionRecord).toMatchObject({ type: 'rejection', reason: 'nope' });
  });
});
