import type { NewRecord, OnTheGoApi, ToolContext } from '../types.ts';
import { fileUrl, parseTools, readConfig, resolveBase } from './config.ts';
import { createCapture, installConsoleCapture, installErrorCapture } from './capture.ts';
import { createEvents, createSettings, STORAGE_PREFIX } from './services.ts';
import { createRegistry } from './registry.ts';
import { loadScript } from './loader.ts';
import { createNetworkLog, installNetworkCapture } from './network.ts';
import { installResourceCapture } from './resources.ts';
import { createWorkerLog, installWorkerCapture } from './workers.ts';

export const VERSION: string = typeof __OTG_VERSION__ === 'string' ? __OTG_VERSION__ : '0.0.0-development';

export interface BootEnvironment {
  win: Window & typeof globalThis;
  /** The bootstrap's own <script>, read from document.currentScript. */
  script: HTMLScriptElement | null;
  /** Insert <script> tags for the wrapper and tools. Default: true. */
  load?: boolean;
}

/**
 * Starts OnTheGo: reads config, installs capture, creates window.OnTheGo,
 * and loads the wrapper and tools. Returns the existing API when OnTheGo is
 * already running, so loading the bootstrap twice is harmless.
 *
 * Without an `otg.tools` parameter it does nothing and returns null: the
 * page runs exactly as if the bootstrap were not there. Capture is only
 * installed for the tools that use it.
 */
export function boot(env: BootEnvironment): OnTheGoApi | null {
  const { win } = env;
  const existing = win.OnTheGo;
  if (existing && existing.__bootstrapped) return existing;

  const doc = win.document;
  const scriptSrc = env.script && env.script.src ? env.script.src : '';
  // Stack frames may omit the query string, so match on the path alone.
  const selfPath = scriptSrc.split(/[?#]/)[0] ?? '';
  const config = readConfig(scriptSrc, win.location.search);
  const tools = parseTools(config.tools);
  if (!tools) return null;
  const { ids, invalid } = tools;
  const base = resolveBase(config, scriptSrc, win.location.href);

  let native: OnTheGoApi['nativeConsole'] = {};
  const internalLog = (level: 'warn' | 'error', ...args: unknown[]) => {
    const fn = native[level] ?? native.log;
    fn?.call(win.console, '[OnTheGo]', ...args);
  };

  const capture = createCapture({
    selfPath,
    onListenerError: (err) => internalLog('warn', 'A capture listener failed:', err)
  });
  // The console and requests are only patched for the tools that show them.
  if (ids.includes('console')) {
    native = installConsoleCapture(win.console, capture);
    installErrorCapture(win, capture);
  } else {
    const methods = win.console as unknown as Record<string, OnTheGoApi['nativeConsole'][string]>;
    native = { log: methods.log, warn: methods.warn, error: methods.error };
  }

  // Before the network capture wraps it, so OnTheGo's own reads stay out of the log.
  const nativeFetch = typeof win.fetch === 'function' ? win.fetch.bind(win) : undefined;
  let network: OnTheGoApi['network'] = null;
  if (ids.includes('network')) {
    const log = createNetworkLog({ onListenerError: (err) => internalLog('warn', 'A network listener failed:', err) });
    installNetworkCapture(win, log);
    // OnTheGo's own files aren't the page's business.
    installResourceCapture(win, log, { ignore: (url) => !!base && url.startsWith(base) });
    network = log;
  }

  const storage = () => {
    try {
      return win.localStorage;
    } catch {
      return null;
    }
  };
  const settings = (namespace: string) => createSettings(namespace, storage);

  let workers: OnTheGoApi['workers'] = null;
  if (ids.includes('workers')) {
    const log = createWorkerLog({ onListenerError: (err) => internalLog('warn', 'A workers listener failed:', err) });
    const workerSettings = settings('tool:workers');
    // On unless turned off in the Workers tool.
    installWorkerCapture(win, log, { capture, forwardConsole: () => workerSettings.get<boolean>('console', true) !== false });
    workers = log;
  }

  const report = (level: 'warn' | 'error' | 'info', message: string) => {
    capture.add({ type: 'onthego', level, message } as NewRecord);
  };

  const events = createEvents((name, err) => internalLog('warn', 'An event handler for "' + name + '" failed:', err));

  const api = {} as OnTheGoApi;
  const createContext = (id: string): ToolContext => {
    const ctx = { id, config, capture, events, settings: settings('tool:' + id) } as Omit<ToolContext, 'ui'> as ToolContext;
    // The wrapper attaches its helpers later, so read them lazily.
    Object.defineProperty(ctx, 'ui', { get: () => api.ui, enumerable: true });
    return ctx;
  };
  const registry = createRegistry(createContext, report);

  Object.assign(api, {
    __bootstrapped: true,
    version: VERSION,
    config,
    base,
    storagePrefix: STORAGE_PREFIX,
    nativeConsole: native,
    nativeFetch,
    capture,
    network,
    workers,
    events,
    settings,
    register: registry.register,
    onRegister: registry.onRegister,
    tools: registry.tools,
    ui: null
  } satisfies OnTheGoApi);
  win.OnTheGo = api;

  for (const id of invalid) {
    report('warn', 'Ignored the tool name "' + id + '" (use lowercase letters, digits, dashes).');
  }

  if (env.load !== false) {
    const load = (name: string, path: string) => {
      const url = fileUrl(config, base, name, path, win.location.href);
      if (!url) {
        report('error', 'Could not work out where to load "' + name + '" from. ' +
          'Load bootstrap.js from a URL, or set the otg.base or otg.src.' + name + ' parameter.');
        return;
      }
      loadScript(doc, name, url, () => {
        report('error', 'Could not load "' + name + '" from ' + url);
        internalLog('warn', 'Could not load "' + name + '" from ' + url);
      });
    };
    load('wrapper', 'wrapper.js');
    ids.forEach((id) => load(id, 'tools/' + id + '.js'));
  }

  return api;
}
