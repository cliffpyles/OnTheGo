import { elementAt } from '../../src/tools/elements/pick.ts';
import { createElementsView, HIGHLIGHT_MS, PICK_TREE_DELAY, REFRESH_DELAY, type ElementsView } from '../../src/tools/elements/view.ts';
import { COMMON_PROPERTIES } from '../../src/tools/elements/views.ts';
import { destroyAllUi, setupUi, type UiHarness } from '../helpers/setup-ui.ts';

interface Harness extends UiHarness {
  view: ElementsView;
  panel: HTMLElement;
  body: HTMLElement;
  $<T extends Element = HTMLElement>(selector: string): T;
  $$(selector: string): HTMLElement[];
  overlay(part: string): HTMLElement;
  tab(id: string): void;
}

let page: HTMLElement;
const views: ElementsView[] = [];

function setup(html = '', options: { open?: boolean; before?: NonNullable<Parameters<typeof setupUi>[0]>['before'] } = {}): Harness {
  page.innerHTML = html;
  const harness = setupUi({ before: options.before });
  let view!: ElementsView;
  harness.otg.register({
    id: 'elements',
    mount: (container, ctx) => {
      view = createElementsView(container, ctx);
      views.push(view);
    },
    show: () => view.show(),
    hide: () => view.hide()
  });
  harness.otg.register({ id: 'other', mount: () => {} });
  if (options.open !== false) harness.ui.open('elements');
  const panel = harness.ui.root.querySelector('.panel[data-tool="elements"]') as HTMLElement;
  const result: Harness = {
    ...harness,
    get view() {
      return view;
    },
    panel,
    get body() {
      return panel.querySelector('.el-body') as HTMLElement;
    },
    $: <T extends Element = HTMLElement>(selector: string) => {
      const found = panel.querySelector<T>(selector);
      if (!found) throw new Error('No element for ' + selector);
      return found;
    },
    $$: (selector) => Array.from(panel.querySelectorAll<HTMLElement>(selector)),
    overlay: (part) => harness.ui.root.querySelector('.el-ov' + (part === 'label' ? '-label' : '.' + part)) as HTMLElement,
    tab: (id) => (panel.querySelector(`.el-view[data-view="${id}"]`) as HTMLElement).click()
  };
  return result;
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const center = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
};
const labels = (h: Harness) => h.$$('.el-row .el-label').map((l) => l.textContent);

beforeEach(() => {
  page = document.createElement('div');
  page.id = 'page';
  document.body.appendChild(page);
});

afterEach(() => {
  while (views.length) views.pop()?.destroy();
  destroyAllUi();
  page.remove();
  localStorage.clear();
  delete window.$0;
  window.scrollTo(0, 0);
});

describe('tree view', () => {
  it('starts with the tree, nothing selected, and the page buttons disabled', () => {
    const h = setup('<p class="hello">Hi</p>');
    expect(h.$('.el-view[aria-selected="true"]').dataset.view).toBe('tree');
    expect(h.$('.el-crumbs').textContent).toBe('Nothing selected');
    expect(h.$<HTMLButtonElement>('.el-scroll').disabled).toBe(true);
    expect(h.$<HTMLButtonElement>('.el-log').disabled).toBe(true);
    expect(labels(h)).toContain('<div id="page">…</div>');
    expect(labels(h).join()).not.toContain('onthego');
  });

  it('selects from a row, sets $0, builds breadcrumbs, and keeps the scroll position', () => {
    const h = setup('<main><p id="x" class="a b c">Hi</p></main>');
    const caret = (text: string) => h.$$('.el-row').find((r) => r.textContent?.includes(text))?.querySelector('.el-caret') as HTMLElement;
    caret('<div id="page">').click();
    caret('<main>').click();
    const p = document.getElementById('x') as HTMLElement;
    const pRow = h.$$('.el-row').find((r) => r.textContent?.includes('id="x"')) as HTMLElement;
    pRow.click();
    expect(h.view.selected).toBe(p);
    expect(window.$0).toBe(p);
    expect(h.$('.el-row.selected').textContent).toContain('== $0');
    expect(h.$$('.el-crumb').map((c) => c.textContent)).toEqual(['html', 'body', 'div#page', 'main', 'p#x.a.b…']);
    expect(h.$('.el-crumb.current').textContent).toBe('p#x.a.b…');
    expect(h.$<HTMLButtonElement>('.el-scroll').disabled).toBe(false);
  });

  it('selects an ancestor from the breadcrumbs', () => {
    const h = setup('<main><p id="x">Hi</p></main>');
    h.view.select(document.getElementById('x'));
    (h.$$('.el-crumb').find((c) => c.textContent === 'main') as HTMLElement).click();
    expect(h.view.selected).toBe(page.querySelector('main'));
  });

  it('scrolls a newly selected row fully into view, even near the end of the tree', () => {
    const h = setup('<div>' + '<i></i>'.repeat(150) + '<b id="last"></b></div>');
    const visible = () => {
      const row = h.$('.el-row.selected').getBoundingClientRect();
      const body = h.body.getBoundingClientRect();
      return row.top >= body.top && row.bottom <= body.bottom;
    };
    h.view.select(document.getElementById('last'));
    expect(visible()).toBe(true);
    h.view.select(page.querySelector('i'));
    expect(visible()).toBe(true);
  });

  it('scrolls back to a selected row that is just above the top of the tree', () => {
    const h = setup('<div>' + '<i></i>'.repeat(150) + '</div>');
    const target = page.querySelectorAll('i')[60] as Element;
    h.view.select(target);
    const row = h.$('.el-row.selected');
    // Scroll so the row is hidden just above the top edge.
    h.body.scrollTop += row.getBoundingClientRect().bottom - h.body.getBoundingClientRect().top + 10;
    expect(row.getBoundingClientRect().bottom).toBeLessThan(h.body.getBoundingClientRect().top);
    h.view.select(target);
    const rect = h.$('.el-row.selected').getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(h.body.getBoundingClientRect().top);
  });

  it('ignores body clicks outside the tree view', () => {
    const h = setup('<p>Hi</p>');
    h.view.select(page);
    h.tab('box');
    h.body.click();
    expect(h.view.selected).toBe(page);
  });
});

describe('detail views', () => {
  it('prompts for a selection when nothing is selected', () => {
    const h = setup();
    h.tab('styles');
    expect(h.body.textContent).toContain('Select an element in the tree');
  });

  it('remembers the chosen view, and ignores unknown saved views', () => {
    let h = setup('<p>Hi</p>');
    h.tab('computed');
    expect(h.fake.storage.getItem('onthego:tool:elements:view')).toBe('"computed"');
    destroyAllUi();
    h = setup('<p>Hi</p>', { before: (otg) => otg.settings('tool:elements').set('view', 'box') });
    expect(h.$('.el-view[aria-selected="true"]').dataset.view).toBe('box');
    destroyAllUi();
    h = setup('<p>Hi</p>', { before: (otg) => otg.settings('tool:elements').set('view', 'nope') });
    expect(h.$('.el-view[aria-selected="true"]').dataset.view).toBe('tree');
  });

  it('shows matched rules with overridden declarations struck through, and edits the inline style', () => {
    const h = setup('<style>#t { color: rgb(1, 2, 3) !important; margin: 0 } .t, em { margin: 4px }</style><p id="t" class="t" style="color: red; padding: 2px">x</p>');
    const t = document.getElementById('t') as HTMLElement;
    h.view.select(t);
    h.tab('styles');
    const decls = h.$$('.el-decl').map((d) => [d.textContent, d.classList.contains('overridden')]);
    expect(decls).toEqual([
      ['margin: 0px;', false],
      ['color: rgb(1, 2, 3) !important;', false],
      ['margin: 4px;', true]
    ]);
    expect(h.$('.el-decl .el-swatch')).toBeTruthy();
    expect(h.$$('.el-selector').map((s) => s.textContent)).toEqual(['#t', '.t, em']);
    expect(h.$$('.el-selector .dim').map((s) => s.textContent)).toEqual([', ', 'em']);

    const textarea = h.$<HTMLTextAreaElement>('.el-textarea');
    expect(textarea.value).toBe('color: red; padding: 2px');
    textarea.value = 'padding: 9px';
    textarea.dispatchEvent(new Event('input'));
    expect(t.getAttribute('style')).toBe('padding: 9px');
    textarea.value = '  ';
    textarea.dispatchEvent(new Event('input'));
    expect(t.hasAttribute('style')).toBe(false);
  });

  it('shows what ancestors pass down, with var() values resolved', () => {
    const h = setup(
      '<style>#inh-root { --ink: rgb(250, 250, 250); color: var(--ink); margin: 3px } #inh-mid { font-size: 20px; padding: 1px } ' +
      '#inh h1 { font-size: 30px }</style>' +
      '<div id="inh-root"><section id="inh-mid" style="letter-spacing: 1px; width: 10px"><div id="inh"><h1 id="inh-h">x</h1></div></section></div>'
    );
    h.view.select(document.getElementById('inh-h'));
    h.tab('styles');
    const titles = h.$$('.el-section-title').map((t) => t.textContent);
    expect(titles).toContain('Inherited from section#inh-mid');
    expect(titles).toContain('Inherited from div#inh-root');
    const sectionFor = (title: string) => h.$$('.el-section').find((s) => s.querySelector('.el-section-title')?.textContent === title) as HTMLElement;
    const mid = sectionFor('Inherited from section#inh-mid');
    // Only inherited properties are listed; the h1's own font-size wins over the ancestor's.
    const midDecls = Array.from(mid.querySelectorAll<HTMLElement>('.el-decl')).map((d) => [d.querySelector('.el-decl-text')?.textContent, d.classList.contains('overridden')]);
    expect(midDecls).toEqual([['letter-spacing: 1px;', false], ['font-size: 20px;', true]]);
    expect(mid.querySelector('.el-selector')?.textContent).toBe('style attribute');
    const root = sectionFor('Inherited from div#inh-root');
    expect(root.textContent).not.toContain('margin');
    expect(root.textContent).toContain('--ink: rgb(250, 250, 250);');
    const color = Array.from(root.querySelectorAll('.el-decl')).find((d) => d.textContent?.startsWith('color')) as HTMLElement;
    expect(color.classList.contains('overridden')).toBe(false);
    expect(color.querySelector('.el-resolved')?.textContent).toBe('↳ rgb(250, 250, 250)');
    expect(color.querySelector('.el-resolved .el-swatch')).toBeTruthy();
    // Inherited rules are editable like the element's own.
    (color.querySelector('.el-decl-toggle') as HTMLInputElement).click();
    expect(getComputedStyle(document.getElementById('inh-h') as Element).color).not.toBe('rgb(250, 250, 250)');
  });

  it("lists rules for the element's pseudo-elements", () => {
    const h = setup('<style>#ps::before { content: "a"; color: var(--missing, rgb(1, 1, 1)) } #ps:after { content: "b" } .other::before { content: "c" }</style><p id="ps">x</p>');
    h.view.select(document.getElementById('ps'));
    h.tab('styles');
    const titles = h.$$('.el-section-title').map((t) => t.textContent);
    expect(titles).toContain('Pseudo-element ::after');
    expect(titles).toContain('Pseudo-element ::before');
    expect(h.body.textContent).not.toContain('.other');
    const before = h.$$('.el-decl').find((d) => d.textContent?.startsWith('color')) as HTMLElement;
    expect(before.querySelector('.el-resolved')?.textContent).toBe('↳ rgb(1, 1, 1)');
  });

  // OnTheGo's own page stylesheet isn't numbered.
  const pageSheets = () => Array.from(document.styleSheets).filter((s) => !(s.ownerNode as Element).hasAttribute('data-onthego')).length;

  it('says where each computed value comes from', () => {
    const h = setup('<style>#org-p { color: rgb(9, 9, 9) } #org-c { margin: 2px }</style><div id="org-p"><p id="org-c" style="padding: 1px">x</p></div>');
    h.view.select(document.getElementById('org-c'));
    h.tab('computed');
    const filter = h.$<HTMLInputElement>('.el-filter');
    const originOf = (prop: string) => {
      filter.value = prop;
      filter.dispatchEvent(new Event('input'));
      const row = h.$$('.el-kv').find((r) => r.querySelector('.k')?.textContent === prop) as HTMLElement;
      return row.querySelector('.el-origin')?.textContent;
    };
    expect(originOf('color')).toBe('inherited from div#org-p · #org-p · <style> #' + pageSheets());
    expect(originOf('margin-top')).toMatch(/^#org-c · /);
    expect(originOf('padding-left')).toBe('style attribute');
    expect(originOf('display')).toBe('browser default');
  });

  it('turns rule declarations off and on', () => {
    const h = setup('<style>#tog { width: 30px; height: 10px } .tog { width: 20px }</style><p id="tog" class="tog">x</p>');
    const el = document.getElementById('tog') as HTMLElement;
    h.view.select(el);
    h.tab('styles');
    const toggle = () => h.$<HTMLInputElement>('.el-decl-toggle[aria-label="Turn off width"]');
    expect(h.$$('.el-decl.overridden').map((d) => d.textContent)).toEqual(['width: 20px;']);
    toggle().click();
    expect(getComputedStyle(el).width).toBe('20px');
    const off = h.$('.el-decl.disabled');
    expect(off.textContent).toBe('width: 30px;');
    expect(h.$$('.el-decl.overridden')).toEqual([]);
    expect(h.$$('.el-decl-toggle').map((t) => (t as HTMLInputElement).checked)).toEqual([false, true, true]);
    h.$<HTMLInputElement>('.el-decl-toggle[aria-label="Turn on width"]').click();
    expect(getComputedStyle(el).width).toBe('30px');
    expect(h.$$('.el-decl.disabled')).toEqual([]);
  });

  it('edits, adds, and deletes rule declarations', () => {
    const h = setup('<style>#ed { width: 30px }</style><p id="ed">x</p>');
    const el = document.getElementById('ed') as HTMLElement;
    h.view.select(el);
    h.tab('styles');
    h.$('.el-decl-text').click();
    let input = h.$<HTMLInputElement>('.el-decl-input');
    expect([input.value, h.ui.root.activeElement]).toEqual(['width: 30px', input]);
    input.value = 'width: 44px';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(getComputedStyle(el).width).toBe('44px');
    expect(h.$('.el-decl').textContent).toBe('width: 44px;');

    h.$('.el-rule-add').click();
    input = h.$<HTMLInputElement>('.el-decl-input');
    expect(input.getAttribute('aria-label')).toBe('New declaration');
    input.value = 'height: 12px';
    input.blur();
    expect(getComputedStyle(el).height).toBe('12px');

    // Escape leaves it alone; an empty new declaration adds nothing.
    h.$('.el-decl-text').click();
    input = h.$<HTMLInputElement>('.el-decl-input');
    input.value = 'width: 1px';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(getComputedStyle(el).width).toBe('44px');
    h.$('.el-rule-add').click();
    h.$<HTMLInputElement>('.el-decl-input').blur();
    expect(h.$$('.el-decl').map((d) => d.textContent)).toEqual(['width: 44px;', 'height: 12px;']);

    // Other keys type; Enter on a focused declaration opens it; clearing it deletes it.
    h.$('.el-decl-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(h.$$('.el-decl-input')).toEqual([]);
    h.$('.el-decl-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    input = h.$<HTMLInputElement>('.el-decl-input');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    input.value = '';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(h.$$('.el-decl').map((d) => d.textContent)).toEqual(['height: 12px;']);
  });

  it('says when the browser refuses an edit, once', () => {
    const h = setup('<style>#bad { width: 30px }</style><p id="bad">x</p>');
    h.view.select(document.getElementById('bad'));
    h.tab('styles');
    h.$('.el-decl-text').click();
    const input = h.$<HTMLInputElement>('.el-decl-input');
    input.value = 'width: blorp';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(h.$('.el-rule-error').textContent).toBe('Not applied: width: blorp');
    expect(h.$('.el-decl').textContent).toBe('width: 30px;');
    h.tab('styles');
    expect(h.$$('.el-rule-error')).toEqual([]);
  });

  it('hides and shows the selected element', () => {
    const h = setup('<p id="hid">x</p>');
    const el = document.getElementById('hid') as HTMLElement;
    h.view.select(el);
    h.tab('html');
    h.$('.el-hide').click();
    expect(getComputedStyle(el).visibility).toBe('hidden');
    expect([h.$('.el-hide').textContent, h.$('.el-hide').getAttribute('aria-pressed')]).toEqual(['Hidden', 'true']);
    h.$('.el-hide').click();
    expect(getComputedStyle(el).visibility).toBe('visible');
    expect(h.$('.el-hide').textContent).toBe('Hide');
  });

  it('deletes the selected element, selects its parent, and undoes the deletion', () => {
    const h = setup('<div id="box"><p id="del">x</p><p>y</p></div>');
    const el = document.getElementById('del') as HTMLElement;
    h.view.select(el);
    h.tab('html');
    h.$('.el-delete').click();
    expect(el.isConnected).toBe(false);
    expect(h.view.selected?.id).toBe('box');
    expect(h.$('.el-deleted').textContent).toBe('Deleted p#delUndo');
    h.$('.el-undo').click();
    expect(el.isConnected).toBe(true);
    expect(h.view.selected).toBe(el);
    expect(h.$$('.el-deleted')).toEqual([]);
    expect(document.getElementById('box')?.firstElementChild).toBe(el);
  });

  it('edits an element’s HTML and selects the replacement', () => {
    const h = setup('<div id="host"><p id="old" class="c">x</p></div>');
    h.view.select(document.getElementById('old'));
    h.tab('html');
    const textarea = h.$<HTMLTextAreaElement>('.el-html');
    const apply = h.$<HTMLButtonElement>('.el-apply');
    const revert = h.$<HTMLButtonElement>('.el-revert');
    expect([textarea.value, apply.disabled, revert.disabled]).toEqual(['<p id="old" class="c">x</p>', true, true]);
    textarea.value = '<p>changed</p>';
    textarea.dispatchEvent(new Event('input'));
    expect([apply.disabled, revert.disabled]).toEqual([false, false]);
    revert.click();
    expect([textarea.value, apply.disabled]).toEqual(['<p id="old" class="c">x</p>', true]);
    textarea.value = '<section id="new">new</section>';
    textarea.dispatchEvent(new Event('input'));
    apply.click();
    expect(document.getElementById('host')?.innerHTML).toBe('<section id="new">new</section>');
    expect(h.view.selected?.id).toBe('new');
    expect(h.$<HTMLTextAreaElement>('.el-html').value).toBe('<section id="new">new</section>');
  });

  it('edits the contents of <body>, and explains that <html> can’t be edited', () => {
    const h = setup('<p>x</p>');
    h.view.select(document.body);
    h.tab('html');
    expect(h.$('.el-section-title').textContent).toBe('Contents (body)');
    expect(h.$<HTMLButtonElement>('.el-delete').disabled).toBe(true);
    expect(h.$('.el-html').getAttribute('aria-label')).toBe('Inner HTML');
    h.view.select(document.documentElement);
    expect(h.body.textContent).toContain('can’t be edited as HTML');
  });

  it('shows rule conditions and notes when no rules match', () => {
    const h = setup('<style>@media (min-width: 1px) { #c { top: 1px } }</style><p id="c"></p><b id="none"></b>');
    h.view.select(document.getElementById('c'));
    h.tab('styles');
    expect(h.$('.el-cond').textContent).toBe('@media (min-width: 1px)');
    h.view.select(document.getElementById('none'));
    expect(h.body.textContent).toContain('No stylesheet rules match this element.');
  });

  it('reports stylesheets it could not read', () => {
    const h = setup('<p id="b"></p>');
    const blocked = { href: 'https://x.example/a.css', get cssRules(): never { throw new DOMException('no', 'SecurityError'); } };
    const two = [blocked, blocked];
    const spy = vi.spyOn(document, 'styleSheets', 'get').mockReturnValue(two as unknown as StyleSheetList);
    h.view.select(document.getElementById('b'));
    h.tab('styles');
    expect(h.body.textContent).toContain('2 stylesheets could not be read');
    spy.mockReturnValue([blocked] as unknown as StyleSheetList);
    h.tab('styles');
    expect(h.body.textContent).toContain('1 stylesheet could not be read');
  });

  it('shows common computed properties, all of them on request, and filters by name or value', () => {
    const h = setup('<p id="c" style="color: rgb(10, 20, 30); display: block">x</p>');
    h.view.select(document.getElementById('c'));
    h.tab('computed');
    const keys = () => h.$$('.el-kv .k').map((k) => k.textContent);
    expect(keys().every((k) => COMMON_PROPERTIES.includes(k as string))).toBe(true);
    expect(keys()).toContain('color');
    expect(h.$('.el-kv .el-swatch')).toBeTruthy();
    h.$('.el-showall').click();
    expect(keys().length).toBeGreaterThan(COMMON_PROPERTIES.length);
    expect(h.$$('.el-showall')).toHaveLength(0);

    const filter = h.$<HTMLInputElement>('.el-filter');
    filter.value = 'rgb(10, 20';
    filter.dispatchEvent(new Event('input'));
    expect(keys()).toContain('color');
    filter.value = 'zzz-nothing';
    filter.dispatchEvent(new Event('input'));
    expect(h.body.textContent).toContain('No matching properties.');
    // The filter survives a re-render.
    h.tab('box');
    h.tab('computed');
    expect(h.$<HTMLInputElement>('.el-filter').value).toBe('zzz-nothing');
  });

  it('draws the box model and lists layout facts', () => {
    const h = setup('<div style="position: relative"><p id="b" style="margin: 1px 2px 3px 4px; padding: 5px; border: 2px solid; width: 50px; height: 20px; box-sizing: content-box">x</p></div>');
    h.view.select(document.getElementById('b'));
    h.tab('box');
    const side = (layer: string, s: string) => h.$(`.el-layer.${layer} > .${s}`).textContent;
    expect([side('margin', 't'), side('margin', 'r'), side('margin', 'b'), side('margin', 'l')]).toEqual(['1', '2', '3', '4']);
    expect(side('border', 't')).toBe('2');
    expect(side('padding', 'l')).toBe('5');
    expect(h.$('.el-content').textContent).toBe('50 × 20');
    const facts = Object.fromEntries(h.$$('.el-kv').map((kv) => [kv.querySelector('.k')?.textContent, kv.querySelector('.v')?.textContent]));
    expect(facts.size).toBe('64 × 34');
    expect(facts.offsetParent).toBe('div');
    expect(facts['box-sizing']).toBe('content-box');
    expect(facts.position).toBe('static');
  });

  it('shows "none" for elements without an offsetParent, such as SVG', () => {
    const h = setup('<svg id="s" width="10" height="10"></svg>');
    h.view.select(document.getElementById('s'));
    h.tab('box');
    expect(h.body.textContent).toContain('offsetParentnone');
  });

  it('edits, removes, and adds attributes, and reports invalid names', () => {
    const h = setup('<p id="a" title="old">text</p>');
    const p = document.getElementById('a') as HTMLElement;
    h.view.select(p);
    h.tab('attrs');
    const input = h.$<HTMLInputElement>('input[aria-label="title"]');
    input.value = 'new';
    input.dispatchEvent(new Event('change'));
    expect(p.title).toBe('new');

    h.$('button[aria-label="Remove title"]').click();
    expect(p.hasAttribute('title')).toBe(false);
    expect(h.$$('.el-attr .name').map((n) => n.textContent)).toEqual(['id']);

    const name = h.$<HTMLInputElement>('input[aria-label="New attribute name"]');
    const value = h.$<HTMLInputElement>('input[aria-label="New attribute value"]');
    const add = h.$('.el-attr-add-btn');
    add.click();
    expect(p.attributes).toHaveLength(1);
    name.value = 'bad name';
    add.click();
    expect(h.$('.el-error').hidden).toBe(false);
    expect(h.$('.el-error').textContent).not.toBe('');
    name.value = ' data-x ';
    value.value = 'y';
    add.click();
    expect(p.dataset.x).toBe('y');
    expect(h.$('.el-error').hidden).toBe(true);
  });

  it('shows the error when editing an attribute fails', () => {
    const h = setup('<p id="a" title="t"></p>');
    const p = document.getElementById('a') as HTMLElement;
    h.view.select(p);
    h.tab('attrs');
    vi.spyOn(p, 'setAttribute').mockImplementation(() => {
      throw 'refused';
    });
    const input = h.$<HTMLInputElement>('input[aria-label="title"]');
    input.dispatchEvent(new Event('change'));
    expect(h.$('.el-error').textContent).toBe('refused');
  });

  it('edits text for elements whose only child is text', () => {
    const h = setup('<p id="a">hello</p><div id="b"></div>');
    h.view.select(document.getElementById('a'));
    h.tab('attrs');
    const text = h.$<HTMLTextAreaElement>('textarea[aria-label="Text content"]');
    text.value = 'bye';
    text.dispatchEvent(new Event('input'));
    expect(document.getElementById('a')?.textContent).toBe('bye');
    h.view.select(document.getElementById('b'));
    expect(h.$$('textarea')).toHaveLength(0);
    document.getElementById('b')?.removeAttribute('id');
    h.tab('attrs');
    expect(h.body.textContent).toContain('No attributes.');
  });

  it('notes when the selected element has left the document', () => {
    const h = setup('<p id="gone"></p>');
    const p = document.getElementById('gone') as HTMLElement;
    h.view.select(p);
    p.remove();
    h.tab('box');
    expect(h.body.textContent).toContain('no longer in the document');
  });
});

describe('page overlay', () => {
  it('outlines a newly selected element briefly, then leaves it uncovered', async () => {
    const h = setup('<p id="o" style="margin: 4px; padding: 3px; border: 2px solid; width: 40px">x</p>');
    const p = document.getElementById('o') as HTMLElement;
    h.view.select(p);
    await frame();
    await frame();
    const r = p.getBoundingClientRect();
    const content = h.overlay('content');
    expect(content.style.display).toBe('block');
    expect(parseFloat(content.style.left)).toBeCloseTo(r.left + 5);
    expect(parseFloat(content.style.width)).toBeCloseTo(40);
    expect(h.overlay('margin').style.borderTopWidth).toBe('4px');
    expect(h.overlay('label').textContent).toContain('p#o');

    const later = performance.now() + HIGHLIGHT_MS + 1;
    vi.spyOn(performance, 'now').mockReturnValue(later);
    await frame();
    await frame();
    expect(content.style.display).toBe('none');
    vi.mocked(performance.now).mockRestore();

    h.view.select(p);
    await frame();
    expect(content.style.display).toBe('block');
    h.ui.select('other');
    expect(content.style.display).toBe('none');
  });

  it('drops the highlight as soon as an editor in the panel takes focus', async () => {
    const h = setup('<p id="o" style="color: red">x</p>');
    h.view.select(document.getElementById('o'));
    h.tab('styles');
    await frame();
    expect(h.overlay('content').style.display).toBe('block');
    h.body.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await frame();
    await frame();
    expect(h.overlay('content').style.display).toBe('none');
  });

  it('highlights the element of the tree row under the mouse, but not on touch', async () => {
    const h = setup('<p>x</p>');
    const row = h.$$('.el-row').find((r) => r.textContent?.includes('id="page"')) as HTMLElement;
    row.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }));
    await frame();
    await frame();
    expect(h.overlay('content').style.display).toBe('none');
    row.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await frame();
    await frame();
    expect(h.overlay('content').style.display).toBe('block');
    expect(h.overlay('label').textContent).toContain('div#page');
    h.body.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    await frame();
    await frame();
    expect(h.overlay('content').style.display).toBe('none');
    // Outside the tree there are no rows to hover.
    h.tab('box');
    h.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await frame();
    expect(h.overlay('content').style.display).toBe('none');
  });

  it('hides when the selection is detached or the panel closes', async () => {
    const h = setup('<p id="o">x</p>');
    const p = document.getElementById('o') as HTMLElement;
    h.view.select(p);
    await frame();
    p.remove();
    await frame();
    expect(h.overlay('content').style.display).toBe('none');
    page.appendChild(p);
    await frame();
    expect(h.overlay('content').style.display).toBe('block');
    h.ui.close();
    h.view.hide();
    await frame();
    expect(h.overlay('content').style.display).toBe('none');
  });

  it('places the label below elements at the top of the viewport, and inside tall ones', async () => {
    const h = setup('<p id="top" style="position: fixed; top: 0; left: 0; margin: 0; height: 10px">x</p>' +
      '<p id="tall" style="position: fixed; top: 0; left: 0; margin: 0; height: 100vh; width: 100px">y</p>');
    h.view.select(document.getElementById('top'));
    await frame();
    await frame();
    expect(parseFloat(h.overlay('label').style.top)).toBeGreaterThanOrEqual(14);
    h.view.select(document.getElementById('tall'));
    await frame();
    await frame();
    expect(parseFloat(h.overlay('label').style.top)).toBe(4);
  });
});

describe('page buttons', () => {
  it('scrolls the selected element into the area above the panel and highlights it', async () => {
    const h = setup('<div style="height: 3000px"></div><p id="far" style="height: 20px">far</p><div style="height: 3000px"></div>');
    const far = document.getElementById('far') as HTMLElement;
    h.view.select(far);
    h.$('.el-scroll').click();
    const area = h.ui.visibleArea();
    const r = far.getBoundingClientRect();
    expect(r.top).toBeGreaterThanOrEqual(area.top);
    expect(r.bottom).toBeLessThanOrEqual(area.bottom);
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + HIGHLIGHT_MS + 1);
    await frame();
    await frame();
    expect(h.overlay('content').style.display).toBe('none');
    vi.mocked(performance.now).mockRestore();
    h.$('.el-scroll').click();
    await frame();
    await frame();
    expect(h.overlay('content').style.display).toBe('block');
  });

  it('does nothing for a detached element', () => {
    const h = setup('<p id="d"></p>');
    const p = document.getElementById('d') as HTMLElement;
    h.view.select(p);
    p.remove();
    const scrollBy = vi.spyOn(window, 'scrollBy');
    h.$('.el-scroll').click();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('logs the selection to the console as $0', () => {
    const h = setup('<p id="l"></p>');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    h.$('.el-log').click();
    expect(log).not.toHaveBeenCalled();
    const p = document.getElementById('l') as HTMLElement;
    h.view.select(p);
    delete window.$0;
    h.$('.el-log').click();
    expect(log).toHaveBeenCalledWith('$0 =', p);
    expect(window.$0).toBe(p);
  });
});

describe('pick mode', () => {
  const TARGET = '<button id="pick-me" style="position: fixed; top: 100px; left: 100px; width: 80px; height: 40px">Tap</button>';

  it('keeps the panel open, highlights what is under the pointer, and selects what is clicked', async () => {
    const h = setup(TARGET);
    const target = document.getElementById('pick-me') as HTMLElement;
    const pageClick = vi.fn();
    target.addEventListener('click', pageClick);
    h.$('.el-pick').click();
    expect(h.view.picking).toBe(true);
    expect(h.ui.isOpen()).toBe(true);
    expect(h.$('.el-pick').getAttribute('aria-pressed')).toBe('true');
    expect(h.ui.root.querySelector<HTMLElement>('.el-banner')?.style.display).toBe('flex');

    target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, ...center(target) }));
    await frame();
    await frame();
    expect(h.overlay('label').textContent).toContain('button#pick-me');

    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ...center(target) });
    target.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(pageClick).not.toHaveBeenCalled();
    expect(h.view.picking).toBe(false);
    expect(h.view.selected).toBe(target);
    expect(h.ui.isOpen()).toBe(true);
    expect(h.ui.root.querySelector<HTMLElement>('.el-banner')?.style.display).toBe('none');
  });

  it('picks with touch: tracks the finger and selects on release', () => {
    const h = setup(TARGET + '<p id="other" style="position: fixed; top: 300px; left: 10px">o</p>');
    const target = document.getElementById('pick-me') as HTMLElement;
    const other = document.getElementById('other') as HTMLElement;
    h.view.startPick();
    const touch = (el: Element) => [new Touch({ identifier: 1, target: el, ...center(el) })];
    const start = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: touch(other) });
    target.dispatchEvent(start);
    expect(start.defaultPrevented).toBe(true);
    target.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: touch(target) }));
    target.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [] }));
    target.dispatchEvent(new TouchEvent('touchcancel', { bubbles: true, cancelable: true }));
    expect(h.view.picking).toBe(true);
    target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true }));
    expect(h.view.selected).toBe(target);
  });

  it('keeps pointer and mouse presses from reaching the page', () => {
    const h = setup(TARGET);
    const target = document.getElementById('pick-me') as HTMLElement;
    const seen = vi.fn();
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) target.addEventListener(type, seen);
    h.view.startPick();
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) {
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    }
    expect(seen).not.toHaveBeenCalled();
    h.view.stopPick();
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('leaves OnTheGo controls working while picking', () => {
    const h = setup(TARGET);
    h.view.startPick();
    const cancel = h.ui.root.querySelector('.el-banner button') as HTMLButtonElement;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
    cancel.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(h.view.picking).toBe(false);
    expect(h.view.selected).toBeNull();
  });

  it('stops with Escape, the Pick button, switching tools, or closing the panel', () => {
    const h = setup(TARGET);
    h.view.startPick();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(h.view.picking).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(h.view.picking).toBe(false);

    h.view.startPick();
    h.view.startPick();
    h.$('.el-pick').click();
    expect(h.view.picking).toBe(false);

    h.view.startPick();
    h.ui.select('other');
    expect(h.view.picking).toBe(false);

    h.ui.select('elements');
    h.view.startPick();
    h.ui.close();
    expect(h.view.picking).toBe(false);
    expect(h.ui.root.querySelector<HTMLElement>('.el-banner')?.style.display).toBe('none');
  });

  it('expands the tree to the element under the finger and marks its row', async () => {
    const h = setup('<section><div><span id="deep" style="position: fixed; top: 200px; left: 20px; width: 40px; height: 20px">d</span></div></section>');
    const deep = document.getElementById('deep') as HTMLElement;
    expect(labels(h).some((l) => l?.includes('id="deep"'))).toBe(false);
    h.view.startPick();
    deep.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, ...center(deep) }));
    deep.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, ...center(deep) }));
    await wait(PICK_TREE_DELAY + 30);
    const row = h.$('.el-row.hovered');
    expect(row.textContent).toContain('id="deep"');
    expect(h.view.picking).toBe(true);
    // Stopping cancels a pending update.
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 1, clientY: 1 }));
    h.view.stopPick();
    await wait(PICK_TREE_DELAY + 30);
    expect(h.$('.el-row.hovered').textContent).toContain('id="deep"');
  });

  it('leaves the tree alone while picking from another view', async () => {
    const h = setup(TARGET);
    const target = document.getElementById('pick-me') as HTMLElement;
    h.tab('box');
    h.view.startPick();
    target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, ...center(target) }));
    await wait(PICK_TREE_DELAY + 30);
    expect(h.$$('.el-row')).toHaveLength(0);
  });

  it('opens the panel without changing the selection when empty space is clicked', () => {
    const h = setup(TARGET);
    const target = document.getElementById('pick-me') as HTMLElement;
    h.view.select(target);
    h.view.startPick();
    document.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: -10, clientY: -10 }));
    expect(h.view.selected).toBe(target);
    expect(h.ui.isOpen()).toBe(true);
  });
});

describe('elementAt', () => {
  it('finds elements inside open shadow roots and skips OnTheGo UI', () => {
    page.innerHTML = '<x-host style="position: fixed; top: 50px; left: 50px; display: block"></x-host>';
    const host = page.querySelector('x-host') as HTMLElement;
    host.attachShadow({ mode: 'open' }).innerHTML = '<b style="display: block; width: 30px; height: 30px">in</b>';
    const inner = host.shadowRoot?.querySelector('b') as HTMLElement;
    const { clientX, clientY } = center(inner);
    expect(elementAt(document, clientX, clientY, () => false)).toBe(inner);
    expect(elementAt(document, clientX, clientY, (n) => n === host)).toBeNull();
    expect(elementAt(document, -5, -5, () => false)).toBeNull();
  });

  it('stops at a shadow host whose shadow root has nothing at the point', () => {
    page.innerHTML = '<x-empty style="position: fixed; top: 50px; left: 50px; width: 30px; height: 30px; display: block"></x-empty>';
    const host = page.querySelector('x-empty') as HTMLElement;
    host.attachShadow({ mode: 'open' });
    expect(elementAt(document, 60, 60, () => false)).toBe(host);
  });
});

describe('live updates', () => {
  it('redraws after the page changes, and ignores its own UI', async () => {
    const h = setup('<p id="t"></p>');
    const p = document.getElementById('t') as HTMLElement;
    h.view.select(p);
    p.textContent = 'new';
    expect(labels(h)).not.toContain('<p id="t">new</p>  == $0');
    await wait(REFRESH_DELAY + 50);
    expect(labels(h)).toContain('<p id="t">new</p>  == $0');

    const renders = vi.spyOn(h.body, 'appendChild');
    h.ui.host.setAttribute('data-x', '1');
    document.body.appendChild(Object.assign(document.createElement('i'), { hidden: true })).setAttribute('data-onthego', '');
    await wait(REFRESH_DELAY + 50);
    expect(renders).not.toHaveBeenCalled();
  });

  it('does not redraw a view the user is typing in', async () => {
    const h = setup('<p id="t" title="a"></p>');
    const p = document.getElementById('t') as HTMLElement;
    h.view.select(p);
    h.tab('attrs');
    const input = h.$<HTMLInputElement>('input[aria-label="title"]');
    input.focus();
    p.setAttribute('title', 'changed');
    await wait(REFRESH_DELAY + 50);
    expect(h.$('input[aria-label="title"]')).toBe(input);
    input.blur();
    h.view.hide();
    h.view.show();
    expect(h.$<HTMLInputElement>('input[aria-label="title"]').value).toBe('changed');
  });

  it('only marks views stale while hidden, and redraws when shown', async () => {
    const h = setup('<p id="t"></p>');
    const p = document.getElementById('t') as HTMLElement;
    h.view.select(p);
    h.ui.select('other');
    p.textContent = 'new';
    await wait(REFRESH_DELAY + 50);
    expect(labels(h)).not.toContain('<p id="t">new</p>  == $0');
    h.ui.select('elements');
    expect(labels(h)).toContain('<p id="t">new</p>  == $0');
  });

  it('stops observing after destroy', async () => {
    const h = setup('<ul id="list"></ul>');
    h.view.destroy();
    const renders = vi.spyOn(h.body, 'appendChild');
    document.getElementById('list')?.appendChild(document.createElement('li'));
    await wait(REFRESH_DELAY + 50);
    expect(renders).not.toHaveBeenCalled();
  });
});

describe('selection while hidden', () => {
  it('renders the selection when the panel opens', () => {
    const h = setup('<p id="s"></p>', { open: false });
    h.ui.open('other');
    h.ui.select('elements');
    h.ui.select('other');
    h.view.select(document.getElementById('s'));
    expect(h.$$('.el-row.selected')).toHaveLength(0);
    h.ui.select('elements');
    expect(h.$('.el-row.selected').textContent).toContain('id="s"');
  });
});
