import { createConsoleView, HISTORY_LIMIT, MAX_ROWS, type ConsoleView } from '../../src/tools/console/view.ts';
import { createPreservation, STORAGE_KEY, toPreserved, type Preservation } from '../../src/tools/console/preserve.ts';
import type { NewRecord } from '../../src/types.ts';
import { destroyAllUi, setupUi, type UiHarness } from '../helpers/setup-ui.ts';

afterEach(() => {
  destroyAllUi();
  localStorage.clear();
  delete (globalThis as Record<string, unknown>).__otgValue;
});

interface ConsoleHarness extends UiHarness {
  view: ConsoleView;
  panel: HTMLElement;
  add(record: NewRecord): void;
  rows(): HTMLElement[];
  texts(): string[];
  input: HTMLTextAreaElement;
  key(key: string, init?: KeyboardEventInit): KeyboardEvent;
}

interface SetupOptions {
  before?: NonNullable<Parameters<typeof setupUi>[0]>['before'];
  /** Gives the view a Preserve log toggle; true starts with it on. */
  preserve?: boolean;
}

function setupConsole(options: SetupOptions = {}): ConsoleHarness & { preservation?: Preservation } {
  const harness = setupUi({ before: options.before });
  let view!: ConsoleView;
  let preservation: Preservation | undefined;
  harness.otg.register({
    id: 'console',
    install(ctx) {
      if (options.preserve === undefined) return;
      ctx.settings.set('preserve', options.preserve);
      preservation = createPreservation({ storage: () => sessionStorage, settings: ctx.settings, url: 'https://x.test/a', startedAt: 1 });
    },
    mount: (container, ctx) => (view = createConsoleView(container, ctx, preservation))
  });
  harness.ui.open();
  const panel = harness.ui.root.querySelector('.panel[data-tool="console"]') as HTMLElement;
  const input = panel.querySelector('.con-input') as HTMLTextAreaElement;
  return {
    ...harness,
    preservation,
    view,
    panel,
    input,
    add: (record) => void harness.otg.capture.add(record),
    rows: () => Array.from(panel.querySelectorAll<HTMLElement>('.con-row')),
    texts: () => Array.from(panel.querySelectorAll<HTMLElement>('.con-row .con-msg')).map((m) => m.textContent ?? ''),
    key(key, init = {}) {
      const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...init });
      input.dispatchEvent(event);
      return event;
    }
  };
}

const log = (...args: unknown[]): NewRecord => ({ type: 'console', method: 'log', level: 'log', args });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('rendering captured records', () => {
  it('shows records captured before it mounted, then new ones as they arrive', () => {
    const c = setupConsole({ before: (otg) => otg.capture.add(log('early')) });
    expect(c.texts()).toEqual(['early']);
    c.add(log('later', 2));
    expect(c.texts()).toEqual(['early', 'later2']);
  });

  it('styles each level with its icon, and counts levels on the filter chips', () => {
    const c = setupConsole();
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      c.add({ type: 'console', method: level, level, args: [level] });
    }
    c.add({ type: 'console', method: 'error', level: 'error', args: ['again'] });
    expect(c.rows().map((r) => [r.dataset.level, r.querySelector('.con-icon')?.textContent])).toEqual([
      ['log', ''], ['info', 'ℹ'], ['warn', '⚠'], ['error', '✕'], ['debug', '·'], ['error', '✕']
    ]);
    const count = (level: string) => c.panel.querySelector(`.con-chip[data-level="${level}"] .n`)?.textContent;
    expect([count('error'), count('warn'), count('log'), count('all')]).toEqual(['2', '1', '1', '']);
  });

  it('shows stacks for warnings and errors in a collapsed section', () => {
    const c = setupConsole();
    c.add({ type: 'console', method: 'warn', level: 'warn', args: ['w'], stack: 'at f (x.js:1:1)' });
    const details = c.panel.querySelector('.con-stack') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.querySelector('pre')?.textContent).toBe('at f (x.js:1:1)');
  });

  it('nests grouped messages, open or collapsed, and returns to the top after groupEnd', () => {
    const c = setupConsole();
    c.add({ type: 'console', method: 'group', level: 'log', args: ['Outer'] });
    c.add(log('inside'));
    c.add({ type: 'console', method: 'groupCollapsed', level: 'log', args: ['Inner'] });
    c.add(log('deep'));
    c.add({ type: 'console', method: 'groupEnd', level: 'log', args: [] });
    c.add({ type: 'console', method: 'groupEnd', level: 'log', args: [] });
    c.add(log('after'));
    const groups = c.panel.querySelectorAll<HTMLDetailsElement>('.con-group');
    expect(Array.from(groups).map((g) => [g.querySelector('summary')?.textContent, g.open])).toEqual([['Outer', true], ['Inner', false]]);
    expect(groups[1]?.querySelector('.con-row')?.textContent).toContain('deep');
    const list = c.panel.querySelector('.con-list') as HTMLElement;
    expect(list.lastElementChild?.textContent).toContain('after');
  });

  it('renders console.table with index, columns, and a Value column for primitives', () => {
    const c = setupConsole();
    c.add({ type: 'console', method: 'table', level: 'log', args: [[{ id: 1, name: 'a' }, { id: 2, extra: true }, 'plain']] });
    const table = c.panel.querySelector('.con-table') as HTMLTableElement;
    const header = Array.from(table.rows[0]?.cells ?? []).map((cell) => cell.textContent);
    expect(header).toEqual(['(index)', 'id', 'name', 'extra', 'Value']);
    expect(Array.from(table.rows[3]?.cells ?? []).map((cell) => cell.textContent)).toEqual(['2', '', '', '', '"plain"']);
  });

  it('limits console.table to the requested columns, and falls back for non-objects', () => {
    const c = setupConsole();
    c.add({ type: 'console', method: 'table', level: 'log', args: [{ r1: { a: 1, b: 2 } }, ['b']] });
    const header = Array.from(c.panel.querySelector('.con-table')?.querySelectorAll('th') ?? []).map((th) => th.textContent);
    expect(header).toEqual(['(index)', 'b']);
    c.add({ type: 'console', method: 'table', level: 'log', args: ['not tabular'] });
    expect(c.texts().at(-1)).toBe('not tabular');
  });

  it('expands console.dir output', () => {
    const c = setupConsole();
    c.add({ type: 'console', method: 'dir', level: 'log', args: [{ a: 1 }] });
    c.add({ type: 'console', method: 'dirxml', level: 'log', args: [{ b: 1 }] });
    const trees = c.panel.querySelectorAll('.con-row .i-tree');
    expect(trees[0]?.classList.contains('i-open')).toBe(true);
    expect(trees[1]?.classList.contains('i-open')).toBe(false);
  });

  it('clears when the page calls console.clear', () => {
    const c = setupConsole();
    c.add(log('old'));
    c.add({ type: 'console', method: 'clear', level: 'log', args: [] });
    expect(c.texts()).toEqual(['Console was cleared']);
  });

  it('shows uncaught errors with their location and stack', () => {
    const c = setupConsole();
    const error = new TypeError('bad thing');
    error.stack = 'TypeError: bad thing\n    at run (https://pen/app.js:4:2)';
    c.add({ type: 'error', level: 'error', message: 'Uncaught TypeError: bad thing', filename: 'https://pen/app.js', lineno: 4, colno: 2, error });
    c.add({ type: 'error', level: 'error', message: 'Script error.' });
    expect(c.texts()[0]).toContain('Uncaught TypeError: bad thing');
    expect(c.rows()[0]?.querySelector('.con-src')?.textContent).toBe('app.js:4:2');
    expect(c.rows()[0]?.querySelector('.con-stack pre')?.textContent).toBe('at run (https://pen/app.js:4:2)');
    expect(c.texts()[1]).toBe('Uncaught Script error.');
  });

  it('shows unhandled rejections for errors and other values', () => {
    const c = setupConsole();
    c.add({ type: 'rejection', level: 'error', reason: new Error('nope') });
    c.add({ type: 'rejection', level: 'error', reason: { code: 7 } });
    expect(c.texts()[0]).toContain('Uncaught (in promise) Error: nope');
    expect(c.texts()[1]).toBe('Uncaught (in promise) {code: 7}');
  });

  it('shows failed resource loads and OnTheGo notices', () => {
    const c = setupConsole();
    c.add({ type: 'resource-error', level: 'error', tag: 'img', url: 'https://pen/x.png' });
    c.add({ type: 'resource-error', level: 'error', tag: 'script', url: '' });
    c.add({ type: 'onthego', level: 'warn', message: 'careful' });
    c.add({ type: 'onthego', level: 'error', message: 'broken' });
    c.add({ type: 'onthego', level: 'info', message: 'fyi' });
    expect(c.texts()).toEqual([
      'Failed to load <img> https://pen/x.png',
      'Failed to load <script> (no URL)',
      'OnTheGo: careful',
      'OnTheGo: broken',
      'OnTheGo: fyi'
    ]);
    expect(c.rows().slice(2).map((r) => r.dataset.level)).toEqual(['warn', 'error', 'info']);
  });

  it(`keeps at most ${MAX_ROWS} rows`, () => {
    const c = setupConsole();
    c.add({ type: 'console', method: 'group', level: 'log', args: ['g'] });
    c.add(log('in group'));
    c.add({ type: 'console', method: 'groupEnd', level: 'log', args: [] });
    for (let i = 0; i < MAX_ROWS + 5; i++) c.add(log('row ' + i));
    expect(c.rows().length).toBeLessThanOrEqual(MAX_ROWS);
    expect(c.panel.querySelector('.con-group')).toBeNull();
    expect(c.texts().at(-1)).toBe('row ' + (MAX_ROWS + 4));
  });
});

describe('filtering and clearing', () => {
  it('filters by level and by text, case-insensitively', () => {
    const c = setupConsole();
    c.add(log('Apple'));
    c.add({ type: 'console', method: 'error', level: 'error', args: ['apple pie failed'] });
    c.add(log('banana'));
    const visible = () => c.rows().filter((r) => !r.classList.contains('filtered')).map((r) => r.textContent?.trim());
    (c.panel.querySelector('.con-chip[data-level="error"]') as HTMLElement).click();
    expect(visible()).toEqual(['✕apple pie failed']);
    expect(c.panel.querySelector('.con-chip[data-level="error"]')?.getAttribute('aria-pressed')).toBe('true');
    (c.panel.querySelector('.con-chip[data-level="all"]') as HTMLElement).click();
    const filter = c.panel.querySelector('.con-filter') as HTMLInputElement;
    filter.value = '  APPLE ';
    filter.dispatchEvent(new Event('input'));
    expect(visible()).toHaveLength(2);
    c.add(log('pineapple'));
    expect(visible()).toHaveLength(3);
  });

  it('clears on demand and does not bring old records back', () => {
    const c = setupConsole();
    c.add(log('old'));
    (c.panel.querySelector('.con-clear') as HTMLElement).click();
    expect(c.rows()).toHaveLength(0);
    c.add(log('new'));
    expect(c.texts()).toEqual(['new']);
  });

  it('clears an empty console without error', () => {
    const c = setupConsole();
    expect(() => (c.panel.querySelector('.con-clear') as HTMLElement).click()).not.toThrow();
  });
});

describe('scrolling', () => {
  it('follows new output while at the bottom, and stays put after the user scrolls up', () => {
    const c = setupConsole();
    const list = c.panel.querySelector('.con-list') as HTMLElement;
    for (let i = 0; i < 60; i++) c.add(log('line ' + i));
    expect(list.scrollHeight - list.scrollTop - list.clientHeight).toBeLessThan(2);
    list.scrollTop = 0;
    c.add(log('more'));
    expect(list.scrollTop).toBe(0);
    c.view.show();
    expect(list.scrollHeight - list.scrollTop - list.clientHeight).toBeLessThan(2);
  });
});

describe('the prompt', () => {
  it('runs code with the Run button and shows input and result', () => {
    const c = setupConsole();
    c.input.value = '6 * 7';
    (c.panel.querySelector('.con-run') as HTMLElement).click();
    expect(c.texts()).toEqual(['6 * 7', '42']);
    expect(c.rows().map((r) => r.querySelector('.con-icon')?.textContent)).toEqual(['›', '‹']);
    expect(c.input.value).toBe('');
  });

  it('runs on Enter, but not Shift+Enter, not mid-composition, and not while brackets are open', () => {
    const c = setupConsole();
    c.input.value = 'function f() {';
    expect(c.key('Enter').defaultPrevented).toBe(false);
    c.input.value = '1 + 1';
    expect(c.key('Enter', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(c.key('Enter', { isComposing: true }).defaultPrevented).toBe(false);
    expect(c.rows()).toHaveLength(0);
    expect(c.key('Enter').defaultPrevented).toBe(true);
    expect(c.texts()).toEqual(['1 + 1', '2']);
  });

  it('ignores blank input', () => {
    const c = setupConsole();
    c.view.run('   ');
    expect(c.rows()).toHaveLength(0);
  });

  it('shows thrown errors and non-error throws', () => {
    const c = setupConsole();
    c.view.run('undefinedThing.x');
    c.view.run('throw {code: 1}');
    expect(c.texts()[1]).toContain('Uncaught ReferenceError: undefinedThing is not defined');
    expect(c.texts()[3]).toBe('Uncaught {code: 1}');
  });

  it('shows awaited values without the wrapper promise', async () => {
    const c = setupConsole();
    c.view.run('await new Promise((r) => setTimeout(() => r("done"), 5))');
    await new Promise((r) => setTimeout(r, 20));
    expect(c.texts()).toEqual(['await new Promise((r) => setTimeout(() => r("done"), 5))', '"done"']);
    c.view.run('await Promise.reject(new Error("late"))');
    await tick();
    await tick();
    expect(c.texts().at(-1)).toContain('Uncaught Error: late');
  });

  it('shows a promise, then what it settled to', async () => {
    const c = setupConsole();
    c.view.run('Promise.resolve(5)');
    c.view.run('Promise.reject("why")');
    await tick();
    await tick();
    expect(c.texts()).toEqual(expect.arrayContaining(['Promise resolved: 5', 'Promise rejected: "why"']));
  });

  it('keeps variables declared with var between runs', () => {
    const c = setupConsole();
    c.view.run('var __otgValue = 10');
    c.view.run('__otgValue + 1');
    expect(c.texts().at(-1)).toBe('11');
  });

  it('logs from evaluated code appear between the input and the result', () => {
    const c = setupConsole();
    c.view.run('globalThis.__otgValue = 1; "x"');
    expect(c.texts()).toEqual(['globalThis.__otgValue = 1; "x"', '"x"']);
  });
});

describe('history', () => {
  it('recalls earlier entries with the arrow keys and restores the draft', () => {
    const c = setupConsole();
    c.view.run('1');
    c.view.run('2');
    c.input.value = 'draft';
    expect(c.key('ArrowDown').defaultPrevented).toBe(false);
    c.key('ArrowUp');
    expect(c.input.value).toBe('2');
    c.key('ArrowUp');
    c.key('ArrowUp');
    expect(c.input.value).toBe('1');
    c.key('ArrowDown');
    expect(c.input.value).toBe('2');
    c.key('ArrowDown');
    expect(c.input.value).toBe('draft');
  });

  it('leaves the arrows alone inside multi-line input and with no history', () => {
    const c = setupConsole();
    expect(c.key('ArrowUp').defaultPrevented).toBe(false);
    c.view.run('1');
    c.input.value = 'a\nb';
    c.input.setSelectionRange(3, 3);
    expect(c.key('ArrowUp').defaultPrevented).toBe(false);
    c.input.setSelectionRange(0, 0);
    expect(c.key('ArrowDown').defaultPrevented).toBe(false);
  });

  it('saves history, skips repeats, and keeps the newest entries', () => {
    const c = setupConsole();
    c.view.run('same');
    c.view.run('same');
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) c.view.run(String(i));
    const saved = JSON.parse(c.fake.storage.getItem('onthego:tool:console:history') as string) as string[];
    expect(saved).toHaveLength(HISTORY_LIMIT);
    expect(saved.at(-1)).toBe(String(HISTORY_LIMIT + 4));
    expect(saved).not.toContain('same');
  });

  it('loads saved history', () => {
    const c = setupConsole({ before: (otg) => otg.settings('tool:console').set('history', ['saved()']) });
    c.key('ArrowUp');
    expect(c.input.value).toBe('saved()');
  });
});

describe('lifecycle', () => {
  it('stops rendering after destroy', () => {
    const c = setupConsole();
    c.view.destroy();
    c.add(log('ignored'));
    expect(c.panel.textContent).toBe('');
  });

  it('grows the input as lines are added', () => {
    const c = setupConsole();
    const start = c.input.getBoundingClientRect().height;
    c.input.value = 'a\nb\nc\nd';
    c.input.dispatchEvent(new Event('input'));
    expect(c.input.getBoundingClientRect().height).toBeGreaterThan(start);
  });
});

describe('records from workers', () => {
  it('labels console output, errors, and rejections with where they came from', () => {
    const c = setupConsole();
    c.add({ type: 'console', method: 'log', level: 'log', args: ['hi'], source: 'worker: w.js' });
    c.add({ type: 'error', level: 'error', message: 'boom', filename: 'https://x.example/w.js', lineno: 2, source: 'worker: w.js' });
    c.add({ type: 'rejection', level: 'error', reason: 'nope', source: 'worker: w.js' });
    expect(Array.from(c.panel.querySelectorAll('.con-src')).map((s) => s.textContent)).toEqual(['worker: w.js', 'worker: w.js · w.js:2', 'worker: w.js']);
  });
});

describe('preserve log', () => {
  afterEach(() => sessionStorage.clear());
  const saved = (entries: unknown[]) => sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  const old = (id: number, args: unknown[]) => toPreserved({ id, time: 0, level: 'log', type: 'console', method: 'log', args });

  it('has no toggle without preservation', () => {
    expect(setupConsole().panel.querySelector('.con-preserve')).toBeNull();
  });

  it('turns Preserve log on and off from the toolbar', () => {
    const c = setupConsole({ preserve: false });
    const toggle = c.panel.querySelector('.con-preserve') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    expect([toggle.getAttribute('aria-pressed'), c.preservation?.enabled()]).toEqual(['true', true]);
    toggle.click();
    expect([toggle.getAttribute('aria-pressed'), c.preservation?.enabled()]).toEqual(['false', false]);
  });

  it('shows earlier pages’ messages above this page’s, with a line for each navigation', () => {
    saved([
      { kind: 'page', url: 'https://x.test/first', time: 0 },
      { kind: 'record', record: toPreserved({ id: 1, time: 0, level: 'log', type: 'console', method: 'group', args: ['open group'] }) },
      { kind: 'record', record: old(2, ['in group', { $otg: 'undefined' }]) },
      { kind: 'page', url: 'https://x.test/second', time: 0 },
      { kind: 'record', record: old(1, ['second page']) }
    ]);
    const c = setupConsole({ preserve: true, before: (otg) => otg.capture.add(log('this page')) });
    expect(c.texts()).toEqual([
      'Navigated to https://x.test/first', 'in groupundefined',
      'Navigated to https://x.test/second', 'second page',
      'Navigated to ' + location.href, 'this page'
    ]);
    // A group left open on an earlier page doesn't swallow later messages.
    expect(c.rows().find((r) => r.textContent?.includes('second page'))?.closest('.con-group')).toBeNull();
    expect(c.rows().filter((r) => r.classList.contains('kind-navigation'))).toHaveLength(3);
  });

  it('ignores console.clear() while Preserve log is on', () => {
    const c = setupConsole({ preserve: true });
    c.add(log('kept'));
    c.add({ type: 'console', method: 'clear', level: 'log', args: [] });
    expect(c.texts()).toEqual(['kept', 'console.clear() was ignored because Preserve log is on']);
  });

  it('clears earlier pages’ messages too, and leaves cleared messages out of what it saves', () => {
    saved([{ kind: 'page', url: 'https://x.test/first', time: 0 }, { kind: 'record', record: old(1, ['old']) }]);
    const c = setupConsole({ preserve: true });
    c.add(log('cleared'));
    (c.panel.querySelector('.con-clear') as HTMLButtonElement).click();
    c.add(log('after'));
    expect(c.texts()).toEqual(['after']);
    c.preservation?.save(c.otg.capture.all());
    const entries = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]') as Array<{ kind: string; record?: { args: unknown[] } }>;
    expect(entries.map((e) => e.record?.args[0] ?? e.kind)).toEqual(['page', 'after']);
  });
});

