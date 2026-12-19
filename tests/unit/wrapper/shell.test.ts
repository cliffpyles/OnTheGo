import { clampHeight, clampLauncher, keyboardOffset, LAUNCHER_SIZE, MIN_SHEET_HEIGHT, parseOpen } from '../../../src/wrapper/shell.ts';

describe('clampHeight', () => {
  it('keeps the sheet between the minimum and just under the viewport', () => {
    expect(clampHeight(400, 800)).toBe(400);
    expect(clampHeight(50, 800)).toBe(MIN_SHEET_HEIGHT);
    expect(clampHeight(2000, 800)).toBe(792);
  });

  it('fills a viewport shorter than the minimum', () => {
    expect(clampHeight(50, 120)).toBe(120);
  });
});

describe('clampLauncher', () => {
  it('keeps the button inside the viewport', () => {
    expect(clampLauncher({ right: -10, bottom: 5000 }, 390, 844)).toEqual({ right: 0, bottom: 844 - LAUNCHER_SIZE });
    expect(clampLauncher({ right: 20, bottom: 30 }, 390, 844)).toEqual({ right: 20, bottom: 30 });
    expect(clampLauncher({ right: 20, bottom: 30 }, 10, 10)).toEqual({ right: 0, bottom: 0 });
  });
});

describe('keyboardOffset', () => {
  it('is the part of the layout viewport the visual viewport no longer covers', () => {
    expect(keyboardOffset(800, { height: 500, offsetTop: 0 })).toBe(300);
    expect(keyboardOffset(800, { height: 500, offsetTop: 100 })).toBe(200);
    expect(keyboardOffset(800, { height: 900, offsetTop: 0 })).toBe(0);
    expect(keyboardOffset(800, null)).toBe(0);
  });
});

describe('parseOpen', () => {
  it.each([
    [undefined, null],
    ['0', null],
    ['off', null],
    ['', true],
    ['1', true],
    ['TRUE', true],
    ['yes', true],
    [' Elements ', 'elements']
  ])('parses %j as %j', (input, expected) => {
    expect(parseOpen(input)).toBe(expected);
  });
});
