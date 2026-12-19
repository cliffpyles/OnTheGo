import { h, span } from '../../shared/dom.ts';
import { clockTime, elapsed } from '../../shared/format.ts';
import { confirmButton, ICON_BACK, ICON_CONSOLE, ICON_DELETE, ICON_REFRESH, ICON_STOP, iconButton, setPressed } from '../../shared/icons.ts';
import type { MountedContext, Unsubscribe, WorkerEntry, WorkerLog } from '../../types.ts';
import { CSS } from './styles.ts';

export { CONFIRM_TIMEOUT } from '../../shared/icons.ts';

/** How often an open worker's page redraws as messages arrive, in ms. */
export const REDRAW_DELAY = 150;
/** How often an open worker's page asks the worker whether it is free, and updates its times, in ms. */
export const TICK = 1000;
/** A worker that hasn't answered for this long is busy, in ms. */
export const BUSY_AFTER = 1000;
/** At most this many characters of a script are shown. */
export const SOURCE_LIMIT = 200_000;

export interface WorkersView {
  /** Re-reads service workers and redraws (when the tab is shown). */
  show(): void;
  /** Stops the live updates (when the tab is hidden). */
  hide(): void;
  /** Opens a worker's page. */
  open(id: number): void;
  back(): void;
  destroy(): void;
}

export interface WorkersViewOptions {
  /** Reads scripts for the Source section; the page's fetch from before any capture, so the read isn't logged. */
  fetch?: typeof fetch;
  /** Epoch ms, replaceable in tests. */
  now?: () => number;
}

const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

type Place = { page: 'list' } | { page: 'worker'; id: number } | { page: 'service'; scope: string };

/** Reads a typed message: JSON when it parses, otherwise the text itself. */
export function parseMessage(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function fileName(url: string): string {
  return url.split(/[?#]/)[0]?.split('/').pop() || url;
}

function errorMessage(err: unknown): string {
  const message = typeof err === 'object' && err !== null ? (err as { message?: unknown }).message : undefined;
  return typeof message === 'string' && message ? message : String(err);
}

/** What a worker is doing, in a word or two. */
export function stateLabel(entry: Pick<WorkerEntry, 'state'>): string {
  return entry.state === 'running' ? 'Running' : entry.state === 'closed' ? 'Closed itself' : 'Terminated';
}

/** Why a worker's console isn't shown, when it isn't. */
export function consoleNote(entry: Pick<WorkerEntry, 'kind' | 'consoleForwarded'>): string {
  if (entry.consoleForwarded) return 'Captured: shown here and in the Console tool.';
  if (entry.kind === 'shared') return 'Not captured: shared workers are shared by URL, so OnTheGo doesn’t wrap them.';
  return 'Not captured: the worker started while Capture worker console was off.';
}

export function createWorkersView(
  container: HTMLElement,
  ctx: MountedContext,
  log: WorkerLog | null,
  serviceWorkers: ServiceWorkerContainer | undefined,
  options: WorkersViewOptions = {}
): WorkersView {
  const { ui, settings } = ctx;
  const now = options.now ?? (() => Date.now());
  ui.addStyle(CSS, 'tool:workers');

  let place: Place = { page: 'list' };
  let registrations: readonly ServiceWorkerRegistration[] = [];
  let swError = '';
  /** The outcome of the last Update or Unregister, kept across redraws of the service worker's page. */
  let serviceStatus = '';
  let redrawTimer = 0;
  let generation = 0;
  let visible = false;
  let ticker = 0;
  const sources = new Map<string, { text: string } | { error: string } | 'loading'>();
  const watched = new WeakSet<EventTarget>();

  // ---------------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------------

  const captureOn = () => settings.get<boolean>('console', true) !== false;
  const forward = iconButton(ICON_CONSOLE, 'Capture worker console: show console output from workers started from now on', {
    className: 'wk-forward', pressed: captureOn(), text: 'Console'
  });
  forward.addEventListener('click', () => {
    settings.set('console', !captureOn());
    setPressed(forward, captureOn());
    render();
  });
  const refresh = iconButton(ICON_REFRESH, 'Refresh service workers', { className: 'wk-refresh', onClick: () => void loadServiceWorkers() });
  refresh.hidden = !serviceWorkers;
  const toolbar = h('div', { class: 'wk-toolbar' }, [forward, refresh]);
  const body = h('div', { class: 'wk-body' });
  const root = h('div', { class: 'wk' }, [toolbar, body]);
  container.appendChild(root);

  const note = (text: string, cls = '') => h('div', { class: 'wk-note' + (cls ? ' ' + cls : '') }, text);
  const kv = (key: string, value: string | Node, cls = '') => h('div', { class: 'wk-kv' + (cls ? ' ' + cls : '') }, [span('k', key), h('span', { class: 'v' }, [value])]);
  const title = (text: string, action?: HTMLElement | null) => h('div', { class: 'wk-section-title' }, [span('', text), action ?? null]);
  const back = () => iconButton(ICON_BACK, 'Back to the workers', { className: 'wk-back', onClick: () => go({ page: 'list' }) });
  const badge = (text: string, tone: 'ok' | 'off' | 'warn' | 'error') => span('wk-badge ' + tone, text);

  // ---------------------------------------------------------------------------
  // The list
  // ---------------------------------------------------------------------------

  function rowFor(nameText: string, meta: string, sub: string, tone: 'ok' | 'off' | 'warn' | 'error', open: () => void, attrs: Record<string, string> = {}): HTMLElement {
    const row = h('div', { class: 'wk-row ' + tone, role: 'button', tabindex: '0', ...attrs }, [
      span('wk-dot', ''),
      span('wk-name', nameText),
      span('wk-meta', meta),
      span('wk-sub', sub)
    ]);
    row.addEventListener('click', open);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') open();
    });
    return row;
  }

  function workerRow(entry: WorkerEntry): HTMLElement {
    const failed = entry.errors.length > 0;
    const meta = [
      entry.kind === 'shared' ? 'shared' : entry.type === 'module' ? 'module' : 'dedicated',
      stateLabel(entry).toLowerCase(),
      entry.total + (entry.total === 1 ? ' message' : ' messages'),
      entry.logTotal ? entry.logTotal + ' console' : '',
      failed ? entry.errors.length + (entry.errors.length === 1 ? ' error' : ' errors') : ''
    ].filter(Boolean).join(' · ');
    const tone = failed ? 'error' : entry.state === 'running' ? 'ok' : 'off';
    const row = rowFor(entry.name || fileName(entry.url), meta, entry.url, tone, () => go({ page: 'worker', id: entry.id }), { 'data-id': String(entry.id) });
    if (entry.state !== 'running') row.classList.add('ended');
    if (failed) row.classList.add('failed');
    return row;
  }

  /** The newest of a registration's workers, and how it's doing. */
  function newest(registration: ServiceWorkerRegistration): ServiceWorker | null {
    return registration.installing ?? registration.waiting ?? registration.active;
  }

  function serviceMessages(registration: ServiceWorkerRegistration): WorkerEntry | undefined {
    const urls = [registration.active, registration.waiting, registration.installing].map((w) => w?.scriptURL).filter(Boolean);
    return log?.entries().find((e) => e.kind === 'service' && urls.includes(e.url));
  }

  function serviceRow(registration: ServiceWorkerRegistration): HTMLElement {
    const worker = newest(registration);
    const controlling = !!serviceWorkers?.controller && serviceWorkers.controller.scriptURL === registration.active?.scriptURL;
    const messages = serviceMessages(registration)?.total ?? 0;
    const meta = [
      worker?.state ?? 'no worker',
      controlling ? 'controls this page' : '',
      messages ? messages + (messages === 1 ? ' message' : ' messages') : ''
    ].filter(Boolean).join(' · ');
    const tone = registration.active?.state === 'activated' ? 'ok' : worker ? 'warn' : 'off';
    return rowFor(registration.scope, meta, worker?.scriptURL ?? '', tone, () => go({ page: 'service', scope: registration.scope }));
  }

  function listPage(): Node[] {
    const nodes: Node[] = [title('Workers')];
    if (!log) {
      nodes.push(note('Worker capture is off. Add "workers" to the otg.tools parameter in the page URL.'));
    } else {
      const entries = log.entries().filter((entry) => entry.kind !== 'service');
      if (entries.length) nodes.push(...entries.map(workerRow));
      else nodes.push(note('No workers yet. Workers the page creates with new Worker() or new SharedWorker() show up here.'));
    }
    nodes.push(note(captureOn()
      ? 'Console output from dedicated workers started from now on is captured: it shows on each worker’s page and in the Console tool. Those workers start from a small wrapper script, so inside them self.location is a blob: URL.'
      : 'Capture worker console is off: workers started from now on keep their console output to themselves. Uncaught worker errors always show.'));

    nodes.push(title('Service workers'));
    if (!serviceWorkers) nodes.push(note('Service workers aren’t available on this page (they need HTTPS).'));
    else if (swError) nodes.push(note(swError, 'wk-error'));
    else if (!registrations.length) nodes.push(note('No service workers are registered for this origin.'));
    else nodes.push(...registrations.map(serviceRow));
    return nodes;
  }

  // ---------------------------------------------------------------------------
  // Shared parts of a worker's page
  // ---------------------------------------------------------------------------

  let sendInput: HTMLInputElement | null = null;

  function sendForm(post: (data: unknown) => void, label: string): HTMLElement {
    if (!sendInput) {
      sendInput = h('input', {
        class: 'wk-input wk-send-input', type: 'text', placeholder: 'Message (JSON or text)', 'aria-label': label, enterkeyhint: 'send', ...PLAIN_INPUT
      }) as HTMLInputElement;
    }
    const input = sendInput;
    const form = h('form', { class: 'wk-form' }, [input, h('button', { class: 'wk-btn wk-primary wk-send', type: 'submit' }, 'Send')]);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!input.value) return;
      try {
        post(parseMessage(input.value));
        input.value = '';
      } catch (err) {
        input.setCustomValidity(errorMessage(err));
        input.reportValidity();
        input.setCustomValidity('');
      }
    });
    return form;
  }

  function messageNodes(entry: WorkerEntry | undefined): Node[] {
    const kept = entry?.messages.length ?? 0;
    const total = entry?.total ?? 0;
    const nodes: Node[] = [title(total === kept ? `Messages (${kept})` : `Messages (the last ${kept} of ${total})`)];
    if (!entry || !kept) nodes.push(note('No messages yet.'));
    for (const message of entry?.messages ?? []) {
      nodes.push(h('div', { class: 'wk-msg ' + message.dir }, [
        span('wk-msg-dir', message.dir === 'sent' ? '↑' : '↓'),
        span('wk-msg-time', clockTime(message.time)),
        h('div', { class: 'wk-msg-data' }, [ui.inspect(message.data)])
      ]));
    }
    return nodes;
  }

  function sourceNodes(url: string): Node[] {
    const state = sources.get(url);
    const load = h('button', { class: 'wk-btn wk-source-load', type: 'button', onclick: () => void loadSource(url) }, state ? 'Reload' : 'Show source');
    const nodes: Node[] = [title('Source', state === 'loading' ? null : load)];
    if (!state) nodes.push(note('The script, read again from ' + (url.startsWith('blob:') ? 'its blob: URL.' : 'the server.')));
    else if (state === 'loading') nodes.push(note('Loading…'));
    else if ('error' in state) nodes.push(note(state.error, 'wk-error'));
    else {
      const lines = state.text.split('\n');
      const width = String(lines.length).length;
      nodes.push(h('pre', { class: 'wk-source' }, lines.map((line, i) =>
        h('span', { class: 'wk-line' }, [span('wk-ln', String(i + 1).padStart(width, ' ')), line + '\n']))));
      if (state.text.length >= SOURCE_LIMIT) nodes.push(note('Only the first ' + SOURCE_LIMIT.toLocaleString() + ' characters are shown.'));
    }
    return nodes;
  }

  async function loadSource(url: string): Promise<void> {
    const read = options.fetch ?? window.fetch.bind(window);
    sources.set(url, 'loading');
    render();
    try {
      const response = await read(url);
      if (!response.ok) throw new Error('The server answered ' + response.status + (response.statusText ? ' ' + response.statusText : '') + '.');
      sources.set(url, { text: (await response.text()).slice(0, SOURCE_LIMIT) });
    } catch (err) {
      sources.set(url, { error: 'Couldn’t read the script: ' + errorMessage(err) + (url.startsWith('blob:') ? ' (the page may have revoked its blob: URL).' : '') });
    }
    render();
  }

  // ---------------------------------------------------------------------------
  // A worker
  // ---------------------------------------------------------------------------

  /** Elements on the open worker's page that the ticker updates in place. */
  let live: { entry: WorkerEntry; uptime: HTMLElement; last: HTMLElement; status: HTMLElement | null } | null = null;
  let ping: { generation: number; waitingSince: number | null; roundTrip: number | null } = { generation: 0, waitingSince: null, roundTrip: null };

  function lastMessageText(entry: WorkerEntry): string {
    const last = entry.messages[entry.messages.length - 1];
    return last ? elapsed(now() - last.time) + ' ago (' + (last.dir === 'sent' ? 'sent' : 'received') + ')' : 'None yet';
  }

  function statusText(): { text: string; tone: 'ok' | 'warn' | 'off' } {
    if (ping.waitingSince !== null && now() - ping.waitingSince >= BUSY_AFTER) {
      return { text: 'Busy: hasn’t answered for ' + elapsed(now() - ping.waitingSince), tone: 'warn' };
    }
    if (ping.roundTrip !== null) return { text: 'Responsive: answered in ' + Math.max(0, Math.round(ping.roundTrip)) + ' ms', tone: 'ok' };
    return { text: 'Checking whether it’s free…', tone: 'off' };
  }

  function updateLive(): void {
    if (!live) return;
    const { entry } = live;
    live.uptime.textContent = elapsed((entry.endedAt ?? now()) - entry.time);
    live.last.textContent = lastMessageText(entry);
    if (live.status) {
      const { text, tone } = statusText();
      live.status.textContent = text;
      live.status.className = 'wk-live ' + tone;
    }
  }

  function tick(): void {
    if (!live) return;
    const pinger = live.entry.controls?.ping;
    if (pinger && live.entry.state === 'running' && ping.waitingSince === null) {
      const mine = ping.generation;
      ping.waitingSince = now();
      pinger().then((ms) => {
        if (mine !== ping.generation) return;
        ping.waitingSince = null;
        ping.roundTrip = ms;
        updateLive();
      }, () => {});
    }
    updateLive();
  }

  function syncTicker(): void {
    const wanted = visible && place.page === 'worker' && !!live;
    if (wanted && !ticker) {
      ticker = window.setInterval(tick, TICK);
      tick();
    } else if (!wanted && ticker) {
      window.clearInterval(ticker);
      ticker = 0;
    }
  }

  function workerPage(entry: WorkerEntry): Node[] {
    const tone = entry.errors.length ? 'error' : entry.state === 'running' ? 'ok' : 'off';
    const nodes: Node[] = [h('div', { class: 'wk-head' }, [back(), span('wk-title', entry.name || fileName(entry.url)), badge(stateLabel(entry), tone)])];
    const canPing = entry.state === 'running' && !!entry.controls?.ping;
    const status = canPing ? h('div', { class: 'wk-live off', role: 'status' }) : null;
    if (status) nodes.push(status);
    else if (entry.state === 'running' && entry.kind === 'dedicated') nodes.push(note('Whether it’s busy can only be checked for workers whose console is captured.'));

    const sent = entry.messages.filter((m) => m.dir === 'sent').length;
    const uptime = span('wk-uptime', '');
    const last = span('wk-last', '');
    nodes.push(title('Overview'));
    nodes.push(kv('Script', entry.url));
    if (entry.name) nodes.push(kv('Name', entry.name));
    nodes.push(kv('Kind', (entry.kind === 'shared' ? 'SharedWorker' : 'Worker') + ' (' + entry.type + ')'));
    nodes.push(kv('Started', clockTime(entry.time)));
    nodes.push(kv(entry.state === 'running' ? 'Running for' : 'Ran for', uptime));
    nodes.push(kv('Messages', sent + ' sent · ' + (entry.messages.length - sent) + ' received' + (entry.total > entry.messages.length ? ' (of the last ' + entry.messages.length + ')' : '')));
    nodes.push(kv('Last message', last));
    nodes.push(kv('Console', consoleNote(entry)));
    live = { entry, uptime, last, status };
    updateLive();

    const controls = entry.controls;
    if (controls) {
      const actions: Node[] = [];
      const terminate = controls.terminate;
      if (terminate) actions.push(confirmButton(ICON_STOP, 'Terminate', 'wk-terminate', () => terminate(), 'Terminate'));
      nodes.push(title('Send a message'), sendForm((data) => controls.post(data), 'Message to send'));
      if (actions.length) nodes.push(h('div', { class: 'wk-actions' }, actions));
    }

    if (entry.errors.length) {
      nodes.push(title(`Errors (${entry.errors.length})`));
      for (const error of entry.errors) {
        const where = error.filename ? ' (' + fileName(error.filename) + (error.lineno ? ':' + error.lineno + (error.colno ? ':' + error.colno : '') : '') + ')' : '';
        nodes.push(kv(clockTime(error.time), error.message + where, 'wk-error'));
      }
    }

    if (entry.kind === 'dedicated') {
      const kept = entry.logs.length;
      nodes.push(title(entry.logTotal === kept ? `Console (${kept})` : `Console (the last ${kept} of ${entry.logTotal})`));
      if (!entry.consoleForwarded) nodes.push(note(consoleNote(entry)));
      else if (!kept) nodes.push(note('No console output yet.'));
      for (const record of entry.logs) {
        nodes.push(h('div', { class: 'wk-log ' + record.level }, [
          span('wk-msg-time', clockTime(record.time)),
          h('div', { class: 'wk-msg-data' }, record.args.flatMap((arg, i) => [i ? ' ' : null, typeof arg === 'string' ? span('wk-log-text', arg) : ui.inspect(arg)]))
        ]));
      }
    }

    nodes.push(...messageNodes(entry));
    nodes.push(...sourceNodes(entry.url));
    return nodes;
  }

  // ---------------------------------------------------------------------------
  // A service worker
  // ---------------------------------------------------------------------------

  function servicePage(registration: ServiceWorkerRegistration | undefined, scope: string): Node[] {
    const worker = registration ? newest(registration) : null;
    const nodes: Node[] = [h('div', { class: 'wk-head' }, [
      back(), span('wk-title', scope),
      registration ? badge(worker?.state ?? 'no worker', registration.active?.state === 'activated' ? 'ok' : 'warn') : null
    ])];
    if (!registration) return [...nodes, note('This service worker is no longer registered.')];
    nodes.push(title('Registration'), kv('Scope', registration.scope));
    if (registration.updateViaCache) nodes.push(kv('Update via cache', registration.updateViaCache));
    const states: Array<[string, ServiceWorker | null]> = [['Active', registration.active], ['Waiting', registration.waiting], ['Installing', registration.installing]];
    for (const [label, sw] of states) {
      if (sw) nodes.push(kv(label, sw.scriptURL + ' (' + sw.state + ')'));
    }
    const controller = serviceWorkers?.controller;
    nodes.push(kv('This page', controller ? 'Controlled by ' + controller.scriptURL : 'Not controlled (it loaded before the service worker took over, or is outside its scope)'));
    const status = h('div', { class: 'wk-note wk-status', role: 'status' }, serviceStatus);
    const setStatus = (text: string) => {
      serviceStatus = text;
      status.textContent = text;
    };
    const update = iconButton(ICON_REFRESH, 'Check for an update', {
      className: 'wk-update', text: 'Update',
      onClick: () => {
        setStatus('Checking for an update…');
        registration.update().then(
          () => {
            setStatus('Checked for an update.');
            void loadServiceWorkers();
          },
          (err) => setStatus(errorMessage(err))
        );
      }
    });
    const unregister = confirmButton(ICON_DELETE, 'Unregister', 'wk-unregister', () => {
      registration.unregister().then(
        () => {
          go({ page: 'list' });
          void loadServiceWorkers();
        },
        (err) => setStatus(errorMessage(err))
      );
    }, 'Unregister');
    nodes.push(h('div', { class: 'wk-actions' }, [update, unregister]), status);
    nodes.push(note('Unregistering takes effect once no page is using the service worker. The cache it filled stays until the page clears it.'));

    const active = registration.active;
    if (active) nodes.push(title('Send a message'), sendForm((data) => active.postMessage(data), 'Message to the service worker'));
    nodes.push(...messageNodes(serviceMessages(registration)));
    if (worker) nodes.push(...sourceNodes(worker.scriptURL));
    return nodes;
  }

  /** Redraws when a registration's workers change state, or the page gets a new controller. */
  function watch(registration: ServiceWorkerRegistration): void {
    const reload = () => void loadServiceWorkers();
    const targets: Array<[EventTarget | null, string]> = [
      [registration, 'updatefound'],
      [registration.installing, 'statechange'],
      [registration.waiting, 'statechange'],
      [registration.active, 'statechange']
    ];
    for (const [target, type] of targets) {
      if (!target || watched.has(target)) continue;
      watched.add(target);
      if (typeof target.addEventListener === 'function') target.addEventListener(type, reload);
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  function render(): void {
    const scroll = body.scrollTop;
    let nodes: Node[];
    live = null;
    if (place.page === 'worker') {
      const id = place.id;
      const entry = log?.entries().find((e) => e.id === id);
      nodes = entry ? workerPage(entry) : listPage();
    } else if (place.page === 'service') {
      const scope = place.scope;
      nodes = servicePage(registrations.find((r) => r.scope === scope), scope);
    } else {
      nodes = listPage();
    }
    toolbar.hidden = place.page !== 'list';
    body.replaceChildren(...nodes);
    body.scrollTop = scroll;
    syncTicker();
  }

  function go(next: Place): void {
    place = next;
    sendInput = null;
    serviceStatus = '';
    ping = { generation: ping.generation + 1, waitingSince: null, roundTrip: null };
    render();
    body.scrollTop = 0;
  }

  async function loadServiceWorkers(): Promise<void> {
    if (!serviceWorkers) return;
    const mine = ++generation;
    try {
      const found = await serviceWorkers.getRegistrations();
      if (mine !== generation) return;
      registrations = found;
      found.forEach(watch);
      swError = '';
    } catch (err) {
      if (mine !== generation) return;
      registrations = [];
      swError = errorMessage(err);
    }
    // A worker's page doesn't show service workers, and redrawing it would move the message field.
    if (place.page !== 'worker') render();
  }

  function scheduleRender(): void {
    if (redrawTimer) return;
    redrawTimer = window.setTimeout(() => {
      redrawTimer = 0;
      // Redrawing moves the message field, which would close the on-screen keyboard: wait until it loses focus.
      if (sendInput && ui.root.activeElement === sendInput) {
        sendInput.addEventListener('blur', () => render(), { once: true });
        return;
      }
      render();
    }, REDRAW_DELAY);
  }

  const onControllerChange = () => void loadServiceWorkers();
  function safeListen(target: ServiceWorkerContainer | undefined, how: 'add' | 'remove'): void {
    const method = how === 'add' ? target?.addEventListener : target?.removeEventListener;
    if (typeof method === 'function') method.call(target, 'controllerchange', onControllerChange);
  }
  safeListen(serviceWorkers, 'add');
  const unsubscribe: Unsubscribe = log ? log.subscribe(scheduleRender) : () => {};
  render();

  return {
    show() {
      visible = true;
      render();
      void loadServiceWorkers();
    },
    hide() {
      visible = false;
      syncTicker();
    },
    open: (id) => go({ page: 'worker', id }),
    back: () => go({ page: 'list' }),
    destroy() {
      unsubscribe();
      safeListen(serviceWorkers, 'remove');
      generation++;
      visible = false;
      syncTicker();
      window.clearTimeout(redrawTimer);
      root.remove();
    }
  };
}
