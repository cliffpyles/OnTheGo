/**
 * Collects facts about the page, the viewport, the browser, the user's
 * preferences, and performance. Every reader is guarded: a property a
 * browser lacks, or one that throws, leaves its row out.
 */
import { formatBytes, formatDuration } from '../../shared/format.ts';
import type { OnTheGoApi } from '../../types.ts';

export interface InfoRow {
  label: string;
  value: string;
}

export interface InfoSection {
  id: string;
  title: string;
  rows: InfoRow[];
}

/** Reads a value, treating a throw as "not available". */
export function read<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

/** Builds rows, leaving out values that are missing or empty. */
export function rows(pairs: Array<[string, unknown]>): InfoRow[] {
  const out: InfoRow[] = [];
  for (const [label, value] of pairs) {
    if (value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value))) continue;
    out.push({ label, value: typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value) });
  }
  return out;
}

const size = (w: unknown, h: unknown) => (typeof w === 'number' && typeof h === 'number' ? `${round(w)} × ${round(h)}` : null);
const round = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
// Browser APIs that are not in every TypeScript lib (client hints, connection, memory).
type Loose = Record<string, any>;
const loose = (value: unknown) => value as Loose;

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function pageSection(win: Window): InfoSection {
  const doc = win.document;
  const nav = loose(win.navigator);
  const doctype = doc.doctype;
  return {
    id: 'page',
    title: 'Page',
    rows: rows([
      ['URL', read(() => win.location.href)],
      ['Title', doc.title || '(none)'],
      ['Referrer', read(() => doc.referrer || '(none)')],
      ['Ready state', doc.readyState],
      ['Doctype', doctype ? `<!DOCTYPE ${doctype.name}>` : 'None'],
      ['Rendering mode', doc.compatMode === 'BackCompat' ? 'Quirks mode' : 'Standards mode'],
      ['Character set', doc.characterSet],
      ['Language', doc.documentElement.lang || '(not set)'],
      ['Viewport meta', read(() => doc.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? 'None')],
      ['Secure context', read(() => win.isSecureContext)],
      ['Cross-origin isolated', read(() => win.crossOriginIsolated)],
      ['Service worker', read(() => (nav.serviceWorker ? (nav.serviceWorker.controller ? 'Controls this page' : 'None') : 'Not supported'))],
      ['In a frame', read(() => win.top !== win.self)],
      ['Last modified', doc.lastModified]
    ])
  };
}

// ---------------------------------------------------------------------------
// Viewport and screen
// ---------------------------------------------------------------------------

/** Safe-area insets as "top right bottom left", from an element styled with env(). */
export type InsetProbe = () => string | null;

export function viewportSection(win: Window, probeInsets?: InsetProbe): InfoSection {
  const vv = loose(win).visualViewport as VisualViewport | null | undefined;
  const scr = loose(win.screen);
  const orientation = read(() => scr.orientation as ScreenOrientation | undefined);
  const root = win.document.documentElement;
  return {
    id: 'viewport',
    title: 'Viewport and screen',
    rows: rows([
      ['Window', size(win.innerWidth, win.innerHeight)],
      ['Layout viewport', size(root.clientWidth, root.clientHeight)],
      ['Visual viewport', vv ? size(vv.width, vv.height) + (vv.scale !== 1 ? ` at ${round(vv.scale * 100)}% zoom` : '') : null],
      ['Scroll position', `${round(win.scrollX)}, ${round(win.scrollY)}`],
      ['Screen', size(scr.width, scr.height)],
      ['Available screen', size(scr.availWidth, scr.availHeight)],
      ['Device pixel ratio', win.devicePixelRatio],
      ['Orientation', orientation ? `${orientation.type} (${orientation.angle}°)` : null],
      ['Safe-area insets', probeInsets ? read(probeInsets) : null],
      ['Color depth', typeof scr.colorDepth === 'number' ? `${scr.colorDepth}-bit` : null]
    ])
  };
}

// ---------------------------------------------------------------------------
// Browser and device
// ---------------------------------------------------------------------------

export function connectionText(connection: Loose | undefined): string | null {
  if (!connection) return null;
  const parts = [
    connection.effectiveType,
    typeof connection.downlink === 'number' ? `${connection.downlink} Mb/s` : null,
    typeof connection.rtt === 'number' ? `${connection.rtt} ms RTT` : null,
    connection.saveData ? 'Data Saver on' : null
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** The UTC offset of a date, as "UTC+05:30". */
export function utcOffset(date: Date): string {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

export function browserSection(win: Window, now = new Date()): InfoSection {
  const nav = loose(win.navigator);
  const hints = nav.userAgentData as Loose | undefined;
  const brands = Array.isArray(hints?.brands)
    ? hints.brands.filter((b: Loose) => !/not.?a.?brand/i.test(b.brand)).map((b: Loose) => `${b.brand} ${b.version}`).join(', ')
    : null;
  const standalone = read(() => win.matchMedia('(display-mode: standalone)').matches) || nav.standalone === true;
  return {
    id: 'browser',
    title: 'Browser and device',
    rows: rows([
      ['User agent', nav.userAgent],
      ['Brands', brands],
      ['Mobile', hints ? hints.mobile : null],
      ['Platform', hints?.platform || nav.platform],
      ['Languages', Array.isArray(nav.languages) && nav.languages.length ? nav.languages.join(', ') : nav.language],
      ['Time zone', read(() => Intl.DateTimeFormat().resolvedOptions().timeZone)],
      ['UTC offset', utcOffset(now)],
      ['CPU cores', nav.hardwareConcurrency],
      ['Memory', typeof nav.deviceMemory === 'number' ? `At least ${nav.deviceMemory} GB` : null],
      ['Touch points', nav.maxTouchPoints],
      ['Cookies enabled', nav.cookieEnabled],
      ['Online', nav.onLine],
      ['Connection', connectionText(nav.connection)],
      ['Installed app', standalone]
    ])
  };
}

// ---------------------------------------------------------------------------
// Preferences (media queries)
// ---------------------------------------------------------------------------

export const PREFERENCES: Array<[label: string, feature: string, values: string[]]> = [
  ['Color scheme', 'prefers-color-scheme', ['dark', 'light']],
  ['Reduced motion', 'prefers-reduced-motion', ['reduce', 'no-preference']],
  ['Contrast', 'prefers-contrast', ['more', 'less', 'custom', 'no-preference']],
  ['Reduced transparency', 'prefers-reduced-transparency', ['reduce', 'no-preference']],
  ['Forced colors', 'forced-colors', ['active', 'none']],
  ['Inverted colors', 'inverted-colors', ['inverted', 'none']],
  ['Pointer', 'pointer', ['coarse', 'fine', 'none']],
  ['Any pointer', 'any-pointer', ['coarse', 'fine', 'none']],
  ['Hover', 'hover', ['hover', 'none']],
  ['Color gamut', 'color-gamut', ['rec2020', 'p3', 'srgb']],
  ['Dynamic range', 'dynamic-range', ['high', 'standard']],
  ['Display mode', 'display-mode', ['fullscreen', 'standalone', 'minimal-ui', 'browser']]
];

export function preferencesSection(win: Window): InfoSection {
  const match = (query: string) => read(() => win.matchMedia(query).matches) === true;
  return {
    id: 'preferences',
    title: 'Preferences',
    // The first value that matches; a feature the browser doesn't know matches nothing and is left out.
    rows: rows(PREFERENCES.map(([label, feature, values]) => [label, values.find((v) => match(`(${feature}: ${v})`))]))
  };
}

// ---------------------------------------------------------------------------
// Performance
// ---------------------------------------------------------------------------

export function performanceSection(win: Window): InfoSection {
  const perf = loose(win).performance as Performance | undefined;
  const entries = (type: string) => read(() => perf?.getEntriesByType(type) ?? []) ?? [];
  const nav = entries('navigation')[0] as PerformanceNavigationTiming | undefined;
  const paint = (name: string) => (entries('paint') as PerformanceEntry[]).find((e) => e.name === name)?.startTime;
  const ms = (value: number | undefined) => (value ? formatDuration(value) : null);
  const memory = (perf as Loose | undefined)?.memory as Loose | undefined;
  return {
    id: 'performance',
    title: 'Performance',
    rows: rows([
      ['Navigation type', nav?.type],
      ['Time to first byte', ms(nav?.responseStart)],
      ['DOM content loaded', ms(nav?.domContentLoadedEventEnd)],
      ['Load', nav ? (nav.loadEventEnd ? formatDuration(nav.loadEventEnd) : 'Not finished') : null],
      ['Page transfer size', nav && nav.transferSize ? formatBytes(nav.transferSize) : null],
      ['First paint', ms(paint('first-paint'))],
      ['First contentful paint', ms(paint('first-contentful-paint'))],
      ['Resources loaded', perf ? entries('resource').length : null],
      ['JS heap', memory && memory.usedJSHeapSize ? `${formatBytes(memory.usedJSHeapSize)} of ${formatBytes(memory.jsHeapSizeLimit)}` : null]
    ])
  };
}

// ---------------------------------------------------------------------------
// Storage quota (async) and OnTheGo
// ---------------------------------------------------------------------------

export async function storageSection(win: Window): Promise<InfoSection | null> {
  const storage = loose(win.navigator).storage as Loose | undefined;
  if (!storage || typeof storage.estimate !== 'function') return null;
  try {
    const estimate = (await storage.estimate()) as { usage?: number; quota?: number };
    const persisted = typeof storage.persisted === 'function' ? ((await storage.persisted()) as boolean) : null;
    return {
      id: 'storage',
      title: 'Storage quota',
      rows: rows([
        ['Used', estimate.usage != null ? formatBytes(estimate.usage) : null],
        ['Quota', estimate.quota != null ? formatBytes(estimate.quota) : null],
        ['Persistent', persisted]
      ])
    };
  } catch {
    return null;
  }
}

export function onTheGoSection(otg: Pick<OnTheGoApi, 'version' | 'base' | 'config' | 'tools'>): InfoSection {
  const params = Object.entries(otg.config).map(([key, value]) => (value === '' ? `otg.${key}` : `otg.${key}=${value}`));
  return {
    id: 'onthego',
    title: 'OnTheGo',
    rows: rows([
      ['Version', otg.version],
      ['Tools', otg.tools().map((tool) => tool.id).join(', ') || '(none)'],
      ['Loaded from', otg.base ?? '(inline)'],
      ['Parameters', params.join(' ') || '(none)']
    ])
  };
}

/** The sections as plain text, for pasting into a bug report. */
export function toText(sections: InfoSection[], now = new Date()): string {
  const lines = [`OnTheGo info, ${now.toISOString()}`];
  for (const section of sections) {
    lines.push('', `## ${section.title}`);
    for (const row of section.rows) lines.push(`${row.label}: ${row.value}`);
  }
  return lines.join('\n') + '\n';
}
