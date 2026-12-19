/**
 * The HTML view: hide or delete the selected element, and edit its markup.
 * Markup is parsed in a <template>, so scripts in it don't run, as in
 * desktop DevTools.
 */
import { h } from '../../shared/dom.ts';
import { ICON_DELETE, ICON_EYE, ICON_EYE_OFF, ICON_UNDO, iconButton } from '../../shared/icons.ts';
import { shortLabel } from './labels.ts';

const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

type Styled = Element & { style?: CSSStyleDeclaration };

/** The inline visibility each hidden element had before, to restore on Show. */
const hiddenElements = new WeakMap<Element, { value: string; priority: string }>();

export function isHidden(el: Element): boolean {
  return hiddenElements.has(el);
}

/** Hides el with visibility: hidden (so the layout keeps its space), or shows it again. Returns whether it is now hidden. */
export function toggleHidden(el: Element): boolean {
  const style = (el as Styled).style;
  if (!style) return false;
  const before = hiddenElements.get(el);
  if (before) {
    hiddenElements.delete(el);
    if (before.value) style.setProperty('visibility', before.value, before.priority);
    else style.removeProperty('visibility');
    if (!el.getAttribute('style')) el.removeAttribute('style');
    return false;
  }
  hiddenElements.set(el, { value: style.getPropertyValue('visibility'), priority: style.getPropertyPriority('visibility') });
  style.setProperty('visibility', 'hidden', 'important');
  return true;
}

/** Elements that can't be deleted or replaced without breaking the page (or OnTheGo). */
function isStructural(el: Element): boolean {
  const doc = el.ownerDocument;
  return el === doc.documentElement || el === doc.head || el === doc.body;
}

export function canDelete(el: Element): boolean {
  return !isStructural(el) && !!el.parentNode;
}

export interface Deleted {
  node: Element;
  parent: Node;
  next: Node | null;
}

/** Removes el, remembering where it was. */
export function deleteElement(el: Element): Deleted {
  const deleted = { node: el, parent: el.parentNode as Node, next: el.nextSibling };
  el.remove();
  return deleted;
}

/** Puts a deleted element back where it was, or at the end of its parent if its old neighbour is gone. */
export function restoreElement(deleted: Deleted): void {
  const next = deleted.next && deleted.next.parentNode === deleted.parent ? deleted.next : null;
  deleted.parent.insertBefore(deleted.node, next);
}

export type HtmlMode = 'outer' | 'inner';

/** What can be edited for el: the whole element, or only its contents for <head> and <body>. Null for <html>. */
export function htmlMode(el: Element): HtmlMode | null {
  if (el === el.ownerDocument.documentElement) return null;
  if (isStructural(el) || !el.parentNode) return 'inner';
  return 'outer';
}

/** The markup to edit, leaving out OnTheGo's own nodes. */
export function htmlText(el: Element, mode: HtmlMode, isOwn: (node: unknown) => boolean): string {
  if (mode === 'outer') return el.outerHTML;
  return Array.from(el.childNodes)
    .filter((node) => !isOwn(node))
    .map((node) => (node.nodeType === 1 ? (node as Element).outerHTML : node.nodeType === 3 ? escapeText(node.nodeValue ?? '') : serialize(node)))
    .join('');
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');
}

function serialize(node: Node): string {
  const holder = node.ownerDocument?.createElement('div') as HTMLElement;
  holder.appendChild(node.cloneNode(true));
  return holder.innerHTML;
}

function parse(el: Element, text: string): DocumentFragment {
  const template = el.ownerDocument.createElement('template');
  template.innerHTML = text;
  return el.ownerDocument.importNode(template.content, true);
}

/**
 * Replaces el (outer) or its contents (inner) with text's markup. Returns the
 * element to select afterwards: the first new element, or the parent when the
 * markup had none.
 */
export function applyHtml(el: Element, mode: HtmlMode, text: string, isOwn: (node: unknown) => boolean): Element {
  const fragment = parse(el, text);
  if (mode === 'inner') {
    for (const node of Array.from(el.childNodes)) if (!isOwn(node)) node.remove();
    el.appendChild(fragment);
    return el;
  }
  const first = fragment.firstElementChild;
  const parent = el.parentNode as Node;
  parent.insertBefore(fragment, el);
  el.remove();
  return first ?? (parent.nodeType === 1 ? (parent as Element) : el.ownerDocument.documentElement);
}

/** Survives re-renders of the HTML view: the last deletion, for Undo. */
export interface HtmlState {
  deleted: Deleted | null;
}

export interface HtmlViewOptions {
  state: HtmlState;
  isOwn: (node: unknown) => boolean;
  select: (el: Element) => void;
  rerender: () => void;
}

export function renderHtml(body: HTMLElement, el: Element, options: HtmlViewOptions): void {
  const { state, isOwn, select, rerender } = options;

  const hidden = isHidden(el);
  const hide = iconButton(hidden ? ICON_EYE_OFF : ICON_EYE, hidden ? 'Show the element again' : 'Hide with visibility: hidden, keeping its space', {
    className: 'el-hide', pressed: hidden, text: hidden ? 'Hidden' : 'Hide'
  });
  hide.disabled = !(el as Styled).style;
  hide.addEventListener('click', () => {
    toggleHidden(el);
    rerender();
  });

  const remove = iconButton(ICON_DELETE, 'Delete the element', { className: 'el-delete otg-ib-danger', text: 'Delete' });
  remove.disabled = !canDelete(el);
  remove.addEventListener('click', () => {
    const parent = el.parentElement;
    state.deleted = deleteElement(el);
    select(parent ?? el.ownerDocument.documentElement);
  });

  const actions = h('div', { class: 'el-actions' }, [hide, remove]);
  body.appendChild(actions);

  const deleted = state.deleted;
  if (deleted) {
    const undo = iconButton(ICON_UNDO, 'Undo delete', { className: 'el-undo', text: 'Undo' });
    undo.addEventListener('click', () => {
      state.deleted = null;
      restoreElement(deleted);
      select(deleted.node);
    });
    body.appendChild(h('div', { class: 'el-deleted' }, [h('span', null, 'Deleted ' + shortLabel(deleted.node)), undo]));
  }

  const mode = htmlMode(el);
  if (!mode) {
    body.appendChild(h('div', { class: 'el-note' }, 'The <html> element can’t be edited as HTML. Select <head> or <body> to edit their contents.'));
    return;
  }

  const textarea = h('textarea', {
    class: 'el-textarea el-html', rows: '10', 'aria-label': mode === 'outer' ? 'Outer HTML' : 'Inner HTML', ...PLAIN_INPUT
  }) as HTMLTextAreaElement;
  const original = htmlText(el, mode, isOwn);
  textarea.value = original;

  const apply = h('button', { class: 'el-btn el-apply', type: 'button' }, 'Apply') as HTMLButtonElement;
  const revert = h('button', { class: 'el-btn el-revert', type: 'button' }, 'Revert') as HTMLButtonElement;
  const sync = () => {
    const changed = textarea.value !== original;
    apply.disabled = !changed;
    revert.disabled = !changed;
  };
  textarea.addEventListener('input', sync);
  revert.addEventListener('click', () => {
    textarea.value = original;
    sync();
  });
  apply.addEventListener('click', () => select(applyHtml(el, mode, textarea.value, isOwn)));
  sync();

  body.appendChild(h('div', { class: 'el-section' }, [
    h('div', { class: 'el-section-title' }, mode === 'outer' ? 'HTML' : 'Contents (' + el.tagName.toLowerCase() + ')'),
    h('div', { class: 'el-pad' }, [textarea]),
    h('div', { class: 'el-actions' }, [apply, revert]),
    h('div', { class: 'el-note' }, 'Scripts in the new markup don’t run. Event listeners on replaced elements are lost.')
  ]));
}
