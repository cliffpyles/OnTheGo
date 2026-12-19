import { h, span, truncate } from '../../shared/dom.ts';
import { ICON_BACK, ICON_CLEAR, ICON_PLUS, iconButton } from '../../shared/icons.ts';
import { parseJson } from '../../shared/json.ts';
import type { MountedContext } from '../../types.ts';
import type { AreaId, StorageArea, StorageItem } from './areas.ts';
import type { Pane, PaneView } from './pane.ts';
import { CSS } from './styles.ts';

/** How often the open tab re-reads storage, in milliseconds. Pages change it without events. */
export const REFRESH_INTERVAL = 1000;
/** How long the Clear button waits for its second tap. */
export { CONFIRM_TIMEOUT } from '../../shared/icons.ts';
import { CONFIRM_TIMEOUT } from '../../shared/icons.ts';
const PREVIEW_LENGTH = 200;

export interface StorageView {
  /** Re-reads the current area and updates the list and the open item. */
  refresh(): void;
  /** Starts re-reading storage on a timer. */
  show(): void;
  /** Stops the timer. */
  hide(): void;
  destroy(): void;
}

const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

export function formatChars(count: number): string {
  return count.toLocaleString('en-US') + (count === 1 ? ' character' : ' characters');
}

const sizeOf = (item: StorageItem) => item.key.length + item.value.length;
const signature = (items: StorageItem[]) => JSON.stringify(items.map((item) => [item.key, item.value]));

type Detail = { mode: 'new' } | { mode: 'item'; key: string };

/** Builds the storage UI into container. */
export function createStorageView(
  container: HTMLElement,
  ctx: MountedContext,
  areas: StorageArea[],
  options: { interval?: number; panes?: Pane[] } = {}
): StorageView {
  const panes = options.panes ?? [];
  const { ui, settings } = ctx;
  ui.addStyle(CSS, 'tool:storage');
  const interval = options.interval ?? REFRESH_INTERVAL;

  const saved = settings.get<string>('area', areas[0]?.id ?? 'local');
  let area = areas.find((a) => a.id === saved) ?? (areas[0] as StorageArea);
  /** The IndexedDB or Files pane, when one of those chips is chosen. */
  let pane: { id: string; view: PaneView } | null = null;
  const paneHost = h('div', { class: 'sto-pane-host', hidden: true });
  let items: StorageItem[] = [];
  let lastSignature = '';
  let text = '';
  let detail: Detail | null = null;
  let raw = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let confirmTimer: ReturnType<typeof setTimeout> | null = null;

  // ---------------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------------

  const chips = [
    ...areas.map((entry) =>
      h('button', {
        class: 'sto-chip', type: 'button', 'data-area': entry.id, 'aria-pressed': String(entry === area),
        onclick: () => selectArea(entry.id)
      }, entry.id === 'local' ? 'Local' : entry.id === 'session' ? 'Session' : 'Cookies')),
    ...panes.map((entry) =>
      h('button', {
        class: 'sto-chip', type: 'button', 'data-area': entry.id, 'aria-pressed': 'false', onclick: () => selectPane(entry)
      }, entry.label))
  ];
  const filterInput = h('input', {
    class: 'sto-filter', type: 'search', placeholder: 'Filter keys and values', 'aria-label': 'Filter items', ...PLAIN_INPUT
  }) as HTMLInputElement;
  filterInput.addEventListener('input', () => {
    text = filterInput.value.trim().toLowerCase();
    renderList();
  });
  const addButton = iconButton(ICON_PLUS, 'Add an item', { className: 'sto-add', onClick: () => openDetail({ mode: 'new' }) });
  const clearButton = iconButton(ICON_CLEAR, 'Clear', { className: 'sto-clear otg-ib-danger', onClick: () => clearClicked() });
  // Two rows, so the filter and buttons stay in view on a narrow phone.
  const areasRow = h('div', { class: 'sto-toolbar sto-areas' }, [h('div', { class: 'sto-row-areas' }, chips)]);
  const toolbar = h('div', { class: 'sto-toolbar' }, [
    h('div', { class: 'sto-row-actions' }, [filterInput, addButton, clearButton])
  ]);
  const summary = h('div', { class: 'sto-summary', role: 'status' });
  const notice = h('div', { class: 'sto-notice', hidden: true });
  const list = h('div', { class: 'sto-list' });
  const listView = h('div', { class: 'sto', 'data-view': 'list' }, [toolbar, summary, notice, list]);
  const detailView = h('div', { class: 'sto-detail', 'data-view': 'detail', hidden: true });
  const root = h('div', { class: 'sto' }, [areasRow, listView, detailView, paneHost]);
  container.appendChild(root);

  list.addEventListener('click', (event) => {
    const row = (event.target as Element).closest<HTMLElement>('.sto-row');
    if (row) openDetail({ mode: 'item', key: items[Number(row.dataset.index)]?.key as string });
  });
  list.addEventListener('keydown', (event) => {
    const row = (event.target as Element).closest<HTMLElement>('.sto-row');
    if (row && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      row.click();
    }
  });

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  function read(): void {
    const problem = area.error();
    items = problem ? [] : area.items();
    lastSignature = (problem ?? '') + signature(items);
  }

  function refresh(): void {
    if (pane) return;
    const before = lastSignature;
    read();
    if (lastSignature === before) return;
    renderList();
    if (detail) renderDetail();
  }

  function pressChip(id: string): void {
    for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.area === id));
  }

  function closePane(): void {
    pane?.view.destroy();
    pane = null;
    paneHost.hidden = true;
  }

  function selectPane(entry: Pane): void {
    settings.set('area', entry.id);
    pressChip(entry.id);
    resetConfirm();
    detail = null;
    closePane();
    listView.hidden = true;
    detailView.hidden = true;
    paneHost.hidden = false;
    pane = { id: entry.id, view: entry.mount(paneHost) };
    pane.view.show();
  }

  function selectArea(id: AreaId): void {
    closePane();
    area = areas.find((a) => a.id === id) as StorageArea;
    settings.set('area', id);
    pressChip(id);
    resetConfirm();
    detail = null;
    showList();
    read();
    renderList();
  }

  // ---------------------------------------------------------------------------
  // List
  // ---------------------------------------------------------------------------

  const matches = (item: StorageItem) =>
    !text || item.key.toLowerCase().includes(text) || item.value.toLowerCase().includes(text);

  function renderList(): void {
    const problem = area.error();
    const usable = problem === null;
    addButton.toggleAttribute('disabled', !usable);
    clearButton.toggleAttribute('disabled', !usable || items.length === 0);
    notice.hidden = usable && area.id !== 'cookies';
    notice.className = 'sto-notice' + (usable ? '' : ' sto-error');
    notice.textContent = usable
      ? 'Only cookies that JavaScript can read are listed. HttpOnly cookies, and every cookie’s path, domain, expiry, and flags, are hidden from pages.'
      : `${area.label} isn’t available on this page: ${problem}`;

    const rows: HTMLElement[] = [];
    items.forEach((item, index) => {
      if (!matches(item)) return;
      const row = h('div', { class: 'sto-row', 'data-index': String(index), role: 'button', tabindex: '0' }, [
        span('sto-key', item.key === '' ? '(no name)' : item.key),
        span('sto-size', formatChars(sizeOf(item))),
        span('sto-value', item.value === '' ? '(empty)' : truncate(item.value, PREVIEW_LENGTH))
      ]);
      row.title = item.key;
      rows.push(row);
    });
    if (!rows.length && usable) {
      rows.push(h('div', { class: 'sto-empty' }, items.length ? 'No items match the filter.' : `No items in ${area.label.toLowerCase()}.`));
    }
    list.replaceChildren(...rows);

    const shown = items.filter(matches);
    const total = shown.reduce((sum, item) => sum + sizeOf(item), 0);
    const count = shown.length === items.length ? `${items.length}` : `${shown.length} of ${items.length}`;
    const hidden = usable ? area.hidden() : 0;
    summary.textContent = usable
      ? `${count} ${items.length === 1 ? 'item' : 'items'} · ${formatChars(total)}` +
        (hidden ? ` · ${hidden} OnTheGo ${hidden === 1 ? 'setting' : 'settings'} hidden` : '')
      : '';
  }

  // ---------------------------------------------------------------------------
  // Clear (two taps)
  // ---------------------------------------------------------------------------

  function resetConfirm(): void {
    if (confirmTimer) clearTimeout(confirmTimer);
    confirmTimer = null;
    clearButton.classList.remove('confirm');
    clearButton.setAttribute('aria-label', 'Clear');
    clearButton.querySelector('.otg-ib-text')?.remove();
  }

  function clearClicked(): void {
    if (!confirmTimer) {
      clearButton.classList.add('confirm');
      clearButton.setAttribute('aria-label', 'Tap again to clear');
      clearButton.appendChild(h('span', { class: 'otg-ib-text' }, 'Tap again to clear'));
      confirmTimer = setTimeout(resetConfirm, CONFIRM_TIMEOUT);
      return;
    }
    resetConfirm();
    let failure: string | null = null;
    try {
      area.clear();
    } catch (err) {
      failure = (err as Error).message;
    }
    refresh();
    if (failure) {
      notice.hidden = false;
      notice.className = 'sto-notice sto-error';
      notice.textContent = failure;
    }
  }

  // ---------------------------------------------------------------------------
  // Detail
  // ---------------------------------------------------------------------------

  function showList(): void {
    detailView.hidden = true;
    listView.hidden = false;
    areasRow.hidden = false;
  }

  function openDetail(next: Detail): void {
    resetConfirm();
    detail = next;
    raw = false;
    listView.hidden = true;
    areasRow.hidden = true;
    detailView.hidden = false;
    renderDetail(true);
  }

  function back(): void {
    detail = null;
    showList();
    read();
    renderList();
  }

  let keyInput: HTMLInputElement | null = null;
  let valueInput: HTMLTextAreaElement | null = null;
  let loadedValue = '';
  let valueSection: HTMLElement | null = null;
  let status: HTMLElement | null = null;

  function section(title: string, children: Array<Node | null>, action?: HTMLElement): HTMLElement {
    return h('div', { class: 'sto-section' }, [h('div', { class: 'sto-section-title' }, [span('', title), action ?? null]), ...children]);
  }

  function currentItem(): StorageItem | undefined {
    return detail?.mode === 'item' ? items.find((item) => item.key === (detail as { key: string }).key) : undefined;
  }

  function buildValueSection(item: StorageItem | undefined): HTMLElement {
    if (!item) return section('Value', [h('div', { class: 'sto-note' }, 'This item no longer exists. Save to write it again.')]);
    const json = parseJson(item.value);
    const toggle = json.ok
      ? h('button', {
          class: 'sto-btn sto-raw', type: 'button', 'aria-pressed': String(raw),
          onclick: () => {
            raw = !raw;
            renderDetail();
          }
        }, raw ? 'Parsed' : 'Raw')
      : undefined;
    const body = json.ok && !raw
      ? h('div', { class: 'sto-tree' }, [ui.inspect(json.value, { expand: true })])
      : h('pre', { class: 'sto-pre' }, item.value === '' ? '(empty)' : item.value);
    return section('Value', [h('div', { class: 'sto-note' }, formatChars(sizeOf(item))), body], toggle);
  }

  /** Builds the page on first open; later calls update the value without touching what is being typed. */
  function renderDetail(first = false): void {
    const isNew = detail?.mode === 'new';
    const item = currentItem();
    if (!first && valueSection) {
      if (!isNew) {
        const next = buildValueSection(item);
        valueSection.replaceWith(next);
        valueSection = next;
      }
      // Follow changes the page makes, unless the value is being edited.
      if (item && valueInput && valueInput.value === loadedValue) {
        valueInput.value = item.value;
        loadedValue = item.value;
      }
      return;
    }

    const title = isNew ? 'New item' : (detail as { key: string }).key || '(no name)';
    const head = h('div', { class: 'sto-detail-head' }, [
      iconButton(ICON_BACK, 'Back to the list', { className: 'sto-back', onClick: back }),
      span('sto-detail-title', title)
    ]);
    keyInput = h('input', { class: 'sto-input sto-edit-key', type: 'text', 'aria-label': 'Key', ...PLAIN_INPUT }) as HTMLInputElement;
    keyInput.value = isNew ? '' : (detail as { key: string }).key;
    valueInput = h('textarea', { class: 'sto-input sto-edit-value', rows: '6', 'aria-label': 'Value', ...PLAIN_INPUT }) as HTMLTextAreaElement;
    loadedValue = item?.value ?? '';
    valueInput.value = loadedValue;
    status = h('div', { class: 'sto-status', role: 'status' });
    const actions = h('div', { class: 'sto-actions' }, [
      h('button', { class: 'sto-btn sto-primary sto-save', type: 'button', onclick: save }, isNew ? 'Add' : 'Save'),
      isNew ? null : h('button', { class: 'sto-btn sto-danger sto-delete', type: 'button', onclick: remove }, 'Delete')
    ]);
    const editor = section(isNew ? 'New item' : 'Edit', [
      h('label', { class: 'sto-label' }, ['Key', keyInput]),
      h('label', { class: 'sto-label' }, ['Value', valueInput]),
      actions,
      status
    ]);
    valueSection = isNew ? h('div', { hidden: true }) : buildValueSection(item);
    detailView.replaceChildren(head, valueSection, editor);
    if (isNew) keyInput.focus();
  }

  function setStatus(text: string, error: boolean): void {
    if (!status) return;
    status.textContent = text;
    status.classList.toggle('sto-error', error);
  }

  function save(): void {
    const key = (keyInput as HTMLInputElement).value;
    const value = (valueInput as HTMLTextAreaElement).value;
    const previous = detail?.mode === 'item' ? detail.key : null;
    if (area.id !== 'cookies' && key === '' && previous !== '') {
      setStatus('Enter a key.', true);
      return;
    }
    try {
      area.set(key, value);
      // A renamed item moves: write the new key first, then remove the old one.
      if (previous !== null && previous !== key) area.remove(previous);
    } catch (err) {
      setStatus((err as Error).message, true);
      return;
    }
    const wasNew = detail?.mode === 'new';
    detail = { mode: 'item', key };
    read();
    renderList();
    if (wasNew || previous !== key) renderDetail(true);
    else {
      loadedValue = value;
      renderDetail();
    }
    setStatus('Saved.', false);
  }

  function remove(): void {
    try {
      area.remove((detail as { key: string }).key);
    } catch (err) {
      setStatus((err as Error).message, true);
      return;
    }
    back();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  function show(): void {
    if (pane) {
      pane.view.show();
      return;
    }
    refresh();
    if (!timer && interval > 0) timer = setInterval(refresh, interval);
  }

  function hide(): void {
    if (timer) clearInterval(timer);
    timer = null;
  }

  read();
  renderList();
  const savedPane = panes.find((p) => p.id === saved);
  if (savedPane) selectPane(savedPane);

  return {
    refresh,
    show,
    hide,
    destroy() {
      hide();
      closePane();
      resetConfirm();
      root.remove();
    }
  };
}
