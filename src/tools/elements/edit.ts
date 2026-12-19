/**
 * Live edits to CSS rules (and inline styles) through the CSSOM: turning a
 * declaration off and on, changing it, and adding new ones. The changes
 * last until the page reloads, as in desktop DevTools.
 */
import { parseDeclarations, type Declaration } from './css.ts';

interface Disabled {
  decl: Declaration;
  /** Where it sat among the rule's declarations. */
  index: number;
}

/** Declarations turned off, per rule. Lives as long as the rule does. */
const disabledByStyle = new WeakMap<CSSStyleDeclaration, Disabled[]>();

function disabledOf(style: CSSStyleDeclaration): Disabled[] {
  let list = disabledByStyle.get(style);
  if (!list) {
    list = [];
    disabledByStyle.set(style, list);
  }
  return list;
}

/** The rule's declarations with the ones turned off put back where they were. */
export function withDisabled(style: CSSStyleDeclaration, decls: Declaration[]): Declaration[] {
  const out = decls.slice();
  const disabled = (disabledByStyle.get(style) ?? []).slice().sort((a, b) => a.index - b.index);
  for (const { decl, index } of disabled) out.splice(Math.min(index, out.length), 0, { ...decl, disabled: true });
  return out;
}

function forget(style: CSSStyleDeclaration, prop: string): void {
  const list = disabledByStyle.get(style);
  if (!list) return;
  const index = list.findIndex((d) => d.decl.prop === prop);
  if (index >= 0) list.splice(index, 1);
}

/** Turns a declaration off (removing it from the rule) or back on. */
export function setDeclarationEnabled(style: CSSStyleDeclaration, decl: Declaration, enabled: boolean): void {
  if (enabled) {
    forget(style, decl.prop);
    style.setProperty(decl.prop, decl.value, decl.important ? 'important' : '');
    return;
  }
  // Its place among everything shown, the declarations already off included.
  const current = withDisabled(style, parseDeclarations(style.cssText));
  const index = current.findIndex((d) => d.prop === decl.prop && !d.disabled);
  forget(style, decl.prop);
  disabledOf(style).push({ decl: { prop: decl.prop, value: decl.value, important: decl.important }, index: index < 0 ? current.length : index });
  style.removeProperty(decl.prop);
}

/** What an edit did: the declarations the browser refused, if any. */
export interface EditResult {
  rejected: string[];
}

/**
 * Replaces previous (or adds, when it is null) with the declarations in text,
 * such as "color: red; margin: 0 !important". Empty text deletes previous.
 */
export function editDeclaration(style: CSSStyleDeclaration, previous: Declaration | null, text: string): EditResult {
  const next = parseDeclarations(text);
  const rejected: string[] = [];
  if (!text.trim() || next.length) {
    if (previous) {
      forget(style, previous.prop);
      style.removeProperty(previous.prop);
    }
  } else {
    // Text that isn't a declaration at all ("colr red") leaves things as they were.
    return { rejected: [text.trim()] };
  }
  for (const decl of next) {
    style.setProperty(decl.prop, decl.value, decl.important ? 'important' : '');
    if (!style.getPropertyValue(decl.prop)) rejected.push(decl.prop + ': ' + decl.value);
  }
  // Nothing new took: keep what was there.
  if (previous && rejected.length === next.length && next.length) {
    if (previous.disabled) setDeclarationEnabled(style, previous, false);
    else style.setProperty(previous.prop, previous.value, previous.important ? 'important' : '');
  }
  return { rejected };
}

/** The text an editor starts with for decl. */
export function declarationText(decl: Declaration): string {
  return decl.prop + ': ' + decl.value + (decl.important ? ' !important' : '');
}
