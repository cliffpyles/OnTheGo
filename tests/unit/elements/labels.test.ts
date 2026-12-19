import { ancestors, colorSwatch, fmt, px, shortLabel } from '../../../src/tools/elements/labels.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('shortLabel', () => {
  it('shows tag, id, and up to two classes', () => {
    const el = document.createElement('DIV');
    expect(shortLabel(el)).toBe('div');
    el.id = 'app';
    el.className = '  card  main ';
    expect(shortLabel(el)).toBe('div#app.card.main');
    el.className = 'a b c';
    expect(shortLabel(el)).toBe('div#app.a.b…');
  });

  it('reads the class attribute of SVG elements', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    expect(shortLabel(svg)).toBe('svg.icon');
  });

  it('is empty for non-elements', () => {
    expect(shortLabel(null)).toBe('');
    expect(shortLabel(document.createTextNode('x') as unknown as Element)).toBe('');
  });
});

describe('ancestors', () => {
  it('lists elements from the root down, crossing shadow roots', () => {
    document.body.innerHTML = '<main><div id="host"></div></main>';
    const host = document.getElementById('host') as HTMLElement;
    const inner = document.createElement('b');
    host.attachShadow({ mode: 'open' }).appendChild(document.createElement('p')).appendChild(inner);
    expect(ancestors(inner).map((el) => el.tagName.toLowerCase())).toEqual(['html', 'body', 'main', 'div', 'p', 'b']);
  });

  it('stops at a detached subtree', () => {
    const outer = document.createElement('section');
    const inner = outer.appendChild(document.createElement('span'));
    expect(ancestors(inner)).toEqual([outer, inner]);
  });

  it('stops at a fragment that is not a shadow root', () => {
    const frag = document.createDocumentFragment();
    const el = frag.appendChild(document.createElement('i'));
    expect(ancestors(el)).toEqual([el]);
  });
});

describe('colorSwatch', () => {
  it.each(['#fff', '#11223344', 'rgb(0, 0, 0)', 'rgba(0,0,0,.5)', 'hsl(0 0% 0%)', 'oklch(70% 0.1 200)', 'color(srgb 1 0 0)', '  #abc'])(
    'shows a swatch for %s',
    (value) => {
      const swatch = colorSwatch(value);
      expect(swatch?.className).toBe('el-swatch');
      expect(swatch?.style.background).not.toBe('');
    }
  );

  it.each(['red', 'transparent', '10px', 'url(#a)', '#zz', ''])('shows no swatch for %s', (value) => {
    expect(colorSwatch(value)).toBeNull();
  });
});

describe('px and fmt', () => {
  it('parses lengths, treating anything else as zero', () => {
    expect(px('12.5px')).toBe(12.5);
    expect(px('-3px')).toBe(-3);
    expect(px('auto')).toBe(0);
    expect(px('')).toBe(0);
  });

  it('rounds to two decimals and shows zero as a dash', () => {
    expect(fmt(10)).toBe('10');
    expect(fmt(10.456)).toBe('10.46');
    expect(fmt(0)).toBe('–');
    expect(fmt(0.001)).toBe('–');
    expect(fmt(-4)).toBe('-4');
  });
});
