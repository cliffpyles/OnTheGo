import { h, span } from '../../shared/dom.ts';
import type { BodyPreview, MountedContext, NetworkEntry, NetworkLog, Unsubscribe } from '../../types.ts';
import { parseJson } from '../../shared/json.ts';
import { durationOf, formatBytes, formatDuration, isFailed, splitUrl, statusLabel } from './format.ts';
import { CSS } from './styles.ts';

export const MAX_ROWS = 300;
export const KINDS = [
  { id: 'all', label: 'All' },
  { id: 'fetch', label: 'Fetch' },
  { id: 'xhr', label: 'XHR' },
  { id: 'failed', label: 'Failed' }
] as const;
type Kind = (typeof KINDS)[number]['id'];

export interface NetworkView {
  /** Opens the detail page for a request. */
  open(id: number): void;
  /** Returns to the list. */
  back(): void;
  destroy(): void;
}

const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

/** Builds the network UI into container and renders requests as they are logged. */
export function createNetworkView(container: HTMLElement, ctx: MountedContext, log: NetworkLog | null): NetworkView {
  const { ui } = ctx;
  ui.addStyle(CSS, 'tool:network');
  const root = h('div', { class: 'net' });
  container.appendChild(root);

  if (!log) {
    root.appendChild(h('div', { class: 'net-off' },
      'Network capture is off. Add "network" to the otg.tools parameter in the page URL, ' +
      'so requests are captured from the moment the page starts.'));
    return { open() {}, back() {}, destroy() {} };
  }
  const requests: NetworkLog = log;

  let kind: Kind = 'all';
  let text = '';
  let clearedThrough = 0;
  let openId: number | null = null;
  const rows = new Map<number, HTMLElement>();
  const entries = new Map<number, NetworkEntry>();
  const rawBodies = new Set<string>();

  // ---------------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------------

  const filterInput = h('input', {
    class: 'net-filter', type: 'search', placeholder: 'Filter URLs', 'aria-label': 'Filter requests', ...PLAIN_INPUT
  }) as HTMLInputElement;
  filterInput.addEventListener('input', () => {
    text = filterInput.value.trim().toLowerCase();
    applyFilters();
  });
  const chips = KINDS.map((entry) =>
    h('button', {
      class: 'net-chip', type: 'button', 'data-kind': entry.id, 'aria-pressed': String(entry.id === kind),
      onclick: () => {
        kind = entry.id;
        for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.kind === kind));
        applyFilters();
      }
    }, entry.label)
  );
  const clear = h('button', { class: 'net-btn net-clear', type: 'button', onclick: () => clearAll() }, 'Clear');
  const toolbar = h('div', { class: 'net-toolbar' }, [filterInput, ...chips, clear]);
  const summary = h('div', { class: 'net-summary', role: 'status' });
  const empty = h('div', { class: 'net-empty' }, 'No requests yet. Requests made with fetch or XMLHttpRequest show up here.');
  const list = h('div', { class: 'net-list' }, [empty]);
  const listView = h('div', { class: 'net', 'data-view': 'list' }, [toolbar, summary, list]);
  const detail = h('div', { class: 'net-detail', 'data-view': 'detail', hidden: true });
  root.append(listView, detail);

  list.addEventListener('click', (event) => {
    const row = (event.target as Element).closest<HTMLElement>('.net-row');
    if (row) open(Number(row.dataset.id));
  });

  // ---------------------------------------------------------------------------
  // List
  // ---------------------------------------------------------------------------

  function matches(entry: NetworkEntry): boolean {
    if (kind === 'failed' ? !isFailed(entry) : kind !== 'all' && entry.kind !== kind) return false;
    return !text || entry.url.toLowerCase().includes(text);
  }

  function buildRow(entry: NetworkEntry): HTMLElement {
    const { name, location } = splitUrl(entry.url);
    const state = isFailed(entry) ? 'failed' : entry.state === 'pending' ? 'pending' : 'done';
    const size = entry.responseBody?.size;
    const row = h('div', { class: 'net-row ' + state, 'data-id': String(entry.id), role: 'button', tabindex: '0' }, [
      span('net-status', statusLabel(entry)),
      span('net-method', entry.method),
      span('net-name', name),
      span('net-time', formatDuration(durationOf(entry))),
      span('net-loc', location),
      span('net-size', (size != null ? formatBytes(size) + ' · ' : '') + entry.kind)
    ]);
    row.title = entry.url;
    row.classList.toggle('filtered', !matches(entry));
    return row;
  }

  function render(entry: NetworkEntry): void {
    if (entry.id <= clearedThrough) return;
    entries.set(entry.id, entry);
    const row = buildRow(entry);
    const existing = rows.get(entry.id);
    if (existing) existing.replaceWith(row);
    else list.appendChild(row);
    rows.set(entry.id, row);
    // Drop the oldest rows beyond the limit.
    for (const [id, old] of rows) {
      if (rows.size <= MAX_ROWS) break;
      old.remove();
      rows.delete(id);
      entries.delete(id);
    }
    empty.remove();
    updateSummary();
    if (openId === entry.id) renderDetail(entry);
  }

  function applyFilters(): void {
    for (const [id, row] of rows) row.classList.toggle('filtered', !matches(entries.get(id) as NetworkEntry));
    updateSummary();
  }

  function updateSummary(): void {
    const all = Array.from(entries.values());
    const shown = all.filter(matches);
    const bytes = shown.reduce((sum, entry) => sum + (entry.responseBody?.size ?? 0), 0);
    const pending = shown.filter((entry) => entry.state === 'pending').length;
    summary.textContent =
      (shown.length === all.length ? `${all.length}` : `${shown.length} of ${all.length}`) +
      ` request${all.length === 1 ? '' : 's'} · ${formatBytes(bytes)}` + (pending ? ` · ${pending} pending` : '');
  }

  function clearAll(): void {
    const all = requests.entries();
    clearedThrough = all.length ? (all[all.length - 1] as NetworkEntry).id : clearedThrough;
    for (const row of rows.values()) row.remove();
    rows.clear();
    entries.clear();
    list.appendChild(empty);
    updateSummary();
  }

  // ---------------------------------------------------------------------------
  // Detail
  // ---------------------------------------------------------------------------

  function section(title: string, children: Array<Node | null>, action?: HTMLElement): HTMLElement {
    return h('div', { class: 'net-section' }, [h('div', { class: 'net-section-title' }, [span('', title), action ?? null]), ...children]);
  }

  function kv(key: string, value: string | Node, cls = ''): HTMLElement {
    return h('div', { class: 'net-kv' + (cls ? ' ' + cls : '') }, [span('k', key), h('span', { class: 'v' }, [value])]);
  }

  function note(textContent: string): HTMLElement {
    return h('div', { class: 'net-note' }, textContent);
  }

  function headerRows(headers: Array<[string, string]> | undefined): HTMLElement[] {
    if (!headers || !headers.length) return [note('None')];
    return headers.map(([name, value]) => kv(name, value));
  }

  function bodySection(title: string, key: string, body: BodyPreview): HTMLElement {
    const children: Array<Node | null> = [];
    const info = [body.note, body.size != null ? formatBytes(body.size) : null].filter(Boolean).join(' · ');
    if (info) children.push(note(info));
    let toggle: HTMLElement | undefined;
    if (body.text !== null) {
      const json = body.truncated ? { ok: false as const } : parseJson(body.text);
      const raw = rawBodies.has(key);
      if (json.ok) {
        toggle = h('button', {
          class: 'net-btn', type: 'button', 'aria-pressed': String(raw),
          onclick: () => {
            if (raw) rawBodies.delete(key);
            else rawBodies.add(key);
            renderDetail(entries.get(openId as number) as NetworkEntry);
          }
        }, raw ? 'Parsed' : 'Raw');
      }
      if (json.ok && !raw) children.push(h('div', { class: 'net-tree' }, [ui.inspect(json.value, { expand: true })]));
      else children.push(h('pre', { class: 'net-pre' }, body.text === '' ? '(empty)' : body.text));
      if (body.truncated) children.push(note('Only the first part of the body was kept.'));
    }
    return section(title, children, toggle);
  }

  function renderDetail(entry: NetworkEntry): void {
    const scroll = detail.scrollTop;
    detail.textContent = '';
    const back = h('button', { class: 'net-btn net-back', type: 'button', onclick: () => showList() }, '‹ Requests');
    detail.appendChild(h('div', { class: 'net-detail-head' }, [
      back,
      h('span', { class: 'net-detail-title' }, entry.method + ' ' + splitUrl(entry.url).name)
    ]));

    const status = entry.status !== undefined
      ? `${entry.status}${entry.statusText ? ' ' + entry.statusText : ''}`
      : entry.state === 'pending' ? 'Pending' : '–';
    const general = [
      kv('URL', entry.url),
      entry.responseUrl ? kv('Final URL', entry.responseUrl) : null,
      kv('Method', entry.method),
      kv('Status', status, isFailed(entry) ? 'net-error' : ''),
      entry.error ? kv(entry.state === 'aborted' ? 'Aborted' : 'Error', entry.error, 'net-error') : null,
      kv('Type', entry.kind === 'xhr' ? 'XMLHttpRequest' : 'fetch'),
      entry.contentType ? kv('Content type', entry.contentType) : null,
      kv('Started', new Date(entry.time).toLocaleTimeString()),
      entry.headersAt !== undefined ? kv('Waiting', formatDuration(entry.headersAt - entry.start)) : null,
      entry.endAt !== undefined ? kv('Total', formatDuration(entry.endAt - entry.start)) : null,
      entry.responseBody?.size != null ? kv('Size', formatBytes(entry.responseBody.size)) : null
    ];
    detail.appendChild(section('General', general));

    detail.appendChild(section('Request headers', [
      ...headerRows(entry.requestHeaders),
      note('The browser also sends headers that pages cannot see, such as cookies and the user agent.')
    ]));
    if (entry.requestBody) detail.appendChild(bodySection('Request body', entry.id + ':request', entry.requestBody));

    if (entry.responseHeaders) {
      let crossOrigin = false;
      try {
        crossOrigin = new URL(entry.url).origin !== new URL(window.location.href).origin;
      } catch {
        /* keep false */
      }
      detail.appendChild(section('Response headers', [
        ...headerRows(entry.responseHeaders),
        crossOrigin ? note('Cross-origin responses only show the headers the server exposes to the page.') : null
      ]));
    }
    if (entry.responseBody) detail.appendChild(bodySection('Response body', entry.id + ':response', entry.responseBody));
    detail.scrollTop = scroll;
  }

  function open(id: number): void {
    const entry = entries.get(id);
    if (!entry) return;
    openId = id;
    renderDetail(entry);
    detail.scrollTop = 0;
    listView.hidden = true;
    detail.hidden = false;
  }

  function showList(): void {
    openId = null;
    detail.hidden = true;
    detail.textContent = '';
    listView.hidden = false;
  }

  for (const entry of requests.entries()) render(entry);
  updateSummary();
  const unsubscribe: Unsubscribe = requests.subscribe(render);

  return {
    open,
    back: showList,
    destroy: unsubscribe
  };
}
