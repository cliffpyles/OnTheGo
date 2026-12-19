import { boot, VERSION } from '../../../src/bootstrap/boot.ts';
import { loadScript } from '../../../src/bootstrap/loader.ts';
import type { InternalRecord, OnTheGoApi } from '../../../src/types.ts';
import { fakeScript, fakeWindow } from '../../helpers/fake-window.ts';
import { start } from '../../helpers/start.ts';

afterEach(() => {
  document.head.querySelectorAll('script[data-onthego]').forEach((s) => s.remove());
});


const internal = (api: OnTheGoApi) =>
  api.capture.all().filter((r): r is InternalRecord => r.type === 'onthego').map((r) => r.message);

const loaded = () =>
  Array.from(document.head.querySelectorAll<HTMLScriptElement>('script[data-onthego]')).map((s) => [
    s.getAttribute('data-onthego'),
    s.src
  ]);

describe('boot', () => {
  it('creates window.OnTheGo with config, base and version', () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.open=1&otg.tools=console' });
    const api = start({ win, script: fakeScript('https://cdn.example/otg/bootstrap.js?otg.tools=console'), load: false });
    expect(win.OnTheGo).toBe(api);
    expect(api).toMatchObject({
      __bootstrapped: true,
      version: VERSION,
      config: { tools: 'console', open: '1' },
      base: 'https://cdn.example/otg/',
      storagePrefix: 'onthego:',
      ui: null
    });
    expect(VERSION).toBe('0.0.0-test');
  });

  it('returns the running instance when booted twice', () => {
    const { win } = fakeWindow();
    const first = start({ win, script: null, load: false });
    expect(start({ win, script: fakeScript('https://other/bootstrap.js'), load: false })).toBe(first);
  });

  it('loads the wrapper, then each requested tool, from its own base, in order', () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p' });
    start({ win, script: fakeScript('https://cdn.example/otg/bootstrap.js?otg.tools=elements,console') });
    expect(loaded()).toEqual([
      ['wrapper', 'https://cdn.example/otg/wrapper.js'],
      ['elements', 'https://cdn.example/otg/tools/elements.js'],
      ['console', 'https://cdn.example/otg/tools/console.js']
    ]);
    const scripts = document.head.querySelectorAll<HTMLScriptElement>('script[data-onthego]');
    expect(Array.from(scripts).every((s) => s.async === false)).toBe(true);
  });

  it('honours otg.base and otg.src.<name> from the page URL', () => {
    const { win } = fakeWindow({
      href: 'https://pen.example/p?otg.tools=console&otg.base=https://files.example/x&otg.src.console=https://c.example/c.js'
    });
    start({ win, script: null });
    expect(loaded()).toEqual([
      ['wrapper', 'https://files.example/x/wrapper.js'],
      ['console', 'https://c.example/c.js']
    ]);
  });

  it('explains what to set when an inline bootstrap has no base', () => {
    const { win } = fakeWindow();
    const api = start({ win, script: null });
    expect(loaded()).toEqual([]);
    expect(internal(api)).toEqual([
      expect.stringContaining('set the otg.base or otg.src.wrapper parameter'),
      expect.stringContaining('otg.src.console')
    ]);
  });

  it('reports ignored tool names', () => {
    const { win } = fakeWindow({ href: 'https://pen.example/?otg.tools=console,Bad!' });
    const api = start({ win, script: null, load: false });
    expect(internal(api)).toContain('Ignored the tool name "bad!" (use lowercase letters, digits, dashes).');
  });

  it('reports a script that fails to load, both in the capture and on the native console', () => {
    const { win, console: native } = fakeWindow();
    const api = start({ win, script: fakeScript('https://cdn.example/otg/bootstrap.js') });
    const wrapper = document.head.querySelector('script[data-onthego="wrapper"]') as HTMLScriptElement;
    wrapper.dispatchEvent(new Event('error'));
    expect(internal(api)).toContain('Could not load "wrapper" from https://cdn.example/otg/wrapper.js');
    expect(native.warn).toHaveBeenCalledWith('[OnTheGo]', expect.stringContaining('Could not load "wrapper"'));
  });

  it('captures console output, errors and rejections from the moment it runs', () => {
    const { win } = fakeWindow();
    const api = start({ win, script: null, load: false });
    win.console.log('early');
    win.dispatchEvent(new ErrorEvent('error', { message: 'boom' }));
    expect(api.capture.all().map((r) => r.type)).toEqual(expect.arrayContaining(['console', 'error']));
  });

  it("strips its own frames from captured stacks using the script's path", () => {
    const { win } = fakeWindow();
    const api = start({ win, script: fakeScript('https://cdn.example/otg/bootstrap.js?otg.tools=x'), load: false });
    expect(api.capture.cleanStack('at a (https://cdn.example/otg/bootstrap.js:1:1)\nat b (p.js:2:2)')).toBe('at b (p.js:2:2)');
  });

  it('gives tools a context with namespaced settings, shared services, and a live ui reference', () => {
    const { win, storage } = fakeWindow();
    const api = start({ win, script: null, load: false });
    const tool = api.register({ id: 'demo' });
    expect(tool?.ctx).toMatchObject({ id: 'demo', capture: api.capture, events: api.events, config: api.config });
    tool?.ctx.settings.set('k', 1);
    expect(storage.getItem('onthego:tool:demo:k')).toBe('1');
    expect(tool?.ctx.ui).toBeNull();
    const ui = {} as NonNullable<typeof api.ui>;
    api.ui = ui;
    expect(tool?.ctx.ui).toBe(ui);
    expect(api.tools()).toHaveLength(1);
  });

  it('keeps working when localStorage throws', () => {
    const { win } = fakeWindow({ storage: 'throws' });
    const api = start({ win, script: null, load: false });
    const settings = api.settings('x');
    settings.set('k', 1);
    expect(settings.get('k', 'fallback')).toBe('fallback');
  });

  it('logs failing capture listeners and event handlers to the native console', () => {
    const { win, console: native } = fakeWindow();
    const api = start({ win, script: null, load: false });
    api.capture.subscribe(() => {
      throw new Error('listener');
    });
    api.events.on('e', () => {
      throw new Error('handler');
    });
    win.console.info('x');
    api.events.emit('e');
    expect(native.warn).toHaveBeenCalledWith('[OnTheGo]', 'A capture listener failed:', expect.any(Error));
    expect(native.warn).toHaveBeenCalledWith('[OnTheGo]', 'An event handler for "e" failed:', expect.any(Error));
  });

  it('leaves fetch and XMLHttpRequest alone unless the network tool is requested', () => {
    const { win } = fakeWindow();
    const fetch = vi.fn();
    Object.assign(win, { fetch });
    const api = start({ win, script: fakeScript('https://cdn.example/bootstrap.js?otg.tools=console'), load: false });
    expect(api.network).toBeNull();
    expect(win.fetch).toBe(fetch);
  });

  it('logs requests from the start when the network tool is requested', () => {
    const { win, console: native } = fakeWindow({ href: 'https://pen.example/p?otg.tools=console,network' });
    const fetch = vi.fn(() => new Promise(() => {}));
    Object.assign(win, { fetch, performance });
    const api = start({ win, script: null, load: false });
    expect(win.fetch).not.toBe(fetch);
    api.network?.subscribe(() => {
      throw new Error('listener');
    });
    void win.fetch('/api/items');
    expect(fetch).toHaveBeenCalled();
    expect(api.network?.entries().map((e) => [e.method, e.url])).toEqual([['GET', 'https://pen.example/api/items']]);
    expect(native.warn).toHaveBeenCalledWith('[OnTheGo]', 'A network listener failed:', expect.any(Error));
  });

  it('logs the files the page loads, leaving out OnTheGo’s own', () => {
    const entries = ['https://cdn.example/otg/wrapper.js', 'https://cdn.example/site.css'].map((name) => ({
      entryType: 'resource', name, initiatorType: 'link', startTime: 1, duration: 1
    }));
    class Observer {
      callback: (list: { getEntries(): unknown[] }) => void;
      constructor(callback: (list: { getEntries(): unknown[] }) => void) {
        this.callback = callback;
      }
      observe({ type }: { type: string }) {
        this.callback({ getEntries: () => (type === 'resource' ? entries : []) });
      }
      disconnect() {}
    }
    for (const script of [fakeScript('https://cdn.example/otg/bootstrap.js'), null]) {
      // Without a script URL there is no base, so nothing is left out.
      const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=network' });
      Object.assign(win, { PerformanceObserver: Observer, performance });
      const api = start({ win, script, load: false });
      expect(api.network?.entries().map((e) => e.url)).toEqual(script ? ['https://cdn.example/site.css'] : entries.map((e) => e.name));
    }
  });

  it('logs workers when the workers tool is requested, capturing their console unless the setting is off', () => {
    class FakeWorker extends EventTarget {
      postMessage() {}
      terminate() {}
    }
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=workers' });
    const blobUrls = { createObjectURL: () => 'blob:wrapper', revokeObjectURL: () => {} };
    Object.assign(win, { Worker: FakeWorker, URL: blobUrls, Blob, MessageChannel, setTimeout: () => 0 });
    const api = start({ win, script: null, load: false });
    expect(api.workers).not.toBeNull();
    new (win as unknown as { Worker: typeof Worker }).Worker('w.js');
    expect(api.workers?.entries().map((e) => [e.url, e.consoleForwarded])).toEqual([['https://pen.example/w.js', true]]);
    api.settings('tool:workers').set('console', false);
    new (win as unknown as { Worker: typeof Worker }).Worker('w2.js');
    expect(api.workers?.entries()[1]?.consoleForwarded).toBe(false);
    expect(typeof api.nativeFetch === 'function' || api.nativeFetch === undefined).toBe(true);
    api.workers?.subscribe(() => {
      throw new Error('listener');
    });
    new (win as unknown as { Worker: typeof Worker }).Worker('w3.js');
    expect(api.workers?.entries()).toHaveLength(3);
  });

  it('leaves workers alone unless the workers tool is requested', () => {
    const { win } = fakeWindow();
    const api = start({ win, script: null, load: false });
    expect(api.workers).toBeNull();
  });

  it('falls back to native log when the console has no warn method', () => {
    const { win, console: native } = fakeWindow();
    delete (win.console as unknown as Record<string, unknown>).warn;
    const api = start({ win, script: null, load: false });
    api.events.on('e', () => {
      throw new Error('handler');
    });
    api.events.emit('e');
    expect(native.log).toHaveBeenCalledWith('[OnTheGo]', expect.stringContaining('failed'), expect.any(Error));
  });
});

describe('boot without otg.tools', () => {
  it('does nothing at all: no window.OnTheGo, no patching, no listeners, no scripts', () => {
    const { win, console: native } = fakeWindow({ href: 'https://pen.example/p?q=1&otg.open=1&otg.base=https://x.example/' });
    const fetch = vi.fn();
    const consoleLog = win.console.log;
    Object.assign(win, { fetch });
    const addEventListener = vi.spyOn(win, 'addEventListener');
    expect(boot({ win, script: fakeScript('https://cdn.example/otg/bootstrap.js') })).toBeNull();
    expect(win.OnTheGo).toBeUndefined();
    expect(win.console.log).toBe(consoleLog);
    expect(win.fetch).toBe(fetch);
    expect(addEventListener).not.toHaveBeenCalled();
    expect(loaded()).toEqual([]);
    expect(native.log).not.toHaveBeenCalled();
  });

  it('starts later if a second bootstrap has otg.tools', () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p' });
    expect(boot({ win, script: null, load: false })).toBeNull();
    expect(start({ win, script: fakeScript('https://cdn.example/bootstrap.js?otg.tools=console'), load: false })).toBe(win.OnTheGo);
  });
});

describe('boot with otg.tools', () => {
  it('loads every tool when otg.tools lists none', () => {
    for (const search of ['?otg.tools', '?otg.tools=', '?otg.tools=,%20,']) {
      document.head.querySelectorAll('script[data-onthego]').forEach((el) => el.remove());
      const { win } = fakeWindow({ href: 'https://pen.example/p' + search });
      Object.assign(win, { fetch: vi.fn(), performance });
      const api = start({ win, script: fakeScript('https://cdn.example/otg/bootstrap.js') });
      expect(loaded().map(([name]) => name)).toEqual(['wrapper', 'console', 'elements', 'network', 'storage', 'workers', 'info']);
      expect(api.network).not.toBeNull();
    }
  });

  it('loads only the listed tools, and leaves the console alone without the console tool', () => {
    const { win, console: native } = fakeWindow({ href: 'https://pen.example/p?otg.tools=elements' });
    const consoleLog = win.console.log;
    const addEventListener = vi.spyOn(win, 'addEventListener');
    const api = start({ win, script: fakeScript('https://cdn.example/otg/bootstrap.js') });
    expect(loaded().map(([name]) => name)).toEqual(['wrapper', 'elements']);
    expect(win.console.log).toBe(consoleLog);
    expect(addEventListener).not.toHaveBeenCalled();
    win.console.log('not captured');
    expect(api.capture.all()).toEqual([]);
    // OnTheGo's own warnings still reach the real console.
    api.events.on('e', () => {
      throw new Error('handler');
    });
    api.events.emit('e');
    expect(native.warn).toHaveBeenCalledWith('[OnTheGo]', expect.stringContaining('failed'), expect.any(Error));
    expect(api.nativeConsole.error).toBe(native.error);
  });

  it('lets the page URL override otg.tools on the script URL', () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=elements' });
    start({ win, script: fakeScript('https://cdn.example/otg/bootstrap.js?otg.tools=console') });
    expect(loaded().map(([name]) => name)).toEqual(['wrapper', 'elements']);
  });
});

describe('loadScript', () => {
  it('inserts an ordered, marked script into the document element when there is no head', () => {
    const doc = document.implementation.createHTMLDocument('x');
    doc.head.remove();
    const onError = vi.fn();
    const script = loadScript(doc, 'console', 'https://cdn/c.js', onError);
    expect(script.parentNode).toBe(doc.documentElement);
    expect(script.getAttribute('data-onthego')).toBe('console');
    script.dispatchEvent(new Event('error'));
    expect(onError).toHaveBeenCalledOnce();
  });
});
