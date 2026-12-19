import { h, span } from '../../shared/dom.ts';
import type { BodyPreview, MountedContext, NetworkEntry, NetworkLog, ResourceTiming, SocketInfo, Unsubscribe } from '../../types.ts';
import { parseJson } from '../../shared/json.ts';
import { categoryOf, durationOf, formatBytes, formatDuration, isCached, isFailed, splitUrl, statusLabel, typeLabel } from './format.ts';
import { editForm, replayProblem, requestOf, sendRequest, type ReplayRequest } from './replay.ts';
import { createSocketDetail, type SocketDetail } from './socket-view.ts';
import { CSS } from './styles.ts';

export const MAX_ROWS = 500;
/** How often an open connection's page redraws as messages arrive, in ms. */
export const SOCKET_REDRAW = 150;
export const KINDS = [
  { id: 'all', label: 'All' },
  { id: 'fetch', label: 'Fetch/XHR' },
  { id: 'doc', label: 'Doc' },
  { id: 'js', label: 'JS' },
  { id: 'css', label: 'CSS' },
  { id: 'img', label: 'Img' },
  { id: 'font', label: 'Font' },
  { id: 'media', label: 'Media' },
  { id: 'ws', label: 'WS' },
  { id: 'other', label: 'Other' },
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

const TYPE_NAMES: Record<NetworkEntry['kind'], string> = {
  fetch: 'fetch',
  xhr: 'XMLHttpRequest',
  resource: 'Loaded by the page',
  document: 'The page itself',
  websocket: 'WebSocket',
  eventsource: 'EventSource'
};

const PHASE_NAMES = {
  redirect: 'Redirects',
  dns: 'DNS lookup',
  connect: 'Connecting',
  tls: 'TLS',
  waiting: 'Waiting for the server',
  download: 'Downloading'
} as const;

const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

export interface NetworkViewOptions {
  /** The fetch used to replay requests; by default the page's (so replays are logged). */
  fetch?: () => typeof fetch;
}

/** Builds the network UI into container and renders requests as they are logged. */
export function createNetworkView(
  container: HTMLElement,
  ctx: MountedContext,
  log: NetworkLog | null,
  options: NetworkViewOptions = {}
): NetworkView {
  const getFetch = options.fetch ?? (() => window.fetch.bind(window));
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
  let editing = false;
  let socketDetail: SocketDetail | null = null;
  let socketTimer = 0;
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
  const empty = h('div', { class: 'net-empty' }, 'No requests yet. Requests and the files the page loads show up here.');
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
    if (kind === 'failed' ? !isFailed(entry) : kind !== 'all' && categoryOf(entry) !== kind) return false;
    return !text || entry.url.toLowerCase().includes(text);
  }

  function sizeLabel(entry: NetworkEntry): string {
    if (entry.socket) return entry.socket.total + (entry.socket.total === 1 ? ' message · ' : ' messages · ');
    const size = entry.responseBody?.size;
    const cached = isCached(entry);
    return (size != null ? formatBytes(size) + ' · ' : '') + (cached ? 'cache · ' : '');
  }

  function buildRow(entry: NetworkEntry): HTMLElement {
    const { name, location } = splitUrl(entry.url);
    const state = isFailed(entry) ? 'failed' : entry.state === 'pending' ? 'pending' : 'done';
    const row = h('div', { class: 'net-row ' + state, 'data-id': String(entry.id), role: 'button', tabindex: '0' }, [
      span('net-status', statusLabel(entry)),
      span('net-method', entry.method),
      span('net-name', name),
      span('net-time', formatDuration(durationOf(entry))),
      span('net-loc', location),
      span('net-size', sizeLabel(entry) + typeLabel(entry))
    ]);
    row.title = entry.url;
    row.classList.toggle('filtered', !matches(entry));
    return row;
  }

  /** Resource loads are reported when they finish, so new rows go in order of when they started. */
  function insertRow(row: HTMLElement, entry: NetworkEntry): void {
    let before: Element | null = null;
    for (let other = list.lastElementChild; other?.classList.contains('net-row'); other = other.previousElementSibling) {
      if ((entries.get(Number((other as HTMLElement).dataset.id)) as NetworkEntry).start <= entry.start) break;
      before = other;
    }
    list.insertBefore(row, before);
  }

  function render(entry: NetworkEntry): void {
    if (entry.id <= clearedThrough) return;
    const existing = rows.get(entry.id);
    const row = buildRow(entry);
    if (existing) {
      existing.replaceWith(row);
    } else {
      insertRow(row, entry);
      entries.set(entry.id, entry);
    }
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
    if (openId === entry.id && !editing) {
      if (socketDetail?.id === entry.id) scheduleSocketUpdate();
      else renderDetail(entry);
    }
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

  function statusText(entry: NetworkEntry): string {
    if (entry.status !== undefined) return `${entry.status}${entry.statusText ? ' ' + entry.statusText : ''}`;
    if (entry.state !== 'pending') return '–';
    return entry.socket ? 'Connecting' : 'Pending';
  }

  function closedText(closed: NonNullable<SocketInfo['closed']>): string {
    const parts = [closed.code !== undefined ? String(closed.code) : '', closed.reason ?? ''].filter(Boolean);
    return (parts.join(' ') || 'Closed') + (closed.clean === false ? ' (not cleanly)' : '');
  }

  function generalSection(entry: NetworkEntry): HTMLElement {
    const socket = entry.socket;
    return section('General', [
      kv('URL', entry.url),
      entry.responseUrl ? kv('Final URL', entry.responseUrl) : null,
      socket ? null : kv('Method', entry.method),
      kv('Status', statusText(entry), isFailed(entry) ? 'net-error' : ''),
      entry.error ? kv(entry.state === 'aborted' ? 'Aborted' : 'Error', entry.error, 'net-error') : null,
      socket?.closed ? kv('Closed', closedText(socket.closed)) : null,
      socket?.protocol ? kv('Protocol', socket.protocol) : null,
      kv('Type', TYPE_NAMES[entry.kind] + (entry.timing && entry.kind === 'resource' ? ' (' + entry.timing.initiator + ')' : '')),
      entry.contentType ? kv('Content type', entry.contentType) : null,
      kv('Started', new Date(entry.time).toLocaleTimeString()),
      entry.headersAt !== undefined ? kv(socket ? 'Connected after' : 'Waiting', formatDuration(entry.headersAt - entry.start)) : null,
      entry.endAt !== undefined
        ? kv(socket ? 'Open for' : 'Total', formatDuration(entry.endAt - (socket ? entry.headersAt ?? entry.start : entry.start)))
        : null,
      entry.responseBody?.size != null ? kv('Size', formatBytes(entry.responseBody.size)) : null
    ]);
  }

  function timingSection(entry: NetworkEntry): HTMLElement {
    const timing = entry.timing as ResourceTiming;
    const phases = timing.phases;
    const phaseRows = phases
      ? (Object.keys(PHASE_NAMES) as Array<keyof typeof PHASE_NAMES>)
        .filter((key) => phases[key] > 0 || key === 'waiting' || key === 'download')
        .map((key) => kv(PHASE_NAMES[key], formatDuration(phases[key])))
      : [note('The server doesn’t allow the timing breakdown to be read (no Timing-Allow-Origin header).')];
    return section('Timing and size', [
      ...phaseRows,
      timing.protocol ? kv('Protocol', timing.protocol) : null,
      kv('Transferred', isCached(entry) ? 'From the cache' : formatBytes(timing.transferSize)),
      kv('Body', formatBytes(timing.encodedSize) + (timing.decodedSize !== timing.encodedSize ? ' (' + formatBytes(timing.decodedSize) + ' decoded)' : '')),
      note('Headers and bodies of files the page loads itself aren’t visible to scripts. Sizes are 0 for cross-origin files unless the server sends Timing-Allow-Origin.')
    ]);
  }

  function replay(request: ReplayRequest): void {
    const all = requests.entries();
    const lastId = all.length ? (all[all.length - 1] as NetworkEntry).id : 0;
    void sendRequest(getFetch(), request);
    editing = false;
    const sent = requests.entries().find((e) => e.id > lastId && entries.has(e.id));
    if (sent) open(sent.id);
    else if (openId !== null) renderDetail(entries.get(openId) as NetworkEntry);
  }

  function replayActions(entry: NetworkEntry): HTMLElement {
    const problem = replayProblem(entry);
    const again = h('button', { class: 'net-btn net-primary net-replay', type: 'button', onclick: () => replay(requestOf(entry)) }, 'Replay') as HTMLButtonElement;
    again.disabled = !!problem;
    const edit = h('button', {
      class: 'net-btn net-edit-btn', type: 'button',
      onclick: () => {
        editing = true;
        detail.textContent = '';
        detail.appendChild(h('div', { class: 'net-detail-head' }, [
          h('span', { class: 'net-detail-title' }, 'Edit and resend')
        ]));
        detail.appendChild(editForm({
          request: requestOf(entry),
          onSend: replay,
          onCancel: () => {
            editing = false;
            renderDetail(entries.get(openId as number) ?? entry);
          }
        }));
        detail.scrollTop = 0;
      }
    }, 'Edit and resend');
    return h('div', { class: 'net-actions' }, [again, edit, problem ? h('div', { class: 'net-note net-replay-note' }, problem) : null]);
  }

  /** Messages can arrive quickly, so a connection's page redraws at most every SOCKET_REDRAW ms. */
  function scheduleSocketUpdate(): void {
    if (socketTimer) return;
    socketTimer = window.setTimeout(() => {
      socketTimer = 0;
      const entry = openId === null ? undefined : entries.get(openId);
      if (entry && socketDetail?.id === entry.id && !editing) socketDetail.update(entry);
    }, SOCKET_REDRAW);
  }

  function renderDetail(entry: NetworkEntry): void {
    const scroll = detail.scrollTop;
    detail.textContent = '';
    socketDetail = null;
    const back = h('button', { class: 'net-btn net-back', type: 'button', onclick: () => showList() }, '‹ Requests');
    detail.appendChild(h('div', { class: 'net-detail-head' }, [
      back,
      h('span', { class: 'net-detail-title' }, entry.method + ' ' + splitUrl(entry.url).name)
    ]));
    if (entry.kind === 'fetch' || entry.kind === 'xhr') detail.appendChild(replayActions(entry));

    if (entry.socket) {
      socketDetail = createSocketDetail(entry, { general: generalSection, scroller: detail });
      detail.appendChild(socketDetail.root);
      detail.scrollTop = scroll;
      return;
    }
    detail.appendChild(generalSection(entry));
    if (entry.timing) {
      detail.appendChild(timingSection(entry));
      detail.scrollTop = scroll;
      return;
    }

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
    editing = false;
    socketDetail = null;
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
    destroy() {
      unsubscribe();
      window.clearTimeout(socketTimer);
    }
  };
}
