import {
  createPreservation, fromPreserved, PRESERVE_LIMIT, revive, serialize, STORAGE_KEY, toPreserved, trimEntries,
  type PreservedEntry
} from '../../../src/tools/console/preserve.ts';
import type { CaptureRecord } from '../../../src/types.ts';

const roundTrip = (value: unknown) => revive(JSON.parse(JSON.stringify(serialize(value))));

describe('serialize and revive', () => {
  it('keeps plain JSON values as they are', () => {
    expect(roundTrip({ a: 1, b: 'x', c: [true, null] })).toEqual({ a: 1, b: 'x', c: [true, null] });
  });

  it('keeps values JSON cannot hold', () => {
    expect(roundTrip(undefined)).toBeUndefined();
    expect(roundTrip(10n)).toBe(10n);
    expect(roundTrip(NaN)).toBeNaN();
    expect(roundTrip(-Infinity)).toBe(-Infinity);
    expect(roundTrip(new Date('2026-01-02T03:04:05Z'))).toEqual(new Date('2026-01-02T03:04:05Z'));
    expect(Number.isNaN((roundTrip(new Date('nope')) as Date).getTime())).toBe(true);
  });

  it('keeps errors as errors, with their name and stack', () => {
    const err = new TypeError('bad');
    err.stack = 'TypeError: bad\n    at f (x.js:1:1)';
    const back = roundTrip(err) as Error;
    expect(back).toBeInstanceOf(Error);
    expect([back.name, back.message, back.stack]).toEqual(['TypeError', 'bad', err.stack]);
    const noStack = new Error('x');
    noStack.stack = undefined;
    expect((roundTrip(noStack) as Error).stack).toBe('');
  });

  it('describes functions, symbols, elements, nodes and regular expressions as text', () => {
    const el = document.createElement('div');
    el.id = 'main';
    el.className = ' a  b ';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    expect(roundTrip([function named() {}, () => {}, Symbol('s'), el, document.createElement('p'), svg, document.createTextNode('t'), /x/g]))
      .toEqual(['ƒ named()', 'ƒ anonymous()', 'Symbol(s)', '<div#main.a.b>', '<p>', '<svg>', '#text', '/x/g']);
  });

  it('copies maps and sets, marks circular references, and stops at a depth', () => {
    const loop: Record<string, unknown> = { name: 'loop' };
    loop.self = loop;
    expect(roundTrip(loop)).toEqual({ name: 'loop', self: '[Circular]' });
    expect(roundTrip(new Map<unknown, unknown>([['a', 1], [2, new Set([3])]]))).toEqual({ a: 1, 2: [3] });
    expect(roundTrip({ a: { b: { c: { d: { e: 1 } } } } })).toEqual({ a: { b: { c: { d: '[Object]' } } } });
    expect(serialize([[1]], 1)).toEqual(['[Array]']);
  });

  it('stops at a hundred items, and reports values that throw when read', () => {
    expect((serialize(Array.from({ length: 150 }, (_, i) => i)) as unknown[]).length).toBe(100);
    const hostile = new Proxy({}, { ownKeys: () => { throw new Error('no'); } });
    expect(serialize(hostile)).toBe('[Unreadable]');
  });

  it('works where Element and Node do not exist', () => {
    const { Element: savedElement, Node: savedNode } = globalThis;
    vi.stubGlobal('Element', undefined);
    vi.stubGlobal('Node', undefined);
    try {
      expect(serialize({ a: 1 })).toEqual({ a: 1 });
    } finally {
      vi.stubGlobal('Element', savedElement);
      vi.stubGlobal('Node', savedNode);
      vi.unstubAllGlobals();
    }
  });
});

describe('records', () => {
  const base = { id: 1, time: 5, level: 'log' as const };

  it('copies the values of each record type and leaves the other fields alone', () => {
    const records: CaptureRecord[] = [
      { ...base, type: 'console', method: 'log', args: [undefined, new Error('e')] },
      { ...base, type: 'error', message: 'm', error: new RangeError('r') },
      { ...base, type: 'rejection', reason: 7n },
      { ...base, type: 'repl', kind: 'result', value: undefined },
      { ...base, type: 'repl', kind: 'input', code: '1' },
      { ...base, type: 'resource-error', tag: 'img', url: 'a.png' },
      { ...base, type: 'onthego', message: 'hi' }
    ];
    const back = records.map((r) => fromPreserved(JSON.parse(JSON.stringify(toPreserved(r))) as CaptureRecord));
    expect((back[0] as { args: unknown[] }).args[0]).toBeUndefined();
    expect((back[0] as { args: unknown[] }).args[1]).toBeInstanceOf(Error);
    expect((back[1] as { error: Error }).error.name).toBe('RangeError');
    expect((back[2] as { reason: unknown }).reason).toBe(7n);
    expect('value' in back[3]!).toBe(true);
    expect(back.slice(4)).toEqual(records.slice(4));
  });
});

describe('trimEntries', () => {
  const page = (url: string): PreservedEntry => ({ kind: 'page', url, time: 0 });
  const rec = (id: number): PreservedEntry => ({ kind: 'record', record: { id, time: 0, level: 'log', type: 'onthego', message: String(id) } });

  it('drops the oldest records, and pages with nothing left after them', () => {
    const entries = [page('a'), rec(1), rec(2), page('b'), rec(3), page('c')];
    expect(trimEntries(entries, 1)).toEqual([page('b'), rec(3), page('c')]);
    expect(trimEntries(entries)).toEqual(entries);
    expect(PRESERVE_LIMIT).toBe(1000);
  });
});

describe('createPreservation', () => {
  function setup(options: { on?: boolean; saved?: unknown; storage?: () => Storage | null } = {}) {
    const values: Record<string, unknown> = { preserve: options.on ?? false };
    const settings = {
      get: <T>(key: string, fallback: T) => (key in values ? (values[key] as T) : fallback),
      set: vi.fn((key: string, value: unknown) => {
        values[key] = value;
      })
    };
    if (options.saved !== undefined) sessionStorage.setItem(STORAGE_KEY, typeof options.saved === 'string' ? options.saved : JSON.stringify(options.saved));
    const keeper = createPreservation({ storage: options.storage ?? (() => sessionStorage), settings, url: 'https://x.test/b', startedAt: 9 });
    return { keeper, settings, values };
  }
  const rec = (id: number, args: unknown[] = ['m' + id]): CaptureRecord => ({ id, time: 0, level: 'log', type: 'console', method: 'log', args });
  const saved = () => JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as PreservedEntry[] | null;

  afterEach(() => sessionStorage.clear());

  it('reads and removes what the previous page saved when Preserve log is on', () => {
    const { keeper } = setup({ on: true, saved: [{ kind: 'page', url: 'https://x.test/a', time: 1 }, { kind: 'record', record: toPreserved(rec(1, [undefined])) }, { kind: 'bogus' }, null] });
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    const previous = keeper.previous();
    expect(previous.map((e) => e.kind)).toEqual(['page', 'record']);
    expect((previous[1] as { record: { args: unknown[] } }).record.args).toEqual([undefined]);
  });

  it('ignores and removes saved logs when Preserve log is off, or when they are not a list of entries', () => {
    expect(setup({ saved: [{ kind: 'page', url: 'a', time: 1 }] }).keeper.previous()).toEqual([]);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(setup({ on: true, saved: '{not json' }).keeper.previous()).toEqual([]);
    expect(setup({ on: true, saved: { kind: 'page' } }).keeper.previous()).toEqual([]);
  });

  it('saves earlier pages, a line for this page, and this page’s records', () => {
    const { keeper } = setup({ on: true, saved: [{ kind: 'page', url: 'https://x.test/a', time: 1 }, { kind: 'record', record: rec(1) }] });
    keeper.save([rec(1), rec(2)]);
    expect(saved()).toEqual([
      { kind: 'page', url: 'https://x.test/a', time: 1 },
      { kind: 'record', record: rec(1) },
      { kind: 'page', url: 'https://x.test/b', time: 9 },
      { kind: 'record', record: rec(1) },
      { kind: 'record', record: rec(2) }
    ]);
  });

  it('saves nothing while off, and forgets everything when turned off', () => {
    const { keeper, values } = setup();
    keeper.save([rec(1)]);
    expect(saved()).toBeNull();
    keeper.setEnabled(true);
    expect([keeper.enabled(), values.preserve]).toEqual([true, true]);
    keeper.save([rec(1)]);
    expect(saved()).not.toBeNull();
    keeper.setEnabled(false);
    expect([keeper.enabled(), values.preserve, saved()]).toEqual([false, false, null]);
  });

  it('leaves out what Clear removed', () => {
    const { keeper } = setup({ on: true, saved: [{ kind: 'page', url: 'a', time: 1 }, { kind: 'record', record: rec(1) }] });
    keeper.clear(2);
    keeper.clear(1);
    expect(keeper.previous()).toEqual([]);
    keeper.save([rec(1), rec(2), rec(3)]);
    expect(saved()).toEqual([{ kind: 'page', url: 'https://x.test/b', time: 9 }, { kind: 'record', record: rec(3) }]);
    keeper.discardSaved();
    expect(saved()).toBeNull();
  });

  it('carries on when storage is missing, throws, or is full', () => {
    expect(setup({ on: true, storage: () => null }).keeper.previous()).toEqual([]);
    const broken = setup({ on: true, storage: () => { throw new Error('denied'); } }).keeper;
    expect(() => broken.save([rec(1)])).not.toThrow();
    const full = setup({ on: true }).keeper;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => full.save([rec(1)])).not.toThrow();
    spy.mockRestore();
  });
});
