import { matchedRules } from '../../src/tools/elements/css.ts';
import { boxMetrics } from '../../src/tools/elements/labels.ts';

const added: Element[] = [];
let el: HTMLElement;

function style(css: string, attrs: Record<string, string> = {}): HTMLStyleElement {
  const node = document.createElement('style');
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.textContent = css;
  document.head.appendChild(node);
  added.push(node);
  return node;
}

function mount(html: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  added.push(wrap);
  return wrap;
}

beforeEach(() => {
  el = mount('<div id="target" class="a b"><span></span></div>').firstElementChild as HTMLElement;
});

afterEach(() => {
  while (added.length) added.pop()?.remove();
  document.adoptedStyleSheets = [];
});

const selectorsOf = (rules: ReturnType<typeof matchedRules>['rules']) => rules.map((r) => r.selectors.join(', '));

describe('matchedRules', () => {
  it('lists matching rules by specificity, then later source order', () => {
    style('div { color: red } .a { color: blue } #target { color: green } .b { margin: 0 } span { color: gray }');
    const { rules, blocked } = matchedRules(el);
    expect(selectorsOf(rules)).toEqual(['#target', '.b', '.a', 'div']);
    expect(blocked).toBe(0);
    expect(rules[0]?.decls).toEqual([{ prop: 'color', value: 'green', important: false }]);
    expect(rules[0]?.source).toMatch(/^<style> #\d+$/);
  });

  it('records which selectors in a list match, scoring the best one', () => {
    style('p, .a, #target.b { padding: 1px }');
    const [rule] = matchedRules(el).rules;
    expect(rule?.selectors).toEqual(['p', '.a', '#target.b']);
    expect(rule?.matched).toEqual([false, true, true]);
    expect(rule?.specificity).toEqual([1, 1, 0]);
  });

  it('skips selectors the browser cannot evaluate', () => {
    expect(style('.a:hover, .a { top: 0 }').sheet?.cssRules).toHaveLength(1);
    const original = el.matches.bind(el);
    vi.spyOn(el, 'matches').mockImplementation((selector: string) => {
      if (selector.includes(':hover')) throw new SyntaxError('bad');
      return original(selector);
    });
    expect(matchedRules(el).rules[0]?.matched).toEqual([false, true]);
  });

  it('includes @media and @supports rules that apply, with their conditions', () => {
    style(`
      @media (min-width: 1px) { .a { color: red } }
      @media (max-width: 1px) { .a { color: blue } }
      @supports (display: grid) { @media (min-width: 2px) { #target { display: grid } } }
      @supports (display: no-such-thing) { .a { color: pink } }
    `);
    const { rules } = matchedRules(el);
    expect(rules.map((r) => [r.selectors[0], r.conditions])).toEqual([
      ['#target', ['@supports (display: grid)', '@media (min-width: 2px)']],
      ['.a', ['@media (min-width: 1px)']]
    ]);
  });

  it('labels @layer and @container rules', () => {
    style('@layer base { .a { color: red } } @container (min-width: 1px) { .b { color: blue } }');
    const conditions = matchedRules(el).rules.map((r) => r.conditions.join());
    expect(conditions).toEqual(expect.arrayContaining(['@layer base', '@container (min-width: 1px)']));
  });

  it('skips disabled sheets and sheets whose media does not apply', () => {
    style('.a { color: red }', { media: 'print' });
    style('.b { color: blue }').sheet!.disabled = true;
    style('#target { color: green }', { media: 'screen' });
    expect(selectorsOf(matchedRules(el).rules)).toEqual(['#target']);
  });

  it('reads rules from @import', async () => {
    const url = URL.createObjectURL(new Blob(['.a { color: olive }'], { type: 'text/css' }));
    const node = style(`@import url("${url}");`);
    await new Promise<void>((resolve) => {
      const check = () => ((node.sheet?.cssRules[0] as CSSImportRule | undefined)?.styleSheet?.cssRules.length ? resolve() : setTimeout(check, 10));
      check();
    });
    expect(matchedRules(el).rules.map((r) => r.decls[0]?.value)).toEqual(['olive']);
    URL.revokeObjectURL(url);
  });

  it('reads constructed sheets and looks inside shadow roots', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('.a { color: purple }');
    document.adoptedStyleSheets = [sheet];
    expect(matchedRules(el).rules[0]?.source).toBe('constructed sheet');

    const host = mount('<x-host></x-host>').firstElementChild as HTMLElement;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>p { color: teal }</style><p></p>';
    const rules = matchedRules(shadow.querySelector('p') as Element).rules;
    expect(rules.map((r) => r.decls[0]?.value)).toEqual(['teal']);
  });

  it('names linked stylesheets by file', async () => {
    const url = URL.createObjectURL(new Blob(['#target { color: navy }'], { type: 'text/css' }));
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    added.push(link);
    await new Promise((resolve) => {
      link.onload = resolve;
      document.head.appendChild(link);
    });
    expect(matchedRules(el).rules[0]?.source).toBe(url.split('/').pop());
    URL.revokeObjectURL(url);
  });
});

describe('boxMetrics', () => {
  it('measures margin, border, padding, and the content box', () => {
    el.style.cssText = 'box-sizing: border-box; width: 200px; height: 100px; margin: 1px 2px 3px 4px; ' +
      'border: solid; border-width: 5px 6px 7px 8px; padding: 9px 10px 11px 12px;';
    const m = boxMetrics(el);
    expect(m.margin).toEqual([1, 2, 3, 4]);
    expect(m.border).toEqual([5, 6, 7, 8]);
    expect(m.padding).toEqual([9, 10, 11, 12]);
    expect([m.rect.width, m.rect.height]).toEqual([200, 100]);
    expect(m.contentWidth).toBe(200 - 6 - 8 - 10 - 12);
    expect(m.contentHeight).toBe(100 - 5 - 7 - 9 - 11);
  });

  it('never reports a negative content size', () => {
    el.style.cssText = 'box-sizing: content-box; width: 0; height: 0; padding: 0; border: 0; display: block';
    const m = boxMetrics(el);
    expect([m.contentWidth, m.contentHeight]).toEqual([0, 0]);
    expect(m.margin).toEqual([0, 0, 0, 0]);
  });
});
