import { h, span } from '../../shared/dom.ts';
import { clockTime } from '../../shared/format.ts';
import type { MountedContext, Unsubscribe, WorkerEntry, WorkerLog } from '../../types.ts';
import { CSS } from './styles.ts';

/** How often an open worker's page redraws as messages arrive, in ms. */
export const REDRAW_DELAY = 150;
/** How long a two-tap button waits for its second tap. */
export const CONFIRM_TIMEOUT = 3000;

export interface WorkersView {
  /** Re-reads service workers and redraws (when the tab is shown). */
  show(): void;
  /** Opens a worker's page. */
  open(id: number): void;
  back(): void;
  destroy(): void;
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

export function createWorkersView(
  container: HTMLElement,
  ctx: MountedContext,
  log: WorkerLog | null,
  serviceWorkers: ServiceWorkerContainer | undefined
): WorkersView {
  const { ui, settings } = ctx;
  ui.addStyle(CSS, 'tool:workers');

  let place: Place = { page: 'list' };
  let registrations: readonly ServiceWorkerRegistration[] = [];
  let swError = '';
  /** The outcome of the last Update or Unregister, kept across redraws of the service worker's page. */
  let serviceStatus = '';
  let redrawTimer = 0;
  let generation = 0;

  // ---------------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------------

  const forward = h('button', {
    class: 'wk-btn wk-forward', type: 'button', 'aria-pressed': String(settings.get<boolean>('console', false) === true),
    title: 'Show console output from workers in the Console tool'
  }, 'Forward worker console');
  forward.addEventListener('click', () => {
    const on = forward.getAttribute('aria-pressed') !== 'true';
    settings.set('console', on);
    forward.setAttribute('aria-pressed', String(on));
    render();
  });
  const toolbar = h('div', { class: 'wk-toolbar' }, [forward]);
  const body = h('div', { class: 'wk-body' });
  const root = h('div', { class: 'wk' }, [toolbar, body]);
  container.appendChild(root);

  const note = (text: string, cls = '') => h('div', { class: 'wk-note' + (cls ? ' ' + cls : '') }, text);
  const kv = (key: string, value: string, cls = '') => h('div', { class: 'wk-kv' + (cls ? ' ' + cls : '') }, [span('k', key), span('v', value)]);
  const title = (text: string, action?: HTMLElement) => h('div', { class: 'wk-section-title' }, [span('', text), action ?? null]);

  function confirmButton(label: string, className: string, action: () => void): HTMLButtonElement {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const button = h('button', { class: 'wk-btn ' + className, type: 'button' }, label) as HTMLButtonElement;
    button.addEventListener('click', () => {
      if (!timer) {
        button.classList.add('confirm');
        button.textContent = 'Tap again to ' + label.toLowerCase();
        timer = setTimeout(() => {
          timer = null;
          button.classList.remove('confirm');
          button.textContent = label;
        }, CONFIRM_TIMEOUT);
        return;
      }
      clearTimeout(timer);
      timer = null;
      action();
    });
    return button;
  }

  // ---------------------------------------------------------------------------
  // The list
  // ---------------------------------------------------------------------------

  function workerRow(entry: WorkerEntry): HTMLElement {
    const failed = entry.errors.length > 0;
    const row = h('div', {
      class: 'wk-row' + (entry.state === 'terminated' ? ' ended' : '') + (failed ? ' failed' : ''), role: 'button', tabindex: '0', 'data-id': String(entry.id)
    }, [
      span('wk-name', entry.name || fileName(entry.url)),
      span('wk-meta', [
        entry.kind === 'shared' ? 'shared' : entry.type === 'module' ? 'module' : 'dedicated',
        entry.state,
        entry.total + (entry.total === 1 ? ' message' : ' messages'),
        failed ? entry.errors.length + (entry.errors.length === 1 ? ' error' : ' errors') : ''
      ].filter(Boolean).join(' · ')),
      span('wk-sub', entry.url)
    ]);
    const open = () => go({ page: 'worker', id: entry.id });
    row.addEventListener('click', open);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') open();
    });
    return row;
  }

  function serviceRow(registration: ServiceWorkerRegistration): HTMLElement {
    const worker = registration.active ?? registration.waiting ?? registration.installing;
    const controlling = !!serviceWorkers?.controller && serviceWorkers.controller.scriptURL === registration.active?.scriptURL;
    const row = h('div', { class: 'wk-row', role: 'button', tabindex: '0' }, [
      span('wk-name', registration.scope),
      span('wk-meta', [worker?.state ?? 'no worker', controlling ? 'controls this page' : ''].filter(Boolean).join(' · ')),
      span('wk-sub', worker?.scriptURL ?? '')
    ]);
    const open = () => go({ page: 'service', scope: registration.scope });
    row.addEventListener('click', open);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') open();
    });
    return row;
  }

  function listPage(): Node[] {
    const nodes: Node[] = [title('Workers')];
    if (!log) {
      nodes.push(note('Worker capture is off. Add "workers" to the otg.tools parameter in the page URL.'));
    } else {
      const entries = log.entries();
      if (entries.length) nodes.push(...entries.map(workerRow));
      else nodes.push(note('No workers yet. Workers the page creates with new Worker() or new SharedWorker() show up here.'));
    }
    nodes.push(note(forward.getAttribute('aria-pressed') === 'true'
      ? 'Console output from dedicated workers created from now on goes to the Console tool. Those workers start from a small wrapper script, so inside them self.location is a blob: URL.'
      : 'Turn on Forward worker console to see console output from dedicated workers created from now on in the Console tool. Uncaught worker errors always go there.'));

    const refresh = h('button', { class: 'wk-btn wk-refresh', type: 'button', onclick: () => void loadServiceWorkers() }, 'Refresh');
    nodes.push(title('Service workers', serviceWorkers ? refresh : undefined));
    if (!serviceWorkers) nodes.push(note('Service workers aren’t available on this page (they need HTTPS).'));
    else if (swError) nodes.push(note(swError, 'wk-error'));
    else if (!registrations.length) nodes.push(note('No service workers are registered for this origin.'));
    else nodes.push(...registrations.map(serviceRow));
    return nodes;
  }

  // ---------------------------------------------------------------------------
  // A worker
  // ---------------------------------------------------------------------------

  let sendInput: HTMLInputElement | null = null;

  function workerPage(entry: WorkerEntry): Node[] {
    const back = h('button', { class: 'wk-btn wk-back', type: 'button', onclick: () => go({ page: 'list' }) }, '‹ Workers');
    const nodes: Node[] = [h('div', { class: 'wk-head' }, [back, span('wk-title', entry.name || fileName(entry.url))])];
    nodes.push(title('General'));
    nodes.push(kv('URL', entry.url));
    if (entry.name) nodes.push(kv('Name', entry.name));
    nodes.push(kv('Kind', (entry.kind === 'shared' ? 'SharedWorker' : 'Worker') + ' (' + entry.type + ')'));
    nodes.push(kv('State', entry.state === 'running' ? 'Running' : 'Terminated'));
    nodes.push(kv('Created', new Date(entry.time).toLocaleTimeString()));
    nodes.push(kv('Console', entry.consoleForwarded ? 'Forwarded to the Console tool' : 'Not forwarded'));

    if (entry.errors.length) {
      nodes.push(title('Errors'));
      for (const error of entry.errors) {
        const where = error.filename ? ' (' + fileName(error.filename) + (error.lineno ? ':' + error.lineno + (error.colno ? ':' + error.colno : '') : '') + ')' : '';
        nodes.push(kv(clockTime(error.time), error.message + where, 'wk-error'));
      }
    }

    const controls = entry.controls;
    if (controls) {
      if (!sendInput) {
        sendInput = h('input', {
          class: 'wk-input wk-send-input', type: 'text', placeholder: 'Message (JSON or text)', 'aria-label': 'Message to send', enterkeyhint: 'send', ...PLAIN_INPUT
        }) as HTMLInputElement;
      }
      const input = sendInput;
      const form = h('form', { class: 'wk-form' }, [input, h('button', { class: 'wk-btn wk-primary wk-send', type: 'submit' }, 'Send')]);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!input.value) return;
        try {
          controls.post(parseMessage(input.value));
          input.value = '';
        } catch (err) {
          input.setCustomValidity(errorMessage(err));
          input.reportValidity();
          input.setCustomValidity('');
        }
      });
      const actions: Node[] = [];
      const terminate = controls.terminate;
      if (terminate) actions.push(confirmButton('Terminate', 'wk-danger wk-terminate', () => terminate()));
      nodes.push(title('Send a message'), form, h('div', { class: 'wk-actions' }, actions));
    }

    const kept = entry.messages.length;
    nodes.push(title(entry.total === kept ? `Messages (${kept})` : `Messages (the last ${kept} of ${entry.total})`));
    if (!kept) nodes.push(note('No messages yet.'));
    for (const message of entry.messages) {
      nodes.push(h('div', { class: 'wk-msg ' + message.dir }, [
        span('wk-msg-dir', message.dir === 'sent' ? '↑' : '↓'),
        span('wk-msg-time', clockTime(message.time)),
        h('div', { class: 'wk-msg-data' }, [ui.inspect(message.data)])
      ]));
    }
    return nodes;
  }

  // ---------------------------------------------------------------------------
  // A service worker
  // ---------------------------------------------------------------------------

  function servicePage(registration: ServiceWorkerRegistration | undefined, scope: string): Node[] {
    const back = h('button', { class: 'wk-btn wk-back', type: 'button', onclick: () => go({ page: 'list' }) }, '‹ Workers');
    const nodes: Node[] = [h('div', { class: 'wk-head' }, [back, span('wk-title', scope)])];
    if (!registration) return [...nodes, note('This service worker is no longer registered.')];
    nodes.push(title('Registration'), kv('Scope', registration.scope));
    const states: Array<[string, ServiceWorker | null]> = [['Active', registration.active], ['Waiting', registration.waiting], ['Installing', registration.installing]];
    for (const [label, worker] of states) {
      if (worker) nodes.push(kv(label, worker.scriptURL + ' (' + worker.state + ')'));
    }
    if (serviceWorkers?.controller) nodes.push(kv('This page', 'Controlled by ' + serviceWorkers.controller.scriptURL));
    const status = h('div', { class: 'wk-note wk-status', role: 'status' }, serviceStatus);
    const setStatus = (text: string) => {
      serviceStatus = text;
      status.textContent = text;
    };
    const update = h('button', {
      class: 'wk-btn wk-update', type: 'button',
      onclick: () => {
        setStatus('Checking for an update…');
        registration.update().then(
          () => {
            setStatus('Checked for an update.');
            void loadServiceWorkers();
          },
          (err) => setStatus(errorMessage(err))
        );
      }
    }, 'Update');
    const unregister = confirmButton('Unregister', 'wk-danger wk-unregister', () => {
      registration.unregister().then(
        () => {
          go({ page: 'list' });
          void loadServiceWorkers();
        },
        (err) => setStatus(errorMessage(err))
      );
    });
    nodes.push(h('div', { class: 'wk-actions' }, [update, unregister]), status);
    nodes.push(note('Unregistering takes effect once no page is using the service worker. The cache it filled stays until the page clears it.'));
    return nodes;
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  function render(): void {
    const scroll = body.scrollTop;
    let nodes: Node[];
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
  }

  function go(next: Place): void {
    place = next;
    sendInput = null;
    serviceStatus = '';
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

  const unsubscribe: Unsubscribe = log ? log.subscribe(scheduleRender) : () => {};
  render();

  return {
    show() {
      render();
      void loadServiceWorkers();
    },
    open: (id) => go({ page: 'worker', id }),
    back: () => go({ page: 'list' }),
    destroy() {
      unsubscribe();
      generation++;
      window.clearTimeout(redrawTimer);
      root.remove();
    }
  };
}
