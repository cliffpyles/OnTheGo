import { h, span } from '../../shared/dom.ts';
import { ICON_COPY, iconButton } from '../../shared/icons.ts';
import type { MountedContext } from '../../types.ts';
import type { InfoSection } from './collect.ts';
import { CSS } from './styles.ts';

/** How often the open tab re-reads values that change without an event. */
export const REFRESH_INTERVAL = 2000;

export interface InfoSource {
  /** Sections that can be read right away. */
  sync(): InfoSection[];
  /** Sections that need a promise (storage quota), read once per show. */
  async?(): Promise<Array<InfoSection | null>>;
  /** The sections as text for the clipboard. */
  text(sections: InfoSection[]): string;
}

export interface InfoView {
  refresh(): void;
  show(): void;
  hide(): void;
  destroy(): void;
}

/** Copies text, falling back to a selected textarea and execCommand. Resolves to whether it worked. */
export async function copyText(text: string, win: Window, scratch: Node): Promise<boolean> {
  try {
    await win.navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = win.document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    Object.assign(area.style, { position: 'fixed', top: '0', left: '0', opacity: '0' });
    scratch.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = win.document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** Builds the info UI into container. */
export function createInfoView(
  container: HTMLElement,
  ctx: MountedContext,
  source: InfoSource,
  options: { interval?: number; win?: Window } = {}
): InfoView {
  const { ui } = ctx;
  ui.addStyle(CSS, 'tool:info');
  const win = options.win ?? window;
  const interval = options.interval ?? REFRESH_INTERVAL;

  let syncSections: InfoSection[] = [];
  let asyncSections: InfoSection[] = [];
  let lastText = '';
  let timer: ReturnType<typeof setInterval> | null = null;
  let asyncRun = 0;

  const status = h('span', { class: 'info-status', role: 'status' });
  const copyButton = iconButton(ICON_COPY, 'Copy all as text', { className: 'info-copy', text: 'Copy all', onClick: () => void copy() });
  const toolbar = h('div', { class: 'info-toolbar' }, [copyButton, status]);
  const body = h('div', { class: 'info-body' });
  const manual = h('textarea', { class: 'info-manual', readonly: '', rows: '8', hidden: true, 'aria-label': 'Info as text' }) as HTMLTextAreaElement;
  const root = h('div', { class: 'info' }, [toolbar, manual, body]);
  container.appendChild(root);

  const all = () => [...syncSections, ...asyncSections];

  function render(): void {
    const sections = all();
    const text = JSON.stringify(sections);
    // Re-render only on change, so selecting text in a value is not interrupted.
    if (text === lastText) return;
    lastText = text;
    body.replaceChildren(
      ...sections.filter((s) => s.rows.length).map((section) =>
        h('section', { class: 'info-section', 'data-section': section.id }, [
          h('h3', { class: 'info-title' }, section.title),
          ...section.rows.map((row) => h('div', { class: 'info-row' }, [span('info-label', row.label), span('info-value', row.value)]))
        ])
      )
    );
  }

  function refresh(): void {
    syncSections = source.sync();
    render();
  }

  function refreshAsync(): void {
    if (!source.async) return;
    const run = ++asyncRun;
    void source.async().then((sections) => {
      // A later run supersedes this one.
      if (run !== asyncRun) return;
      asyncSections = sections.filter((s): s is InfoSection => s !== null);
      render();
    });
  }

  async function copy(): Promise<void> {
    const text = source.text(all());
    manual.hidden = true;
    if (await copyText(text, win, ui.root)) {
      status.textContent = 'Copied.';
      return;
    }
    status.textContent = 'Couldn’t copy automatically. Select the text below and copy it.';
    manual.value = text;
    manual.hidden = false;
    manual.focus();
    manual.select();
  }

  const onChange = () => refresh();
  const events = ['resize', 'orientationchange', 'online', 'offline'];

  function show(): void {
    refresh();
    refreshAsync();
    if (timer) return;
    for (const name of events) win.addEventListener(name, onChange);
    win.visualViewport?.addEventListener('resize', onChange);
    if (interval > 0) timer = setInterval(refresh, interval);
  }

  function hide(): void {
    for (const name of events) win.removeEventListener(name, onChange);
    win.visualViewport?.removeEventListener('resize', onChange);
    if (timer) clearInterval(timer);
    timer = null;
  }

  refresh();

  return {
    refresh,
    show,
    hide,
    destroy() {
      hide();
      root.remove();
    }
  };
}
