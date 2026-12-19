import type { CaptureRecord, ConsoleRecord, Level, MountedContext, ReplRecord, Unsubscribe } from '../../types.ts';
import { h } from '../../shared/dom.ts';
import { ICON_CLEAR, ICON_PRESERVE, ICON_RUN, iconButton, setPressed } from '../../shared/icons.ts';
import { evaluate, isIncomplete, isThenable } from './evaluate.ts';
import { formatArgs, locationText, stackOf, textOf } from './format.ts';
import type { Preservation } from './preserve.ts';
import { CSS } from './styles.ts';

export const MAX_ROWS = 1000;
export const HISTORY_LIMIT = 50;
export const LEVELS: Array<{ id: 'all' | Level; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'error', label: 'Errors' },
  { id: 'warn', label: 'Warnings' },
  { id: 'info', label: 'Info' },
  { id: 'log', label: 'Logs' },
  { id: 'debug', label: 'Debug' }
];
const ICONS: Record<Level, string> = { error: '✕', warn: '⚠', info: 'ℹ', debug: '·', log: '' };

interface RowOptions {
  kind?: string;
  icon?: string;
  location?: string;
  stack?: string;
  uncounted?: boolean;
}

export interface ConsoleView {
  /** Scrolls to the newest message (when the tab becomes visible). */
  show(): void;
  /** Runs code as if typed at the prompt. */
  run(code: string): void;
  destroy(): void;
}

/** Builds the console UI into container and starts rendering captured records. */
export function createConsoleView(container: HTMLElement, ctx: MountedContext, preservation?: Preservation): ConsoleView {
  const { ui, capture } = ctx;
  ui.addStyle(CSS, 'tool:console');

  const counts: Record<Level, number> = { error: 0, warn: 0, info: 0, log: 0, debug: 0 };
  const chips: Partial<Record<'all' | Level, HTMLElement>> = {};
  let level: 'all' | Level = 'all';
  let text = '';
  let groupStack: HTMLElement[] = [];
  let clearedThrough = 0;
  let rowCount = 0;
  const history: string[] = ctx.settings.get<string[]>('history', []) || [];
  let historyIndex = -1;
  let draft = '';

  // ---------------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------------

  const plainInput = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };
  const filterInput = h('input', {
    class: 'con-filter', type: 'search', placeholder: 'Filter', 'aria-label': 'Filter messages', ...plainInput
  }) as HTMLInputElement;
  const toolbar = h('div', { class: 'con-toolbar' }, [filterInput]);
  for (const entry of LEVELS) {
    const chip = h('button', { class: 'con-chip', type: 'button', 'data-level': entry.id, 'aria-pressed': String(entry.id === 'all') },
      [entry.label, h('span', { class: 'n' })]);
    chip.addEventListener('click', () => {
      level = entry.id;
      for (const [id, el] of Object.entries(chips)) el?.setAttribute('aria-pressed', String(id === entry.id));
      applyFilterAll();
    });
    chips[entry.id] = chip;
    toolbar.appendChild(chip);
  }
  const clearButton = iconButton(ICON_CLEAR, 'Clear console', { className: 'con-clear' });
  toolbar.insertBefore(clearButton, filterInput);
  let preserveButton: HTMLElement | null = null;
  if (preservation) {
    const keeper = preservation;
    const button = iconButton(ICON_PRESERVE, 'Preserve log: keep messages when the page reloads or navigates', {
      className: 'con-preserve', pressed: keeper.enabled()
    });
    button.addEventListener('click', () => {
      keeper.setEnabled(!keeper.enabled());
      setPressed(button, keeper.enabled());
    });
    toolbar.insertBefore(button, filterInput);
    preserveButton = button;
  }
  toolbar.insertBefore(h('span', { class: 'otg-sep' }), filterInput);

  const list = h('div', { class: 'con-list', role: 'log', 'aria-live': 'polite' });
  const input = h('textarea', {
    class: 'con-input', rows: '1', placeholder: 'Run JavaScript', 'aria-label': 'JavaScript to run',
    enterkeyhint: 'go', ...plainInput
  }) as HTMLTextAreaElement;
  const runButton = iconButton(ICON_RUN, 'Run', { className: 'con-run otg-ib-primary' });
  const repl = h('div', { class: 'con-repl' }, [h('span', { class: 'con-prompt' }, '›'), input, runButton]);
  container.appendChild(h('div', { class: 'con' }, [toolbar, list, repl]));

  // ---------------------------------------------------------------------------
  // Rows
  // ---------------------------------------------------------------------------

  const current = () => groupStack[groupStack.length - 1] ?? list;
  const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  const scrollToBottom = () => {
    list.scrollTop = list.scrollHeight;
  };

  function matches(el: Element): boolean {
    if (level !== 'all' && el.getAttribute('data-level') !== level) return false;
    return !text || (el.textContent ?? '').toLowerCase().includes(text);
  }

  const applyFilter = (el: Element) => el.classList.toggle('filtered', !matches(el));
  const applyFilterAll = () => list.querySelectorAll('.con-row').forEach(applyFilter);

  function updateCounts(): void {
    for (const entry of LEVELS) {
      if (entry.id === 'all') continue;
      const n = chips[entry.id]?.querySelector('.n');
      if (n) n.textContent = counts[entry.id] ? String(counts[entry.id]) : '';
    }
  }

  function trim(): void {
    while (rowCount > MAX_ROWS && list.firstElementChild) {
      const first = list.firstElementChild;
      rowCount -= first.classList.contains('con-row') ? 1 : first.querySelectorAll('.con-row').length + 1;
      first.remove();
    }
  }

  function addRow(rowLevel: Level, content: Array<Node | string | null>, opts: RowOptions = {}): HTMLElement {
    const msg = h('div', { class: 'con-msg' }, content);
    const row = h('div', { class: 'con-row lvl-' + rowLevel + (opts.kind ? ' kind-' + opts.kind : ''), 'data-level': rowLevel },
      [h('span', { class: 'con-icon' }, opts.icon ?? ICONS[rowLevel]), msg]);
    if (opts.location) msg.appendChild(h('span', { class: 'con-src' }, opts.location));
    if (opts.stack) {
      msg.appendChild(h('details', { class: 'con-stack' }, [h('summary', null, 'Stack trace'), h('pre', null, opts.stack)]));
    }
    const pinned = nearBottom();
    current().appendChild(row);
    rowCount++;
    if (!opts.uncounted) counts[rowLevel]++;
    applyFilter(row);
    trim();
    updateCounts();
    if (pinned) scrollToBottom();
    return row;
  }

  function clearList(showNotice: boolean): void {
    list.textContent = '';
    groupStack = [];
    rowCount = 0;
    for (const key of Object.keys(counts) as Level[]) counts[key] = 0;
    updateCounts();
    if (showNotice) addRow('log', ['Console was cleared'], { kind: 'cleared', uncounted: true });
  }

  function renderTable(data: object, columnsArg: unknown): HTMLElement | null {
    const rows = data as Record<string, unknown>;
    const rowKeys = (Array.isArray(data) ? data.map((_, i) => String(i)) : Object.keys(data)).slice(0, 200);
    const columns: string[] = [];
    let hasValues = false;
    for (const key of rowKeys) {
      const row = rows[key];
      if (row !== null && typeof row === 'object') {
        for (const col of Object.keys(row)) if (!columns.includes(col)) columns.push(col);
      } else {
        hasValues = true;
      }
    }
    const cols = (Array.isArray(columnsArg) ? columnsArg.map(String) : columns).slice(0, 20);
    const cell = (value: unknown) => h('td', null, [ui.inspect(value)]);
    const head = h('tr', null, [h('th', null, '(index)'), ...cols.map((c) => h('th', null, c))]);
    if (hasValues) head.appendChild(h('th', null, 'Value'));
    const body = rowKeys.map((key) => {
      const row = rows[key];
      const isObj = row !== null && typeof row === 'object';
      const tr = h('tr', null, [h('td', null, key)]);
      for (const col of cols) tr.appendChild(isObj && col in (row as object) ? cell((row as Record<string, unknown>)[col]) : h('td'));
      if (hasValues) tr.appendChild(isObj ? h('td') : cell(row));
      return tr;
    });
    return h('div', { class: 'con-table-wrap' }, [h('table', { class: 'con-table' }, [head, ...body])]);
  }

  function renderConsole(record: ConsoleRecord): void {
    switch (record.method) {
      case 'clear':
        if (preservation?.enabled()) {
          addRow('log', ['console.clear() was ignored because Preserve log is on'], { kind: 'cleared', uncounted: true });
        } else {
          clearList(true);
        }
        return;
      case 'group':
      case 'groupCollapsed': {
        const body = h('div', { class: 'con-group-body' });
        const group = h('details', { class: 'con-group', 'data-level': 'log' }, [
          h('summary', null, formatArgs(record.args, ui.inspect)),
          body
        ]) as HTMLDetailsElement;
        group.open = record.method === 'group';
        current().appendChild(group);
        rowCount++;
        groupStack.push(body);
        return;
      }
      case 'groupEnd':
        groupStack.pop();
        return;
      case 'table': {
        const data = record.args[0];
        if (data !== null && typeof data === 'object') {
          const table = renderTable(data, record.args[1]);
          if (table) {
            addRow(record.level, [ui.inspect(data), table]);
            return;
          }
        }
        break;
      }
      case 'dir':
      case 'dirxml':
        addRow(record.level, record.args.map((arg) => ui.inspect(arg, { expand: record.method === 'dir' })));
        return;
      default:
        break;
    }
    addRow(record.level, formatArgs(record.args, ui.inspect), { stack: record.stack, location: record.source });
  }

  function renderRepl(record: ReplRecord): void {
    if (record.kind === 'input') {
      addRow('log', [record.code ?? ''], { kind: 'input', icon: '›', uncounted: true });
    } else if (record.kind === 'result') {
      const content = record.label ? [record.label + ' ', ui.inspect(record.value)] : [ui.inspect(record.value)];
      addRow('log', content, { kind: 'result', icon: '‹', uncounted: true });
    } else {
      const err = record.value;
      const isErr = err instanceof Error;
      addRow('error', [(record.label ? record.label + ' ' : 'Uncaught ') + (isErr ? textOf(err) : ''), isErr ? null : ui.inspect(err)], {
        stack: isErr ? stackOf(err, capture.cleanStack) : ''
      });
    }
  }

  function renderRecord(record: CaptureRecord): void {
    if (record.id > clearedThrough) renderAny(record);
  }

  function addNavigation(url: string): void {
    groupStack = [];
    addRow('info', ['Navigated to ' + url], { kind: 'navigation', icon: '↻', uncounted: true });
  }

  function renderAny(record: CaptureRecord): void {
    switch (record.type) {
      case 'console':
        renderConsole(record);
        break;
      case 'error': {
        const err = record.error;
        const hasError = err !== null && typeof err === 'object';
        addRow('error', ['Uncaught ' + (hasError ? textOf(err) : record.message)], {
          location: record.source ? record.source + ' · ' + locationText(record) : locationText(record),
          stack: hasError ? stackOf(err, capture.cleanStack) : ''
        });
        break;
      }
      case 'rejection': {
        const reason = record.reason;
        const isErr = reason instanceof Error;
        addRow('error', ['Uncaught (in promise) ', isErr ? textOf(reason) : ui.inspect(reason)], {
          stack: isErr ? stackOf(reason, capture.cleanStack) : '',
          location: record.source
        });
        break;
      }
      case 'resource-error':
        addRow('error', ['Failed to load <' + record.tag + '> ' + (record.url || '(no URL)')]);
        break;
      case 'onthego':
        addRow(record.level === 'error' || record.level === 'warn' ? record.level : 'info', ['OnTheGo: ' + record.message], { kind: 'internal' });
        break;
      case 'repl':
        renderRepl(record);
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // REPL
  // ---------------------------------------------------------------------------

  function pushHistory(code: string): void {
    if (history[history.length - 1] !== code) history.push(code);
    if (history.length > HISTORY_LIMIT) history.splice(0, history.length - HISTORY_LIMIT);
    historyIndex = -1;
    draft = '';
    ctx.settings.set('history', history);
  }

  function autosize(): void {
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 2 + 'px';
  }

  function setInput(value: string): void {
    input.value = value;
    autosize();
  }

  /** Steps through history; returns false when there is nothing to recall. */
  function recall(direction: -1 | 1): boolean {
    if (!history.length) return false;
    if (historyIndex === -1) {
      if (direction > 0) return false;
      draft = input.value;
      historyIndex = history.length - 1;
    } else {
      historyIndex += direction;
      if (historyIndex >= history.length) {
        historyIndex = -1;
        setInput(draft);
        return true;
      }
      if (historyIndex < 0) historyIndex = 0;
    }
    setInput(history[historyIndex] as string);
    return true;
  }

  function run(code: string): void {
    if (!code.trim()) return;
    pushHistory(code);
    capture.add({ type: 'repl', kind: 'input', level: 'log', code });
    let outcome;
    try {
      outcome = evaluate(code);
    } catch (err) {
      capture.add({ type: 'repl', kind: 'error', level: 'error', value: err });
      return;
    }
    const { value, awaited } = outcome;
    if (!awaited) capture.add({ type: 'repl', kind: 'result', level: 'log', value });
    if (isThenable(value)) {
      Promise.resolve(value).then(
        (resolved) => capture.add({ type: 'repl', kind: 'result', level: 'log', value: resolved, label: awaited ? '' : 'Promise resolved:' }),
        (err) => capture.add({ type: 'repl', kind: 'error', level: 'error', value: err, label: awaited ? 'Uncaught' : 'Promise rejected:' })
      );
    }
  }

  function submit(): void {
    const code = input.value;
    setInput('');
    run(code);
    scrollToBottom();
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  filterInput.addEventListener('input', () => {
    text = filterInput.value.trim().toLowerCase();
    applyFilterAll();
  });
  clearButton.addEventListener('click', () => {
    const all = capture.all();
    clearedThrough = all.length ? (all[all.length - 1] as CaptureRecord).id : clearedThrough;
    preservation?.clear(clearedThrough);
    clearList(false);
  });
  runButton.addEventListener('click', () => {
    submit();
    input.focus();
  });
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      if (isIncomplete(input.value)) return; // let the newline through
      event.preventDefault();
      submit();
    } else if (event.key === 'ArrowUp') {
      const before = input.value.slice(0, input.selectionStart);
      if (!before.includes('\n') && recall(-1)) event.preventDefault();
    } else if (event.key === 'ArrowDown') {
      const after = input.value.slice(input.selectionEnd);
      if (!after.includes('\n') && recall(1)) event.preventDefault();
    }
  });

  const previous = preservation?.previous() ?? [];
  for (const entry of previous) {
    if (entry.kind === 'page') addNavigation(entry.url);
    else renderAny(entry.record);
  }
  if (previous.length) addNavigation(location.href);
  capture.all().forEach(renderRecord);
  const unsubscribe: Unsubscribe = capture.subscribe(renderRecord);
  scrollToBottom();

  return {
    show: scrollToBottom,
    run,
    destroy() {
      unsubscribe();
      preserveButton = null;
      container.textContent = '';
    }
  };
}

