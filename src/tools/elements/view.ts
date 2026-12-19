import { h } from '../../shared/dom.ts';
import type { MountedContext, Unsubscribe } from '../../types.ts';
import { ancestors, shortLabel } from './labels.ts';
import { createOverlay } from './overlay.ts';
import { createPicker } from './pick.ts';
import { CSS, ICON_PICK } from './styles.ts';
import { ICON_CONSOLE, ICON_LOCATE, iconButton } from '../../shared/icons.ts';
import { createTree } from './tree.ts';
import { renderHtml, type HtmlState } from './html.ts';
import { renderAttributes, renderBox, renderComputed, renderStyles, type ComputedState, type StylesState } from './views.ts';

export const VIEWS = [
  { id: 'tree', label: 'Tree' },
  { id: 'styles', label: 'Styles' },
  { id: 'computed', label: 'Computed' },
  { id: 'box', label: 'Box' },
  { id: 'attrs', label: 'Attributes' },
  { id: 'html', label: 'HTML' }
] as const;
export type ViewId = (typeof VIEWS)[number]['id'];

/** How long page changes settle before the panel redraws. */
export const REFRESH_DELAY = 300;
/**
 * How long the box model stays drawn over a newly selected element. Like
 * desktop DevTools, the highlight is brief, so it doesn't cover the
 * element while its styles are edited.
 */
export const HIGHLIGHT_MS = 1500;
/** How often the tree follows the element under the picker. */
export const PICK_TREE_DELAY = 120;

export interface ElementsView {
  select(el: Element | null, options?: { keepScroll?: boolean }): void;
  readonly selected: Element | null;
  readonly picking: boolean;
  startPick(): void;
  stopPick(): void;
  setView(id: ViewId): void;
  show(): void;
  hide(): void;
  destroy(): void;
}

type ViewWindow = Window & typeof globalThis;

/** Builds the elements UI into container. */
export function createElementsView(
  container: HTMLElement,
  ctx: MountedContext,
  win: ViewWindow = window as ViewWindow
): ElementsView {
  const { ui } = ctx;
  const doc = win.document;
  ui.addStyle(CSS, 'tool:elements');

  const isOwn = (node: unknown) => ui.isOwn(node);
  const tree = createTree(doc, isOwn);
  tree.expand(doc.documentElement);
  if (doc.body) tree.expand(doc.body);

  const saved = ctx.settings.get<string>('view', 'tree');
  let view: ViewId = VIEWS.some((v) => v.id === saved) ? (saved as ViewId) : 'tree';
  let selected: Element | null = null;
  let visible = false;
  let treeDirty = true;
  let detailsDirty = true;
  let refreshTimer = 0;
  let pickTreeTimer = 0;
  let highlightUntil = 0;
  /** The element of the tree row under the mouse. */
  let hovered: Element | null = null;
  const now = () => win.performance.now();
  const computed: ComputedState = { filter: '', showAll: false };
  const styles: StylesState = { notice: null };
  const html: HtmlState = { deleted: null };

  // ---------------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------------

  const pickButton = iconButton(ICON_PICK, 'Pick an element on the page', { className: 'el-pick', pressed: false });
  pickButton.addEventListener('click', () => (picker.active ? stopPick() : startPick()));

  const crumbs = h('div', { class: 'el-crumbs' });

  const scrollButton = iconButton(ICON_LOCATE, 'Scroll the page to this element', { className: 'el-scroll' });
  scrollButton.addEventListener('click', () => {
    if (!selected || !selected.isConnected) return;
    selected.scrollIntoView({ block: 'center', inline: 'nearest' });
    // Center it in the part of the viewport the panel does not cover.
    const area = ui.visibleArea();
    const rect = selected.getBoundingClientRect();
    const span = area.bottom - area.top;
    win.scrollBy(0, rect.top - (area.top + span / 2 - Math.min(rect.height, span) / 2));
    highlight();
  });

  const logButton = iconButton(ICON_CONSOLE, 'Log to the console as $0', { className: 'el-log' });
  logButton.addEventListener('click', () => {
    if (!selected) return;
    win.$0 = selected;
    win.console.log('$0 =', selected);
  });

  const views = h('div', { class: 'el-views', role: 'tablist' });
  for (const entry of VIEWS) {
    views.appendChild(h('button', {
      class: 'el-view', type: 'button', role: 'tab', 'data-view': entry.id, 'aria-selected': String(entry.id === view),
      onclick: () => setView(entry.id)
    }, entry.label));
  }

  const body = h('div', { class: 'el-body' });
  body.addEventListener('click', (event) => {
    if (view !== 'tree') return;
    const action = tree.click(event.target as Element);
    if (action?.type === 'render') renderTree();
    else if (action?.type === 'select') select(action.element, { keepScroll: true });
  });
  // A mouse over a tree row highlights its element, as in desktop DevTools.
  // Touch has no hover: a tap selects, which highlights briefly.
  body.addEventListener('pointerover', (event) => {
    if (event.pointerType !== 'mouse') return;
    hovered = view === 'tree' ? tree.elementOf(event.target as Element) : null;
  });
  body.addEventListener('pointerleave', () => {
    hovered = null;
  });
  // Editing a style or attribute should show the element as it is.
  body.addEventListener('focusin', () => {
    highlightUntil = 0;
  });

  container.appendChild(h('div', { class: 'el' }, [
    h('div', { class: 'el-toolbar' }, [pickButton, crumbs, scrollButton, logButton]),
    views,
    body
  ]));

  const overlay = createOverlay({
    ui,
    win,
    target: () => {
      if (picker.active) return picker.hover;
      if (hovered) return hovered;
      return now() < highlightUntil ? selected : null;
    },
    active: () => visible || picker.active,
    onCancel: () => stopPick()
  });

  const picker = createPicker({
    win,
    isOwn,
    onPick(el) {
      if (el) select(el);
      ui.open('elements');
    },
    onChange(active) {
      overlay.showBanner(active);
      updateButtons();
      if (!active) {
        win.clearTimeout(pickTreeTimer);
        pickTreeTimer = 0;
        if (!visible) overlay.hide();
      }
    },
    onHover() {
      if (!pickTreeTimer && visible && view === 'tree') pickTreeTimer = win.setTimeout(followPick, PICK_TREE_DELAY);
    }
  });

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  function renderTree(hover: Element | null = null): void {
    const scroll = body.scrollTop;
    body.textContent = '';
    body.appendChild(tree.render(selected, hover));
    body.scrollTop = scroll;
    treeDirty = false;
  }

  /** While picking, expands the tree to the element under the finger or mouse and marks its row. */
  function followPick(): void {
    pickTreeTimer = 0;
    const el = picker.hover;
    if (!el || !visible || view !== 'tree') return;
    tree.reveal(el);
    renderTree(el);
    scrollRowIntoView('.el-row.hovered');
  }

  function renderDetails(): void {
    body.textContent = '';
    const el = selected;
    if (!el) {
      body.appendChild(h('div', { class: 'el-empty' }, 'Select an element in the tree, or tap Pick and then tap something on the page.'));
    } else {
      if (!el.isConnected) body.appendChild(h('div', { class: 'el-note' }, 'This element is no longer in the document.'));
      if (view === 'styles') renderStyles(body, el, win, rerenderKeepingScroll, styles);
      else if (view === 'computed') renderComputed(body, el, computed, win);
      else if (view === 'box') renderBox(body, el, win);
      else if (view === 'html') renderHtml(body, el, { state: html, isOwn, select, rerender: rerenderKeepingScroll });
      else renderAttributes(body, el, renderView);
    }
    detailsDirty = false;
  }

  function rerenderKeepingScroll(): void {
    const scroll = body.scrollTop;
    renderView();
    body.scrollTop = scroll;
  }

  function renderView(): void {
    if (view === 'tree') renderTree();
    else renderDetails();
  }

  function scrollSelectedRowIntoView(): void {
    scrollRowIntoView('.el-row.selected');
  }

  function scrollRowIntoView(selector: string): void {
    const row = body.querySelector<HTMLElement>(selector);
    if (!row) return;
    // Measure from the scroll container: the row's offsetParent is further out.
    const rowRect = row.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const top = rowRect.top - bodyRect.top + body.scrollTop;
    if (top < body.scrollTop || top + rowRect.height > body.scrollTop + body.clientHeight) {
      body.scrollTop = Math.max(0, top - body.clientHeight / 3);
    }
  }

  function renderCrumbs(): void {
    crumbs.textContent = '';
    if (!selected) {
      crumbs.appendChild(h('span', { class: 'el-none' }, 'Nothing selected'));
      return;
    }
    for (const el of ancestors(selected)) {
      crumbs.appendChild(h('button', {
        class: 'el-crumb' + (el === selected ? ' current' : ''), type: 'button', onclick: () => select(el)
      }, shortLabel(el)));
    }
    crumbs.scrollLeft = crumbs.scrollWidth;
  }

  function updateButtons(): void {
    scrollButton.disabled = !(selected && selected.isConnected);
    logButton.disabled = !selected;
    pickButton.setAttribute('aria-pressed', String(picker.active));
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  function select(el: Element | null, options: { keepScroll?: boolean } = {}): void {
    selected = el;
    win.$0 = el ?? undefined;
    if (el) tree.reveal(el);
    renderCrumbs();
    treeDirty = true;
    detailsDirty = true;
    if (visible) {
      renderView();
      if (view === 'tree' && !options.keepScroll) scrollSelectedRowIntoView();
    }
    updateButtons();
    highlight();
  }

  /** Draws the selected element's box model for HIGHLIGHT_MS. */
  function highlight(): void {
    highlightUntil = selected ? now() + HIGHLIGHT_MS : 0;
    overlay.start();
  }

  function setView(id: ViewId): void {
    view = id;
    ctx.settings.set('view', id);
    for (const button of Array.from(views.children)) {
      button.setAttribute('aria-selected', String(button.getAttribute('data-view') === id));
    }
    body.scrollTop = 0;
    renderView();
    if (id === 'tree') scrollSelectedRowIntoView();
  }

  function startPick(): void {
    if (picker.active) return;
    // The panel stays open, as DevTools does: pick in the page above it.
    highlightUntil = 0;
    hovered = null;
    picker.start();
    overlay.start();
  }

  function stopPick(): void {
    picker.stop();
  }

  // ---------------------------------------------------------------------------
  // Live updates
  // ---------------------------------------------------------------------------

  function refresh(): void {
    refreshTimer = 0;
    treeDirty = true;
    detailsDirty = true;
    if (!visible) return;
    if (selected) renderCrumbs();
    updateButtons();
    // Don't rebuild a view while the user is typing in it.
    const active = ui.root.activeElement;
    if (active && body.contains(active)) return;
    renderView();
  }

  const observer = new win.MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (isOwn(mutation.target)) continue;
      if (mutation.type === 'childList') {
        const nodes = [...Array.from(mutation.addedNodes), ...Array.from(mutation.removedNodes)];
        if (nodes.length && nodes.every(isOwn)) continue;
      }
      if (!refreshTimer) refreshTimer = win.setTimeout(refresh, REFRESH_DELAY);
      return;
    }
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });

  const offOpen: Unsubscribe = ctx.events.on('ui:open', () => stopPick());

  renderCrumbs();
  updateButtons();

  return {
    select,
    get selected() {
      return selected;
    },
    get picking() {
      return picker.active;
    },
    startPick,
    stopPick,
    setView,
    show() {
      visible = true;
      if (treeDirty || detailsDirty) renderView();
      if (view === 'tree') scrollSelectedRowIntoView();
      updateButtons();
      overlay.start();
    },
    hide() {
      visible = false;
      hovered = null;
      stopPick();
      overlay.hide();
    },
    destroy() {
      stopPick();
      observer.disconnect();
      offOpen();
      win.clearTimeout(refreshTimer);
      win.clearTimeout(pickTreeTimer);
      overlay.stop();
    }
  };
}
