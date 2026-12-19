import { append, h, safe, span, truncate } from '../../../src/shared/dom.ts';

describe('h', () => {
  it('sets classes, text, styles, attributes and listeners', () => {
    const onclick = vi.fn();
    const el = h('button', {
      class: 'btn primary',
      style: { color: 'red' },
      'aria-label': 'Go',
      'data-flag': true,
      hidden: false,
      title: null,
      onclick
    });
    expect(el.className).toBe('btn primary');
    expect(el.style.color).toBe('red');
    expect(el.getAttribute('aria-label')).toBe('Go');
    expect(el.getAttribute('data-flag')).toBe('');
    expect(el.hasAttribute('hidden')).toBe(false);
    expect(el.hasAttribute('title')).toBe(false);
    el.click();
    expect(onclick).toHaveBeenCalledOnce();
  });

  it('uses text for textContent and accepts mixed children', () => {
    expect(h('p', { text: 'hello' }).textContent).toBe('hello');
    const el = h('p', null, ['a', 1, null, false, undefined, span('x', 'b')]);
    expect(el.textContent).toBe('a1b');
    expect(h('p', null, 'only').textContent).toBe('only');
    expect(h('p').childNodes).toHaveLength(0);
  });

  it('stringifies non-string attribute values', () => {
    expect(h('div', { 'data-n': 3 }).getAttribute('data-n')).toBe('3');
  });
});

describe('helpers', () => {
  it('append ignores empty children and returns the parent', () => {
    const parent = document.createElement('div');
    expect(append(parent, null)).toBe(parent);
    expect(append(parent, false)).toBe(parent);
    append(parent, 'x');
    expect(parent.textContent).toBe('x');
  });

  it('span sets class and text', () => {
    const el = span('k', 'v');
    expect([el.tagName, el.className, el.textContent]).toEqual(['SPAN', 'k', 'v']);
  });

  it('truncate adds an ellipsis only past the limit', () => {
    expect(truncate('abc', 3)).toBe('abc');
    expect(truncate('abcd', 3)).toBe('abc…');
  });

  it('safe returns the fallback when the function throws', () => {
    expect(safe(() => 1, 2)).toBe(1);
    expect(
      safe(() => {
        throw new Error('x');
      }, 2)
    ).toBe(2);
  });
});
