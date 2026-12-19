import { h, span } from '../../shared/dom.ts';
import type { UiApi } from '../../types.ts';
import { boxMetrics, fmt, shortLabel } from './labels.ts';

export interface Overlay {
  /** Draws the box model of target, or hides the overlay when target is null. */
  draw(target: Element | null): void;
  hide(): void;
  /** Briefly highlights the content box (after scrolling to the element). */
  flash(): void;
  showBanner(visible: boolean): void;
  /** Redraws on every animation frame while active() is true. */
  start(): void;
  stop(): void;
  parts: Record<'margin' | 'border' | 'padding' | 'content' | 'label', HTMLElement>;
  banner: HTMLElement;
}

export interface OverlayOptions {
  ui: UiApi;
  win?: Window;
  target(): Element | null;
  active(): boolean;
  onCancel(): void;
}

type Ring = [number, number, number, number];

function place(el: HTMLElement, x: number, y: number, w: number, height: number, ring?: Ring): void {
  Object.assign(el.style, {
    display: 'block',
    left: x + 'px',
    top: y + 'px',
    width: Math.max(0, w) + 'px',
    height: Math.max(0, height) + 'px'
  });
  if (ring) {
    el.style.borderTopWidth = Math.max(0, ring[0]) + 'px';
    el.style.borderRightWidth = Math.max(0, ring[1]) + 'px';
    el.style.borderBottomWidth = Math.max(0, ring[2]) + 'px';
    el.style.borderLeftWidth = Math.max(0, ring[3]) + 'px';
  }
}

/** Highlights an element's margin, border, padding, and content boxes on the page. */
export function createOverlay({ ui, win = window, target, active, onCancel }: OverlayOptions): Overlay {
  const layer = ui.addLayer();
  const parts = {
    margin: h('div', { class: 'el-ov margin' }),
    border: h('div', { class: 'el-ov border' }),
    padding: h('div', { class: 'el-ov padding' }),
    content: h('div', { class: 'el-ov content' }),
    label: h('div', { class: 'el-ov-label' })
  };
  const banner = h('div', { class: 'el-banner', role: 'status' }, [
    span('', 'Tap an element to inspect'),
    h('button', { type: 'button', onclick: () => onCancel() }, 'Cancel')
  ]);
  for (const part of Object.values(parts)) layer.appendChild(part);
  layer.appendChild(banner);
  let frame = 0;

  function hide(): void {
    for (const part of Object.values(parts)) part.style.display = 'none';
  }

  function draw(el: Element | null): void {
    if (!el || el.nodeType !== 1 || !el.isConnected) {
      hide();
      return;
    }
    const m = boxMetrics(el, win);
    const r = m.rect;
    const [mt, mr, mb, ml] = m.margin;
    const [bt, br, bb, bl] = m.border;
    const [pt, pr, pb, pl] = m.padding;
    const outer = (n: number) => Math.max(0, n);
    place(parts.margin, r.left - outer(ml), r.top - outer(mt), r.width + outer(ml) + outer(mr),
      r.height + outer(mt) + outer(mb), m.margin);
    place(parts.border, r.left, r.top, r.width, r.height, m.border);
    place(parts.padding, r.left + bl, r.top + bt, r.width - bl - br, r.height - bt - bb, m.padding);
    place(parts.content, r.left + bl + pl, r.top + bt + pt, m.contentWidth, m.contentHeight);

    const label = parts.label;
    label.textContent = shortLabel(el) + '  ';
    label.appendChild(span('dim', fmt(r.width) + ' × ' + fmt(r.height)));
    label.style.display = 'block';
    const lw = label.offsetWidth;
    const lh = label.offsetHeight;
    // Above the element, else below it, else inside its top edge.
    let top = r.top - outer(mt) - lh - 4;
    if (top < 4) top = r.bottom + outer(mb) + 4;
    if (top + lh > win.innerHeight - 4) top = Math.max(4, Math.min(r.top + 4, win.innerHeight - lh - 4));
    label.style.left = Math.max(4, Math.min(r.left, win.innerWidth - lw - 4)) + 'px';
    label.style.top = top + 'px';
  }

  function loop(): void {
    frame = 0;
    if (!active()) {
      hide();
      return;
    }
    draw(target());
    frame = win.requestAnimationFrame(loop);
  }

  return {
    draw,
    hide,
    parts,
    banner,
    flash() {
      parts.content.classList.remove('flash');
      void parts.content.offsetWidth; // restart the animation
      parts.content.classList.add('flash');
    },
    showBanner(visible) {
      banner.style.display = visible ? 'flex' : 'none';
    },
    start() {
      if (!frame && active()) frame = win.requestAnimationFrame(loop);
    },
    stop() {
      if (frame) win.cancelAnimationFrame(frame);
      frame = 0;
      hide();
    }
  };
}
