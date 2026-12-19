/*!
 * OnTheGo bootstrap
 *
 * The only file a page needs to reference. It:
 *   1. reads its configuration from its own URL and from the page URL,
 *   2. starts capturing console output, errors, and promise rejections at once,
 *      so events that happen before the tools load are not lost,
 *   3. keeps the registry that tools register with,
 *   4. loads the wrapper UI and the requested tools from the same base URL
 *      it was loaded from.
 *
 * Configuration (on this script's URL; on the page URL, prefix each key with "otg."):
 *   tools=console,elements   tools to load, in tab order (default: console)
 *   open=1 | open=<tool id>  open the panel at startup, optionally on a given tool
 *   launcher=hidden          hide the floating button (open with OnTheGo.ui.open())
 *   base=<url>               load the other files from here instead
 *   src.<name>=<url>         load one file (wrapper or a tool id) from its own URL
 * Page URL values override script URL values.
 */
(function () {
  'use strict';

  // document.currentScript is only set while this top-level code runs,
  // so it must be read before anything else.
  const selfScript = document.currentScript;

  if (window.OnTheGo && window.OnTheGo.__bootstrapped) return;

  const VERSION = '0.1.0';
  const DEFAULT_TOOLS = ['console'];
  const PAGE_PARAM_PREFIX = 'otg.';
  const STORAGE_PREFIX = 'onthego:';
  const BUFFER_LIMIT = 1000;
  const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

  // Original console methods, kept so OnTheGo's own messages never loop
  // through the capture layer.
  const nativeConsole = {};
  const internalLog = (level, ...args) => {
    const fn = nativeConsole[level] || nativeConsole.log || console[level];
    if (fn) fn.call(console, '[OnTheGo]', ...args);
  };

  // ---------------------------------------------------------------------------
  // Configuration
  // ---------------------------------------------------------------------------

  const selfUrl = selfScript && selfScript.src ? selfScript.src : '';
  // Stack traces may omit the query string, so match frames on the path alone.
  const selfPath = selfUrl.split(/[?#]/)[0];

  function readConfig() {
    const merged = {};
    if (selfUrl) {
      try {
        new URL(selfUrl, location.href).searchParams.forEach((value, key) => {
          merged[key] = value;
        });
      } catch (err) { /* ignore a malformed src */ }
    }
    try {
      new URLSearchParams(location.search).forEach((value, key) => {
        if (key.indexOf(PAGE_PARAM_PREFIX) === 0) {
          merged[key.slice(PAGE_PARAM_PREFIX.length)] = value;
        }
      });
    } catch (err) { /* ignore */ }
    return merged;
  }

  function withTrailingSlash(url) {
    return url.charAt(url.length - 1) === '/' ? url : url + '/';
  }

  function resolveBase(cfg) {
    try {
      if (cfg.base) return withTrailingSlash(new URL(cfg.base, location.href).href);
      if (selfUrl) return new URL('.', selfUrl).href;
    } catch (err) { /* fall through */ }
    return null;
  }

  function parseList(value) {
    if (value == null) return null;
    return String(value)
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean);
  }

  const config = readConfig();
  const base = resolveBase(config);

  function fileUrl(name, defaultPath) {
    const override = config['src.' + name];
    try {
      if (override) return new URL(override, base || location.href).href;
      if (base) return new URL(defaultPath, base).href;
    } catch (err) { /* fall through */ }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Capture buffer
  // ---------------------------------------------------------------------------

  const records = [];
  const captureListeners = [];
  let nextRecordId = 1;
  // Depth counter: while OnTheGo is handling a record, console calls made by
  // listeners pass straight through instead of being captured again.
  let handling = 0;

  function addRecord(record) {
    record.id = nextRecordId++;
    record.time = Date.now();
    records.push(record);
    if (records.length > BUFFER_LIMIT) records.splice(0, records.length - BUFFER_LIMIT);
    handling++;
    try {
      for (const listener of captureListeners.slice()) {
        try {
          listener(record);
        } catch (err) {
          internalLog('warn', 'A capture listener failed:', err);
        }
      }
    } finally {
      handling--;
    }
    return record;
  }

  function subscribe(listener) {
    captureListeners.push(listener);
    return function unsubscribe() {
      const index = captureListeners.indexOf(listener);
      if (index >= 0) captureListeners.splice(index, 1);
    };
  }

  // Removes OnTheGo's own frames from a stack trace.
  function cleanStack(stack) {
    if (!stack) return '';
    const lines = String(stack).split('\n');
    const kept = selfPath ? lines.filter((line) => line.indexOf(selfPath) === -1) : lines;
    // Drop a leading bare "Error" line (V8 format) left over from new Error().
    if (kept.length && /^Error\s*$/.test(kept[0])) kept.shift();
    return kept.join('\n').trim();
  }

  function currentStack() {
    try {
      return cleanStack(new Error().stack);
    } catch (err) {
      return '';
    }
  }

  // ---------------------------------------------------------------------------
  // Console capture
  // ---------------------------------------------------------------------------

  const CONSOLE_METHODS = [
    'log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml', 'table',
    'assert', 'count', 'countReset', 'time', 'timeLog', 'timeEnd',
    'group', 'groupCollapsed', 'groupEnd', 'clear'
  ];
  const LEVEL_BY_METHOD = { info: 'info', warn: 'warn', error: 'error', debug: 'debug', assert: 'error' };
  const counters = Object.create(null);
  const timers = Object.create(null);
  const now = () => (window.performance && performance.now ? performance.now() : Date.now());

  function labelOf(args) {
    return args.length && args[0] !== undefined ? String(args[0]) : 'default';
  }

  function elapsed(label) {
    return label + ': ' + (now() - timers[label]).toFixed(3) + ' ms';
  }

  // Turns a console call into a record. Returns null when the call should
  // produce no visible entry (for example a passing console.assert).
  function consoleRecord(method, args) {
    const record = { type: 'console', method, level: LEVEL_BY_METHOD[method] || 'log', args };
    let label;
    switch (method) {
      case 'assert':
        if (args[0]) return null;
        if (typeof args[1] === 'string') {
          record.args = ['Assertion failed: ' + args[1]].concat(args.slice(2));
        } else {
          record.args = ['Assertion failed'].concat(args.slice(1));
        }
        break;
      case 'count':
        label = labelOf(args);
        counters[label] = (counters[label] || 0) + 1;
        record.args = [label + ': ' + counters[label]];
        break;
      case 'countReset':
        counters[labelOf(args)] = 0;
        return null;
      case 'time':
        label = labelOf(args);
        if (label in timers) {
          record.level = 'warn';
          record.args = ["Timer '" + label + "' already exists"];
          break;
        }
        timers[label] = now();
        return null;
      case 'timeLog':
      case 'timeEnd':
        label = labelOf(args);
        if (!(label in timers)) {
          record.level = 'warn';
          record.args = ["Timer '" + label + "' does not exist"];
          break;
        }
        record.args = [elapsed(label)].concat(method === 'timeLog' ? args.slice(1) : []);
        if (method === 'timeEnd') delete timers[label];
        break;
      case 'trace':
        if (!args.length) record.args = ['console.trace'];
        break;
      case 'group':
      case 'groupCollapsed':
        if (!args.length) record.args = ['console.group'];
        break;
      default:
        break;
    }
    if (method === 'trace' || record.level === 'error' || record.level === 'warn') {
      record.stack = currentStack();
    }
    return record;
  }

  CONSOLE_METHODS.forEach((method) => {
    const original = console[method];
    if (typeof original !== 'function') return;
    nativeConsole[method] = original;
    console[method] = function () {
      if (handling === 0) {
        handling++;
        let record = null;
        try {
          record = consoleRecord(method, Array.prototype.slice.call(arguments));
        } catch (err) {
          record = null;
        } finally {
          handling--;
        }
        if (record) addRecord(record);
      }
      return original.apply(console, arguments);
    };
  });

  // ---------------------------------------------------------------------------
  // Error capture
  // ---------------------------------------------------------------------------

  window.addEventListener('error', (event) => {
    const target = event.target;
    // Load failures of <img>, <script>, <link> and similar reach window only
    // in the capture phase, and their target is the element.
    if (target && target !== window && target.nodeType === 1) {
      if (target.hasAttribute('data-onthego')) return; // reported by the loader
      addRecord({
        type: 'resource-error',
        level: 'error',
        tag: target.tagName.toLowerCase(),
        url: target.currentSrc || target.src || target.href || ''
      });
      return;
    }
    addRecord({
      type: 'error',
      level: 'error',
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      error: event.error
    });
  }, true);

  window.addEventListener('unhandledrejection', (event) => {
    addRecord({ type: 'rejection', level: 'error', reason: event.reason });
  });

  // ---------------------------------------------------------------------------
  // Settings and events shared with tools
  // ---------------------------------------------------------------------------

  function settings(namespace) {
    const prefix = STORAGE_PREFIX + namespace + ':';
    return {
      get(key, fallback) {
        try {
          const raw = window.localStorage.getItem(prefix + key);
          return raw === null ? fallback : JSON.parse(raw);
        } catch (err) {
          return fallback;
        }
      },
      set(key, value) {
        try {
          window.localStorage.setItem(prefix + key, JSON.stringify(value));
        } catch (err) { /* storage may be unavailable in sandboxed frames */ }
      },
      remove(key) {
        try {
          window.localStorage.removeItem(prefix + key);
        } catch (err) { /* ignore */ }
      }
    };
  }

  const eventHandlers = Object.create(null);
  const events = {
    on(name, handler) {
      (eventHandlers[name] = eventHandlers[name] || []).push(handler);
      return () => {
        const list = eventHandlers[name] || [];
        const index = list.indexOf(handler);
        if (index >= 0) list.splice(index, 1);
      };
    },
    emit(name, data) {
      for (const handler of (eventHandlers[name] || []).slice()) {
        try {
          handler(data);
        } catch (err) {
          internalLog('warn', 'An event handler for "' + name + '" failed:', err);
        }
      }
    }
  };

  // ---------------------------------------------------------------------------
  // Tool registry
  // ---------------------------------------------------------------------------

  const tools = [];
  const registryListeners = [];

  function reportInternal(level, message) {
    addRecord({ type: 'onthego', level, message });
  }

  function createContext(id) {
    const ctx = {
      id,
      config,
      capture: api.capture,
      events,
      settings: settings('tool:' + id)
    };
    // The wrapper attaches its helpers later, so read them lazily.
    Object.defineProperty(ctx, 'ui', { get: () => api.ui, enumerable: true });
    return ctx;
  }

  function register(definition) {
    if (!definition || typeof definition.id !== 'string' || !ID_PATTERN.test(definition.id)) {
      reportInternal('error', 'A tool tried to register without a valid id (lowercase letters, digits, dashes).');
      return null;
    }
    if (tools.some((tool) => tool.id === definition.id)) {
      reportInternal('warn', 'The tool "' + definition.id + '" is already registered; the second copy was ignored.');
      return null;
    }
    const tool = {
      id: definition.id,
      title: definition.title || definition.id,
      definition,
      ctx: createContext(definition.id)
    };
    tools.push(tool);
    if (typeof definition.install === 'function') {
      try {
        definition.install(tool.ctx);
      } catch (err) {
        reportInternal('error', 'The tool "' + tool.id + '" failed to install: ' + (err && err.message ? err.message : err));
      }
    }
    for (const listener of registryListeners.slice()) {
      try {
        listener(tool);
      } catch (err) {
        internalLog('warn', 'A registry listener failed:', err);
      }
    }
    return tool;
  }

  // Calls listener for every tool registered so far and for every later one.
  function onRegister(listener) {
    tools.slice().forEach((tool) => listener(tool));
    registryListeners.push(listener);
  }

  // ---------------------------------------------------------------------------
  // Public namespace
  // ---------------------------------------------------------------------------

  const api = {
    __bootstrapped: true,
    version: VERSION,
    config,
    base,
    storagePrefix: STORAGE_PREFIX,
    nativeConsole,
    capture: {
      all: () => records.slice(),
      add: addRecord,
      subscribe,
      cleanStack
    },
    events,
    settings,
    register,
    onRegister,
    tools: () => tools.slice(),
    ui: null // set by wrapper.js
  };
  window.OnTheGo = api;

  // ---------------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------------

  function load(name, url) {
    if (!url) {
      reportInternal('error', 'Could not work out where to load "' + name + '" from. ' +
        'Load bootstrap.js from a URL, or set the base or src.' + name + ' parameter.');
      return;
    }
    const script = document.createElement('script');
    script.src = url;
    // Dynamically inserted scripts with async=false download in parallel but
    // run in insertion order, so the wrapper runs first and tabs follow the
    // order given in the tools parameter.
    script.async = false;
    script.setAttribute('data-onthego', name);
    script.addEventListener('error', () => {
      reportInternal('error', 'Could not load "' + name + '" from ' + url);
      internalLog('warn', 'Could not load "' + name + '" from ' + url);
    });
    (document.head || document.documentElement).appendChild(script);
  }

  const requested = parseList(config.tools) || DEFAULT_TOOLS;
  const toolIds = [];
  requested.forEach((id) => {
    if (!ID_PATTERN.test(id)) {
      reportInternal('warn', 'Ignored the tool name "' + id + '" (use lowercase letters, digits, dashes).');
    } else if (toolIds.indexOf(id) === -1) {
      toolIds.push(id);
    }
  });

  load('wrapper', fileUrl('wrapper', 'wrapper.js'));
  toolIds.forEach((id) => load(id, fileUrl(id, 'tools/' + id + '.js')));
})();
