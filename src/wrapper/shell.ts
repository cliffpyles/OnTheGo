/**
 * The wrapper UI: a floating launcher, a resizable bottom sheet with one tab
 * per tool, and the helpers tools use. Everything renders inside a Shadow
 * DOM root so page CSS and OnTheGo CSS don't affect each other.
 */
import type { MountedContext, OnTheGoApi, Tool, UiApi } from '../types.ts';
import { isOff } from '../bootstrap/config.ts';
import { h, safe } from '../shared/dom.ts';
import { ICON_CLOSE, iconButton } from '../shared/icons.ts';
import { createInspector } from './inspector.ts';
import { CSS, LAUNCHER_ICON } from './styles.ts';

export const MIN_SHEET_HEIGHT = 160;
export const DRAG_THRESHOLD = 6;
export const LAUNCHER_SIZE = 48;
const LAUNCHER_LABEL = 'Open OnTheGo developer tools';

interface TabEntry {
  tool: Tool;
  tab: HTMLElement;
  panel: HTMLElement;
  mounted: boolean;
}

interface Position {
  left: number;
  bottom: number;
}

/** Where the launcher starts: the bottom-left corner, clear of CodePen's own console button at the bottom right. */
export const DEFAULT_LAUNCHER_POSITION: Position = { left: 16, bottom: 16 };

/** Clamps a sheet height to [min(MIN, viewport), viewport - 8]. */
export function clampHeight(px: number, viewportHeight: number): number {
  return Math.max(Math.min(MIN_SHEET_HEIGHT, viewportHeight), Math.min(px, viewportHeight - 8));
}

/** Keeps the launcher fully on screen. */
export function clampLauncher(pos: Position, width: number, height: number): Position {
  return {
    left: Math.min(Math.max(0, pos.left), Math.max(0, width - LAUNCHER_SIZE)),
    bottom: Math.min(Math.max(0, pos.bottom), Math.max(0, height - LAUNCHER_SIZE))
  };
}

/**
 * The saved launcher position, or the default. Positions saved before the
 * launcher moved to the left were offsets from the right edge; they are
 * converted so a launcher someone dragged stays where they put it.
 */
export function savedLauncherPosition(saved: unknown, width: number): Position {
  const pos = saved as Partial<Record<'left' | 'right' | 'bottom', unknown>> | null;
  if (!pos || typeof pos.bottom !== 'number') return { ...DEFAULT_LAUNCHER_POSITION };
  if (typeof pos.left === 'number') return { left: pos.left, bottom: pos.bottom };
  if (typeof pos.right === 'number') return { left: width - LAUNCHER_SIZE - pos.right, bottom: pos.bottom };
  return { ...DEFAULT_LAUNCHER_POSITION };
}

/**
 * How far the on-screen keyboard covers the bottom of the layout viewport.
 * On iOS the layout viewport keeps its height when the keyboard opens and
 * only the visual viewport shrinks.
 */
export function keyboardOffset(innerHeight: number, vv: { height: number; offsetTop: number } | null | undefined): number {
  return vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
}

/** The sheet's CSS height for a share of the viewport, kept between MIN_SHEET_HEIGHT and 8px short of the top. */
export function sheetHeight(ratio: number, unit: 'vh' | 'dvh'): string {
  const share = Math.round(ratio * 10000) / 100;
  return 'clamp(min(' + MIN_SHEET_HEIGHT + 'px, 100' + unit + '), ' + share + unit + ', calc(100' + unit + ' - 8px))';
}

/** Whether an element takes typed text (and so opens the on-screen keyboard). */
export function isEditable(el: Element | null | undefined): boolean {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    return !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i.test((el as HTMLInputElement).type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

/** Parses otg.open: null (stay closed), true (open the active tool) or a tool id. */
export function parseOpen(value: string | undefined): true | string | null {
  if (value == null || isOff(value)) return null;
  return /^(1|true|yes|on|)$/i.test(value.trim()) ? true : value.trim().toLowerCase();
}

/** The page's bottom padding plus room for the open sheet. */
export function reservedPadding(base: string, sheetPx: number): string {
  const px = Math.max(0, Math.round(sheetPx));
  return /^0(px)?$/.test(base.trim()) || base.trim() === '' ? px + 'px' : 'calc(' + base.trim() + ' + ' + px + 'px)';
}

export interface Shell extends UiApi {
  /** Removes the UI and its listeners (used by tests). */
  destroy(): void;
}

export function createShell(otg: OnTheGoApi, win: Window & typeof globalThis): Shell {
  const doc = win.document;
  const settings = otg.settings('wrapper');
  const config = otg.config;
  const launcherHidden = isOff(config.launcher);

  // A custom element name keeps page selectors like `div { … }` off the
  // host, and !important inline styles beat ordinary page rules.
  const host = doc.createElement('onthego-root');
  host.setAttribute('data-onthego', 'root');
  host.style.cssText =
    'all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; ' +
    'width: 0 !important; height: 0 !important; z-index: 2147483647 !important; display: block !important;';
  const root = host.attachShadow({ mode: 'open' });
  root.appendChild(h('style', null, CSS));

  const app = h('div', { class: 'otg' });
  root.appendChild(app);

  const badge = h('span', { class: 'badge', hidden: true });
  const launcher = h('button', { class: 'launcher', type: 'button', 'aria-label': LAUNCHER_LABEL });
  launcher.innerHTML = LAUNCHER_ICON;
  launcher.appendChild(badge);

  const tabs = h('nav', { class: 'tabs', role: 'tablist' });
  const closeButton = iconButton(ICON_CLOSE, 'Close', { className: 'close' });
  const grabber = h('div', { class: 'grabber', 'aria-hidden': 'true' }, [h('span')]);
  const panels = h('div', { class: 'panels' });
  const emptyNotice = h('div', { class: 'empty' }, 'No tools loaded yet.');
  panels.appendChild(emptyNotice);
  const sheet = h('section', { class: 'sheet', hidden: true, 'aria-label': 'OnTheGo developer tools' }, [
    grabber,
    h('header', { class: 'bar' }, [tabs, closeButton]),
    panels
  ]);

  app.appendChild(launcher);
  app.appendChild(sheet);
  doc.documentElement.appendChild(host);

  // Re-attach the host if the page replaces large parts of the document.
  const keepAttached = new MutationObserver(() => {
    if (!host.isConnected) doc.documentElement.appendChild(host);
  });
  keepAttached.observe(doc.documentElement, { childList: true });

  // -------------------------------------------------------------------------
  // Tabs
  // -------------------------------------------------------------------------

  const entries = new Map<string, TabEntry>();
  let activeId: string | null = null;
  let isOpenNow = false;
  let pendingOpen = parseOpen(config.open);
  // Read once: selecting the first tool saves it, which would otherwise
  // overwrite the remembered tab before that tool registers.
  const rememberedTab = settings.get<string | null>('active', null);

  const nativeError = (...args: unknown[]) => otg.nativeConsole.error?.call(win.console, '[OnTheGo]', ...args);

  function call(entry: TabEntry, method: 'show' | 'hide'): void {
    const fn = entry.tool.definition[method];
    if (typeof fn !== 'function') return;
    try {
      fn.call(entry.tool.definition, entry.panel, entry.tool.ctx as MountedContext);
    } catch (err) {
      nativeError(entry.tool.id, method, err);
    }
  }

  function ensureMounted(entry: TabEntry): void {
    if (entry.mounted) return;
    entry.mounted = true;
    const mount = entry.tool.definition.mount;
    if (typeof mount !== 'function') return;
    try {
      mount.call(entry.tool.definition, entry.panel, entry.tool.ctx as MountedContext);
    } catch (err) {
      entry.panel.textContent = '';
      entry.panel.appendChild(h('div', { class: 'panel-error' },
        'The "' + entry.tool.id + '" tool failed to start.\n' + (err instanceof Error && err.stack ? err.stack : String(err))));
    }
  }

  function select(id: string): void {
    const next = entries.get(id);
    if (!next) return;
    const previous = activeId ? entries.get(activeId) : undefined;
    if (previous && previous !== next) {
      previous.tab.setAttribute('aria-selected', 'false');
      previous.panel.classList.remove('active');
      if (isOpenNow) call(previous, 'hide');
    }
    activeId = id;
    settings.set('active', id);
    next.tab.setAttribute('aria-selected', 'true');
    next.panel.classList.add('active');
    if (isOpenNow) {
      ensureMounted(next);
      if (previous !== next) call(next, 'show');
    }
  }

  function addTool(tool: Tool): void {
    if (entries.has(tool.id)) return;
    emptyNotice.remove();
    const tab = h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': 'false', 'data-tool': tool.id }, tool.title);
    const panel = h('div', { class: 'panel', role: 'tabpanel', 'data-tool': tool.id });
    tab.addEventListener('click', () => select(tool.id));
    tabs.appendChild(tab);
    panels.appendChild(panel);
    entries.set(tool.id, { tool, tab, panel, mounted: false });
    if (!activeId || tool.id === rememberedTab) select(tool.id);
    if (pendingOpen === true || pendingOpen === tool.id) {
      const target = pendingOpen === true ? activeId : tool.id;
      pendingOpen = null;
      open(target ?? undefined);
    }
  }

  // -------------------------------------------------------------------------
  // Open / close
  // -------------------------------------------------------------------------

  function open(id?: string): void {
    if (id && entries.has(id) && id !== activeId) select(id);
    if (isOpenNow) return;
    isOpenNow = true;
    sheet.hidden = false;
    launcher.hidden = true;
    applySheetGeometry();
    measurePagePadding();
    reserveSpace();
    clearBadge();
    const entry = activeId ? entries.get(activeId) : undefined;
    if (entry) {
      ensureMounted(entry);
      call(entry, 'show');
    }
    otg.events.emit('ui:open', { tool: activeId });
  }

  function close(): void {
    if (!isOpenNow) return;
    isOpenNow = false;
    sheet.hidden = true;
    launcher.hidden = launcherHidden;
    reserveSpace();
    const entry = activeId ? entries.get(activeId) : undefined;
    if (entry) call(entry, 'hide');
    otg.events.emit('ui:close', { tool: activeId });
  }

  closeButton.addEventListener('click', close);

  // -------------------------------------------------------------------------
  // Sheet geometry: resizable height, kept above the on-screen keyboard
  // -------------------------------------------------------------------------

  let heightRatio = Number(settings.get('height', 0.5)) || 0.5;

  function viewportHeight(): number {
    return win.visualViewport ? win.visualViewport.height : win.innerHeight;
  }

  /** True while one of OnTheGo's own text fields has focus, so the on-screen keyboard is ours. */
  function typing(): boolean {
    return isEditable(root.activeElement);
  }

  /**
   * Normally the sheet is sized and pinned by CSS alone (a share of the
   * dynamic viewport height, bottom: 0), so the browser keeps it in place
   * while the page scrolls or the toolbars collapse. Only while the
   * keyboard is open for one of our fields does it move, in pixels, to sit
   * above the keyboard.
   */
  function applySheetGeometry(): void {
    if (!isOpenNow) return;
    const lift = typing() ? keyboardOffset(win.innerHeight, win.visualViewport) : 0;
    if (lift > 0) {
      sheet.style.bottom = lift + 'px';
      sheet.style.height = clampHeight(heightRatio * win.innerHeight, viewportHeight()) + 'px';
      return;
    }
    sheet.style.bottom = '';
    sheet.style.height = sheetHeight(heightRatio, 'vh');
    sheet.style.height = sheetHeight(heightRatio, 'dvh');
    reserveSpace();
  }

  // -------------------------------------------------------------------------
  // Page space: like DevTools docked at the bottom, the open sheet leaves
  // the page room to scroll its end into view above it. A page script can't
  // shrink the viewport, so the root element gets extra bottom padding from
  // a stylesheet OnTheGo owns (changed through the CSSOM, so it adds no DOM
  // mutations for the Elements tool to report).
  // -------------------------------------------------------------------------

  let spaceStyle: HTMLStyleElement | null = null;
  let spaceRule: CSSStyleRule | null = null;
  let pagePadding = '0px';
  let reserved = -1;

  function spaceSheetRule(): CSSStyleRule {
    if (spaceRule && spaceStyle?.isConnected) return spaceRule;
    spaceStyle = doc.createElement('style');
    spaceStyle.setAttribute('data-onthego', 'page-space');
    (doc.head || doc.documentElement).appendChild(spaceStyle);
    const sheetObj = spaceStyle.sheet as CSSStyleSheet;
    sheetObj.insertRule('html {}', 0);
    spaceRule = sheetObj.cssRules[0] as CSSStyleRule;
    reserved = -1;
    return spaceRule;
  }

  /** The page's own bottom padding on the root element, read with OnTheGo's rule off. */
  function measurePagePadding(): void {
    const rule = spaceSheetRule();
    rule.style.removeProperty('padding-bottom');
    reserved = -1;
    pagePadding = win.getComputedStyle(doc.documentElement).paddingBottom || '0px';
  }

  function reserveSpace(): void {
    const height = isOpenNow ? Math.max(0, win.innerHeight - sheet.getBoundingClientRect().top) : 0;
    const px = Math.round(height);
    const rule = spaceSheetRule();
    if (px === reserved) return;
    reserved = px;
    if (px > 0) rule.style.setProperty('padding-bottom', reservedPadding(pagePadding, px), 'important');
    else rule.style.removeProperty('padding-bottom');
  }

  const onResize = () => {
    applySheetGeometry();
    placeLauncher();
  };
  win.visualViewport?.addEventListener('resize', applySheetGeometry);
  win.visualViewport?.addEventListener('scroll', applySheetGeometry);
  win.addEventListener('resize', onResize);
  // The keyboard opens and closes with focus; check again once it settles.
  const onFocusChange = () => {
    applySheetGeometry();
    win.setTimeout(applySheetGeometry, 300);
  };
  root.addEventListener('focusin', onFocusChange);
  root.addEventListener('focusout', onFocusChange);

  grabber.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    safe(() => grabber.setPointerCapture(event.pointerId), undefined);
    grabber.classList.add('dragging');
    const startY = event.clientY;
    const startHeight = sheet.getBoundingClientRect().height;
    const move = (e: PointerEvent) => {
      const height = clampHeight(startHeight + (startY - e.clientY), viewportHeight());
      sheet.style.height = height + 'px';
      heightRatio = height / win.innerHeight;
      reserveSpace();
    };
    const end = () => {
      grabber.classList.remove('dragging');
      grabber.removeEventListener('pointermove', move);
      grabber.removeEventListener('pointerup', end);
      grabber.removeEventListener('pointercancel', end);
      heightRatio = Number(heightRatio.toFixed(3));
      settings.set('height', heightRatio);
      applySheetGeometry();
    };
    grabber.addEventListener('pointermove', move);
    grabber.addEventListener('pointerup', end);
    grabber.addEventListener('pointercancel', end);
  });

  // -------------------------------------------------------------------------
  // Launcher: tap to open, drag to move
  // -------------------------------------------------------------------------

  let launcherPos: Position = savedLauncherPosition(settings.get<unknown>('launcher', null), win.innerWidth);

  function placeLauncher(): void {
    launcherPos = clampLauncher(launcherPos, win.innerWidth, win.innerHeight);
    launcher.style.left = 'calc(' + launcherPos.left + 'px + env(safe-area-inset-left))';
    launcher.style.bottom = 'calc(' + launcherPos.bottom + 'px + env(safe-area-inset-bottom))';
  }

  launcher.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    safe(() => launcher.setPointerCapture(event.pointerId), undefined);
    const startX = event.clientX;
    const startY = event.clientY;
    const start = { ...launcherPos };
    let dragging = false;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      dragging = true;
      launcherPos = { left: start.left + dx, bottom: start.bottom - dy };
      placeLauncher();
    };
    const end = (e: PointerEvent) => {
      launcher.removeEventListener('pointermove', move);
      launcher.removeEventListener('pointerup', end);
      launcher.removeEventListener('pointercancel', end);
      if (dragging) settings.set('launcher', launcherPos);
      else if (e.type === 'pointerup') open();
    };
    launcher.addEventListener('pointermove', move);
    launcher.addEventListener('pointerup', end);
    launcher.addEventListener('pointercancel', end);
  });
  launcher.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  });

  placeLauncher();
  launcher.hidden = launcherHidden;

  // -------------------------------------------------------------------------
  // Error badge
  // -------------------------------------------------------------------------

  let unseenErrors = otg.capture.all().filter((record) => record.level === 'error').length;

  function renderBadge(): void {
    badge.hidden = unseenErrors === 0;
    badge.textContent = unseenErrors > 99 ? '99+' : String(unseenErrors);
    launcher.setAttribute('aria-label', LAUNCHER_LABEL + (unseenErrors ? ' (' + unseenErrors + ' new errors)' : ''));
  }

  function clearBadge(): void {
    unseenErrors = 0;
    renderBadge();
  }

  const stopBadge = otg.capture.subscribe((record) => {
    if (record.level === 'error' && !isOpenNow) {
      unseenErrors++;
      renderBadge();
    }
  });
  renderBadge();

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  const styled = new Set<string>();
  const inspect = createInspector({
    canReveal: () => otg.tools().some((tool) => tool.id === 'elements'),
    reveal: (el) => otg.events.emit('elements:select', el)
  });

  function isOwn(node: unknown): boolean {
    if (!node || typeof node !== 'object') return false;
    const n = node as Node;
    if (n === host || safe(() => host.contains(n), false)) return true;
    if (safe(() => n.getRootNode() === root, false)) return true;
    return safe(() => n.nodeType === 1 && (n as Element).hasAttribute('data-onthego'), false);
  }

  const ui: Shell = {
    root,
    host,
    h,
    inspect,
    open,
    close,
    toggle: () => (isOpenNow ? close() : open()),
    select,
    isOpen: () => isOpenNow,
    addStyle(css, key) {
      const id = key || css;
      if (styled.has(id)) return;
      styled.add(id);
      root.insertBefore(h('style', null, css), app);
    },
    isOwn,
    // A full-viewport layer above the page and below the launcher and panel.
    // It ignores pointer events; children can opt back in.
    addLayer() {
      const layer = h('div', { class: 'layer' });
      app.insertBefore(layer, app.firstChild);
      return layer;
    },
    // The vertical span of the viewport not covered by the panel.
    visibleArea() {
      const bottom = isOpenNow ? sheet.getBoundingClientRect().top : win.innerHeight;
      return { top: 0, bottom: Math.max(0, bottom) };
    },
    destroy() {
      keepAttached.disconnect();
      stopBadge();
      win.visualViewport?.removeEventListener('resize', applySheetGeometry);
      win.visualViewport?.removeEventListener('scroll', applySheetGeometry);
      win.removeEventListener('resize', onResize);
      root.removeEventListener('focusin', onFocusChange);
      root.removeEventListener('focusout', onFocusChange);
      spaceStyle?.remove();
      host.remove();
      if (otg.ui === ui) otg.ui = null;
    }
  };

  otg.ui = ui;
  otg.onRegister(addTool);
  return ui;
}
