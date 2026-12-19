import { CHILD_LIMIT, createTree, INLINE_TEXT_LIMIT, type DomTree } from '../../../src/tools/elements/tree.ts';

let own: Set<Node>;
let tree: DomTree;
let rendered: HTMLElement;

function isOwn(node: unknown): boolean {
  return own.has(node as Node);
}

function render(selected: Element | null = null): HTMLElement {
  rendered = tree.render(selected);
  return rendered;
}

const labelOf = (row: Element) => row.querySelector('.el-label')?.textContent ?? '';
const rowTexts = () => Array.from(rendered.querySelectorAll('.el-row')).map(labelOf);

function rowFor(text: string): HTMLElement {
  const row = Array.from(rendered.querySelectorAll<HTMLElement>('.el-row')).find((r) => labelOf(r).startsWith(text));
  if (!row) throw new Error('No row starting with ' + text + ' in\n' + rowTexts().join('\n'));
  return row;
}

beforeEach(() => {
  own = new Set();
  tree = createTree(document, isOwn);
  tree.expand(document.documentElement);
  tree.expand(document.body);
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('rendering', () => {
  it('shows the document with html and body expanded and head collapsed', () => {
    document.head.innerHTML = '<title>T</title>';
    document.body.innerHTML = '<main id="m" class="a"><p>Hi</p></main>';
    render();
    expect(rowTexts()).toEqual(['<html>', '<head>…</head>', '<body>', '<main id="m" class="a">…</main>']);
    expect(rendered.getAttribute('role')).toBe('tree');
    expect(rowFor('<head>').getAttribute('aria-expanded')).toBe('false');
    expect(rowFor('<body>').getAttribute('aria-expanded')).toBe('true');
    expect(rowFor('<body>').querySelector('.el-caret')?.classList.contains('open')).toBe(true);
  });

  it('indents rows by depth', () => {
    document.body.innerHTML = '<div></div>';
    render();
    expect(rowFor('<div>').style.paddingLeft).toBe('24px');
  });

  it('puts short text on one line and long text on its own row', () => {
    const long = 'x'.repeat(INLINE_TEXT_LIMIT + 1);
    document.body.innerHTML = `<b>  short  </b><i>${long}</i>`;
    render();
    expect(labelOf(rowFor('<b>'))).toBe('<b>short</b>');
    expect(rowFor('<b>').querySelector('.el-caret')?.textContent).toBe('');
    expect(labelOf(rowFor('<i>'))).toBe('<i>…</i>');
  });

  it('closes empty elements, and leaves void HTML elements unclosed', () => {
    document.body.innerHTML = '<span></span><br><svg></svg>';
    const svg = document.querySelector('svg') as SVGSVGElement;
    // An <img> in the SVG namespace is not a void element.
    svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'img'));
    tree.expand(svg);
    render();
    expect(rowTexts().slice(3)).toEqual(['<span></span>', '<br>', '<svg>', '<img></img>']);
  });

  it('shows attributes, quoting and truncating values, and bare boolean attributes', () => {
    document.body.innerHTML = `<input disabled data-x="${'v'.repeat(130)}">`;
    render();
    const row = rowFor('<input');
    expect(row.querySelector('.v-attr')?.textContent).toBe('disabled');
    expect(labelOf(row)).toContain(' disabled data-x="' + 'v'.repeat(120) + '…"');
  });

  it('shows text and comment nodes, skipping whitespace-only text', () => {
    document.body.innerHTML = '\n  <!-- note -->\n  text here  <div></div>';
    render();
    expect(rowTexts().slice(3)).toEqual(['<!-- note -->', '"text here"', '<div></div>']);
  });

  it('marks the selected element', () => {
    document.body.innerHTML = '<p id="x">Hi</p>';
    render(document.getElementById('x'));
    const row = rowFor('<p');
    expect(row.classList.contains('selected')).toBe(true);
    expect(row.querySelector('.el-sel-marker')?.textContent).toBe('  == $0');
  });

  it('hides OnTheGo nodes', () => {
    document.body.innerHTML = '<div id="page"></div><div id="ours"></div>';
    own.add(document.getElementById('ours') as Node);
    render();
    expect(rowTexts().filter((t) => t.includes('ours'))).toEqual([]);
  });

  it('shows open shadow roots as expandable children', () => {
    document.body.innerHTML = '<x-card></x-card>';
    const host = document.querySelector('x-card') as HTMLElement;
    host.attachShadow({ mode: 'open' }).innerHTML = '<slot></slot>';
    render();
    expect(labelOf(rowFor('<x-card>'))).toBe('<x-card>…</x-card>');
    tree.expand(host);
    render();
    expect(rowFor('#shadow-root')).toBeTruthy();
    expect(rowTexts()).not.toContain('<slot></slot>');
    tree.click(rowFor('#shadow-root'));
    render();
    expect(rowTexts()).toContain('<slot></slot>');
  });

  it('does not show the shadow root of OnTheGo hosts', () => {
    document.body.innerHTML = '<x-ours></x-ours>';
    const host = document.querySelector('x-ours') as HTMLElement;
    host.attachShadow({ mode: 'open' }).innerHTML = '<b></b>';
    own.add(host);
    render();
    expect(rowTexts().join()).not.toContain('shadow');
  });
});

describe('clicking rows', () => {
  it('toggles an element from its caret', () => {
    document.body.innerHTML = '<ul><li>a</li></ul>';
    render();
    const caret = rowFor('<ul>').querySelector('.el-caret') as Element;
    expect(tree.click(caret)).toEqual({ type: 'render' });
    render();
    expect(rowTexts()).toContain('<li>a</li>');
    expect(labelOf(rowFor('<ul>'))).toBe('<ul>');
    tree.click(rowFor('<ul>').querySelector('.el-caret') as Element);
    render();
    expect(rowTexts()).not.toContain('<li>a</li>');
  });

  it('selects an element from its label, and the parent of a text or comment node', () => {
    document.body.innerHTML = '<p id="p">long enough text that it gets its own row ' + 'y'.repeat(80) + '<!--c--></p>';
    const p = document.getElementById('p') as HTMLElement;
    render();
    expect(tree.click(rowFor('<p').querySelector('.el-label') as Element)).toEqual({ type: 'select', element: p });
    tree.expand(p);
    render();
    expect(tree.click(rowFor('"long'))).toEqual({ type: 'select', element: p });
    expect(tree.click(rowFor('<!--c-->'))).toEqual({ type: 'select', element: p });
  });

  it('selects from the empty caret of a leaf', () => {
    document.body.innerHTML = '<hr>';
    render();
    const caret = rowFor('<hr>').querySelector('.el-caret') as Element;
    expect(tree.click(caret)).toEqual({ type: 'select', element: document.querySelector('hr') });
  });

  it('ignores clicks outside rows and on rows it did not build', () => {
    render();
    expect(tree.click(rendered)).toBeNull();
    const stray = document.createElement('div');
    stray.className = 'el-row';
    expect(tree.click(stray)).toBeNull();
  });

  it('ignores text nodes without a parent element', () => {
    document.body.innerHTML = '<x-a></x-a>';
    const host = document.querySelector('x-a') as HTMLElement;
    host.attachShadow({ mode: 'open' }).textContent = 'shadow text';
    tree.expand(host);
    tree.expand(host.shadowRoot as ShadowRoot);
    render();
    expect(tree.click(rowFor('"shadow text"'))).toBeNull();
  });
});

describe('large child lists', () => {
  it(`shows ${CHILD_LIMIT} children at a time`, () => {
    document.body.innerHTML = '<i></i>'.repeat(CHILD_LIMIT * 2 + 5);
    render();
    expect(rendered.querySelectorAll('.el-row')).toHaveLength(3 + CHILD_LIMIT + 1);
    const more = () => rendered.querySelector('.el-more')?.closest('.el-row') as Element;
    expect(labelOf(more())).toBe(`Show ${CHILD_LIMIT} more of ${CHILD_LIMIT + 5}`);
    expect(tree.click(more())).toEqual({ type: 'render' });
    render();
    expect(labelOf(more())).toBe('Show 5 more of 5');
    tree.click(more());
    render();
    expect(rendered.querySelector('.el-more')).toBeNull();
    expect(rendered.querySelectorAll('.el-row')).toHaveLength(3 + CHILD_LIMIT * 2 + 5);
  });
});

describe('reveal', () => {
  it('expands every ancestor, across shadow roots', () => {
    document.body.innerHTML = '<section><div id="host"></div></section>';
    const host = document.getElementById('host') as HTMLElement;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<article><em>deep</em></article>';
    const em = shadow.querySelector('em') as HTMLElement;
    tree.reveal(em);
    for (const node of [shadow.querySelector('article'), shadow, host, document.querySelector('section'), document.body]) {
      expect(tree.isExpanded(node as Node)).toBe(true);
    }
    expect(tree.isExpanded(em)).toBe(false);
    render(em);
    expect(rowFor('<em>').classList.contains('selected')).toBe(true);
  });
});
