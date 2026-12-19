import {
  compareSpecificity,
  isInherited,
  isOwnSheet,
  markCascade,
  markOverridden,
  pseudoElementOf,
  resolveVars,
  shorthandsOf,
  traceProperty,
  matchedRules,
  parseDeclarations,
  sheetLabel,
  specificity,
  splitSelectors,
  type Declaration
} from '../../../src/tools/elements/css.ts';

describe('parseDeclarations', () => {
  it('splits declarations and lowercases property names', () => {
    expect(parseDeclarations('Color: Red; PADDING : 4px 8px ;')).toEqual([
      { prop: 'color', value: 'Red', important: false },
      { prop: 'padding', value: '4px 8px', important: false }
    ]);
  });

  it('keeps semicolons inside quotes and parentheses', () => {
    expect(parseDeclarations(`content: "a;b"; background: url(data:image/png;base64,xx); font-family: 'x;y'`)).toEqual([
      { prop: 'content', value: '"a;b"', important: false },
      { prop: 'background', value: 'url(data:image/png;base64,xx)', important: false },
      { prop: 'font-family', value: "'x;y'", important: false }
    ]);
  });

  it('handles escaped quotes', () => {
    expect(parseDeclarations(String.raw`content: "a\";b"; color: red`).map((d) => d.prop)).toEqual(['content', 'color']);
  });

  it('reads !important with or without spaces', () => {
    expect(parseDeclarations('color: red !important; margin: 0!IMPORTANT; top: 1px ! important')).toEqual([
      { prop: 'color', value: 'red', important: true },
      { prop: 'margin', value: '0', important: true },
      { prop: 'top', value: '1px', important: true }
    ]);
  });

  it('keeps the case of custom properties', () => {
    expect(parseDeclarations('--Brand-Color: #f00')).toEqual([{ prop: '--Brand-Color', value: '#f00', important: false }]);
  });

  it('skips empty and malformed chunks', () => {
    expect(parseDeclarations('')).toEqual([]);
    expect(parseDeclarations(';;color;:red; : x;  ;width: 1px')).toEqual([{ prop: 'width', value: '1px', important: false }]);
  });

  it('tolerates unbalanced closing parentheses', () => {
    expect(parseDeclarations('a: b); c: d').map((d) => d.prop)).toEqual(['a', 'c']);
  });
});

describe('splitSelectors', () => {
  it('splits on top-level commas only', () => {
    expect(splitSelectors('a, .b > c ,:is(d, e), [data-x="1,2"], f')).toEqual(['a', '.b > c', ':is(d, e)', '[data-x="1,2"]', 'f']);
  });

  it('drops empty parts', () => {
    expect(splitSelectors(' a ,, b, ')).toEqual(['a', 'b']);
  });
});

describe('specificity', () => {
  it.each([
    ['*', [0, 0, 0]],
    ['div', [0, 0, 1]],
    ['ul li', [0, 0, 2]],
    ['.a', [0, 1, 0]],
    ['#x', [1, 0, 0]],
    ['div#x.a.b', [1, 2, 1]],
    ['a[href]', [0, 1, 1]],
    ['a:hover', [0, 1, 1]],
    ['p::before', [0, 0, 2]],
    ['p:before', [0, 0, 2]],
    ['li:nth-child(2n+1)', [0, 1, 1]],
    [':where(#x .y) p', [0, 0, 1]],
    [':not(.a)', [0, 1, 0]],
    ['div > p + span ~ em', [0, 0, 4]],
    ['[title="#not-an-id .nor-class"]', [0, 1, 0]],
    [String.raw`.a\.b`, [0, 1, 0]]
  ] as const)('%s → %j', (selector, expected) => {
    expect(specificity(selector)).toEqual(expected);
  });
});

describe('specificity of :is(), :not(), and :has()', () => {
  it.each([
    [':is(#x, .y)', [1, 0, 0]],
    [':not(.a, #b)', [1, 0, 0]],
    [':has(> img.big)', [0, 1, 1]],
    [':is(:not(#a), .b) p', [1, 0, 1]],
    ['li:is(.a, .b, .c)', [0, 1, 1]],
    [':where(:is(#x)) p', [0, 0, 1]],
    [':is()', [0, 0, 0]],
    [':is(.a', [0, 1, 0]]
  ] as const)('%s counts its most specific argument: %j', (selector, expected) => {
    expect(specificity(selector)).toEqual(expected);
  });
});

describe('compareSpecificity', () => {
  it('compares ids, then classes, then types', () => {
    expect(compareSpecificity([1, 0, 0], [0, 9, 9])).toBeGreaterThan(0);
    expect(compareSpecificity([0, 1, 0], [0, 0, 9])).toBeGreaterThan(0);
    expect(compareSpecificity([0, 0, 1], [0, 0, 2])).toBeLessThan(0);
    expect(compareSpecificity([1, 2, 3], [1, 2, 3])).toBe(0);
  });
});

describe('sheetLabel', () => {
  const sheet = (props: Partial<CSSStyleSheet>) => props as CSSStyleSheet;

  it('names linked sheets by file, or host when there is no file', () => {
    expect(sheetLabel(sheet({ href: 'https://cdn.example/css/site.css?v=2' }), 0)).toBe('site.css');
    expect(sheetLabel(sheet({ href: 'https://cdn.example/' }), 0)).toBe('cdn.example');
  });

  it('falls back to the raw href when it is not a URL', () => {
    expect(sheetLabel(sheet({ href: 'not a url' }), 0)).toBe('not a url');
  });

  it('numbers <style> elements and names constructed sheets', () => {
    expect(sheetLabel(sheet({ href: null, ownerNode: document.createElement('style') }), 2)).toBe('<style> #3');
    expect(sheetLabel(sheet({ href: null, ownerNode: null }), 0)).toBe('constructed sheet');
  });
});

describe('markOverridden', () => {
  const d = (prop: string, important = false): Declaration => ({ prop, value: 'x', important });

  it('lets the first (highest priority) declaration of a property win', () => {
    const inline = [d('color')];
    const rule = [d('color'), d('margin')];
    markOverridden([{ decls: inline }, { decls: rule }]);
    expect(inline[0]?.overridden).toBe(false);
    expect(rule.map((x) => x.overridden)).toEqual([true, false]);
  });

  it('lets the later of two declarations in one block win, unless the earlier is !important', () => {
    const inline = [d('color'), d('color'), d('margin', true), d('margin')];
    markOverridden([{ decls: inline }]);
    expect(inline.map((x) => x.overridden)).toEqual([true, false, false, true]);
  });

  it('lets !important beat a higher-priority normal declaration', () => {
    const inline = [d('color')];
    const rule = [d('color', true)];
    const lower = [d('color', true)];
    markOverridden([{ decls: inline }, { decls: rule }, { decls: lower }]);
    expect([inline[0]?.overridden, rule[0]?.overridden, lower[0]?.overridden]).toEqual([true, false, true]);
  });
});

describe('matchedRules with sheets that cannot be read', () => {
  function fakeElement(sheets: unknown[], adopted?: unknown) {
    return {
      matches: () => true,
      getRootNode: () => ({ styleSheets: sheets, adoptedStyleSheets: adopted })
    } as unknown as Element;
  }
  const blockedSheet = {
    href: 'https://other.example/x.css',
    get cssRules(): CSSRuleList {
      throw new DOMException('cross-origin', 'SecurityError');
    }
  };

  it('counts cross-origin sheets and @imports it cannot read', () => {
    const importRule = {
      get styleSheet() {
        return blockedSheet;
      }
    };
    const sheet = { href: null, ownerNode: {}, cssRules: [importRule] };
    expect(matchedRules(fakeElement([blockedSheet, sheet]))).toEqual({ rules: [], pseudo: [], blocked: 2 });
  });

  it('ignores roots whose sheet lists cannot be read', () => {
    const el = {
      matches: () => true,
      getRootNode: () => ({
        get styleSheets(): never {
          throw new Error('nope');
        }
      })
    } as unknown as Element;
    expect(matchedRules(el)).toEqual({ rules: [], pseudo: [], blocked: 0 });
  });

  it('skips disabled sheets', () => {
    const sheet = { disabled: true, get cssRules(): never { throw new Error('should not read'); } };
    expect(matchedRules(fakeElement([sheet], []))).toEqual({ rules: [], pseudo: [], blocked: 0 });
  });
});

describe('pseudoElementOf', () => {
  it('splits off a trailing pseudo-element', () => {
    expect(pseudoElementOf('a > b::before')).toEqual({ base: 'a > b', name: '::before' });
    expect(pseudoElementOf('p:after')).toEqual({ base: 'p', name: '::after' });
    expect(pseudoElementOf('::selection')).toEqual({ base: '*', name: '::selection' });
    expect(pseudoElementOf('ul > ::marker')).toEqual({ base: 'ul > *', name: '::marker' });
    expect(pseudoElementOf('input::-webkit-input-placeholder')).toEqual({ base: 'input', name: '::-webkit-input-placeholder' });
    expect(pseudoElementOf('::part(label)')).toEqual({ base: '*', name: '::part' });
    expect(pseudoElementOf('a:hover')).toBeNull();
  });
});

describe('isInherited and shorthandsOf', () => {
  it('knows which properties inherit', () => {
    expect(isInherited('color')).toBe(true);
    expect(isInherited('--brand')).toBe(true);
    expect(isInherited('margin')).toBe(false);
  });

  it('lists the shorthands that can set a longhand, nearest first', () => {
    expect(shorthandsOf('margin-top')).toEqual(['margin']);
    expect(shorthandsOf('border-top-color')).toEqual(['border-top', 'border-color', 'border']);
    expect(shorthandsOf('border-top-left-radius')).toEqual(['border-radius', 'border-top-left', 'border-top', 'border']);
    expect(shorthandsOf('top')).toEqual(['inset']);
    expect(shorthandsOf('row-gap')).toEqual(['gap', 'row']);
    expect(shorthandsOf('-webkit-text-stroke-width')).toEqual(['-webkit-text-stroke', '-webkit-text']);
    expect(shorthandsOf('--a-b')).toEqual([]);
    expect(shorthandsOf('color')).toEqual([]);
  });
});

describe('markCascade', () => {
  const d = (prop: string, value = 'x', important = false): Declaration => ({ prop, value, important });

  it('lets nearer levels win regardless of !important further up', () => {
    const own = [d('color')];
    const parent = [d('color', 'y', true), d('font-size'), d('font-family')];
    const grand = [d('font-size'), d('letter-spacing')];
    markCascade([[{ decls: own }], [{ decls: parent }], [{ decls: grand }]]);
    expect(own[0]?.overridden).toBe(false);
    expect(parent.map((x) => x.overridden)).toEqual([true, false, false]);
    expect(grand.map((x) => x.overridden)).toEqual([true, false]);
  });

  it('treats a nearer shorthand as setting its longhands', () => {
    const own = [d('font')];
    const parent = [d('font-size'), d('font')];
    markCascade([[{ decls: own }], [{ decls: parent }]]);
    expect(parent.map((x) => x.overridden)).toEqual([true, true]);
  });
});

describe('resolveVars', () => {
  const vars: Record<string, string> = { '--a': ' red', '--b': '2px', '--empty': '' };
  const lookup = (name: string) => vars[name] ?? '';

  it('substitutes custom properties, falling back as CSS does', () => {
    expect(resolveVars('1px solid var(--a)', lookup)).toBe('1px solid red');
    expect(resolveVars('calc(var(--b) * 2) var(--a)', lookup)).toBe('calc(2px * 2) red');
    expect(resolveVars('var(--nope, var(--b, 9px))', lookup)).toBe('2px');
    expect(resolveVars('var(--nope, rgb(1, 2, 3))', lookup)).toBe('rgb(1, 2, 3)');
    expect(resolveVars('var(--nope)', lookup)).toBe('var(--nope)');
    expect(resolveVars('var(--empty', lookup)).toBe('var(--empty');
    expect(resolveVars('plain', lookup)).toBe('plain');
  });
});

describe('traceProperty', () => {
  const child = { id: 'child' } as unknown as Element;
  const parent = { id: 'parent' } as unknown as Element;
  const rule = (decls: Array<{ prop: string; value: string; important: boolean; disabled?: boolean }>) =>
    ({ selectors: ['.r'], matched: [true], decls } as unknown as import('../../../src/tools/elements/css.ts').MatchedRule);
  const blocks = new Map<Element, { inline: Array<{ prop: string; value: string; important: boolean }>; rules: ReturnType<typeof rule>[] }>([
    [child, { inline: [{ prop: 'padding', value: '1px', important: false }], rules: [rule([{ prop: 'padding-top', value: '2px', important: true }, { prop: 'margin', value: '0', important: false }, { prop: 'color', value: 'red', important: false, disabled: true }])] }],
    [parent, { inline: [], rules: [rule([{ prop: 'color', value: 'blue', important: false }])] }]
  ]);
  const trace = (prop: string) => traceProperty(child, prop, (el) => blocks.get(el) as never, (el) => (el === child ? parent : null));

  it("finds the element's winning declaration, including shorthands and !important", () => {
    expect(trace('padding-top')).toMatchObject({ kind: 'rule', inherited: false, decl: { value: '2px' } });
    expect(trace('padding-left')).toMatchObject({ kind: 'inline', decl: { value: '1px' } });
    expect(trace('margin-left')).toMatchObject({ kind: 'rule', decl: { prop: 'margin' } });
  });

  it('follows inherited properties up, and falls back to the browser default', () => {
    expect(trace('color')).toMatchObject({ kind: 'rule', inherited: true, owner: parent, decl: { value: 'blue' } });
    expect(trace('font-size')).toMatchObject({ kind: 'default', owner: child, decl: null });
    expect(trace('width')).toMatchObject({ kind: 'default' });
  });
});

describe('isOwnSheet', () => {
  it("recognises stylesheets from OnTheGo's own elements and leaves their rules out", () => {
    const mine = document.createElement('style');
    mine.setAttribute('data-onthego', 'page-space');
    mine.textContent = '#own-sheet-target { color: red }';
    const theirs = document.createElement('style');
    theirs.textContent = '#own-sheet-target { margin: 1px }';
    document.head.append(mine, theirs);
    const el = document.body.appendChild(Object.assign(document.createElement('p'), { id: 'own-sheet-target' }));
    expect(isOwnSheet(mine.sheet as CSSStyleSheet)).toBe(true);
    expect(isOwnSheet(theirs.sheet as CSSStyleSheet)).toBe(false);
    const selectors = matchedRules(el).rules.map((r) => r.style.cssText);
    expect(selectors.join()).toContain('margin');
    expect(selectors.join()).not.toContain('color');
    mine.remove();
    theirs.remove();
    el.remove();
  });
});
