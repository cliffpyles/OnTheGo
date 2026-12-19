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
}

export interface Matched {
  rules: MatchedRule[];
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

/** Finds the style rules that match el, highest priority first. */
export function matchedRules(el: Element, win: CssWindow = window as CssWindow): Matched {
  const found: MatchedRule[] = [];
  let order = 0;
  let blocked = 0;
  const root = el.getRootNode() as Document | ShadowRoot;
  const sheets: CSSStyleSheet[] = [];
  try {
    sheets.push(...Array.from(root.styleSheets || []));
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
    const matched = selectors.map(matches);
    let best: Specificity | null = null;
    selectors.forEach((selector, i) => {
      if (!matched[i]) return;
      const spec = specificity(selector);
      if (!best || compareSpecificity(spec, best) > 0) best = spec;
    });
    const position = order++;
    if (!best) return;
    found.push({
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
  found.sort((x, y) => compareSpecificity(y.specificity, x.specificity) || y.order - x.order);
  return { rules: found, blocked };
}

/**
 * Marks declarations that lose the cascade to another one. Blocks are in
 * priority order (inline style first); within a block, later declarations win. Approximate: shorthands and longhands
 * are not reconciled.
 */
export function markOverridden(blocks: Array<{ decls: Declaration[] }>): void {
  const winners = new Map<string, Declaration>();
  for (const block of blocks) {
    // Within one block the later declaration wins, so visit it first.
    for (const decl of block.decls.slice().reverse()) {
      if (decl.disabled) continue;
      const current = winners.get(decl.prop);
      if (!current || (decl.important && !current.important)) winners.set(decl.prop, decl);
    }
  }
  for (const block of blocks) {
    for (const decl of block.decls) decl.overridden = !decl.disabled && winners.get(decl.prop) !== decl;
  }
}
