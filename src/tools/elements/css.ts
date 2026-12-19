/** Reads the CSS cascade for an element: matched rules, specificity, and overridden declarations. */

export interface Declaration {
  prop: string;
  value: string;
  important: boolean;
  overridden?: boolean;
  /** Turned off in the Styles view, so not in the rule. */
  disabled?: boolean;
}

export type Specificity = [number, number, number];

export interface MatchedRule {
  selectors: string[];
  /** Which of the selectors match the element. */
  matched: boolean[];
  specificity: Specificity;
  order: number;
  source: string;
  /** Enclosing at-rules, outermost first, e.g. "@media (min-width: 600px)". */
  conditions: string[];
  decls: Declaration[];
  /** The rule's live declarations, for editing. */
  style: CSSStyleDeclaration;
  /** For rules that style a pseudo-element of the element, such as "::before". */
  pseudo?: string;
}

export interface Matched {
  rules: MatchedRule[];
  /** Rules for the element's pseudo-elements (::before, ::after, ::marker…), highest priority first. */
  pseudo: MatchedRule[];
  /** Stylesheets whose rules could not be read (cross-origin without CORS). */
  blocked: number;
}

const IMPORTANT = /!\s*important\s*$/i;

/** Splits text on a separator character that is outside quotes and brackets. */
function splitTopLevel(text: string, separator: string, openers: string, closers: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (openers.includes(ch)) depth++;
    else if (closers.includes(ch)) depth = Math.max(0, depth - 1);
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** Parses a declaration block such as an inline style attribute. */
export function parseDeclarations(cssText: string): Declaration[] {
  const out: Declaration[] = [];
  for (const chunk of splitTopLevel(cssText, ';', '(', ')')) {
    const index = chunk.indexOf(':');
    if (index <= 0) continue;
    const prop = chunk.slice(0, index).trim();
    if (!prop) continue;
    let value = chunk.slice(index + 1).trim();
    const important = IMPORTANT.test(value);
    if (important) value = value.replace(IMPORTANT, '').trim();
    out.push({ prop: prop.startsWith('--') ? prop : prop.toLowerCase(), value, important });
  }
  return out;
}

/** Splits a selector list on top-level commas. */
export function splitSelectors(text: string): string[] {
  return splitTopLevel(text, ',', '([', ')]')
    .map((part) => part.trim())
    .filter(Boolean);
}

const SELECTOR_LIST_PSEUDO = /:(is|not|has|where|matches|-webkit-any|-moz-any)\(/;

/**
 * Approximate specificity [ids, classes, types] of one complex selector.
 * :is(), :not(), and :has() count their most specific argument; :where() counts nothing.
 */
export function specificity(selector: string): Specificity {
  let s = selector.replace(/\\./g, 'x').replace(/"[^"]*"|'[^']*'/g, '""');
  let a = 0;
  let b = 0;
  let c = 0;
  for (let m = SELECTOR_LIST_PSEUDO.exec(s); m; m = SELECTOR_LIST_PSEUDO.exec(s)) {
    const start = m.index + m[0].length;
    let depth = 1;
    let end = start;
    for (; end < s.length && depth; end++) {
      if (s[end] === '(') depth++;
      else if (s[end] === ')') depth--;
    }
    if (m[1] !== 'where') {
      const inner = s.slice(start, depth ? end : end - 1);
      const best = splitSelectors(inner).map(specificity).reduce<Specificity>(
        (top, spec) => (compareSpecificity(spec, top) > 0 ? spec : top), [0, 0, 0]);
      a += best[0];
      b += best[1];
      c += best[2];
    }
    s = s.slice(0, m.index) + ' ' + s.slice(end);
  }
  s = s.replace(/\[[^\]]*\]/g, () => {
    b++;
    return ' ';
  });
  s = s.replace(/::[\w-]+(\([^)]*\))?/g, () => {
    c++;
    return ' ';
  });
  s = s.replace(/:(before|after|first-line|first-letter)\b/g, () => {
    c++;
    return ' ';
  });
  a += (s.match(/#[\w-]+/g) || []).length;
  s = s.replace(/#[\w-]+/g, ' ');
  b += (s.match(/\.[\w-]+/g) || []).length;
  s = s.replace(/\.[\w-]+/g, ' ');
  b += (s.match(/:[\w-]+/g) || []).length;
  s = s.replace(/:[\w-]+(\([^)]*\))?/g, ' ');
  c += (s.match(/(^|[\s>+~(])[a-zA-Z][\w-]*/g) || []).length;
  return [a, b, c];
}

export function compareSpecificity(x: Specificity, y: Specificity): number {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** A short name for where a stylesheet came from. */
export function sheetLabel(sheet: CSSStyleSheet, index: number): string {
  if (sheet.href) {
    try {
      const url = new URL(sheet.href);
      return url.pathname.split('/').pop() || url.host;
    } catch {
      return sheet.href;
    }
  }
  if (sheet.ownerNode) return '<style> #' + (index + 1);
  return 'constructed sheet';
}

type AnyRule = CSSRule & {
  selectorText?: string;
  style?: CSSStyleDeclaration;
  styleSheet?: CSSStyleSheet | null;
  cssRules?: CSSRuleList;
  media?: MediaList;
  conditionText?: string;
  name?: string;
};

type CssWindow = Window & typeof globalThis;

/** Whether a stylesheet comes from one of OnTheGo's own elements. */
export function isOwnSheet(sheet: CSSStyleSheet): boolean {
  const owner = sheet.ownerNode as Element | null;
  return !!owner && owner.nodeType === 1 && owner.hasAttribute('data-onthego');
}

/** Finds the style rules that match el, highest priority first. */
export function matchedRules(el: Element, win: CssWindow = window as CssWindow): Matched {
  const found: MatchedRule[] = [];
  const pseudoFound: MatchedRule[] = [];
  let order = 0;
  let blocked = 0;
  const root = el.getRootNode() as Document | ShadowRoot;
  const sheets: CSSStyleSheet[] = [];
  try {
    // OnTheGo's own page stylesheet (the room it keeps below the page) is left out.
    sheets.push(...Array.from(root.styleSheets || []).filter((sheet) => !isOwnSheet(sheet)));
    sheets.push(...Array.from(root.adoptedStyleSheets || []));
  } catch {
    /* ignore */
  }

  const matches = (selector: string): boolean => {
    try {
      return el.matches(selector);
    } catch {
      return false;
    }
  };

  function visitStyleRule(rule: AnyRule, source: string, conditions: string[]): void {
    const selectors = splitSelectors(rule.selectorText as string);
    let matched = selectors.map(matches);
    let pseudo: string | undefined;
    if (!matched.some(Boolean)) {
      // A rule for one of the element's pseudo-elements: its selector minus the pseudo-element matches.
      const parts = selectors.map(pseudoElementOf);
      matched = parts.map((part) => part !== null && matches(part.base));
      pseudo = parts.find((part, i) => part && matched[i])?.name;
    }
    let best: Specificity | null = null;
    selectors.forEach((selector, i) => {
      if (!matched[i]) return;
      const spec = specificity(selector);
      if (!best || compareSpecificity(spec, best) > 0) best = spec;
    });
    const position = order++;
    if (!best) return;
    (pseudo ? pseudoFound : found).push({
      ...(pseudo ? { pseudo } : {}),
      selectors,
      matched,
      specificity: best,
      order: position,
      source,
      conditions: conditions.slice(),
      decls: parseDeclarations((rule.style as CSSStyleDeclaration).cssText),
      style: rule.style as CSSStyleDeclaration
    });
  }

  /** The condition label for a grouping rule, or null to skip its contents. */
  function groupCondition(rule: AnyRule): string | null | undefined {
    if (rule.media && rule.media.mediaText) {
      return win.matchMedia(rule.media.mediaText).matches ? '@media ' + rule.media.mediaText : null;
    }
    if (rule.conditionText !== undefined) {
      const isSupports = typeof win.CSSSupportsRule !== 'undefined' && rule instanceof win.CSSSupportsRule;
      if (!isSupports) return '@container ' + rule.conditionText;
      return win.CSS.supports(rule.conditionText) ? '@supports ' + rule.conditionText : null;
    }
    if (typeof win.CSSLayerBlockRule !== 'undefined' && rule instanceof win.CSSLayerBlockRule) {
      return '@layer ' + rule.name;
    }
    return undefined;
  }

  function visit(rules: CSSRuleList, source: string, conditions: string[]): void {
    for (const rule of Array.from(rules) as AnyRule[]) {
      if (rule.selectorText !== undefined && rule.style) {
        visitStyleRule(rule, source, conditions);
      } else if (rule.styleSheet) {
        // @import
        try {
          visit(rule.styleSheet.cssRules, source, conditions);
        } catch {
          blocked++;
        }
      } else if (rule.cssRules) {
        const condition = groupCondition(rule);
        if (condition === null) continue;
        visit(rule.cssRules, source, condition ? conditions.concat(condition) : conditions);
      }
    }
  }

  sheets.forEach((sheet, index) => {
    if (sheet.disabled) return;
    if (sheet.media && sheet.media.mediaText && !win.matchMedia(sheet.media.mediaText).matches) return;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      blocked++;
      return;
    }
    visit(rules, sheetLabel(sheet, index), []);
  });

  // Highest priority first: specificity, then later source order.
  const byPriority = (x: MatchedRule, y: MatchedRule) => compareSpecificity(y.specificity, x.specificity) || y.order - x.order;
  found.sort(byPriority);
  pseudoFound.sort((x, y) => (x.pseudo as string).localeCompare(y.pseudo as string) || byPriority(x, y));
  return { rules: found, pseudo: pseudoFound, blocked };
}

const PSEUDO_ELEMENT = /(?:::([\w-]+)(?:\([^)]*\))?|:(before|after|first-line|first-letter))$/i;

/**
 * Splits "a > b::before" into the element part ("a > b") and the
 * pseudo-element ("::before"), or returns null when there is none.
 */
export function pseudoElementOf(selector: string): { base: string; name: string } | null {
  const m = PSEUDO_ELEMENT.exec(selector.trim());
  if (!m) return null;
  let base = selector.trim().slice(0, m.index);
  if (!base || /[\s>+~]$/.test(base)) base += '*';
  return { base, name: '::' + (m[1] ?? m[2] as string).toLowerCase() };
}

/** Properties whose value passes from parent to child when an element doesn't set them. */
const INHERITED = new Set([
  'border-collapse', 'border-spacing', 'caption-side', 'caret-color', 'accent-color', 'color', 'color-scheme',
  'cursor', 'direction', 'empty-cells', 'font', 'font-family', 'font-feature-settings', 'font-kerning',
  'font-language-override', 'font-optical-sizing', 'font-palette', 'font-size', 'font-size-adjust', 'font-stretch',
  'font-style', 'font-synthesis', 'font-variant', 'font-variant-alternates', 'font-variant-caps',
  'font-variant-east-asian', 'font-variant-ligatures', 'font-variant-numeric', 'font-variant-position',
  'font-variation-settings', 'font-weight', 'hyphens', 'hyphenate-character', 'image-rendering', 'letter-spacing',
  'line-break', 'line-height', 'list-style', 'list-style-image', 'list-style-position', 'list-style-type',
  'orphans', 'overflow-wrap', 'paint-order', 'pointer-events', 'print-color-adjust', 'quotes', 'tab-size',
  'text-align', 'text-align-last', 'text-combine-upright', 'text-emphasis', 'text-emphasis-color',
  'text-emphasis-position', 'text-emphasis-style', 'text-indent', 'text-justify', 'text-orientation',
  'text-rendering', 'text-shadow', 'text-size-adjust', 'text-transform', 'text-underline-offset',
  'text-underline-position', 'text-wrap', 'visibility', 'white-space', 'white-space-collapse', 'widows',
  'word-break', 'word-spacing', 'word-wrap', 'writing-mode', 'fill', 'fill-opacity', 'fill-rule', 'stroke',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-opacity', 'stroke-width', 'clip-rule', 'shape-rendering', 'text-anchor', 'dominant-baseline',
  'marker', 'marker-start', 'marker-mid', 'marker-end', '-webkit-font-smoothing', '-moz-osx-font-smoothing',
  '-webkit-text-fill-color', '-webkit-text-stroke', '-webkit-text-stroke-color', '-webkit-text-stroke-width',
  '-webkit-text-size-adjust', '-webkit-line-break', '-webkit-hyphens', 'speak', 'ruby-position', 'math-style',
  'math-depth', 'forced-color-adjust'
]);

/** Whether prop inherits by default. Custom properties do. */
export function isInherited(prop: string): boolean {
  return prop.startsWith('--') || INHERITED.has(prop);
}

const SPECIAL_SHORTHANDS: Record<string, string[]> = {
  top: ['inset'], right: ['inset'], bottom: ['inset'], left: ['inset'],
  'row-gap': ['gap'], 'column-gap': ['gap'],
  'align-items': ['place-items'], 'justify-items': ['place-items'],
  'align-content': ['place-content'], 'justify-content': ['place-content'],
  'align-self': ['place-self'], 'justify-self': ['place-self'],
  'word-wrap': ['overflow-wrap'], 'overflow-wrap': ['word-wrap']
};

/**
 * Shorthands that can set prop, nearest first: margin-top ← margin,
 * border-top-color ← border-top, border-color, border.
 */
export function shorthandsOf(prop: string): string[] {
  if (prop.startsWith('--')) return [];
  const out: string[] = [...(SPECIAL_SHORTHANDS[prop] ?? [])];
  const parts = prop.split('-');
  const radius = /^border-(top|bottom|start|end)-(left|right|start|end)-radius$/.exec(prop);
  if (radius) out.push('border-radius');
  const side = /^border-(top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end)-(color|style|width)$/.exec(prop);
  if (side) out.push('border-' + side[1], 'border-' + side[2]);
  for (let n = parts.length - 1; n > 0; n--) {
    const candidate = parts.slice(0, n).join('-');
    if (candidate && candidate !== '-webkit' && candidate !== '-moz' && !out.includes(candidate)) out.push(candidate);
  }
  if (/^border-/.test(prop) && !out.includes('border')) out.push('border');
  return out.filter((name) => name !== '' && name !== prop);
}

/**
 * Marks declarations that lose the cascade to another one. levels[0] holds
 * the element's own blocks (inline style first, then rules by priority);
 * later levels hold what each ancestor passes down, nearest first, and only
 * fill in properties no nearer level set. Within a block, later
 * declarations win. Approximate: shorthands and longhands are only partly
 * reconciled.
 */
export function markCascade(levels: Array<Array<{ decls: Declaration[] }>>): void {
  const decided = new Set<string>();
  const isDecided = (prop: string) => decided.has(prop) || shorthandsOf(prop).some((name) => decided.has(name));
  for (const blocks of levels) {
    const winners = new Map<string, Declaration>();
    for (const block of blocks) {
      // Within one block the later declaration wins, so visit it first.
      for (const decl of block.decls.slice().reverse()) {
        if (decl.disabled || isDecided(decl.prop)) continue;
        const current = winners.get(decl.prop);
        if (!current || (decl.important && !current.important)) winners.set(decl.prop, decl);
      }
    }
    for (const block of blocks) {
      for (const decl of block.decls) decl.overridden = !decl.disabled && winners.get(decl.prop) !== decl;
    }
    for (const prop of winners.keys()) decided.add(prop);
  }
}

/** markCascade for one element's own blocks. */
export function markOverridden(blocks: Array<{ decls: Declaration[] }>): void {
  markCascade([blocks]);
}

/**
 * Replaces each var(--name, fallback) in value with what lookup returns for
 * --name (its computed value), else the fallback, else leaves it as is.
 */
export function resolveVars(value: string, lookup: (name: string) => string, depth = 0): string {
  let out = '';
  let i = 0;
  for (let at = value.indexOf('var(', i); at >= 0; at = value.indexOf('var(', i)) {
    out += value.slice(i, at);
    let level = 1;
    let end = at + 4;
    for (; end < value.length && level; end++) {
      if (value[end] === '(') level++;
      else if (value[end] === ')') level--;
    }
    const inner = value.slice(at + 4, level ? end : end - 1);
    const comma = splitTopLevel(inner, ',', '(', ')');
    const name = (comma[0] as string).trim();
    const fallback = comma.length > 1 ? comma.slice(1).join(',').trim() : null;
    const found = lookup(name).trim();
    if (found) out += found;
    else if (fallback !== null && depth < 10) out += resolveVars(fallback, lookup, depth + 1);
    else out += value.slice(at, end);
    i = end;
  }
  return out + value.slice(i);
}

/** One element's own style blocks: its inline style and the rules that match it. */
export interface StyleBlocks {
  inline: Declaration[];
  rules: MatchedRule[];
}

/** Where a computed value comes from. */
export interface Origin {
  kind: 'inline' | 'rule' | 'default';
  /** The element whose style sets it: the element itself, or the ancestor it inherits from. */
  owner: Element;
  inherited: boolean;
  /** The declaration that sets it (null for a browser default). */
  decl: Declaration | null;
  rule: MatchedRule | null;
}

/**
 * Finds the declaration that gives el its value for prop: el's own winning
 * declaration of prop or one of its shorthands, else (for inherited
 * properties) the nearest ancestor's, else the browser default.
 */
export function traceProperty(el: Element, prop: string, blocksOf: (el: Element) => StyleBlocks, parentOf: (el: Element) => Element | null): Origin {
  const names = new Set([prop, ...shorthandsOf(prop)]);
  let inherited = false;
  for (let owner: Element | null = el; owner; owner = parentOf(owner)) {
    const { inline, rules } = blocksOf(owner);
    const pick = (important: boolean): Origin | null => {
      const blocks: Array<{ decls: Declaration[]; rule: MatchedRule | null }> = [{ decls: inline, rule: null }, ...rules.map((rule) => ({ decls: rule.decls, rule }))];
      for (const block of blocks) {
        const decl = block.decls.slice().reverse().find((d) => !d.disabled && d.important === important && names.has(d.prop));
        if (decl) return { kind: block.rule ? 'rule' : 'inline', owner: owner as Element, inherited, decl, rule: block.rule };
      }
      return null;
    };
    const found = pick(true) ?? pick(false);
    if (found) return found;
    if (!isInherited(prop)) break;
    inherited = true;
  }
  return { kind: 'default', owner: el, inherited: false, decl: null, rule: null };
}
