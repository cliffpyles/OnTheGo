import {
  cookieDomains,
  cookiePaths,
  cookieProblem,
  createCookieArea,
  createWebStorageArea,
  parseCookies
} from '../../../src/tools/storage/areas.ts';
import { memoryStorage } from '../../helpers/fake-window.ts';

const windowWith = (storage: Partial<Record<'localStorage' | 'sessionStorage', Storage>>) => storage as unknown as Window;

describe('web storage areas', () => {
  it('lists items sorted by key, hiding OnTheGo’s own', () => {
    const store = memoryStorage();
    store.setItem('b', '2');
    store.setItem('onthego:tab', '"console"');
    store.setItem('a', '1');
    const area = createWebStorageArea(windowWith({ localStorage: store }), 'localStorage', { hiddenPrefix: 'onthego:' });
    expect([area.id, area.label, area.error()]).toEqual(['local', 'Local storage', null]);
    expect(area.items()).toEqual([{ key: 'a', value: '1' }, { key: 'b', value: '2' }]);
    expect(area.hidden()).toBe(1);
  });

  it('sets, removes, and clears only the visible items', () => {
    const store = memoryStorage();
    store.setItem('onthego:x', '1');
    const area = createWebStorageArea(windowWith({ sessionStorage: store }), 'sessionStorage', { hiddenPrefix: 'onthego:' });
    expect([area.id, area.label]).toEqual(['session', 'Session storage']);
    area.set('k', 'v');
    area.set('j', 'w');
    expect(store.getItem('k')).toBe('v');
    area.remove('k');
    expect(store.getItem('k')).toBeNull();
    area.clear();
    expect(area.items()).toEqual([]);
    expect(store.getItem('onthego:x')).toBe('1');
  });

  it('shows everything without a hidden prefix', () => {
    const store = memoryStorage();
    store.setItem('onthego:x', '1');
    const area = createWebStorageArea(windowWith({ localStorage: store }), 'localStorage');
    expect(area.items()).toHaveLength(1);
    expect(area.hidden()).toBe(0);
  });

  it('skips keys that vanish while listing', () => {
    const store = memoryStorage();
    store.setItem('a', '1');
    const flaky = { ...store, length: 2, key: (i: number) => (i === 0 ? 'a' : null), getItem: store.getItem };
    const area = createWebStorageArea(windowWith({ localStorage: flaky as Storage }), 'localStorage');
    expect(area.items()).toEqual([{ key: 'a', value: '1' }]);
    const gone = { ...flaky, getItem: () => null };
    expect(createWebStorageArea(windowWith({ localStorage: gone as Storage }), 'localStorage').items()).toEqual([{ key: 'a', value: '' }]);
  });

  it('reports why storage is unavailable', () => {
    const win = {} as Window;
    Object.defineProperty(win, 'localStorage', { get: () => { throw new DOMException('The operation is insecure.', 'SecurityError'); } });
    expect(createWebStorageArea(win, 'localStorage').error()).toBe('The operation is insecure.');
    Object.defineProperty(win, 'sessionStorage', { get: () => { throw 'denied'; } });
    expect(createWebStorageArea(win, 'sessionStorage').error()).toBe('denied');
    const silent = {} as Window;
    Object.defineProperty(silent, 'localStorage', { get: () => { throw new Error(''); } });
    expect(createWebStorageArea(silent, 'localStorage').error()).toBe('Unknown error');
  });

  it('explains a full store, and passes other refusals through', () => {
    const full = { ...memoryStorage(), setItem: () => { throw new DOMException('quota', 'QuotaExceededError'); } };
    expect(() => createWebStorageArea(windowWith({ localStorage: full as Storage }), 'localStorage').set('k', 'v'))
      .toThrow('Storage is full: the browser refused to store this value.');
    const other = { ...memoryStorage(), setItem: () => { throw new Error('nope'); } };
    expect(() => createWebStorageArea(windowWith({ localStorage: other as Storage }), 'localStorage').set('k', 'v')).toThrow('nope');
    const odd = { ...memoryStorage(), setItem: () => { throw 'odd'; } };
    expect(() => createWebStorageArea(windowWith({ localStorage: odd as Storage }), 'localStorage').set('k', 'v')).toThrow('odd');
  });
});

describe('cookie helpers', () => {
  it('parses document.cookie, keeping order, repeats, and nameless cookies', () => {
    expect(parseCookies('')).toEqual([]);
    expect(parseCookies('a=1; b = x=y ;; a=2; lonely; c=')).toEqual([
      { key: 'a', value: '1' }, { key: 'b', value: 'x=y' }, { key: 'a', value: '2' }, { key: '', value: 'lonely' }, { key: 'c', value: '' }
    ]);
  });

  it('rejects names and values a cookie cannot hold', () => {
    expect(cookieProblem('ok', 'a b,c=d')).toBeNull();
    expect(cookieProblem('', 'v')).toBe('A cookie needs a name.');
    for (const key of ['a b', 'a=b', 'a;b', 'a,b', 'a"b', 'a\u0001b']) expect(cookieProblem(key, 'v')).toContain('Cookie names');
    for (const value of ['a;b', 'a\nb']) expect(cookieProblem('k', value)).toContain('Cookie values');
  });

  it('lists the paths a visible cookie may have, most specific first', () => {
    expect(cookiePaths('/')).toEqual(['/']);
    expect(cookiePaths('/a/b.html')).toEqual(['/a/b.html/', '/a/b.html', '/a/', '/a', '/']);
  });

  it('lists the domains a visible cookie may have', () => {
    // Never a bare top-level domain: browsers refuse domain=com.
    expect(cookieDomains('www.shop.example.com')).toEqual([null, 'www.shop.example.com', 'shop.example.com', 'example.com']);
    expect(cookieDomains('localhost')).toEqual([null]);
    expect(cookieDomains('127.0.0.1')).toEqual([null]);
    expect(cookieDomains('[::1]')).toEqual([null]);
    expect(cookieDomains('')).toEqual([null]);
  });
});

/**
 * A cookie jar with the browser's matching rules for one page: a cookie is
 * replaced or expired only by a write with the same name, path, and domain.
 */
function cookieJar(page: { hostname: string; pathname: string }, options: { refuse?: boolean; throws?: boolean } = {}) {
  const jar = new Map<string, { name: string; value: string }>();
  const doc = {} as Document;
  Object.defineProperty(doc, 'cookie', {
    get() {
      if (options.throws) throw new DOMException('cookies are disabled', 'SecurityError');
      return Array.from(jar.values()).map((c) => `${c.name}=${c.value}`).join('; ');
    },
    set(text: string) {
      if (options.refuse) return;
      const [pair, ...attrs] = text.split(';').map((s) => s.trim());
      const at = (pair as string).indexOf('=');
      const name = (pair as string).slice(0, at);
      const value = (pair as string).slice(at + 1);
      const attr = (n: string) => attrs.find((a) => a.toLowerCase().startsWith(n + '='))?.slice(n.length + 1);
      const path = attr('path') ?? page.pathname.replace(/\/[^/]*$/, '') ?? '/';
      const domain = attr('domain') ?? '';
      const id = `${name}|${path}|${domain}`;
      if (attrs.some((a) => a.startsWith('expires=Thu, 01 Jan 1970'))) jar.delete(id);
      else jar.set(id, { name, value });
    }
  });
  return { doc, jar, page };
}

describe('cookie area', () => {
  const page = { hostname: 'app.example.com', pathname: '/shop/cart' };

  it('lists cookies in the browser’s order', () => {
    const { doc } = cookieJar(page);
    doc.cookie = 'b=2; path=/';
    doc.cookie = 'a=1; path=/';
    const area = createCookieArea(doc, page);
    expect([area.id, area.label, area.error(), area.hidden()]).toEqual(['cookies', 'Cookies', null, 0]);
    expect(area.items()).toEqual([{ key: 'b', value: '2' }, { key: 'a', value: '1' }]);
  });

  it('writes cookies at the root path, and rejects what a cookie cannot hold', () => {
    const { doc, jar } = cookieJar(page);
    const area = createCookieArea(doc, page);
    area.set('k', 'v w');
    expect(Array.from(jar.keys())).toEqual(['k|/|']);
    expect(() => area.set('k', 'a;b')).toThrow('Cookie values');
  });

  it('says so when the browser does not keep a cookie', () => {
    const { doc } = cookieJar(page, { refuse: true });
    expect(() => createCookieArea(doc, page).set('k', 'v')).toThrow('The browser didn’t keep this cookie.');
  });

  it('removes a cookie whatever path and domain it was set with', () => {
    const { doc, jar } = cookieJar(page);
    doc.cookie = 'a=1; path=/shop; domain=example.com';
    doc.cookie = 'a=2; path=/shop/';
    doc.cookie = 'b=3';
    const area = createCookieArea(doc, page);
    area.remove('a');
    expect(area.items()).toEqual([{ key: 'b', value: '3' }]);
    area.clear();
    expect(jar.size).toBe(0);
  });

  it('reports cookies it cannot remove', () => {
    const { doc } = cookieJar(page);
    doc.cookie = 'stuck=1; path=/elsewhere';
    doc.cookie = 'fine=1; path=/';
    const area = createCookieArea(doc, page);
    expect(() => area.remove('stuck')).toThrow('"stuck" couldn’t be removed from JavaScript.');
    expect(() => area.clear()).toThrow('Some cookies couldn’t be removed from JavaScript: stuck.');
    expect(area.items()).toEqual([{ key: 'stuck', value: '1' }]);
  });

  it('reports why cookies are unavailable', () => {
    const { doc } = cookieJar(page, { throws: true });
    expect(createCookieArea(doc, page).error()).toBe('cookies are disabled');
  });

  it('works with a real document', () => {
    const area = createCookieArea(document, location);
    area.set('otg_test', '1');
    expect(area.items()).toContainEqual({ key: 'otg_test', value: '1' });
    area.remove('otg_test');
    expect(area.items()).not.toContainEqual({ key: 'otg_test', value: '1' });
  });
});
