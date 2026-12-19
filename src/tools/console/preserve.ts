/**
 * "Preserve log": keeps console records through reloads and navigations in
 * the same tab. When the page is left, the records go to sessionStorage as
 * JSON; the next page's console shows them above its own, after a
 * "Navigated to" line. Live objects can't survive a reload, so values are
 * kept as plain copies: objects to a few levels, and functions, elements,
 * and other host objects as text.
 */
import type { CaptureRecord } from '../../types.ts';

export const STORAGE_KEY = 'onthego:console:preserved';
/** At most this many records are kept across all preserved pages. */
export const PRESERVE_LIMIT = 1000;
const DEPTH = 4;
const BREADTH = 100;

/** A marker for values JSON can't hold directly. */
type Marker =
  | { $otg: 'undefined' }
  | { $otg: 'bigint'; text: string }
  | { $otg: 'number'; text: string }
  | { $otg: 'date'; iso: string }
  | { $otg: 'error'; name: string; message: string; stack: string };

export type PreservedEntry = { kind: 'page'; url: string; time: number } | { kind: 'record'; record: CaptureRecord };

function describeElement(el: Element): string {
  const id = el.id ? '#' + el.id : '';
  const classes = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '';
  return '<' + el.tagName.toLowerCase() + id + classes + '>';
}

/** A JSON-safe copy of value. */
export function serialize(value: unknown, depth = DEPTH, seen = new WeakSet<object>()): unknown {
  switch (typeof value) {
    case 'undefined':
      return { $otg: 'undefined' };
    case 'bigint':
      return { $otg: 'bigint', text: value.toString() };
    case 'number':
      return Number.isFinite(value) ? value : { $otg: 'number', text: String(value) };
    case 'function':
      return 'ƒ ' + (value.name || 'anonymous') + '()';
    case 'symbol':
      return value.toString();
    case 'string':
    case 'boolean':
      return value;
  }
  if (value === null) return null;
  const obj = value as object;
  try {
    if (obj instanceof Date) return { $otg: 'date', iso: Number.isNaN(obj.getTime()) ? '' : obj.toISOString() };
    if (obj instanceof Error) return { $otg: 'error', name: obj.name, message: obj.message, stack: String(obj.stack ?? '') };
    if (typeof Element !== 'undefined' && obj instanceof Element) return describeElement(obj);
    if (typeof Node !== 'undefined' && obj instanceof Node) return obj.nodeName;
    if (obj instanceof RegExp) return String(obj);
    if (seen.has(obj)) return '[Circular]';
    if (depth <= 0) return Array.isArray(obj) ? '[Array]' : '[Object]';
    seen.add(obj);
    if (obj instanceof Map) {
      return Object.fromEntries(Array.from(obj).slice(0, BREADTH).map(([k, v]) => [String(k), serialize(v, depth - 1, seen)]));
    }
    if (obj instanceof Set) return Array.from(obj).slice(0, BREADTH).map((v) => serialize(v, depth - 1, seen));
    if (Array.isArray(obj)) return obj.slice(0, BREADTH).map((v) => serialize(v, depth - 1, seen));
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).slice(0, BREADTH)) out[key] = serialize((obj as Record<string, unknown>)[key], depth - 1, seen);
    return out;
  } catch {
    return '[Unreadable]';
  }
}

/** Turns markers back into the values they stand for. */
export function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive);
  if (value === null || typeof value !== 'object') return value;
  const marker = value as Marker;
  switch (marker.$otg) {
    case 'undefined':
      return undefined;
    case 'bigint':
      return BigInt(marker.text);
    case 'number':
      return Number(marker.text);
    case 'date':
      return new Date(marker.iso || NaN);
    case 'error': {
      const err = new Error(marker.message);
      err.name = marker.name;
      err.stack = marker.stack;
      return err;
    }
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v)]));
}

/** The fields of each record type that hold page values. */
const VALUE_FIELDS: Partial<Record<CaptureRecord['type'], string[]>> = {
  console: ['args'],
  error: ['error'],
  rejection: ['reason'],
  repl: ['value']
};

/** A copy of record that survives JSON. */
export function toPreserved(record: CaptureRecord): CaptureRecord {
  const copy = { ...record } as Record<string, unknown>;
  for (const field of VALUE_FIELDS[record.type] ?? []) if (field in copy) copy[field] = serialize(copy[field]);
  return copy as unknown as CaptureRecord;
}

/** The record toPreserved copied, with its values turned back into objects. */
export function fromPreserved(record: CaptureRecord): CaptureRecord {
  const copy = { ...record } as Record<string, unknown>;
  for (const field of VALUE_FIELDS[record.type] ?? []) if (field in copy) copy[field] = revive(copy[field]);
  return copy as unknown as CaptureRecord;
}

/** Drops the oldest records beyond the limit, and pages left with no records after them. */
export function trimEntries(entries: PreservedEntry[], limit = PRESERVE_LIMIT): PreservedEntry[] {
  let records = entries.filter((e) => e.kind === 'record').length;
  const out = entries.slice();
  while (records > limit) {
    const index = out.findIndex((e) => e.kind === 'record');
    out.splice(index, 1);
    records--;
  }
  // A page line is only useful with something after it.
  return out.filter((entry, i) => entry.kind === 'record' || i === out.length - 1 || out[i + 1]?.kind === 'record');
}

function isEntry(value: unknown): value is PreservedEntry {
  if (value === null || typeof value !== 'object') return false;
  const entry = value as Partial<{ kind: string; url: unknown; record: { type?: unknown } }>;
  if (entry.kind === 'page') return typeof entry.url === 'string';
  return entry.kind === 'record' && typeof entry.record?.type === 'string';
}

export interface Preservation {
  /** Whether Preserve log is on. */
  enabled(): boolean;
  setEnabled(on: boolean): void;
  /** What earlier pages kept, oldest first, with their values revived. */
  previous(): PreservedEntry[];
  /** Forgets what earlier pages kept and this page's records up to throughId (the Clear button). */
  clear(throughId: number): void;
  /** Saves earlier pages and this page's records after the last clear; call when the page is left. */
  save(records: CaptureRecord[]): void;
  /** Forgets anything saved for the next page (when this page comes back from the back/forward cache). */
  discardSaved(): void;
}

export interface PreservationOptions {
  storage: () => Storage | null;
  settings: { get<T>(key: string, fallback: T): T; set(key: string, value: unknown): void };
  url: string;
  startedAt: number;
}

/** Reads (and removes) what the previous page saved, and saves this page's records on request. */
export function createPreservation(options: PreservationOptions): Preservation {
  const store = () => {
    try {
      return options.storage();
    } catch {
      return null;
    }
  };
  let on = options.settings.get<boolean>('preserve', false) === true;
  let previous: PreservedEntry[] = [];
  let clearedThrough = 0;
  const raw = store()?.getItem(STORAGE_KEY) ?? null;
  store()?.removeItem(STORAGE_KEY);
  if (on && raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) previous = parsed.filter(isEntry);
    } catch {
      previous = [];
    }
  }

  return {
    enabled: () => on,
    setEnabled(next) {
      on = next;
      options.settings.set('preserve', next);
      if (!next) {
        previous = [];
        store()?.removeItem(STORAGE_KEY);
      }
    },
    previous: () => previous.map((e) => (e.kind === 'record' ? { kind: 'record', record: fromPreserved(e.record) } : e)),
    clear(throughId) {
      previous = [];
      clearedThrough = Math.max(clearedThrough, throughId);
      store()?.removeItem(STORAGE_KEY);
    },
    discardSaved() {
      store()?.removeItem(STORAGE_KEY);
    },
    save(records) {
      if (!on) return;
      const entries = trimEntries([
        ...previous,
        { kind: 'page', url: options.url, time: options.startedAt },
        ...records.filter((r) => r.id > clearedThrough).map((record) => ({ kind: 'record' as const, record: toPreserved(record) }))
      ]);
      try {
        store()?.setItem(STORAGE_KEY, JSON.stringify(entries));
      } catch {
        // Storage is full or unavailable: the log can't be preserved this time.
      }
    }
  };
}
