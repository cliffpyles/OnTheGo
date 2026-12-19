/**
 * The network timeline: an overview of every request as a bar on a time
 * axis, like the overview strip in desktop DevTools, with a range you drag
 * out to show only the requests in that window. Drag across it to choose a
 * range, drag inside the range to move it, drag its edges to resize it, and
 * tap outside it to clear it.
 */
import { h } from '../../shared/dom.ts';
import type { Category } from './format.ts';

/** One request on the axis, in ms on the current page's performance.now() clock. */
export interface Span {
  start: number;
  /** When the response headers arrived, if known. */
  headers?: number;
  end: number;
  category: Category;
  failed: boolean;
}

export interface Range {
  start: number;
  end: number;
}

/** A vertical line on the axis, such as DOMContentLoaded. */
export interface Marker {
  time: number;
  color: string;
  label: string;
}

export const TIMELINE_HEIGHT = 64;
const LABEL_HEIGHT = 16;
const BAR = 3;
const GAP = 1;
/** The shortest axis, so a few quick requests don't fill it edge to edge. */
export const MIN_SPAN = 1000;
/** The narrowest range that can be chosen, in px. */
const MIN_RANGE_PX = 8;
/** How close to a range edge a touch grabs the edge, in px. */
const EDGE_PX = 18;
const DRAG_PX = 4;

export const CATEGORY_COLORS: Record<Category, string> = {
  fetch: '#c99a00',
  doc: '#3b82f6',
  js: '#e8912d',
  css: '#a855f7',
  img: '#22a06b',
  font: '#db2777',
  media: '#0d9488',
  ws: '#64748b',
  other: '#94a3b8'
};
export const FAILED_COLOR = '#e5484d';

/** A round step between ticks: 1, 2 or 5 times a power of ten, giving at most maxTicks ticks. */
export function niceStep(span: number, maxTicks: number): number {
  const raw = span / Math.max(1, maxTicks);
  const power = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5]) if (m * power >= raw) return m * power;
  return 10 * power;
}

/** Tick times inside range, about minSpacing px apart. */
export function tickTimes(range: Range, width: number, minSpacing = 72): { step: number; times: number[] } {
  const span = range.end - range.start;
  if (!(span > 0) || width <= 0) return { step: 0, times: [] };
  const step = niceStep(span, Math.max(1, Math.floor(width / minSpacing)));
  const times: number[] = [];
  for (let t = Math.ceil(range.start / step) * step; t <= range.end && times.length < 100; t += step) times.push(t);
  return { step, times };
}

/** "250 ms", "1.5 s", "2 s", "−3 s" */
export function tickLabel(time: number, step: number): string {
  const sign = time < 0 ? '−' : '';
  const value = Math.abs(time);
  if (step < 1000) return sign + Math.round(value) + ' ms';
  return sign + Number((value / 1000).toFixed(1)) + ' s';
}

/** Puts each span in the first lane free at its start, so bars don't overlap; when lanes run out, in the one that frees up first. */
export function packLanes(spans: Array<{ start: number; end: number }>, lanes: number): number[] {
  const order = spans.map((_, i) => i).sort((a, b) => (spans[a] as Span).start - (spans[b] as Span).start);
  const ends: number[] = [];
  const out = new Array<number>(spans.length).fill(0);
  for (const i of order) {
    const span = spans[i] as Span;
    let lane = ends.findIndex((end) => end <= span.start);
    if (lane < 0 && ends.length < lanes) lane = ends.length;
    if (lane < 0) lane = ends.indexOf(Math.min(...ends));
    ends[lane] = span.end;
    out[i] = lane;
  }
  return out;
}

/** The whole axis: from the earliest start (or page start) to just past the latest end. */
export function fullRange(spans: Array<{ start: number; end: number }>): Range {
  let start = 0;
  let end = 0;
  for (const span of spans) {
    start = Math.min(start, span.start);
    end = Math.max(end, span.end);
  }
  end = Math.max(end, start + MIN_SPAN);
  return { start, end: end + (end - start) * 0.03 };
}

export function overlaps(span: { start: number; end: number }, range: Range): boolean {
  return span.start <= range.end && span.end >= range.start;
}

export interface TimelineOptions {
  /** Called as the range changes (null when it is cleared). */
  onRange(range: Range | null): void;
}

export interface Timeline {
  root: HTMLElement;
  /** Redraws the bars on the given axis. */
  draw(spans: Span[], full: Range, markers?: Marker[]): void;
  range(): Range | null;
  setRange(range: Range | null): void;
}

export function createTimeline(options: TimelineOptions): Timeline {
  const canvas = h('canvas', { class: 'net-tl-canvas', 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const labels = h('div', { class: 'net-tl-labels', 'aria-hidden': 'true' });
  const dimLeft = h('div', { class: 'net-tl-dim left' });
  const dimRight = h('div', { class: 'net-tl-dim right' });
  const selection = h('div', { class: 'net-tl-sel' }, [h('span', { class: 'net-tl-edge left' }), h('span', { class: 'net-tl-edge right' })]);
  const root = h('div', {
    class: 'net-tl', role: 'group',
    'aria-label': 'Timeline. Drag across it to show only the requests in a time range.'
  }, [canvas, labels, dimLeft, dimRight, selection]);

  let full: Range = { start: 0, end: MIN_SPAN };
  let range: Range | null = null;

  function place(): void {
    const shown = !!range;
    for (const el of [dimLeft, dimRight, selection]) el.hidden = !shown;
    if (!range) return;
    const span = full.end - full.start;
    const left = Math.max(0, (range.start - full.start) / span) * 100;
    const right = Math.min(1, (range.end - full.start) / span) * 100;
    dimLeft.style.width = left + '%';
    dimRight.style.left = right + '%';
    selection.style.left = left + '%';
    selection.style.width = Math.max(0, right - left) + '%';
  }

  function color(name: string, fallback: string): string {
    const value = getComputedStyle(root).getPropertyValue(name).trim();
    return value || fallback;
  }

  function draw(spans: Span[], axis: Range, markers: Marker[] = []): void {
    full = axis;
    const width = root.clientWidth;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.round(TIMELINE_HEIGHT * dpr);
    const ctx = canvas.getContext('2d');
    const span = axis.end - axis.start;
    const x = (t: number) => ((t - axis.start) / span) * width;
    const { step, times } = tickTimes(axis, width);
    labels.replaceChildren(...times.map((t) => {
      const label = h('span', { class: 'net-tl-label' }, tickLabel(t, step));
      label.style.left = (x(t) / Math.max(1, width)) * 100 + '%';
      return label;
    }));
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, TIMELINE_HEIGHT);
    ctx.fillStyle = color('--border', '#d5d9e0');
    for (const t of times) ctx.fillRect(Math.round(x(t)), 0, 1, TIMELINE_HEIGHT);
    const lanes = Math.max(1, Math.floor((TIMELINE_HEIGHT - LABEL_HEIGHT - 2) / (BAR + GAP)));
    const laneOf = packLanes(spans, lanes);
    spans.forEach((item, i) => {
      const y = LABEL_HEIGHT + (laneOf[i] as number) * (BAR + GAP);
      const fill = item.failed ? FAILED_COLOR : CATEGORY_COLORS[item.category];
      const left = x(item.start);
      const headers = item.headers !== undefined ? Math.min(Math.max(item.headers, item.start), item.end) : item.start;
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = fill;
      ctx.fillRect(left, y, Math.max(0, x(headers) - left), BAR);
      ctx.globalAlpha = 1;
      ctx.fillRect(x(headers), y, Math.max(1.5, x(item.end) - x(headers)), BAR);
    });
    for (const marker of markers) {
      ctx.fillStyle = marker.color;
      ctx.fillRect(Math.round(x(marker.time)), LABEL_HEIGHT - 2, 1.5, TIMELINE_HEIGHT);
    }
    place();
  }

  function setRange(next: Range | null, notify = false): void {
    range = next;
    place();
    if (notify) options.onRange(range);
  }

  // Dragging: choose, move or resize the range.
  root.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      root.setPointerCapture(event.pointerId);
    } catch {
      /* not every pointer can be captured */
    }
    const box = root.getBoundingClientRect();
    const width = Math.max(1, box.width);
    const span = full.end - full.start;
    const timeAt = (clientX: number) => full.start + (Math.min(Math.max(clientX - box.left, 0), width) / width) * span;
    const xOf = (t: number) => box.left + ((t - full.start) / span) * width;
    const startX = event.clientX;
    const before = range;
    let mode: 'new' | 'move' | 'left' | 'right' = 'new';
    if (before) {
      const left = xOf(before.start);
      const right = xOf(before.end);
      if (Math.abs(startX - left) <= EDGE_PX && Math.abs(startX - left) <= Math.abs(startX - right)) mode = 'left';
      else if (Math.abs(startX - right) <= EDGE_PX) mode = 'right';
      else if (startX > left && startX < right) mode = 'move';
    }
    let dragged = false;
    const minSpan = (MIN_RANGE_PX / width) * span;
    const move = (e: PointerEvent) => {
      if (!dragged && Math.abs(e.clientX - startX) < DRAG_PX) return;
      dragged = true;
      const t = timeAt(e.clientX);
      let next: Range;
      if (mode === 'new' || !before) {
        const anchor = timeAt(startX);
        next = { start: Math.min(anchor, t), end: Math.max(anchor, t) };
      } else if (mode === 'move') {
        const length = before.end - before.start;
        const shift = Math.min(Math.max(t - timeAt(startX), full.start - before.start), full.end - before.end);
        next = { start: before.start + shift, end: before.start + shift + length };
      } else if (mode === 'left') {
        next = { start: Math.min(t, before.end - minSpan), end: before.end };
      } else {
        next = { start: before.start, end: Math.max(t, before.start + minSpan) };
      }
      if (next.end - next.start < minSpan) next = { start: next.start, end: next.start + minSpan };
      setRange(next, true);
    };
    const end = () => {
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', end);
      root.removeEventListener('pointercancel', end);
      // A tap outside the range clears it.
      if (!dragged && before && mode === 'new') setRange(null, true);
    };
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
  });

  place();
  return {
    root,
    draw,
    range: () => range,
    setRange: (next) => setRange(next)
  };
}
