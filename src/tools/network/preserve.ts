/**
 * "Preserve log" for the network tool: keeps requests through reloads and
 * navigations in the same tab. When the page is left, the requests go to
 * sessionStorage as JSON; the next page's list shows them above its own,
 * after a "Navigated to" line, and its timeline places them before its own.
 * Bodies are cut short so the log fits in storage.
 */
import type { BodyPreview, NetworkEntry } from '../../types.ts';

export const STORAGE_KEY = 'onthego:network:preserved';
/** At most this many requests are kept across all preserved pages. */
export const PRESERVE_LIMIT = 300;
/** Bodies longer than this many characters are cut when preserved. */
export const PRESERVED_BODY_LIMIT = 16 * 1024;
/** Socket messages kept per connection when preserved. */
export const PRESERVED_MESSAGE_LIMIT = 50;

export type PreservedItem =
  | { kind: 'page'; url: string; time: number; timeOrigin: number }
  | { kind: 'entry'; entry: NetworkEntry };

/** A copy of body that fits in storage. */
function shortBody<T extends BodyPreview | null | undefined>(body: T): T {
  if (!body || body.text === null || body.text.length <= PRESERVED_BODY_LIMIT) return body;
  return { ...body, text: body.text.slice(0, PRESERVED_BODY_LIMIT), truncated: true };
}

/** A JSON-safe, size-limited copy of entry, without live controls. */
export function toPreserved(entry: NetworkEntry): NetworkEntry {
  const copy: NetworkEntry = { ...entry, requestBody: shortBody(entry.requestBody), responseBody: shortBody(entry.responseBody) };
  if (entry.socket) {
    const { controls: _controls, ...socket } = entry.socket;
    copy.socket = { ...socket, messages: socket.messages.slice(-PRESERVED_MESSAGE_LIMIT) };
  }
  // Anything still pending won't finish now that its page is gone.
  if (copy.state === 'pending') copy.state = 'aborted';
  return copy;
}

/** Drops the oldest requests beyond the limit, and pages left with no requests after them. */
export function trimItems(items: PreservedItem[], limit = PRESERVE_LIMIT): PreservedItem[] {
  let count = items.filter((item) => item.kind === 'entry').length;
  const out = items.slice();
  while (count > limit) {
    out.splice(out.findIndex((item) => item.kind === 'entry'), 1);
    count--;
  }
  return out.filter((item, i) => item.kind === 'entry' || out[i + 1]?.kind === 'entry');
}

function isItem(value: unknown): value is PreservedItem {
  if (value === null || typeof value !== 'object') return false;
  const item = value as Partial<{ kind: string; url: unknown; timeOrigin: unknown; entry: Partial<NetworkEntry> }>;
  if (item.kind === 'page') return typeof item.url === 'string' && typeof item.timeOrigin === 'number';
  return item.kind === 'entry' && typeof item.entry?.url === 'string' && typeof item.entry.start === 'number';
}

export interface NetworkPreservation {
  /** Whether Preserve log is on. */
  enabled(): boolean;
  setEnabled(on: boolean): void;
  /** What earlier pages kept, oldest first. */
  previous(): PreservedItem[];
  /** Forgets what earlier pages kept and this page's requests up to throughId (the Clear button). */
  clear(throughId: number): void;
  /** Saves earlier pages and this page's requests after the last clear; call when the page is left. */
  save(entries: NetworkEntry[]): void;
  /** Forgets anything saved for the next page (when this page comes back from the back/forward cache). */
  discardSaved(): void;
}

export interface NetworkPreservationOptions {
  storage: () => Storage | null;
  settings: { get<T>(key: string, fallback: T): T; set(key: string, value: unknown): void };
  url: string;
  /** Epoch milliseconds when this page started (performance.timeOrigin). */
  timeOrigin: number;
}

/** Reads (and removes) what the previous page saved, and saves this page's requests on request. */
export function createNetworkPreservation(options: NetworkPreservationOptions): NetworkPreservation {
  const store = () => {
    try {
      return options.storage();
    } catch {
      return null;
    }
  };
  let on = options.settings.get<boolean>('preserve', false) === true;
  let previous: PreservedItem[] = [];
  let clearedThrough = 0;
  const raw = store()?.getItem(STORAGE_KEY) ?? null;
  store()?.removeItem(STORAGE_KEY);
  if (on && raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) previous = parsed.filter(isItem);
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
    previous: () => previous.slice(),
    clear(throughId) {
      previous = [];
      clearedThrough = Math.max(clearedThrough, throughId);
      store()?.removeItem(STORAGE_KEY);
    },
    discardSaved() {
      store()?.removeItem(STORAGE_KEY);
    },
    save(entries) {
      if (!on) return;
      let items = trimItems([
        ...previous,
        { kind: 'page', url: options.url, time: Math.round(options.timeOrigin), timeOrigin: options.timeOrigin },
        ...entries.filter((entry) => entry.id > clearedThrough).map((entry) => ({ kind: 'entry' as const, entry: toPreserved(entry) }))
      ]);
      // If it doesn't fit, keep fewer of the oldest requests.
      for (let limit = PRESERVE_LIMIT; limit >= 10; limit = Math.floor(limit / 2)) {
        try {
          store()?.setItem(STORAGE_KEY, JSON.stringify(items));
          return;
        } catch {
          items = trimItems(items, Math.floor(limit / 2));
        }
      }
    }
  };
}
