/**
 * A stand-in for `window` that boot() can patch freely: its own console,
 * location, storage and event target, sharing jsdom's document.
 */
export interface FakeWindow {
  win: Window & typeof globalThis;
  /** The original console spies, kept even after boot() wraps the methods. */
  console: Record<string, ReturnType<typeof vi.fn>>;
  events: EventTarget;
  storage: Storage;
}

export function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value))
  };
}

const METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml', 'table', 'assert',
  'count', 'countReset', 'time', 'timeLog', 'timeEnd', 'group', 'groupCollapsed', 'groupEnd', 'clear'];

export function fakeWindow(options: { href?: string; storage?: Storage | 'throws' } = {}): FakeWindow {
  // OnTheGo stays off without otg.tools, so the default page asks for the console.
  const href = options.href ?? 'https://pen.example/page.html?otg.tools=console';
  const url = new URL(href);
  const events = new EventTarget();
  const fakeConsole: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of METHODS) fakeConsole[method] = vi.fn();
  const storage = options.storage === 'throws' || !options.storage ? memoryStorage() : options.storage;
  const win = {
    document,
    location: { href: url.href, search: url.search },
    console: fakeConsole,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events)
  } as unknown as Window & typeof globalThis;
  Object.defineProperty(win, 'localStorage', {
    get() {
      if (options.storage === 'throws') throw new Error('SecurityError');
      return storage;
    }
  });
  return { win, console: { ...fakeConsole }, events, storage };
}

export function fakeScript(src: string): HTMLScriptElement {
  const script = document.createElement('script');
  script.src = src;
  return script;
}
