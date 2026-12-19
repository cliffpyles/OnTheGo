import { createNetworkLog } from '../../src/bootstrap/network.ts';
import { entryFromTiming, installResourceCapture, phasesOf } from '../../src/bootstrap/resources.ts';
import type { NetworkEntry } from '../../src/types.ts';

type PerfWindow = Window & typeof globalThis;

const timingEntry = (fields: Record<string, unknown> = {}) => ({
  entryType: 'resource', name: 'https://cdn.example/app.js', initiatorType: 'script', startTime: 100, duration: 60,
  redirectStart: 0, redirectEnd: 0, domainLookupStart: 101, domainLookupEnd: 106, connectStart: 106, secureConnectionStart: 110,
  connectEnd: 116, requestStart: 117, responseStart: 140, responseEnd: 160, transferSize: 1300, encodedBodySize: 1000,
  decodedBodySize: 4000, nextHopProtocol: 'h2', ...fields
}) as unknown as PerformanceResourceTiming;

describe('phasesOf', () => {
  it('splits a load into its phases', () => {
    expect(phasesOf(timingEntry())).toEqual({ redirect: 0, dns: 5, connect: 4, tls: 6, waiting: 23, download: 20 });
    expect(phasesOf(timingEntry({ secureConnectionStart: 0, redirectStart: 90, redirectEnd: 99 })))
      .toEqual({ redirect: 9, dns: 5, connect: 10, tls: 0, waiting: 23, download: 20 });
  });

  it('is null when the server hides the timing', () => {
    expect(phasesOf(timingEntry({ responseStart: 0, requestStart: 0 }))).toBeNull();
  });
});

describe('entryFromTiming', () => {
  it('makes a finished network entry for a resource', () => {
    expect(entryFromTiming(timingEntry({ responseStatus: 200 }), 1_000_000)).toMatchObject({
      kind: 'resource', method: 'GET', url: 'https://cdn.example/app.js', time: 1_000_100, start: 100, state: 'done',
      status: 200, headersAt: 140, endAt: 160, requestHeaders: [], requestBody: null,
      responseBody: { text: null, size: 1000, truncated: false },
      timing: { initiator: 'script', protocol: 'h2', transferSize: 1300, encodedSize: 1000, decodedSize: 4000 }
    });
  });

  it('names the document, and fills in what the browser leaves out', () => {
    const entry = entryFromTiming(timingEntry({
      entryType: 'navigation', initiatorType: '', responseStatus: 0, responseStart: 0, responseEnd: 0, nextHopProtocol: '',
      transferSize: 0, encodedBodySize: 0, decodedBodySize: 0
    }), 0);
    expect(entry).toMatchObject({ kind: 'document', status: undefined, headersAt: undefined, endAt: 160, responseBody: { size: null } });
    expect(entry.timing).toMatchObject({ initiator: 'navigation', protocol: '', transferSize: 0, encodedSize: 0, decodedSize: 0, phases: null });
    expect(entryFromTiming(timingEntry({ initiatorType: '', transferSize: undefined, decodedBodySize: undefined }), 0).timing)
      .toMatchObject({ initiator: 'other', transferSize: 0, decodedSize: 0 });
  });
});

describe('installResourceCapture', () => {
  function fakeObserverWindow(entries: unknown[], options: { unsupported?: string[] } = {}) {
    const observers: Array<{ type: string; disconnect: ReturnType<typeof vi.fn> }> = [];
    class Observer {
      callback: (list: { getEntries(): unknown[] }) => void;
      disconnect = vi.fn();
      constructor(callback: (list: { getEntries(): unknown[] }) => void) {
        this.callback = callback;
      }
      observe({ type }: { type: string }) {
        if (options.unsupported?.includes(type)) throw new TypeError('unsupported');
        observers.push({ type, disconnect: this.disconnect });
        this.callback({ getEntries: () => entries.filter((e) => (e as { entryType: string }).entryType === type) });
      }
    }
    const win = { PerformanceObserver: Observer, performance: { timeOrigin: 0, now: () => 0 } } as unknown as PerfWindow;
    return { win, observers };
  }

  it('logs the document and resources, but not fetches, XHRs, or ignored URLs', () => {
    const { win, observers } = fakeObserverWindow([
      timingEntry({ entryType: 'navigation', name: 'https://pen.example/' }),
      // Reported twice, as Chrome sometimes does: logged once.
      timingEntry({ entryType: 'navigation', name: 'https://pen.example/' }),
      timingEntry(),
      timingEntry({ initiatorType: 'fetch', name: 'https://api.example/a' }),
      timingEntry({ initiatorType: 'xmlhttprequest', name: 'https://api.example/b' }),
      timingEntry({ name: 'https://cdn.example/onthego/wrapper.js' }),
      { entryType: 'resource', get name(): string { throw new Error('hostile'); }, initiatorType: 'img' }
    ]);
    const log = createNetworkLog();
    const stop = installResourceCapture(win, log, { ignore: (url) => url.includes('/onthego/') });
    expect(log.entries().map((e) => [e.kind, e.url, e.state])).toEqual([
      ['document', 'https://pen.example/', 'done'],
      ['resource', 'https://cdn.example/app.js', 'done']
    ]);
    stop();
    expect(observers.map((o) => o.disconnect.mock.calls.length)).toEqual([1, 1]);
  });

  it('carries on without entry types the browser doesn’t support, or without PerformanceObserver', () => {
    const { win, observers } = fakeObserverWindow([timingEntry()], { unsupported: ['navigation'] });
    const log = createNetworkLog();
    installResourceCapture(win, log);
    expect([observers.map((o) => o.type), log.entries().length]).toEqual([['resource'], 1]);
    expect(() => installResourceCapture({ performance } as unknown as PerfWindow, log)()).not.toThrow();
  });

  it('works out the time origin when the browser doesn’t give one', () => {
    const { win } = fakeObserverWindow([timingEntry()]);
    (win.performance as { timeOrigin: number }).timeOrigin = 0;
    const now = vi.spyOn(Date, 'now').mockReturnValue(5000);
    const log = createNetworkLog();
    installResourceCapture(win, log);
    now.mockRestore();
    expect(log.entries()[0]?.time).toBe(5100);
  });

  it('logs real loads in the browser', async () => {
    const log = createNetworkLog();
    const stop = installResourceCapture(window as PerfWindow, log);
    const url = new URL('/missing-' + Date.now() + '.png', location.href).href;
    const img = new Image();
    await new Promise((resolve) => {
      img.onerror = img.onload = resolve;
      img.src = url;
    });
    const found = await new Promise<NetworkEntry>((resolve) => {
      const check = () => {
        const entry = log.entries().find((e) => e.url === url);
        if (entry) resolve(entry);
        else setTimeout(check, 20);
      };
      check();
    });
    stop();
    expect([found.kind, found.timing?.initiator, found.state]).toEqual(['resource', 'img', 'done']);
    expect(log.entries().some((e) => e.kind === 'document')).toBe(true);
  });
});
