import { parseDeclarations } from '../../../src/tools/elements/css.ts';
import { declarationText, editDeclaration, setDeclarationEnabled, withDisabled } from '../../../src/tools/elements/edit.ts';

function styleOf(cssText: string): CSSStyleDeclaration {
  const el = document.createElement('div');
  el.style.cssText = cssText;
  return el.style;
}
const decls = (style: CSSStyleDeclaration) => parseDeclarations(style.cssText);
const shown = (style: CSSStyleDeclaration) => withDisabled(style, decls(style)).map((d) => (d.disabled ? '-' : '') + d.prop);

describe('setDeclarationEnabled', () => {
  it('removes a declaration and shows it again in its place, then puts it back', () => {
    const style = styleOf('color: red; margin: 0px; padding: 1px !important');
    const [color, margin, padding] = decls(style);
    setDeclarationEnabled(style, margin!, false);
    expect(style.getPropertyValue('margin')).toBe('');
    expect(shown(style)).toEqual(['color', '-margin', 'padding']);
    setDeclarationEnabled(style, padding!, false);
    setDeclarationEnabled(style, color!, false);
    expect(shown(style)).toEqual(['-color', '-margin', '-padding']);
    setDeclarationEnabled(style, padding!, true);
    expect(style.getPropertyPriority('padding')).toBe('important');
    setDeclarationEnabled(style, margin!, true);
    expect(shown(style)).toEqual(['-color', 'padding', 'margin']);
  });

  it('turns a declaration off only once', () => {
    const style = styleOf('color: red');
    const [color] = decls(style);
    setDeclarationEnabled(style, color!, false);
    setDeclarationEnabled(style, color!, false);
    expect(shown(style)).toEqual(['-color']);
  });

  it('turns on a declaration that was never off', () => {
    const style = styleOf('');
    setDeclarationEnabled(style, { prop: 'color', value: 'blue', important: false }, true);
    expect(style.getPropertyValue('color')).toBe('blue');
  });
});

describe('editDeclaration', () => {
  it('changes, renames, splits, and deletes declarations', () => {
    const style = styleOf('color: red; margin: 0px');
    const [color, margin] = decls(style);
    expect(editDeclaration(style, color!, 'color: blue !important')).toEqual({ rejected: [] });
    expect([style.getPropertyValue('color'), style.getPropertyPriority('color')]).toEqual(['blue', 'important']);
    editDeclaration(style, margin!, 'padding: 2px; top: 1px');
    expect(style.getPropertyValue('margin')).toBe('');
    expect([style.getPropertyValue('padding'), style.getPropertyValue('top')]).toEqual(['2px', '1px']);
    editDeclaration(style, { prop: 'top', value: '1px', important: false }, '  ');
    expect(style.getPropertyValue('top')).toBe('');
  });

  it('adds declarations', () => {
    const style = styleOf('');
    expect(editDeclaration(style, null, 'width: 5px')).toEqual({ rejected: [] });
    expect(style.getPropertyValue('width')).toBe('5px');
  });

  it('keeps the old declaration when the browser refuses the new one', () => {
    const style = styleOf('width: 5px');
    const [width] = decls(style);
    expect(editDeclaration(style, width!, 'width: blorp')).toEqual({ rejected: ['width: blorp'] });
    expect(style.getPropertyValue('width')).toBe('5px');
    expect(editDeclaration(style, width!, 'wdith 6px')).toEqual({ rejected: ['wdith 6px'] });
    expect(style.getPropertyValue('width')).toBe('5px');
  });

  it('reports refused declarations among accepted ones', () => {
    const style = styleOf('');
    expect(editDeclaration(style, null, 'width: 1px; height: nope')).toEqual({ rejected: ['height: nope'] });
    expect(style.getPropertyValue('width')).toBe('1px');
  });

  it('turns an edited declaration back on, or leaves it off when the edit is refused', () => {
    const style = styleOf('width: 5px; height: 2px');
    const [width, height] = decls(style);
    setDeclarationEnabled(style, width!, false);
    setDeclarationEnabled(style, height!, false);
    editDeclaration(style, { ...width!, disabled: true }, 'width: 7px');
    expect(style.getPropertyValue('width')).toBe('7px');
    editDeclaration(style, { ...height!, disabled: true }, 'height: bad');
    expect(style.getPropertyValue('height')).toBe('');
    expect(shown(style)).toContain('-height');
  });
});

describe('declarationText', () => {
  it('writes a declaration as text', () => {
    expect(declarationText({ prop: 'color', value: 'red', important: true })).toBe('color: red !important');
    expect(declarationText({ prop: 'top', value: '0', important: false })).toBe('top: 0');
  });
});
