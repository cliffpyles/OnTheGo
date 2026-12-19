/**
 * Adds the loads the page makes itself (scripts, stylesheets, images, fonts,
 * media, frames, and the document) to the network log, from the browser's
 * Resource Timing API. Headers and bodies of these loads aren't visible to
 * scripts, so entries carry timing and sizes only.
 */
import type { ResourceTiming } from '../types.ts';
import type { NetworkRecorder, NewEntry } from './network.ts';

type PerfWindow = Window & typeof globalThis;

/** Initiators that fetch and XMLHttpRequest capture already logs, with more detail. */
const CAPTURED = new Set(['fetch', 'xmlhttprequest']);

type Timing = PerformanceResourceTiming & { responseStatus?: number };

const span = (end: number, start: number) => (end > 0 && start > 0 && end >= start ? end - start : 0);

/** The time spent in each phase, or null when the server hides it (cross-origin without Timing-Allow-Origin). */
export function phasesOf(t: Timing): ResourceTiming['phases'] {
  if (!t.responseStart || !t.requestStart) return null;
  return {
    redirect: span(t.redirectEnd, t.redirectStart),
    dns: span(t.domainLookupEnd, t.domainLookupStart),
    connect: span(t.connectEnd, t.connectStart) - span(t.connectEnd, t.secureConnectionStart),
    tls: span(t.connectEnd, t.secureConnectionStart),
    waiting: span(t.responseStart, t.requestStart),
    download: span(t.responseEnd, t.responseStart)
  };
}

/** A network log entry for a Resource Timing entry. */
export function entryFromTiming(t: Timing, timeOrigin: number): NewEntry {
  const isDocument = t.entryType === 'navigation';
  const status = typeof t.responseStatus === 'number' && t.responseStatus > 0 ? t.responseStatus : undefined;
  const encoded = t.encodedBodySize || 0;
  return {
    kind: isDocument ? 'document' : 'resource',
    method: 'GET',
    url: t.name,
    time: Math.round(timeOrigin + t.startTime),
    start: t.startTime,
    requestHeaders: [],
    requestBody: null,
    state: 'done',
    status,
    headersAt: t.responseStart || undefined,
    endAt: t.responseEnd || t.startTime + t.duration,
    responseBody: { text: null, size: encoded || null, truncated: false, note: 'Loaded by the page: the body isn’t visible to scripts' },
    timing: {
      initiator: isDocument ? 'navigation' : t.initiatorType || 'other',
      protocol: t.nextHopProtocol || '',
      transferSize: t.transferSize || 0,
      encodedSize: encoded,
      decodedSize: t.decodedBodySize || 0,
      phases: phasesOf(t)
    }
  };
}

export interface ResourceCaptureOptions {
  /** Loads to leave out, such as OnTheGo's own files. */
  ignore?: (url: string) => boolean;
}

/** Logs resource loads, including those from before this ran. Returns a function that stops it. */
export function installResourceCapture(win: PerfWindow, log: NetworkRecorder, options: ResourceCaptureOptions = {}): () => void {
  const Observer = win.PerformanceObserver;
  if (typeof Observer !== 'function') return () => {};
  const timeOrigin = win.performance.timeOrigin || Date.now() - win.performance.now();
  // Chrome can report the same entry more than once (the navigation entry in particular).
  const seen = new Set<string>();
  const add = (list: PerformanceObserverEntryList) => {
    for (const t of list.getEntries() as Timing[]) {
      try {
        if (t.entryType === 'resource' && CAPTURED.has(t.initiatorType)) continue;
        if (options.ignore?.(t.name)) continue;
        const key = t.entryType + ' ' + t.startTime + ' ' + t.name;
        if (seen.has(key)) continue;
        seen.add(key);
        log.start(entryFromTiming(t, timeOrigin));
      } catch {
        /* never let logging break the page */
      }
    }
  };
  const observers: PerformanceObserver[] = [];
  for (const type of ['navigation', 'resource']) {
    try {
      const observer = new Observer(add);
      observer.observe({ type, buffered: true });
      observers.push(observer);
    } catch {
      /* the entry type isn't supported */
    }
  }
  return () => observers.forEach((o) => o.disconnect());
}
