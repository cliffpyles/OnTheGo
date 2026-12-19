/**
 * Read and write access to the page's storage: localStorage,
 * sessionStorage, and the cookies JavaScript can see. Every area has the
 * same shape, so the view does not care which one it shows.
 */

export type AreaId = 'local' | 'session' | 'cookies';

export interface StorageItem {
  key: string;
  value: string;
}

export interface StorageArea {
  id: AreaId;
  label: string;
  /** Null when the page can use this area, otherwise why not. */
  error(): string | null;
  /** The visible items, sorted by key. */
  items(): StorageItem[];
  /** How many items are left out of items() because they are OnTheGo's own. */
  hidden(): number;
  /** Writes an item. Throws an Error whose message explains a refusal. */
  set(key: string, value: string): void;
  /** Removes an item. Throws when the browser keeps it. */
  remove(key: string): void;
  /** Removes every visible item. OnTheGo's own items stay. */
  clear(): void;
}

// DOMException is not an Error subclass everywhere, so read its fields directly.
const field = (err: unknown, name: 'message' | 'name') =>
  typeof err === 'object' && err !== null && typeof (err as Record<string, unknown>)[name] === 'string' ? ((err as Record<string, string>)[name] as string) : null;
const message = (err: unknown) => (field(err, 'message') ?? String(err)) || 'Unknown error';
const byKey = (a: StorageItem, b: StorageItem) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

// ---------------------------------------------------------------------------
// localStorage and sessionStorage
// ---------------------------------------------------------------------------

export function createWebStorageArea(
  win: Window,
  which: 'localStorage' | 'sessionStorage',
  options: { hiddenPrefix?: string } = {}
): StorageArea {
  const prefix = options.hiddenPrefix ?? '';
  const isHidden = (key: string) => prefix !== '' && key.startsWith(prefix);
  // Reading the property itself throws in sandboxed frames and some private modes.
  const store = (): Storage => win[which];

  function allKeys(): string[] {
    const s = store();
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (key !== null) keys.push(key);
    }
    return keys;
  }

  return {
    id: which === 'localStorage' ? 'local' : 'session',
    label: which === 'localStorage' ? 'Local storage' : 'Session storage',
    error() {
      try {
        void store().length;
        return null;
      } catch (err) {
        return message(err);
      }
    },
    items() {
      const s = store();
      return allKeys()
        .filter((key) => !isHidden(key))
        .map((key) => ({ key, value: s.getItem(key) ?? '' }))
        .sort(byKey);
    },
    hidden() {
      return allKeys().filter(isHidden).length;
    },
    set(key, value) {
      try {
        store().setItem(key, value);
      } catch (err) {
        throw new Error(field(err, 'name') === 'QuotaExceededError' ? 'Storage is full: the browser refused to store this value.' : message(err));
      }
    },
    remove(key) {
      store().removeItem(key);
    },
    clear() {
      const s = store();
      for (const key of allKeys()) if (!isHidden(key)) s.removeItem(key);
    }
  };
}

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------

/** Splits document.cookie into name/value pairs, in the browser's order. */
export function parseCookies(text: string): StorageItem[] {
  const items: StorageItem[] = [];
  for (const part of text.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const at = trimmed.indexOf('=');
    // A cookie without "=" has an empty name.
    items.push(at < 0 ? { key: '', value: trimmed } : { key: trimmed.slice(0, at).trim(), value: trimmed.slice(at + 1).trim() });
  }
  return items;
}

/** Why a cookie name or value cannot be written, or null when it can. */
export function cookieProblem(key: string, value: string): string | null {
  // eslint-disable-next-line no-control-regex
  const control = /[\u0000-\u001f\u007f]/;
  if (!key) return 'A cookie needs a name.';
  if (/[\s=;,"]/.test(key) || control.test(key)) return 'Cookie names can’t contain spaces, "=", ";", "," or quotes.';
  if (/;/.test(value) || control.test(value)) return 'Cookie values can’t contain ";" or control characters. Encode the value, for example with encodeURIComponent.';
  return null;
}

/** The paths a cookie visible on this page may have been set with, most specific first. */
export function cookiePaths(pathname: string): string[] {
  const paths = ['/'];
  let current = '';
  for (const segment of pathname.split('/').filter(Boolean)) {
    current += '/' + segment;
    paths.push(current, current + '/');
  }
  return paths.reverse();
}

/** The domains a cookie visible on this host may have been set with: none (host-only), the host, then parents. */
export function cookieDomains(hostname: string): Array<string | null> {
  const domains: Array<string | null> = [null];
  // IP addresses and single-label hosts such as localhost have no parent domains.
  if (!hostname || /^[\d.]+$/.test(hostname) || hostname.includes(':') || !hostname.includes('.')) return domains;
  const labels = hostname.split('.');
  for (let i = 0; i < labels.length - 1; i++) domains.push(labels.slice(i).join('.'));
  return domains;
}

export function createCookieArea(doc: Document, location: { hostname: string; pathname: string }): StorageArea {
  const read = () => parseCookies(doc.cookie);
  const present = (key: string) => read().some((item) => item.key === key);

  function expire(key: string): void {
    for (const domain of cookieDomains(location.hostname)) {
      for (const path of cookiePaths(location.pathname)) {
        doc.cookie = `${key}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=${path}` + (domain ? `; domain=${domain}` : '');
      }
    }
  }

  return {
    id: 'cookies',
    label: 'Cookies',
    error() {
      try {
        void doc.cookie;
        return null;
      } catch (err) {
        return message(err);
      }
    },
    // Cookies keep the browser's order (most specific path first); names can repeat.
    items: read,
    hidden: () => 0,
    set(key, value) {
      const problem = cookieProblem(key, value);
      if (problem) throw new Error(problem);
      doc.cookie = `${key}=${value}; path=/`;
      if (!read().some((item) => item.key === key && item.value === value)) {
        throw new Error('The browser didn’t keep this cookie. It may block cookies here, or the value may be too large.');
      }
    },
    remove(key) {
      expire(key);
      if (present(key)) {
        throw new Error(`"${key}" couldn’t be removed from JavaScript. It may be set for a path or domain this page can’t name.`);
      }
    },
    clear() {
      const left = new Set<string>();
      for (const { key } of read()) {
        expire(key);
        if (present(key)) left.add(key);
      }
      if (left.size) throw new Error(`Some cookies couldn’t be removed from JavaScript: ${Array.from(left).join(', ')}.`);
    }
  };
}
