import {
  createNetworkPreservation, PRESERVE_LIMIT, PRESERVED_BODY_LIMIT, PRESERVED_MESSAGE_LIMIT, STORAGE_KEY, toPreserved, trimItems,
  type PreservedItem
} from '../../../src/tools/network/preserve.ts';
import type { NetworkEntry } from '../../../src/types.ts';

function entry(id: number, extra: Partial<NetworkEntry> = {}): NetworkEntry {
  return { id, kind: 'fetch', method: 'GET', url: 'https://x.test/' + id, time: 1, start: id, requestHeaders: [], requestBody: null, state: 'done', ...extra };
}

function memoryStorage(failAbove = Infinity): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => Array.from(data.keys())[i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => {
      if (v.length > failAbove) throw new Error('QuotaExceededError');
      data.set(k, v);
    }
  };
}

function settings(initial: Record<string, unknown> = {}) {
  const values = { ...initial };
  return { values, get: <T>(k: string, d: T) => (k in values ? values[k] as T : d), set: (k: string, v: unknown) => void (values[k] = v) };
}

describe('toPreserved', () => {
  it('cuts long bodies, drops live controls, keeps recent messages, and ends pending requests', () => {
    const long = 'x'.repeat(PRESERVED_BODY_LIMIT + 5);
    const messages = Array.from({ length: PRESERVED_MESSAGE_LIMIT + 3 }, (_, i) => ({ dir: 'received' as const, time: i, text: String(i), size: 1, truncated: false }));
    const copy = toPreserved(entry(1, {
      state: 'pending',
      requestBody: { text: 'short', size: 5, truncated: false },
      responseBody: { text: long, size: long.length, truncated: false },
      socket: { protocol: '', messages, total: messages.length, controls: { send: () => {}, close: () => {} } }
    }));
    expect(copy.state).toBe('aborted');
    expect(copy.requestBody?.text).toBe('short');
    expect([copy.responseBody?.text?.length, copy.responseBody?.truncated]).toEqual([PRESERVED_BODY_LIMIT, true]);
    expect(copy.socket?.controls).toBeUndefined();
    expect(copy.socket?.messages).toHaveLength(PRESERVED_MESSAGE_LIMIT);
    expect(JSON.parse(JSON.stringify(copy)).id).toBe(1);
    expect(toPreserved(entry(2, { responseBody: { text: null, size: 3, truncated: false } })).responseBody?.text).toBeNull();
  });
});

describe('trimItems', () => {
  it('drops the oldest requests and pages with nothing after them', () => {
    const items: PreservedItem[] = [
      { kind: 'page', url: 'a', time: 0, timeOrigin: 0 },
      { kind: 'entry', entry: entry(1) },
      { kind: 'page', url: 'b', time: 0, timeOrigin: 0 },
      { kind: 'entry', entry: entry(2) },
      { kind: 'entry', entry: entry(3) },
      { kind: 'page', url: 'c', time: 0, timeOrigin: 0 }
    ];
    expect(trimItems(items, 2).map((i) => (i.kind === 'page' ? i.url : i.entry.id))).toEqual(['b', 2, 3]);
    expect(trimItems(items).length).toBe(5);
    expect(PRESERVE_LIMIT).toBeGreaterThan(100);
  });
});

describe('createNetworkPreservation', () => {
  it('saves only while on, reads the saved log once, and clears', () => {
    const storage = memoryStorage();
    const s = settings();
    const off = createNetworkPreservation({ storage: () => storage, settings: s, url: 'https://a.test/', timeOrigin: 1000 });
    off.save([entry(1)]);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    off.setEnabled(true);
    expect(s.values.preserve).toBe(true);
    off.save([entry(1), entry(2)]);
    off.clear(1);
    off.save([entry(1), entry(2)]);
    const saved = JSON.parse(storage.getItem(STORAGE_KEY) as string) as PreservedItem[];
    expect(saved.map((i) => (i.kind === 'page' ? i.timeOrigin : i.entry.id))).toEqual([1000, 2]);

    const next = createNetworkPreservation({ storage: () => storage, settings: s, url: 'https://b.test/', timeOrigin: 5000 });
    expect(next.enabled()).toBe(true);
    expect(next.previous().map((i) => i.kind)).toEqual(['page', 'entry']);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    next.save([]);
    expect(JSON.parse(storage.getItem(STORAGE_KEY) as string)).toHaveLength(2);
    next.discardSaved();
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    next.setEnabled(false);
    expect(next.previous()).toEqual([]);
  });

  it('ignores a saved log when off or unreadable, and survives missing storage', () => {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify([{ kind: 'page', url: 'a', time: 0, timeOrigin: 0 }]));
    expect(createNetworkPreservation({ storage: () => storage, settings: settings(), url: '', timeOrigin: 0 }).previous()).toEqual([]);
    storage.setItem(STORAGE_KEY, '{bad');
    expect(createNetworkPreservation({ storage: () => storage, settings: settings({ preserve: true }), url: '', timeOrigin: 0 }).previous()).toEqual([]);
    storage.setItem(STORAGE_KEY, JSON.stringify({ not: 'a list' }));
    expect(createNetworkPreservation({ storage: () => storage, settings: settings({ preserve: true }), url: '', timeOrigin: 0 }).previous()).toEqual([]);
    storage.setItem(STORAGE_KEY, JSON.stringify([null, { kind: 'page', url: 'a' }, { kind: 'entry', entry: { url: 'u' } }, { kind: 'entry', entry: entry(4) }]));
    expect(createNetworkPreservation({ storage: () => storage, settings: settings({ preserve: true }), url: '', timeOrigin: 0 }).previous()).toHaveLength(1);
    const broken = createNetworkPreservation({ storage: () => { throw new Error('denied'); }, settings: settings({ preserve: true }), url: '', timeOrigin: 0 });
    expect(() => broken.save([entry(1)])).not.toThrow();
  });

  it('keeps fewer requests when storage is nearly full', () => {
    const storage = memoryStorage(6000);
    const keeper = createNetworkPreservation({ storage: () => storage, settings: settings({ preserve: true }), url: 'u', timeOrigin: 0 });
    keeper.save(Array.from({ length: 200 }, (_, i) => entry(i + 1)));
    const saved = JSON.parse(storage.getItem(STORAGE_KEY) as string) as PreservedItem[];
    expect(saved.length).toBeLessThan(60);
    expect(saved[saved.length - 1]).toMatchObject({ kind: 'entry', entry: { id: 200 } });
    const full = memoryStorage(10);
    createNetworkPreservation({ storage: () => full, settings: settings({ preserve: true }), url: 'u', timeOrigin: 0 }).save([entry(1)]);
    expect(full.getItem(STORAGE_KEY)).toBeNull();
  });
});
