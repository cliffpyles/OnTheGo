import type { Capture, CaptureRecord, ConsoleRecord, Level, NewRecord } from '../types.ts';

export const BUFFER_LIMIT = 1000;

export interface CaptureStore extends Capture {
  /** True while records are being delivered to listeners. */
  isHandling(): boolean;
  /** Runs fn with console capture suspended (used by OnTheGo's own logging). */
  quietly<T>(fn: () => T): T;
}

/**
 * Removes frames that belong to the given script path from a stack trace,
 * and a leading bare "Error" line left by `new Error().stack` in V8.
 */
export function cleanStack(stack: unknown, selfPath: string): string {
  if (!stack) return '';
  const lines = String(stack).split('\n');
  const kept = selfPath ? lines.filter((line) => !line.includes(selfPath)) : lines;
  if (kept.length && /^Error\s*$/.test(kept[0] ?? '')) kept.shift();
  return kept.join('\n').trim();
}

export function createCapture(
  options: { limit?: number; selfPath?: string; onListenerError?: (err: unknown) => void } = {}
): CaptureStore {
  const limit = options.limit ?? BUFFER_LIMIT;
  const selfPath = options.selfPath ?? '';
  const records: CaptureRecord[] = [];
  const listeners: Array<(record: CaptureRecord) => void> = [];
  let nextId = 1;
  // While OnTheGo handles a record, console calls made by listeners pass
  // straight through instead of being captured again.
  let handling = 0;

  function add(input: NewRecord): CaptureRecord {
    const record = { ...input, id: nextId++, time: Date.now() } as CaptureRecord;
    records.push(record);
    if (records.length > limit) records.splice(0, records.length - limit);
    handling++;
    try {
      for (const listener of listeners.slice()) {
        try {
          listener(record);
        } catch (err) {
          options.onListenerError?.(err);
        }
      }
    } finally {
      handling--;
    }
    return record;
  }

  return {
    all: () => records.slice(),
    add,
    subscribe(listener) {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
    cleanStack: (stack) => cleanStack(stack, selfPath),
    isHandling: () => handling > 0,
    quietly(fn) {
      handling++;
      try {
        return fn();
      } finally {
        handling--;
      }
    }
  };
}

// ---------------------------------------------------------------------------
// Console capture
// ---------------------------------------------------------------------------

export const CONSOLE_METHODS = [
  'log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml', 'table',
  'assert', 'count', 'countReset', 'time', 'timeLog', 'timeEnd',
  'group', 'groupCollapsed', 'groupEnd', 'clear'
] as const;

const LEVEL_BY_METHOD: Partial<Record<string, Level>> = {
  info: 'info', warn: 'warn', error: 'error', debug: 'debug', assert: 'error'
};

type ConsoleDraft = Omit<ConsoleRecord, 'id' | 'time'>;

export interface ConsoleState {
  counters: Record<string, number>;
  timers: Record<string, number>;
}

function labelOf(args: unknown[]): string {
  return args.length && args[0] !== undefined ? String(args[0]) : 'default';
}

/**
 * Turns a console call into a record, keeping count/time state the way
 * browsers do. Returns null when the call shows nothing (a passing assert,
 * console.time, console.countReset).
 */
export function consoleRecord(
  method: string,
  args: unknown[],
  state: ConsoleState,
  now: () => number,
  stack: () => string
): ConsoleDraft | null {
  const record: ConsoleDraft = { type: 'console', method, level: LEVEL_BY_METHOD[method] ?? 'log', args };
  let label: string;
  switch (method) {
    case 'assert':
      if (args[0]) return null;
      record.args =
        typeof args[1] === 'string'
          ? ['Assertion failed: ' + args[1], ...args.slice(2)]
          : ['Assertion failed', ...args.slice(1)];
      break;
    case 'count':
      label = labelOf(args);
      state.counters[label] = (state.counters[label] ?? 0) + 1;
      record.args = [label + ': ' + state.counters[label]];
      break;
    case 'countReset':
      state.counters[labelOf(args)] = 0;
      return null;
    case 'time':
      label = labelOf(args);
      if (label in state.timers) {
        record.level = 'warn';
        record.args = ["Timer '" + label + "' already exists"];
        break;
      }
      state.timers[label] = now();
      return null;
    case 'timeLog':
    case 'timeEnd': {
      label = labelOf(args);
      const start = state.timers[label];
      if (start === undefined) {
        record.level = 'warn';
        record.args = ["Timer '" + label + "' does not exist"];
        break;
      }
      const text = label + ': ' + (now() - start).toFixed(3) + ' ms';
      record.args = method === 'timeLog' ? [text, ...args.slice(1)] : [text];
      if (method === 'timeEnd') delete state.timers[label];
      break;
    }
    case 'trace':
      if (!args.length) record.args = ['console.trace'];
      break;
    case 'group':
    case 'groupCollapsed':
      if (!args.length) record.args = ['console.group'];
      break;
    default:
      break;
  }
  if (method === 'trace' || record.level === 'error' || record.level === 'warn') record.stack = stack();
  return record;
}

type ConsoleFn = (...args: unknown[]) => void;

/**
 * Wraps the console methods so every call is recorded, then passed to the
 * original method. Returns the original methods.
 */
export function installConsoleCapture(
  target: Console,
  capture: CaptureStore,
  options: { now?: () => number; stack?: () => string } = {}
): Partial<Record<string, ConsoleFn>> {
  const native: Partial<Record<string, ConsoleFn>> = {};
  const state: ConsoleState = { counters: Object.create(null), timers: Object.create(null) };
  const now = options.now ?? (() => performance.now());
  const stack = options.stack ?? (() => capture.cleanStack(new Error().stack));
  const methods = target as unknown as Record<string, ConsoleFn>;

  for (const method of CONSOLE_METHODS) {
    const original = methods[method];
    if (typeof original !== 'function') continue;
    native[method] = original;
    methods[method] = function (this: unknown, ...args: unknown[]) {
      if (!capture.isHandling()) {
        let record: ConsoleDraft | null = null;
        capture.quietly(() => {
          try {
            record = consoleRecord(method, args, state, now, stack);
          } catch {
            record = null;
          }
        });
        if (record) capture.add(record);
      }
      return original.apply(target, args);
    };
  }
  return native;
}

// ---------------------------------------------------------------------------
// Error capture
// ---------------------------------------------------------------------------

/**
 * Records uncaught errors, unhandled promise rejections, and failed loads
 * of elements such as <img> and <script>. Elements marked data-onthego are
 * skipped: the loader reports its own failures.
 */
export function installErrorCapture(win: Window, capture: CaptureStore): void {
  win.addEventListener(
    'error',
    (event) => {
      const target = event.target as Element | Window | null;
      // Resource load failures reach window only in the capture phase, with
      // the element as the target.
      if (target && target !== win && (target as Element).nodeType === 1) {
        const el = target as HTMLElement & { src?: string; href?: string; currentSrc?: string };
        if (el.hasAttribute('data-onthego')) return;
        capture.add({
          type: 'resource-error',
          level: 'error',
          tag: el.tagName.toLowerCase(),
          url: el.currentSrc || el.src || el.href || ''
        });
        return;
      }
      const e = event as ErrorEvent;
      capture.add({
        type: 'error',
        level: 'error',
        message: e.message,
        filename: e.filename,
        lineno: e.lineno,
        colno: e.colno,
        error: e.error
      });
    },
    true
  );

  win.addEventListener('unhandledrejection', (event) => {
    capture.add({ type: 'rejection', level: 'error', reason: (event as PromiseRejectionEvent).reason });
  });
}
