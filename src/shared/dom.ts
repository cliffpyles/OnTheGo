import type { Attrs, Children } from '../types.ts';

/** Appends children (nodes, strings, numbers) to parent, skipping null/false. */
export function append<T extends Node>(parent: T, children?: Children): T {
  if (children == null || children === false) return parent;
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    parent.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
  }
  return parent;
}

/**
 * Small DOM builder.
 *   h('button', { class: 'x', onclick: fn, 'aria-label': 'Close' }, ['text', node])
 * Attribute values of null, undefined or false are skipped; true sets an empty attribute.
 */
export function h(tag: string, attrs?: Attrs | null, children?: Children): HTMLElement {
  const el = document.createElement(tag);
  if (attrs) {
    for (const key of Object.keys(attrs)) {
      const value = attrs[key];
      if (value == null || value === false) continue;
      if (key === 'class') el.className = String(value);
      else if (key === 'text') el.textContent = String(value);
      else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
      else if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2), value as EventListener);
      } else el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  return append(el, children);
}

export function span(className: string, text: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

export function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + '…' : text;
}

/** Runs fn and returns its result, or fallback if it throws. */
export function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
