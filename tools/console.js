/*!
 * OnTheGo tool: Console
 *
 * Shows console output, uncaught errors, unhandled promise rejections and
 * failed resource loads captured by bootstrap.js (including those that
 * happened before this file loaded), and runs JavaScript in the page.
 */
(function () {
  'use strict';

  const OTG = window.OnTheGo;
  if (!OTG || !OTG.__bootstrapped) {
    if (window.console) console.warn('[OnTheGo] tools/console.js needs bootstrap.js to run first.');
    return;
  }

  const MAX_ROWS = 1000;
  const HISTORY_LIMIT = 50;
  const LEVELS = [
    { id: 'all', label: 'All' },
    { id: 'error', label: 'Errors' },
    { id: 'warn', label: 'Warnings' },
    { id: 'info', label: 'Info' },
    { id: 'log', label: 'Logs' },
    { id: 'debug', label: 'Debug' }
  ];

  const CSS = `
    .con { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .con-toolbar {
      flex: none; display: flex; gap: 6px; align-items: center; padding: 6px 8px;
      border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none;
    }
    .con-toolbar::-webkit-scrollbar { display: none; }
    .con-filter {
      flex: 1 0 120px; min-width: 0; height: 32px; padding: 0 10px; border-radius: 16px;
      border: 1px solid var(--border); background: var(--bg2); color: var(--fg);
      font: 16px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .con-chip, .con-clear {
      flex: none; height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--border);
      background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px;
    }
    .con-chip[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
    .con-chip .n { opacity: .8; margin-left: 4px; font-variant-numeric: tabular-nums; }
    .con-list {
      flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch; font-family: var(--mono); font-size: 12px;
    }
    .con-row {
      display: flex; gap: 6px; padding: 4px 8px; border-bottom: 1px solid var(--bg3);
      align-items: flex-start; min-height: 24px;
    }
    .con-row.filtered, .con-group.filtered { display: none; }
    .con-icon { flex: none; width: 14px; text-align: center; color: var(--muted); user-select: none; }
    .con-msg { flex: 1; min-width: 0; white-space: pre-wrap; word-break: break-word; }
    .con-msg > * + * { margin-left: 6px; }
    .con-src { display: block; margin: 2px 0 0; color: var(--muted); font-size: 11px; margin-left: 0 !important; }
    .con-row.lvl-error { background: var(--err-bg); color: var(--err-fg); border-bottom-color: var(--err-border); }
    .con-row.lvl-warn { background: var(--warn-bg); color: var(--warn-fg); border-bottom-color: var(--warn-border); }
    .con-row.lvl-info .con-icon { color: var(--info-fg); }
    .con-row.lvl-debug { color: var(--muted); }
    .con-row.lvl-error .con-icon, .con-row.lvl-warn .con-icon { color: inherit; }
    .con-row.kind-input .con-icon, .con-row.kind-result .con-icon { color: var(--accent); }
    .con-row.kind-input .con-msg { color: var(--fg); }
    .con-row.kind-internal { color: var(--muted); font-style: italic; }
    .con-row.kind-cleared { color: var(--muted); font-style: italic; }
    .con-stack { margin: 2px 0 0; display: block; margin-left: 0 !important; }
    .con-stack summary { cursor: pointer; color: var(--muted); font-size: 11px; list-style-position: inside; }
    .con-stack pre { margin: 2px 0 0; white-space: pre-wrap; word-break: break-word; font: inherit; font-size: 11px; color: var(--muted); }
    .con-group > summary {
      list-style: none; cursor: pointer; padding: 4px 8px; border-bottom: 1px solid var(--bg3);
      font-weight: 600; display: flex; gap: 6px;
    }
    .con-group > summary::-webkit-details-marker { display: none; }
    .con-group > summary::before { content: "▸"; width: 14px; text-align: center; color: var(--muted); }
    .con-group[open] > summary::before { content: "▾"; }
    .con-group-body { border-left: 2px solid var(--bg3); margin-left: 14px; }
    .con-table-wrap { overflow-x: auto; margin-top: 4px; margin-left: 0 !important; display: block; }
    .con-table { border-collapse: collapse; font-size: 11px; }
    .con-table th, .con-table td {
      border: 1px solid var(--border); padding: 2px 6px; text-align: left; vertical-align: top;
      white-space: nowrap; max-width: 240px; overflow: hidden; text-overflow: ellipsis;
    }
    .con-table th { background: var(--bg2); font-weight: 600; }
    .con-repl {
      flex: none; display: flex; gap: 6px; align-items: flex-end; padding: 6px 8px;
      border-top: 1px solid var(--border); background: var(--bg);
    }
    .con-prompt { flex: none; color: var(--accent); font-family: var(--mono); line-height: 36px; }
    .con-input {
      flex: 1; min-width: 0; min-height: 36px; max-height: 40vh; resize: none; padding: 7px 10px;
      border-radius: 8px; border: 1px solid var(--border); background: var(--bg2); color: var(--fg);
      font: 16px/1.35 var(--mono);
    }
    .con-run {
      flex: none; height: 36px; padding: 0 14px; border-radius: 8px; border: 0;
      background: var(--accent); color: var(--accent-fg); font-weight: 600; cursor: pointer;
    }
  `;

  // ---------------------------------------------------------------------------
  // Formatting helpers
  // ---------------------------------------------------------------------------

  // Applies console format specifiers (%s %d %i %f %o %O %c) to the first
  // argument, the way browsers do, and returns a list of nodes.
  function formatArgs(args, ui) {
    const nodes = [];
    let rest = args;
    if (typeof args[0] === 'string' && args[0].indexOf('%') !== -1 && args.length > 1) {
      const format = args[0];
      rest = args.slice(1);
      let style = '';
      let buffer = '';
      let segment = document.createElement('span');
      const container = document.createElement('span');
      const flush = () => {
        if (buffer) {
          segment.appendChild(document.createTextNode(buffer));
          buffer = '';
        }
      };
      const newSegment = () => {
        flush();
        if (segment.childNodes.length) container.appendChild(segment);
        segment = document.createElement('span');
        if (style) segment.style.cssText = style;
      };
      const re = /%([sdifoOc%])/g;
      let last = 0;
      let match;
      while ((match = re.exec(format))) {
        buffer += format.slice(last, match.index);
        last = re.lastIndex;
        const spec = match[1];
        if (spec === '%') {
          buffer += '%';
          continue;
        }
        if (!rest.length) {
          buffer += match[0];
          continue;
        }
        const arg = rest.shift();
        if (spec === 's') buffer += typeof arg === 'string' ? arg : stringify(arg);
        else if (spec === 'd' || spec === 'i') buffer += typeof arg === 'symbol' ? 'NaN' : String(parseInt(arg, 10));
        else if (spec === 'f') buffer += typeof arg === 'symbol' ? 'NaN' : String(parseFloat(arg));
        else if (spec === 'c') {
          style = sanitizeStyle(String(arg));
          newSegment();
        } else {
          flush();
          segment.appendChild(ui.inspect(arg));
        }
      }
      buffer += format.slice(last);
      newSegment();
      nodes.push(container);
    }
    for (const arg of rest) nodes.push(ui.inspect(arg, { raw: typeof arg === 'string' }));
    return nodes;
  }

  // Keeps %c styling to appearance; layout properties could move the text
  // over the tool's own controls.
  function sanitizeStyle(css) {
    return css
      .split(';')
      .filter((rule) => !/^\s*(position|inset|top|left|right|bottom|z-index|transform|display|float|width|height)\s*:/i.test(rule))
      .join(';');
  }

  function stringify(value) {
    try {
      if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return String(value);
      if (typeof value === 'function') return 'ƒ ' + (value.name || '') + '()';
      if (value instanceof Error) return String(value);
      return Object.prototype.toString.call(value);
    } catch (err) {
      return '[object]';
    }
  }

  // The stack of an error without its first line when that line only
  // repeats "Name: message", which the row already shows.
  function stackOf(err) {
    let stack = '';
    try {
      stack = OTG.capture.cleanStack(err.stack);
    } catch (e) {
      return '';
    }
    const lines = stack.split('\n');
    if (lines.length && lines[0].trim() === textOf(err)) lines.shift();
    return lines.join('\n').trim();
  }

  function locationText(record) {
    if (!record.filename) return '';
    let file = record.filename;
    try {
      const url = new URL(file);
      file = url.pathname.split('/').pop() || url.host;
    } catch (err) { /* keep raw */ }
    return file + (record.lineno ? ':' + record.lineno : '') + (record.colno ? ':' + record.colno : '');
  }

  function textOf(value) {
    try {
      if (typeof value === 'string') return value;
      if (value instanceof Error) return (value.name || 'Error') + ': ' + value.message;
      return String(value);
    } catch (err) {
      return '';
    }
  }

  // iOS "smart punctuation" turns quotes and double dashes into typographic
  // characters, which breaks code typed on an iPhone or iPad.
  function normalizePunctuation(code) {
    return code
      .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
      .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
      .replace(/\u2014/g, '--')
      .replace(/\u2013/g, '-');
  }

  // True when code has more opening than closing brackets (ignoring strings
  // and comments, roughly), so Enter should insert a newline instead of run.
  function isIncomplete(code) {
    let depth = 0;
    let quote = null;
    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') quote = ch;
      else if (ch === '/' && code[i + 1] === '/') {
        const end = code.indexOf('\n', i);
        if (end === -1) break;
        i = end;
      } else if (ch === '/' && code[i + 1] === '*') {
        const end = code.indexOf('*/', i + 2);
        if (end === -1) return true;
        i = end + 1;
      } else if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth--;
    }
    return depth > 0 || quote === '`';
  }

  // ---------------------------------------------------------------------------
  // Evaluation
  // ---------------------------------------------------------------------------

  // Calling eval through another name makes it an indirect eval, which runs
  // in the global scope like code typed into a real console.
  const globalEval = window.eval;

  function evaluateOnce(code) {
    // Wrap a lone object literal in parentheses so {a: 1} is an object, not a block.
    if (/^\s*\{[\s\S]*\}\s*$/.test(code)) {
      try {
        return { value: globalEval('(' + code + '\n)') };
      } catch (err) {
        if (!(err instanceof SyntaxError)) throw err;
      }
    }
    try {
      return { value: globalEval(code) };
    } catch (err) {
      // Support top-level await by running the code in an async function.
      if (err instanceof SyntaxError && /\bawait\b/.test(code)) {
        try {
          return { value: globalEval('(async () => (' + code + '\n))()'), awaited: true };
        } catch (inner) {
          if (!(inner instanceof SyntaxError)) throw inner;
          return { value: globalEval('(async () => {\n' + code + '\n})()'), awaited: true };
        }
      }
      throw err;
    }
  }

  function evaluate(code) {
    try {
      return evaluateOnce(code);
    } catch (err) {
      const normalized = normalizePunctuation(code);
      if (err instanceof SyntaxError && normalized !== code) return evaluateOnce(normalized);
      throw err;
    }
  }

  function isThenable(value) {
    try {
      return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof value.then === 'function';
    } catch (err) {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Tool
  // ---------------------------------------------------------------------------

  const state = {
    ctx: null,
    ui: null,
    list: null,
    filterInput: null,
    chips: {},
    counts: { error: 0, warn: 0, info: 0, log: 0, debug: 0 },
    level: 'all',
    text: '',
    groupStack: [],
    clearedThrough: 0,
    rowCount: 0,
    history: [],
    historyIndex: -1,
    draft: ''
  };

  function current() {
    return state.groupStack.length ? state.groupStack[state.groupStack.length - 1] : state.list;
  }

  function nearBottom() {
    const list = state.list;
    return list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  }

  function scrollToBottom() {
    state.list.scrollTop = state.list.scrollHeight;
  }

  function matches(el) {
    const level = el.getAttribute('data-level');
    if (state.level !== 'all' && level !== state.level) return false;
    if (state.text && el.textContent.toLowerCase().indexOf(state.text) === -1) return false;
    return true;
  }

  function applyFilter(el) {
    el.classList.toggle('filtered', !matches(el));
  }

  function applyFilterAll() {
    state.list.querySelectorAll('.con-row').forEach(applyFilter);
  }

  function updateCounts() {
    for (const level of LEVELS) {
      const chip = state.chips[level.id];
      if (!chip || level.id === 'all') continue;
      const count = state.counts[level.id];
      chip.querySelector('.n').textContent = count ? String(count) : '';
    }
  }

  function trim() {
    while (state.rowCount > MAX_ROWS && state.list.firstChild) {
      const first = state.list.firstChild;
      state.rowCount -= first.classList.contains('con-row') ? 1 : first.querySelectorAll('.con-row').length + 1;
      first.remove();
    }
  }

  const ICONS = { error: '✕', warn: '⚠', info: 'ℹ', debug: '·', log: '' };

  function addRow(level, content, options) {
    const opts = options || {};
    const { h } = state.ui;
    const msg = h('div', { class: 'con-msg' }, content);
    const row = h('div', {
      class: 'con-row lvl-' + level + (opts.kind ? ' kind-' + opts.kind : ''),
      'data-level': level
    }, [h('span', { class: 'con-icon' }, opts.icon != null ? opts.icon : ICONS[level]), msg]);
    if (opts.location) msg.appendChild(h('span', { class: 'con-src' }, opts.location));
    if (opts.stack) {
      msg.appendChild(h('details', { class: 'con-stack' }, [
        h('summary', null, 'Stack trace'),
        h('pre', null, opts.stack)
      ]));
    }
    const pinned = nearBottom();
    current().appendChild(row);
    state.rowCount++;
    if (state.counts[level] !== undefined && !opts.uncounted) state.counts[level]++;
    applyFilter(row);
    trim();
    updateCounts();
    if (pinned) scrollToBottom();
    return row;
  }

  function clearList(showNotice) {
    state.list.textContent = '';
    state.groupStack = [];
    state.rowCount = 0;
    for (const key of Object.keys(state.counts)) state.counts[key] = 0;
    updateCounts();
    if (showNotice) addRow('log', 'Console was cleared', { kind: 'cleared', uncounted: true });
  }

  function renderTable(data, columnsArg) {
    const { h } = state.ui;
    let rowKeys;
    try {
      rowKeys = Array.isArray(data) ? data.map((_, i) => String(i)) : Object.keys(data);
    } catch (err) {
      return null;
    }
    rowKeys = rowKeys.slice(0, 200);
    const columns = [];
    let hasValues = false;
    for (const key of rowKeys) {
      const row = data[key];
      if (row !== null && typeof row === 'object') {
        for (const col of Object.keys(row)) if (columns.indexOf(col) === -1) columns.push(col);
      } else {
        hasValues = true;
      }
    }
    let cols = Array.isArray(columnsArg) ? columnsArg.map(String) : columns;
    cols = cols.slice(0, 20);
    const cell = (value) => {
      const td = h('td');
      td.appendChild(state.ui.inspect(value));
      return td;
    };
    const head = h('tr', null, [h('th', null, '(index)')].concat(cols.map((c) => h('th', null, c))));
    if (hasValues) head.appendChild(h('th', null, 'Value'));
    const body = rowKeys.map((key) => {
      const row = data[key];
      const isObj = row !== null && typeof row === 'object';
      const tr = h('tr', null, [h('td', null, key)]);
      cols.forEach((col) => {
        tr.appendChild(isObj && col in row ? cell(row[col]) : h('td'));
      });
      if (hasValues) tr.appendChild(isObj ? h('td') : cell(row));
      return tr;
    });
    return h('div', { class: 'con-table-wrap' }, [h('table', { class: 'con-table' }, [head].concat(body))]);
  }

  function renderConsoleRecord(record) {
    const { h } = state.ui;
    switch (record.method) {
      case 'clear':
        clearList(true);
        return;
      case 'group':
      case 'groupCollapsed': {
        const body = h('div', { class: 'con-group-body' });
        const group = h('details', { class: 'con-group', 'data-level': 'log' }, [
          h('summary', null, formatArgs(record.args, state.ui)),
          body
        ]);
        if (record.method === 'group') group.open = true;
        current().appendChild(group);
        state.rowCount++;
        state.groupStack.push(body);
        if (nearBottom()) scrollToBottom();
        return;
      }
      case 'groupEnd':
        state.groupStack.pop();
        return;
      case 'table': {
        const data = record.args[0];
        if (data !== null && typeof data === 'object') {
          const table = renderTable(data, record.args[1]);
          if (table) {
            addRow(record.level, [state.ui.inspect(data), table]);
            return;
          }
        }
        break;
      }
      case 'dir':
      case 'dirxml':
        addRow(record.level, record.args.map((arg) => state.ui.inspect(arg, { expand: record.method === 'dir' })));
        return;
      default:
        break;
    }
    addRow(record.level, formatArgs(record.args, state.ui), { stack: record.stack });
  }

  function renderRecord(record) {
    if (record.id <= state.clearedThrough) return;
    const ui = state.ui;
    switch (record.type) {
      case 'console':
        renderConsoleRecord(record);
        break;
      case 'error': {
        const err = record.error;
        const hasError = err !== null && typeof err === 'object';
        addRow('error', ['Uncaught ' + (hasError ? textOf(err) : record.message)], {
          location: locationText(record),
          stack: hasError ? stackOf(err) : ''
        });
        break;
      }
      case 'rejection': {
        const reason = record.reason;
        const isErr = reason instanceof Error;
        addRow('error', ['Uncaught (in promise) ', isErr ? textOf(reason) : ui.inspect(reason)], {
          stack: isErr ? stackOf(reason) : ''
        });
        break;
      }
      case 'resource-error':
        addRow('error', ['Failed to load <' + record.tag + '> ' + (record.url || '(no URL)')]);
        break;
      case 'onthego':
        addRow(record.level === 'error' ? 'error' : record.level === 'warn' ? 'warn' : 'info',
          ['OnTheGo: ' + record.message], { kind: 'internal' });
        break;
      case 'repl':
        renderRepl(record);
        break;
      default:
        break;
    }
  }

  function renderRepl(record) {
    const ui = state.ui;
    if (record.kind === 'input') {
      addRow('log', [record.code], { kind: 'input', icon: '›', uncounted: true });
    } else if (record.kind === 'result') {
      const content = record.label ? [record.label + ' ', ui.inspect(record.value)] : [ui.inspect(record.value)];
      addRow('log', content, { kind: 'result', icon: '‹', uncounted: true });
    } else if (record.kind === 'error') {
      const err = record.value;
      const isErr = err instanceof Error;
      addRow('error', [(record.label ? record.label + ' ' : 'Uncaught ') + (isErr ? textOf(err) : ''),
        isErr ? null : ui.inspect(err)], {
        stack: isErr ? stackOf(err) : ''
      });
    }
  }

  // ---------------------------------------------------------------------------
  // REPL
  // ---------------------------------------------------------------------------

  function run(code) {
    if (!code.trim()) return;
    const capture = OTG.capture;
    pushHistory(code);
    capture.add({ type: 'repl', kind: 'input', level: 'log', code });
    let outcome;
    try {
      outcome = evaluate(code);
    } catch (err) {
      capture.add({ type: 'repl', kind: 'error', level: 'error', value: err });
      return;
    }
    const value = outcome.value;
    if (!outcome.awaited) capture.add({ type: 'repl', kind: 'result', level: 'log', value });
    if (isThenable(value)) {
      Promise.resolve(value).then(
        (resolved) => capture.add({
          type: 'repl', kind: 'result', level: 'log', value: resolved,
          label: outcome.awaited ? '' : 'Promise resolved:'
        }),
        (err) => capture.add({
          type: 'repl', kind: 'error', level: 'error', value: err,
          label: outcome.awaited ? 'Uncaught' : 'Promise rejected:'
        })
      );
    }
  }

  function pushHistory(code) {
    const history = state.history;
    if (history[history.length - 1] !== code) history.push(code);
    if (history.length > HISTORY_LIMIT) history.splice(0, history.length - HISTORY_LIMIT);
    state.historyIndex = -1;
    state.draft = '';
    state.ctx.settings.set('history', history);
  }

  function recall(input, direction) {
    const history = state.history;
    if (!history.length) return false;
    if (state.historyIndex === -1) {
      if (direction > 0) return false;
      state.draft = input.value;
      state.historyIndex = history.length - 1;
    } else {
      state.historyIndex += direction;
      if (state.historyIndex >= history.length) {
        state.historyIndex = -1;
        input.value = state.draft;
        autosize(input);
        return true;
      }
      if (state.historyIndex < 0) state.historyIndex = 0;
    }
    input.value = history[state.historyIndex];
    autosize(input);
    return true;
  }

  function autosize(input) {
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 2 + 'px';
  }

  // ---------------------------------------------------------------------------
  // Mount
  // ---------------------------------------------------------------------------

  function mount(container, ctx) {
    const ui = ctx.ui;
    const { h } = ui;
    state.ctx = ctx;
    state.ui = ui;
    state.history = ctx.settings.get('history', []) || [];
    ui.addStyle(CSS, 'tool:console');

    const filterInput = h('input', {
      class: 'con-filter', type: 'search', placeholder: 'Filter', 'aria-label': 'Filter messages',
      autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false'
    });
    filterInput.addEventListener('input', () => {
      state.text = filterInput.value.trim().toLowerCase();
      applyFilterAll();
    });

    const toolbar = h('div', { class: 'con-toolbar' }, [filterInput]);
    for (const level of LEVELS) {
      const chip = h('button', {
        class: 'con-chip', type: 'button', 'aria-pressed': String(level.id === 'all')
      }, [level.label, h('span', { class: 'n' })]);
      chip.addEventListener('click', () => {
        state.level = level.id;
        for (const id of Object.keys(state.chips)) state.chips[id].setAttribute('aria-pressed', String(id === level.id));
        applyFilterAll();
      });
      state.chips[level.id] = chip;
      toolbar.appendChild(chip);
    }
    const clearButton = h('button', { class: 'con-clear', type: 'button' }, 'Clear');
    clearButton.addEventListener('click', () => {
      const all = OTG.capture.all();
      state.clearedThrough = all.length ? all[all.length - 1].id : state.clearedThrough;
      clearList(false);
    });
    toolbar.appendChild(clearButton);

    const list = h('div', { class: 'con-list', role: 'log', 'aria-live': 'polite' });

    const input = h('textarea', {
      class: 'con-input', rows: '1', placeholder: 'Run JavaScript', 'aria-label': 'JavaScript to run',
      autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go'
    });
    const runButton = h('button', { class: 'con-run', type: 'button' }, 'Run');
    const submit = () => {
      const code = input.value;
      input.value = '';
      autosize(input);
      run(code);
      scrollToBottom();
    };
    runButton.addEventListener('click', () => {
      submit();
      input.focus();
    });
    input.addEventListener('input', () => autosize(input));
    input.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter' && !event.shiftKey) {
        if (isIncomplete(input.value)) return; // let the newline through
        event.preventDefault();
        submit();
      } else if (event.key === 'ArrowUp') {
        const before = input.value.slice(0, input.selectionStart);
        if (before.indexOf('\n') === -1 && recall(input, -1)) event.preventDefault();
      } else if (event.key === 'ArrowDown') {
        const after = input.value.slice(input.selectionEnd);
        if (after.indexOf('\n') === -1 && recall(input, 1)) event.preventDefault();
      }
    });

    const repl = h('div', { class: 'con-repl' }, [h('span', { class: 'con-prompt' }, '›'), input, runButton]);
    container.appendChild(h('div', { class: 'con' }, [toolbar, list, repl]));

    state.list = list;
    state.filterInput = filterInput;

    OTG.capture.all().forEach(renderRecord);
    OTG.capture.subscribe(renderRecord);
    scrollToBottom();
  }

  OTG.register({
    id: 'console',
    title: 'Console',
    mount,
    show() {
      if (state.list) scrollToBottom();
    }
  });
})();
