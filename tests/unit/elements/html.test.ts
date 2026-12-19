import {
  applyHtml, canDelete, deleteElement, htmlMode, htmlText, isHidden, restoreElement, toggleHidden
} from '../../../src/tools/elements/html.ts';

const notOwn = () => false;

beforeEach(() => {
  document.body.innerHTML = '<main id="m"><p id="a">A</p><p id="b">B</p></main>';
});

const $ = (id: string) => document.getElementById(id) as HTMLElement;

describe('toggleHidden', () => {
  it('hides with visibility and restores what was there', () => {
    const a = $('a');
    expect(toggleHidden(a)).toBe(true);
    expect([isHidden(a), a.style.getPropertyValue('visibility'), a.style.getPropertyPriority('visibility')]).toEqual([true, 'hidden', 'important']);
    expect(toggleHidden(a)).toBe(false);
    expect([isHidden(a), a.hasAttribute('style')]).toEqual([false, false]);

    const b = $('b');
    b.setAttribute('style', 'visibility: collapse; color: red');
    toggleHidden(b);
    toggleHidden(b);
    expect(b.style.getPropertyValue('visibility')).toBe('collapse');
    expect(b.style.color).toBe('red');
  });

  it('does nothing to elements without a style', () => {
    const el = document.createElementNS('urn:x', 'thing');
    expect(toggleHidden(el)).toBe(false);
    expect(isHidden(el)).toBe(false);
  });
});

describe('deleting', () => {
  it('removes an element and puts it back in place', () => {
    const deleted = deleteElement($('a'));
    expect($('m').innerHTML).toBe('<p id="b">B</p>');
    restoreElement(deleted);
    expect($('m').innerHTML).toBe('<p id="a">A</p><p id="b">B</p>');
  });

  it('puts it at the end when its old neighbour is gone', () => {
    const deleted = deleteElement($('a'));
    $('b').remove();
    $('m').appendChild(document.createElement('hr'));
    restoreElement(deleted);
    expect($('m').innerHTML).toBe('<hr><p id="a">A</p>');
  });

  it('refuses <html>, <head>, <body>, and detached elements', () => {
    expect([document.documentElement, document.head, document.body, document.createElement('p'), $('a')].map(canDelete))
      .toEqual([false, false, false, false, true]);
  });
});

describe('htmlMode and htmlText', () => {
  it('edits whole elements, but only the contents of <head>, <body>, and detached elements', () => {
    expect([document.documentElement, document.head, document.body, document.createElement('p'), $('a')].map(htmlMode))
      .toEqual([null, 'inner', 'inner', 'inner', 'outer']);
  });

  it('leaves OnTheGo’s nodes out of the contents', () => {
    document.body.innerHTML = '<p>1 &amp; 2&nbsp;&lt;3&gt;</p>text &amp; <!--note--><div id="own"></div>';
    const own = $('own');
    expect(htmlText(document.body, 'inner', (n) => n === own)).toBe('<p>1 &amp; 2&nbsp;&lt;3&gt;</p>text &amp; <!--note-->');
    expect(htmlText(document.body.firstElementChild as Element, 'outer', notOwn)).toBe('<p>1 &amp; 2&nbsp;&lt;3&gt;</p>');
  });
});

describe('applyHtml', () => {
  it('replaces an element and returns the first new one', () => {
    const next = applyHtml($('a'), 'outer', 'x<b id="n">N</b><i>I</i>', notOwn);
    expect(next).toBe($('n'));
    expect($('m').innerHTML).toBe('x<b id="n">N</b><i>I</i><p id="b">B</p>');
  });

  it('returns the parent when the new markup has no elements', () => {
    expect(applyHtml($('a'), 'outer', 'just text', notOwn)).toBe($('m'));
    const orphan = document.createDocumentFragment();
    const lone = document.createElement('p');
    orphan.appendChild(lone);
    expect(applyHtml(lone, 'outer', '', notOwn)).toBe(document.documentElement);
  });

  it('replaces only the contents in inner mode, keeping OnTheGo’s nodes', () => {
    document.body.innerHTML = '<p>old</p><div id="own"></div>';
    const own = $('own');
    expect(applyHtml(document.body, 'inner', '<h1>new</h1>', (n) => n === own)).toBe(document.body);
    expect(document.body.innerHTML).toBe('<div id="own"></div><h1>new</h1>');
  });

  it('doesn’t run scripts in the new markup', () => {
    (globalThis as Record<string, unknown>).__ran = false;
    applyHtml($('a'), 'outer', '<script>globalThis.__ran = true</script><img src="x" onerror="globalThis.__ran = true">', notOwn);
    expect((globalThis as Record<string, unknown>).__ran).toBe(false);
  });
});
