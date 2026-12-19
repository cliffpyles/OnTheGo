import { span } from '../../shared/dom.ts';

/** tag#id.class1.class2… for breadcrumbs and the overlay label. */
export function shortLabel(el: Element | null | undefined): string {
  if (!el || el.nodeType !== 1) return '';
  let text = el.tagName.toLowerCase();
  if (el.id) text += '#' + el.id;
  const classes = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean);
  if (classes.length) text += '.' + classes.slice(0, 2).join('.') + (classes.length > 2 ? '…' : '');
  return text;
}

/** The element and its ancestors, outermost first, crossing shadow roots. */
export function ancestors(el: Element): Element[] {
  const chain: Element[] = [];
  let node: Node | null = el;
  while (node) {
    if (node.nodeType === 1) chain.unshift(node as Element);
    const parent: Node | null = node.parentNode;
    node = parent && parent.nodeType === 11 ? ((parent as ShadowRoot).host ?? null) : parent;
  }
  return chain;
}

const COLOR = /^(#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|hwb\(|lab\(|lch\(|oklab\(|oklch\(|color\()/i;

/** A small colored square for CSS values that are colors. */
export function colorSwatch(value: string): HTMLSpanElement | null {
  if (!COLOR.test(value.trim())) return null;
  const swatch = span('el-swatch', '');
  swatch.style.background = value;
  return swatch;
}

export function px(value: string): number {
  const n = parseFloat(value);
  return Number.isNaN(n) ? 0 : n;
}

/** Rounds to two decimals; zero shows as a dash, as in desktop DevTools. */
export function fmt(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return rounded === 0 ? '–' : String(rounded);
}

/** [top, right, bottom, left] */
export type Sides = [number, number, number, number];

export interface BoxMetrics {
  cs: CSSStyleDeclaration;
  rect: DOMRect;
  margin: Sides;
  border: Sides;
  padding: Sides;
  contentWidth: number;
  contentHeight: number;
}

export function boxMetrics(el: Element, win: Window = window): BoxMetrics {
  const cs = win.getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const side = (prefix: string, suffix = ''): Sides =>
    (['top', 'right', 'bottom', 'left'] as const).map((s) => px(cs.getPropertyValue(prefix + s + suffix))) as Sides;
  const margin = side('margin-');
  const border = side('border-', '-width');
  const padding = side('padding-');
  return {
    cs,
    rect,
    margin,
    border,
    padding,
    contentWidth: Math.max(0, rect.width - border[1] - border[3] - padding[1] - padding[3]),
    contentHeight: Math.max(0, rect.height - border[0] - border[2] - padding[0] - padding[2])
  };
}
