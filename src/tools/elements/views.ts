import { h, span } from '../../shared/dom.ts';
import { markOverridden, matchedRules, parseDeclarations, type Declaration } from './css.ts';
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

function declRow(decl: Declaration): HTMLElement {
  return h('div', { class: 'el-decl' + (decl.overridden ? ' overridden' : '') }, [
    span('el-prop', decl.prop),
    ': ',
    colorSwatch(decl.value),
    decl.value,
    decl.important ? span('el-important', ' !important') : null,
    ';'
  ]);
}

/** The editable inline style, then matched rules in cascade order. */
export function renderStyles(body: HTMLElement, el: Element, win: ViewWindow = window as ViewWindow): void {
  const inline = { decls: parseDeclarations(el.getAttribute('style') || '') };
  const { rules, blocked } = matchedRules(el, win);
  markOverridden([inline, ...rules]);

  const textarea = h('textarea', {
    class: 'el-textarea', rows: '2', placeholder: 'color: red; padding: 8px', 'aria-label': 'Inline style', ...PLAIN_INPUT
  }) as HTMLTextAreaElement;
  textarea.value = el.getAttribute('style') || '';
  textarea.addEventListener('input', () => {
    if (textarea.value.trim()) el.setAttribute('style', textarea.value);
    else el.removeAttribute('style');
  });
  body.appendChild(section('element.style (editable)', [h('div', { class: 'el-pad' }, [textarea])]));

  const list = section('Matched rules');
  if (!rules.length) list.appendChild(note('No stylesheet rules match this element.'));
  for (const rule of rules) {
    const selector = span('el-selector', '');
    rule.selectors.forEach((part, i) => {
      if (i) selector.appendChild(span('dim', ', '));
      selector.appendChild(span(rule.matched[i] ? '' : 'dim', part));
    });
    list.appendChild(h('div', { class: 'el-rule' }, [
      rule.conditions.length ? h('div', { class: 'el-cond' }, rule.conditions.join(' › ')) : null,
      h('div', { class: 'el-rule-head' }, [selector, span('el-source', rule.source)]),
      ...rule.decls.map(declRow)
    ]));
  }
  if (blocked) {
    list.appendChild(note(blocked + ' stylesheet' + (blocked === 1 ? '' : 's') +
      ' could not be read (cross-origin without CORS), so their rules are not listed.'));
  }
  list.appendChild(note('Rules are ordered by specificity and source order. ' +
    'Struck-through declarations lose to another one; this is an approximation.'));
  body.appendChild(list);
}

// --- Computed ---------------------------------------------------------------

/** Filter text and "show all" survive re-renders of the computed view. */
export interface ComputedState {
  filter: string;
  showAll: boolean;
}

export function renderComputed(body: HTMLElement, el: Element, state: ComputedState, win: Window = window): void {
  const style = win.getComputedStyle(el);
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
      list.appendChild(h('div', { class: 'el-kv' }, [span('k', prop), h('span', { class: 'v' }, [colorSwatch(value), value])]));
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
    const remove = h('button', { class: 'el-btn', type: 'button', 'aria-label': 'Remove ' + name }, '×');
    remove.addEventListener('click', () => {
      el.removeAttribute(name);
      rerender();
    });
    list.appendChild(h('div', { class: 'el-attr' }, [span('name', name), input, remove]));
  }

  const nameInput = textInput({ placeholder: 'name', 'aria-label': 'New attribute name' });
  const valueInput = textInput({ placeholder: 'value', 'aria-label': 'New attribute value' });
  const add = h('button', { class: 'el-btn', type: 'button' }, 'Add');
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
