import {
  clampHeight,
  clampLauncher,
  DEFAULT_LAUNCHER_POSITION,
  keyboardOffset,
  reservedPadding,
  sheetHeight,
  isEditable,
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

describe('sheetHeight', () => {
  it('builds a clamped share of the viewport', () => {
    expect(sheetHeight(0.5, 'dvh')).toBe('clamp(min(160px, 100dvh), 50dvh, calc(100dvh - 8px))');
    expect(sheetHeight(0.333, 'vh')).toBe('clamp(min(160px, 100vh), 33.3vh, calc(100vh - 8px))');
  });
});

describe('reservedPadding', () => {
  it("adds the sheet's height to the page's own padding", () => {
    expect(reservedPadding('0px', 300.4)).toBe('300px');
    expect(reservedPadding('', 10)).toBe('10px');
    expect(reservedPadding(' 0 ', 10)).toBe('10px');
    expect(reservedPadding('12px', 300)).toBe('calc(12px + 300px)');
    expect(reservedPadding('1em', -5)).toBe('calc(1em + 0px)');
  });
});

describe('isEditable', () => {
  it('recognises fields that open the keyboard', () => {
    const make = (tag: string, type?: string) => {
      const el = document.createElement(tag);
      if (type) (el as HTMLInputElement).type = type;
      return el;
    };
    expect(isEditable(make('textarea'))).toBe(true);
    expect(isEditable(make('input'))).toBe(true);
    expect(isEditable(make('input', 'search'))).toBe(true);
    expect(isEditable(make('input', 'checkbox'))).toBe(false);
    expect(isEditable(make('button'))).toBe(false);
    const editable = make('div');
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    expect(isEditable(editable)).toBe(true);
    expect(isEditable(null)).toBe(false);
  });
});
