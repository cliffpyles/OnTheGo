import {
  clampHeight,
  clampLauncher,
  DEFAULT_LAUNCHER_POSITION,
  keyboardOffset,
  LAUNCHER_SIZE,
  MIN_SHEET_HEIGHT,
  parseOpen,
  savedLauncherPosition
} from '../../../src/wrapper/shell.ts';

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

describe('savedLauncherPosition', () => {
  it('starts at the bottom-left corner', () => {
    expect(DEFAULT_LAUNCHER_POSITION).toEqual({ left: 16, bottom: 16 });
    for (const saved of [null, undefined, 'x', {}, { left: 1 }, { bottom: 2 }, { left: 'a', bottom: 2 }]) {
      expect(savedLauncherPosition(saved, 390)).toEqual({ left: 16, bottom: 16 });
    }
  });

  it('keeps a saved position, converting one measured from the right edge', () => {
    expect(savedLauncherPosition({ left: 40, bottom: 50 }, 390)).toEqual({ left: 40, bottom: 50 });
    expect(savedLauncherPosition({ right: 16, bottom: 16 }, 390)).toEqual({ left: 390 - LAUNCHER_SIZE - 16, bottom: 16 });
  });
});

describe('clampLauncher', () => {
  it('keeps the button inside the viewport', () => {
    expect(clampLauncher({ left: -10, bottom: 5000 }, 390, 844)).toEqual({ left: 0, bottom: 844 - LAUNCHER_SIZE });
    expect(clampLauncher({ left: 20, bottom: 30 }, 390, 844)).toEqual({ left: 20, bottom: 30 });
    expect(clampLauncher({ left: 20, bottom: 30 }, 10, 10)).toEqual({ left: 0, bottom: 0 });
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
