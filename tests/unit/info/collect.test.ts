import {
  browserSection,
  connectionText,
  onTheGoSection,
  pageSection,
  performanceSection,
  PREFERENCES,
  preferencesSection,
  read,
  rows,
  storageSection,
  toText,
  utcOffset,
  viewportSection,
  type InfoSection
} from '../../../src/tools/info/collect.ts';

const asWindow = (value: object) => value as unknown as Window;
const valueOf = (section: InfoSection, label: string) => section.rows.find((r) => r.label === label)?.value;
const labels = (section: InfoSection) => section.rows.map((r) => r.label);

/** A matchMedia that matches the given queries exactly. */
const media = (...matching: string[]) => (query: string) => ({ matches: matching.includes(query) }) as MediaQueryList;

describe('helpers', () => {
  it('reads values, treating a throw as missing', () => {
    expect(read(() => 1)).toBe(1);
    expect(read(() => { throw new Error('x'); })).toBeUndefined();
  });

  it('builds rows, formatting booleans and dropping missing values', () => {
    expect(rows([['a', true], ['b', false], ['c', 0], ['d', null], ['e', undefined], ['f', ''], ['g', NaN], ['h', 'x']]))
      .toEqual([{ label: 'a', value: 'Yes' }, { label: 'b', value: 'No' }, { label: 'c', value: '0' }, { label: 'h', value: 'x' }]);
  });

  it('describes a connection', () => {
    expect(connectionText(undefined)).toBeNull();
    expect(connectionText({})).toBeNull();
    expect(connectionText({ effectiveType: '4g', downlink: 10, rtt: 50, saveData: true })).toBe('4g · 10 Mb/s · 50 ms RTT · Data Saver on');
    expect(connectionText({ effectiveType: '3g' })).toBe('3g');
  });

  it('formats UTC offsets', () => {
    const at = (offset: number) => ({ getTimezoneOffset: () => offset }) as Date;
    expect(utcOffset(at(0))).toBe('UTC+00:00');
    expect(utcOffset(at(-330))).toBe('UTC+05:30');
    expect(utcOffset(at(480))).toBe('UTC-08:00');
  });

  it('writes the sections as text, skipping nothing', () => {
    const sections = [
      { id: 'a', title: 'First', rows: [{ label: 'One', value: '1' }] },
      { id: 'b', title: 'Second', rows: [] }
    ];
    expect(toText(sections, new Date('2026-12-19T12:00:00Z'))).toBe('OnTheGo info, 2026-12-19T12:00:00.000Z\n\n## First\nOne: 1\n\n## Second\n');
  });
});

describe('pageSection', () => {
  it('describes the real document', () => {
    const section = pageSection(window);
    expect(section.title).toBe('Page');
    expect(valueOf(section, 'URL')).toBe(location.href);
    expect(valueOf(section, 'Rendering mode')).toMatch(/mode$/);
    expect(valueOf(section, 'In a frame')).toBe('No');
  });

  it('handles a document without a title, doctype, language, or viewport tag, in quirks mode', () => {
    const doc = document.implementation.createHTMLDocument('');
    doc.doctype?.remove();
    Object.defineProperty(doc, 'compatMode', { value: 'BackCompat' });
    Object.defineProperty(doc, 'referrer', { get: () => { throw new Error('denied'); } });
    const win = asWindow({ document: doc, location: { href: 'https://x.example/' }, navigator: {}, top: null, self: {} });
    const section = pageSection(win);
    expect(valueOf(section, 'Title')).toBe('(none)');
    expect(valueOf(section, 'Doctype')).toBe('None');
    expect(valueOf(section, 'Rendering mode')).toBe('Quirks mode');
    expect(valueOf(section, 'Language')).toBe('(not set)');
    expect(valueOf(section, 'Viewport meta')).toBe('None');
    expect(valueOf(section, 'Service worker')).toBe('Not supported');
    expect(valueOf(section, 'In a frame')).toBe('Yes');
    expect(labels(section)).not.toContain('Referrer');
  });

  it('shows the doctype, language, viewport tag, and service worker state', () => {
    const doc = document.implementation.createHTMLDocument('Shop');
    doc.documentElement.lang = 'en';
    doc.head.insertAdjacentHTML('beforeend', '<meta name="viewport" content="width=device-width">');
    const base = { document: doc, location: { href: 'https://x.example/' }, isSecureContext: true, crossOriginIsolated: false };
    const controlled = pageSection(asWindow({ ...base, navigator: { serviceWorker: { controller: {} } } }));
    expect([valueOf(controlled, 'Title'), valueOf(controlled, 'Doctype'), valueOf(controlled, 'Language')]).toEqual(['Shop', '<!DOCTYPE html>', 'en']);
    expect(valueOf(controlled, 'Viewport meta')).toBe('width=device-width');
    expect(valueOf(controlled, 'Service worker')).toBe('Controls this page');
    expect(valueOf(controlled, 'Secure context')).toBe('Yes');
    expect(valueOf(pageSection(asWindow({ ...base, navigator: { serviceWorker: { controller: null } } })), 'Service worker')).toBe('None');
  });
});

describe('viewportSection', () => {
  const doc = { documentElement: { clientWidth: 390, clientHeight: 700 } };
  const base = { document: doc, innerWidth: 390, innerHeight: 844, scrollX: 0, scrollY: 120.5, devicePixelRatio: 3 };

  it('describes sizes, zoom, orientation, insets, and color depth', () => {
    const win = asWindow({
      ...base,
      visualViewport: { width: 195, height: 422, scale: 2 },
      screen: { width: 390, height: 844, availWidth: 390, availHeight: 800, colorDepth: 24, orientation: { type: 'portrait-primary', angle: 0 } }
    });
    const section = viewportSection(win, () => '47px 0px 34px 0px');
    expect(section.rows).toEqual([
      { label: 'Window', value: '390 × 844' },
      { label: 'Layout viewport', value: '390 × 700' },
      { label: 'Visual viewport', value: '195 × 422 at 200% zoom' },
      { label: 'Scroll position', value: '0, 120.5' },
      { label: 'Screen', value: '390 × 844' },
      { label: 'Available screen', value: '390 × 800' },
      { label: 'Device pixel ratio', value: '3' },
      { label: 'Orientation', value: 'portrait-primary (0°)' },
      { label: 'Safe-area insets', value: '47px 0px 34px 0px' },
      { label: 'Color depth', value: '24-bit' }
    ]);
  });

  it('leaves out what an older browser lacks, and shows an unzoomed visual viewport plainly', () => {
    const scr = {};
    Object.defineProperty(scr, 'orientation', { get: () => { throw new Error('no'); } });
    const bare = viewportSection(asWindow({ ...base, screen: scr }));
    expect(labels(bare)).toEqual(['Window', 'Layout viewport', 'Scroll position', 'Device pixel ratio']);
    const unzoomed = viewportSection(asWindow({ ...base, screen: {}, visualViewport: { width: 390, height: 844, scale: 1 } }), () => { throw new Error('x'); });
    expect(valueOf(unzoomed, 'Visual viewport')).toBe('390 × 844');
    expect(labels(unzoomed)).not.toContain('Safe-area insets');
  });
});

describe('browserSection', () => {
  const now = new Date('2026-12-19T12:00:00Z');

  it('uses client hints when the browser has them', () => {
    const win = asWindow({
      matchMedia: media('(display-mode: standalone)'),
      navigator: {
        userAgent: 'UA', platform: 'Linux armv8l', languages: ['en-US', 'fr'], hardwareConcurrency: 8, deviceMemory: 4,
        maxTouchPoints: 5, cookieEnabled: true, onLine: false, connection: { effectiveType: '4g' },
        userAgentData: { brands: [{ brand: 'Not A(Brand', version: '99' }, { brand: 'Chromium', version: '140' }], mobile: true, platform: 'Android' }
      }
    });
    const section = browserSection(win, now);
    expect(valueOf(section, 'Brands')).toBe('Chromium 140');
    expect(valueOf(section, 'Mobile')).toBe('Yes');
    expect(valueOf(section, 'Platform')).toBe('Android');
    expect(valueOf(section, 'Languages')).toBe('en-US, fr');
    expect(valueOf(section, 'Memory')).toBe('At least 4 GB');
    expect(valueOf(section, 'Online')).toBe('No');
    expect(valueOf(section, 'Connection')).toBe('4g');
    expect(valueOf(section, 'Installed app')).toBe('Yes');
    expect(valueOf(section, 'UTC offset')).toBe(utcOffset(now));
    expect(valueOf(section, 'Time zone')).toBeTruthy();
  });

  it('falls back without client hints, and notices an iOS home-screen app', () => {
    const win = asWindow({
      matchMedia: () => { throw new Error('none'); },
      navigator: { userAgent: 'Safari', platform: 'iPhone', languages: [], language: 'en', standalone: true }
    });
    const section = browserSection(win, now);
    expect(labels(section)).not.toContain('Brands');
    expect(labels(section)).not.toContain('Mobile');
    expect(labels(section)).not.toContain('Memory');
    expect(valueOf(section, 'Platform')).toBe('iPhone');
    expect(valueOf(section, 'Languages')).toBe('en');
    expect(valueOf(section, 'Installed app')).toBe('Yes');
    const browserTab = browserSection(asWindow({ matchMedia: media(), navigator: { userAgentData: { brands: 'odd' } } }), now);
    expect(valueOf(browserTab, 'Installed app')).toBe('No');
    expect(labels(browserTab)).not.toContain('Brands');
  });
});

describe('preferencesSection', () => {
  it('reports the first matching value of each feature, and leaves out unknown features', () => {
    const win = asWindow({ matchMedia: media('(prefers-color-scheme: dark)', '(pointer: coarse)', '(any-pointer: fine)', '(hover: none)', '(display-mode: browser)') });
    expect(preferencesSection(win).rows).toEqual([
      { label: 'Color scheme', value: 'dark' },
      { label: 'Pointer', value: 'coarse' },
      { label: 'Any pointer', value: 'fine' },
      { label: 'Hover', value: 'none' },
      { label: 'Display mode', value: 'browser' }
    ]);
    expect(PREFERENCES).toHaveLength(12);
    expect(preferencesSection(asWindow({})).rows).toEqual([]);
  });
});

describe('performanceSection', () => {
  const perf = (entries: Record<string, object[]>, extra: object = {}) =>
    ({ getEntriesByType: (type: string) => entries[type] ?? [], ...extra });

  it('reports navigation timing, paints, resources, and heap', () => {
    const win = asWindow({
      performance: perf({
        navigation: [{ type: 'navigate', responseStart: 120, domContentLoadedEventEnd: 640, loadEventEnd: 1250, transferSize: 5400 }],
        paint: [{ name: 'first-paint', startTime: 300 }, { name: 'first-contentful-paint', startTime: 310 }],
        resource: [{}, {}, {}]
      }, { memory: { usedJSHeapSize: 12_000_000, jsHeapSizeLimit: 4_000_000_000 } })
    });
    expect(performanceSection(win).rows).toEqual([
      { label: 'Navigation type', value: 'navigate' },
      { label: 'Time to first byte', value: '120 ms' },
      { label: 'DOM content loaded', value: '640 ms' },
      { label: 'Load', value: '1.25 s' },
      { label: 'Page transfer size', value: '5.4 kB' },
      { label: 'First paint', value: '300 ms' },
      { label: 'First contentful paint', value: '310 ms' },
      { label: 'Resources loaded', value: '3' },
      { label: 'JS heap', value: '12.0 MB of 4000.0 MB' }
    ]);
  });

  it('says when the load has not finished, and leaves out what is missing', () => {
    const loading = performanceSection(asWindow({ performance: perf({ navigation: [{ type: 'reload', loadEventEnd: 0, transferSize: 0 }] }) }));
    expect(valueOf(loading, 'Load')).toBe('Not finished');
    expect(labels(loading)).not.toContain('Page transfer size');
    expect(performanceSection(asWindow({})).rows).toEqual([]);
    const throwing = performanceSection(asWindow({ performance: { getEntriesByType: () => { throw new Error('x'); } } }));
    expect(throwing.rows).toEqual([{ label: 'Resources loaded', value: '0' }]);
  });
});

describe('storageSection', () => {
  it('reports usage, quota, and persistence', async () => {
    const win = asWindow({ navigator: { storage: { estimate: async () => ({ usage: 2500, quota: 1_000_000 }), persisted: async () => false } } });
    expect((await storageSection(win))?.rows).toEqual([
      { label: 'Used', value: '2.5 kB' }, { label: 'Quota', value: '1.0 MB' }, { label: 'Persistent', value: 'No' }
    ]);
    const partial = asWindow({ navigator: { storage: { estimate: async () => ({}) } } });
    expect((await storageSection(partial))?.rows).toEqual([]);
  });

  it('is null without the API or when it fails', async () => {
    expect(await storageSection(asWindow({ navigator: {} }))).toBeNull();
    expect(await storageSection(asWindow({ navigator: { storage: {} } }))).toBeNull();
    expect(await storageSection(asWindow({ navigator: { storage: { estimate: async () => { throw new Error('x'); } } } }))).toBeNull();
  });
});

describe('onTheGoSection', () => {
  it('lists the version, tools, base, and parameters', () => {
    const tools = () => [{ id: 'console' }, { id: 'info' }] as ReturnType<Parameters<typeof onTheGoSection>[0]['tools']>;
    expect(onTheGoSection({ version: '1.2.3', base: 'https://cdn.example/otg/', config: { tools: '', open: '1' }, tools }).rows).toEqual([
      { label: 'Version', value: '1.2.3' },
      { label: 'Tools', value: 'console, info' },
      { label: 'Loaded from', value: 'https://cdn.example/otg/' },
      { label: 'Parameters', value: 'otg.tools otg.open=1' }
    ]);
    expect(onTheGoSection({ version: '1', base: null, config: {}, tools: () => [] }).rows.slice(1)).toEqual([
      { label: 'Tools', value: '(none)' }, { label: 'Loaded from', value: '(inline)' }, { label: 'Parameters', value: '(none)' }
    ]);
  });
});
