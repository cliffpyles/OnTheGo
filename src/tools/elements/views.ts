import { h, span } from '../../shared/dom.ts';
import { ICON_CLOSE, ICON_PLUS, iconButton } from '../../shared/icons.ts';
import {
  isInherited, markCascade, matchedRules, parseDeclarations, resolveVars, traceProperty,
  type Declaration, type MatchedRule, type Origin, type StyleBlocks
} from './css.ts';
import { declarationText, editDeclaration, setDeclarationEnabled, withDisabled } from './edit.ts';
import { boxMetrics, colorSwatch, fmt, shortLabel, type Sides } from './labels.ts';

type ViewWindow = Window & typeof globalThis;

export const COMMON_PROPERTIES = [
  'display', 'position', 'box-sizing', 'width', 'height', 'min-width', 'max-width',
  'min-height', 'max-height', 'margin', 'padding', 'border', 'border-radius',
  'top', 'right', 'bottom', 'left', 'z-index', 'overflow',
  'flex', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-self', 'gap',
  'grid-template-columns', 'grid-template-rows', 'order',
  'font-family', 'font-size', 'font-weight', 'line-height', 'color', 'text-align', 'white-space',
  'background-color', 'background-image', 'opacity', 'visibility', 'transform', 'transition',
  'pointer-events', 'cursor'
];

const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

function section(title: string, children: Array<Node | null> = []): HTMLElement {
  return h('div', { class: 'el-section' }, [h('div', { class: 'el-section-title' }, title), ...children]);
}

function note(text: string): HTMLElement {
  return h('div', { class: 'el-note' }, text);
}

// --- Styles -----------------------------------------------------------------

/** A message to show under one rule after the next render, such as a refused edit. */
export interface StylesState {
  notice: { style: CSSStyleDeclaration; text: string } | null;
}

interface RuleEditing {
  style: CSSStyleDeclaration;
  state: StylesState;
  rerender: () => void;
  /** Substitutes var() references with the values they have where the rule applies. */
  resolve: (value: string) => string;
}

/** Replaces row's content with a text field for decl (or a new declaration) until it is committed or cancelled. */
function startEditing(row: HTMLElement, decl: Declaration | null, editing: RuleEditing): void {
  const input = h('input', {
    class: 'el-input el-decl-input', type: 'text', placeholder: 'property: value', enterkeyhint: 'done',
    'aria-label': decl ? 'Edit ' + decl.prop : 'New declaration', ...PLAIN_INPUT
  }) as HTMLInputElement;
  input.value = decl ? declarationText(decl) : '';
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    if (commit && (decl || input.value.trim())) {
      const { rejected } = editDeclaration(editing.style, decl, input.value);
      if (rejected.length) editing.state.notice = { style: editing.style, text: 'Not applied: ' + rejected.join('; ') };
    }
    editing.rerender();
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
  row.classList.add('editing');
  row.textContent = '';
  row.appendChild(input);
  input.focus();
}

/** For a value that uses var(), the value it works out to, shown under it. */
function resolvedValue(value: string, resolve: ((value: string) => string) | undefined): HTMLElement | null {
  if (!resolve || !value.includes('var(')) return null;
  const resolved = resolve(value);
  if (resolved === value) return null;
  return h('span', { class: 'el-resolved' }, [span('el-resolved-arrow', '↳ '), colorSwatch(resolved), resolved]);
}

function declRow(decl: Declaration, editing?: RuleEditing): HTMLElement {
  const text = h('span', { class: 'el-decl-text' }, [
    span('el-prop', decl.prop),
    ': ',
    colorSwatch(decl.value),
    decl.value,
    decl.important ? span('el-important', ' !important') : null,
    ';'
  ]);
  const row = h('div', { class: 'el-decl' + (decl.overridden ? ' overridden' : '') + (decl.disabled ? ' disabled' : '') },
    [text, resolvedValue(decl.value, editing?.resolve)]);
  if (!editing) return row;
  const toggle = h('input', {
    class: 'el-decl-toggle', type: 'checkbox', 'aria-label': (decl.disabled ? 'Turn on ' : 'Turn off ') + decl.prop
  }) as HTMLInputElement;
  toggle.checked = !decl.disabled;
  toggle.addEventListener('change', () => {
    setDeclarationEnabled(editing.style, decl, toggle.checked);
    editing.rerender();
  });
  row.insertBefore(toggle, text);
  text.setAttribute('role', 'button');
  text.setAttribute('tabindex', '0');
  text.setAttribute('title', 'Edit');
  text.addEventListener('click', () => startEditing(row, decl, editing));
  text.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') startEditing(row, decl, editing);
  });
  return row;
}

function ruleBlock(rule: MatchedRule, state: StylesState, rerender: () => void, resolve: (value: string) => string, decls = rule.decls): HTMLElement {
  const editing: RuleEditing = { style: rule.style, state, rerender, resolve };
  const selector = span('el-selector', '');
  rule.selectors.forEach((part, i) => {
    if (i) selector.appendChild(span('dim', ', '));
    selector.appendChild(span(rule.matched[i] ? '' : 'dim', part));
  });
  const list = h('div', { class: 'el-decls' }, decls.map((decl) => declRow(decl, editing)));
  const add = iconButton(ICON_PLUS, 'Add a declaration to ' + rule.selectors.join(', '), { className: 'el-rule-add' });
  add.addEventListener('click', () => {
    const row = h('div', { class: 'el-decl' });
    list.appendChild(row);
    startEditing(row, null, editing);
  });
  let notice: HTMLElement | null = null;
  if (state.notice?.style === rule.style) {
    notice = h('div', { class: 'el-error el-rule-error' }, state.notice.text);
    state.notice = null;
  }
  return h('div', { class: 'el-rule' }, [
    rule.conditions.length ? h('div', { class: 'el-cond' }, rule.conditions.join(' › ')) : null,
    h('div', { class: 'el-rule-head' }, [selector, span('el-source', rule.source), add]),
    list,
    notice
  ]);
}

/** The element's parent, crossing out of a shadow root to its host. */
export function parentOf(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const parent = el.parentNode;
  return parent && parent.nodeType === 11 ? ((parent as ShadowRoot).host ?? null) : null;
}

/** Caches each element's inline style and matched rules for one render. */
export function styleBlocksCache(win: ViewWindow): { blocksOf: (el: Element) => StyleBlocks; blocked: () => number; pseudoOf: (el: Element) => MatchedRule[] } {
  const cache = new Map<Element, StyleBlocks & { pseudo: MatchedRule[] }>();
  let blocked = 0;
  const load = (el: Element) => {
    let entry = cache.get(el);
    if (!entry) {
      const matched = matchedRules(el, win);
      if (!cache.size) blocked = matched.blocked;
      for (const rule of [...matched.rules, ...matched.pseudo]) rule.decls = withDisabled(rule.style, rule.decls);
      entry = { inline: parseDeclarations(el.getAttribute('style') || ''), rules: matched.rules, pseudo: matched.pseudo };
      cache.set(el, entry);
    }
    return entry;
  };
  return { blocksOf: load, blocked: () => blocked, pseudoOf: (el) => load(el).pseudo };
}

/** A rule-shaped stand-in for an element's style attribute, so an ancestor's inline style can be listed and edited. */
function inlineRule(el: Element, decls: Declaration[]): MatchedRule | null {
  const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
  if (!style) return null;
  return { selectors: ['style attribute'], matched: [true], specificity: [1, 0, 0], order: -1, source: '', conditions: [], decls: withDisabled(style, decls), style };
}

function resolverFor(win: ViewWindow, el: Element, pseudo?: string): (value: string) => string {
  let style: CSSStyleDeclaration | null = null;
  return (value) => resolveVars(value, (name) => {
    style ??= win.getComputedStyle(el, pseudo ?? null);
    return style.getPropertyValue(name);
  });
}

/**
 * The editable inline style, the rules that match the element in cascade
 * order, rules for its pseudo-elements, then what each ancestor passes down
 * (inherited properties and custom properties), each editable.
 */
export function renderStyles(
  body: HTMLElement,
  el: Element,
  win: ViewWindow = window as ViewWindow,
  rerender: () => void = () => {},
  state: StylesState = { notice: null }
): void {
  const cache = styleBlocksCache(win);
  const own = cache.blocksOf(el);
  const inline = { decls: own.inline };
  const rules = own.rules;

  // What each ancestor passes down: its inline style and rules, inherited declarations only.
  const inheritedLevels: Array<{ owner: Element; blocks: Array<{ rule: MatchedRule; decls: Declaration[] }> }> = [];
  for (let owner = parentOf(el); owner; owner = parentOf(owner)) {
    const blocks = cache.blocksOf(owner);
    const candidates = [inlineRule(owner, blocks.inline), ...blocks.rules];
    const passed = candidates
      .filter((rule): rule is MatchedRule => rule !== null)
      .map((rule) => ({ rule, decls: rule.decls.filter((decl) => isInherited(decl.prop)) }))
      .filter((block) => block.decls.length);
    if (passed.length) inheritedLevels.push({ owner, blocks: passed });
  }
  markCascade([[inline, ...rules], ...inheritedLevels.map((level) => level.blocks)]);

  const textarea = h('textarea', {
    class: 'el-textarea', rows: '2', placeholder: 'color: red; padding: 8px', 'aria-label': 'Inline style', ...PLAIN_INPUT
  }) as HTMLTextAreaElement;
  textarea.value = el.getAttribute('style') || '';
  textarea.addEventListener('input', () => {
    if (textarea.value.trim()) el.setAttribute('style', textarea.value);
    else el.removeAttribute('style');
  });
  body.appendChild(section('element.style (editable)', [h('div', { class: 'el-pad' }, [textarea])]));

  const resolveOwn = resolverFor(win, el);
  const list = section('Matched rules');
  if (!rules.length) list.appendChild(note('No stylesheet rules match this element.'));
  for (const rule of rules) list.appendChild(ruleBlock(rule, state, rerender, resolveOwn));
  const blocked = cache.blocked();
  if (blocked) {
    list.appendChild(note(blocked + ' stylesheet' + (blocked === 1 ? '' : 's') +
      ' could not be read (cross-origin without CORS), so their rules are not listed.'));
  }
  body.appendChild(list);

  const pseudo = cache.pseudoOf(el);
  let current = '';
  let group: HTMLElement | null = null;
  for (const rule of pseudo) {
    const name = rule.pseudo as string;
    if (name !== current || !group) {
      current = name;
      group = section('Pseudo-element ' + name);
      body.appendChild(group);
    }
    markCascade([[rule]]);
    group.appendChild(ruleBlock(rule, state, rerender, resolverFor(win, el, name)));
  }

  for (const level of inheritedLevels) {
    const resolve = resolverFor(win, level.owner);
    const part = section('Inherited from ' + shortLabel(level.owner));
    part.classList.add('el-inherited');
    for (const block of level.blocks) part.appendChild(ruleBlock(block.rule, state, rerender, resolve, block.decls));
    body.appendChild(part);
  }

  body.appendChild(note('Rules are ordered by specificity and source order. ' +
    'Struck-through declarations lose to another one; this is an approximation. ' +
    'Inherited sections list only what passes down to this element. ' +
    'Browser default styles cannot be read by a page; the Computed view shows where each value comes from. ' +
    'Tap a declaration to edit it, the box to turn it off, or + to add one. Edits last until the page reloads.'));
}

/** Where a computed value comes from, in a few words. */
export function originLabel(origin: Origin): string {
  if (origin.kind === 'default') return 'browser default';
  const where = origin.kind === 'inline'
    ? 'style attribute'
    : (origin.rule as MatchedRule).selectors.filter((_, i) => (origin.rule as MatchedRule).matched[i]).join(', ') +
      ((origin.rule as MatchedRule).source ? ' · ' + (origin.rule as MatchedRule).source : '');
  return (origin.inherited ? 'inherited from ' + shortLabel(origin.owner) + ' · ' : '') + where;
}

// --- Computed ---------------------------------------------------------------

/** Filter text and "show all" survive re-renders of the computed view. */
export interface ComputedState {
  filter: string;
  showAll: boolean;
}

export function renderComputed(body: HTMLElement, el: Element, state: ComputedState, win: Window = window): void {
  const style = win.getComputedStyle(el);
  const cache = styleBlocksCache(win as ViewWindow);
  const filter = h('input', {
    class: 'el-filter', type: 'search', placeholder: 'Filter properties', 'aria-label': 'Filter properties', ...PLAIN_INPUT
  }) as HTMLInputElement;
  filter.value = state.filter;
  const list = h('div', { class: 'el-computed' });
  body.appendChild(h('div', { class: 'el-pad', style: { paddingTop: '8px' } }, [filter]));
  body.appendChild(list);

  const all = Array.from({ length: style.length }, (_, i) => style.item(i)).sort();

  function draw(): void {
    list.textContent = '';
    const query = state.filter.trim().toLowerCase();
    const props = query
      ? all.filter((p) => p.includes(query) || style.getPropertyValue(p).toLowerCase().includes(query))
      : state.showAll ? all : COMMON_PROPERTIES;
    let shown = 0;
    for (const prop of props) {
      const value = style.getPropertyValue(prop);
      if (!value) continue;
      shown++;
      const origin = traceProperty(el, prop, cache.blocksOf, parentOf);
      list.appendChild(h('div', { class: 'el-kv el-computed-row' }, [
        span('k', prop),
        h('span', { class: 'v' }, [
          colorSwatch(value), value,
          h('span', { class: 'el-origin' + (origin.kind === 'default' ? ' default' : '') }, originLabel(origin))
        ])
      ]));
    }
    if (!shown) list.appendChild(note('No matching properties.'));
    if (!query && !state.showAll) {
      const more = h('button', { class: 'el-btn el-showall', type: 'button' }, 'Show all ' + all.length + ' properties');
      more.addEventListener('click', () => {
        state.showAll = true;
        draw();
      });
      list.appendChild(more);
    }
  }
  filter.addEventListener('input', () => {
    state.filter = filter.value;
    draw();
  });
  draw();
}

// --- Box model --------------------------------------------------------------

function boxLayer(name: string, values: Sides, inner: HTMLElement): HTMLElement {
  const top = span('t', fmt(values[0]));
  top.style.gridRow = '1';
  return h('div', { class: 'el-layer ' + name }, [
    span('name', name),
    top,
    span('l', fmt(values[3])),
    inner,
    span('r', fmt(values[1])),
    span('b', fmt(values[2]))
  ]);
}

export function renderBox(body: HTMLElement, el: Element, win: Window = window): void {
  const m = boxMetrics(el, win);
  const content = h('div', { class: 'el-content' }, fmt(m.contentWidth) + ' × ' + fmt(m.contentHeight));
  const diagram = boxLayer('margin', m.margin, boxLayer('border', m.border, boxLayer('padding', m.padding, content)));
  body.appendChild(h('div', { class: 'el-box' }, [diagram]));

  const offsetParent = el instanceof HTMLElement ? el.offsetParent : null;
  const rows: Array<[string, string]> = [
    ['size', fmt(m.rect.width) + ' × ' + fmt(m.rect.height)],
    ['position (viewport)', 'x ' + fmt(m.rect.left) + ', y ' + fmt(m.rect.top)],
    ['display', m.cs.display],
    ['position', m.cs.position],
    ['box-sizing', m.cs.boxSizing],
    ['z-index', m.cs.zIndex],
    ['overflow', m.cs.overflowX + ' / ' + m.cs.overflowY],
    ['offsetParent', offsetParent ? shortLabel(offsetParent) : 'none'],
    ['scroll size', el.scrollWidth + ' × ' + el.scrollHeight]
  ];
  body.appendChild(h('div', { class: 'el-section' },
    rows.map(([k, v]) => h('div', { class: 'el-kv' }, [span('k', k), span('v', v)]))));
}

// --- Attributes -------------------------------------------------------------

function textInput(extra: Record<string, string>): HTMLInputElement {
  return h('input', { class: 'el-input', type: 'text', ...PLAIN_INPUT, ...extra }) as HTMLInputElement;
}

/** Editable attributes, plus the text of elements whose only child is a text node. */
export function renderAttributes(body: HTMLElement, el: Element, rerender: () => void): void {
  const error = h('div', { class: 'el-error', hidden: true });
  const attempt = (fn: () => void): boolean => {
    try {
      fn();
      error.hidden = true;
      return true;
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
      error.hidden = false;
      return false;
    }
  };

  const list = section('Attributes');
  const attrs = Array.from(el.attributes);
  if (!attrs.length) list.appendChild(note('No attributes.'));
  for (const attr of attrs) {
    const name = attr.name;
    const input = textInput({ 'aria-label': name });
    input.value = attr.value;
    input.addEventListener('change', () => attempt(() => el.setAttribute(name, input.value)));
    const remove = iconButton(ICON_CLOSE, 'Remove ' + name, { className: 'el-attr-remove' });
    remove.addEventListener('click', () => {
      el.removeAttribute(name);
      rerender();
    });
    list.appendChild(h('div', { class: 'el-attr' }, [span('name', name), input, remove]));
  }

  const nameInput = textInput({ placeholder: 'name', 'aria-label': 'New attribute name' });
  const valueInput = textInput({ placeholder: 'value', 'aria-label': 'New attribute value' });
  const add = iconButton(ICON_PLUS, 'Add attribute', { className: 'el-attr-add-btn' });
  add.addEventListener('click', () => {
    const name = nameInput.value.trim();
    if (name && attempt(() => el.setAttribute(name, valueInput.value))) rerender();
  });
  list.appendChild(h('div', { class: 'el-attr-add' }, [nameInput, valueInput, add]));
  list.appendChild(error);
  body.appendChild(list);

  const kids = Array.from(el.childNodes);
  const only = kids[0];
  if (kids.length === 1 && only && only.nodeType === 3) {
    const textarea = h('textarea', { class: 'el-textarea', 'aria-label': 'Text content', ...PLAIN_INPUT }) as HTMLTextAreaElement;
    textarea.value = only.nodeValue as string;
    textarea.addEventListener('input', () => {
      only.nodeValue = textarea.value;
    });
    body.appendChild(section('Text', [h('div', { class: 'el-pad' }, [textarea])]));
  }
}
