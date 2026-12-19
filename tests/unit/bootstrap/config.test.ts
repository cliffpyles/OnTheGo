import { ALL_TOOLS, fileUrl, isOff, parseTools, readConfig, resolveBase } from '../../../src/bootstrap/config.ts';
import { entries } from '../../../scripts/entries.ts';

const PAGE = 'https://cdpn.io/user/debug/abc?x=1';

describe('readConfig', () => {
  it('reads otg.* parameters from the script URL with the prefix removed', () => {
    expect(readConfig('https://host/otg/bootstrap.js?otg.tools=console,elements&otg.open=1', '')).toEqual({
      tools: 'console,elements',
      open: '1'
    });
  });

  it('ignores parameters without the otg. prefix on both URLs', () => {
    const config = readConfig('https://host/bootstrap.js?tools=console&v=3', '?open=1&tools=x');
    expect(config).toEqual({});
  });

  it('lets page URL values override script URL values', () => {
    const config = readConfig('https://host/bootstrap.js?otg.tools=console&otg.open=0', '?otg.open=elements');
    expect(config).toEqual({ tools: 'console', open: 'elements' });
  });

  it('keeps dotted names after the prefix (otg.src.<name>)', () => {
    expect(readConfig('', '?otg.src.console=https%3A%2F%2Fcdn%2Fc.js')).toEqual({
      'src.console': 'https://cdn/c.js'
    });
  });

  it('survives a missing or malformed script URL', () => {
    expect(readConfig('', '?otg.open=1')).toEqual({ open: '1' });
    expect(readConfig('not a url', '?otg.open=1')).toEqual({ open: '1' });
  });
});

describe('resolveBase', () => {
  it("defaults to the bootstrap script's directory, dropping its query string", () => {
    expect(resolveBase({}, 'https://cdn.example/gh/u/r@v1.2.3/dist/bootstrap.js?otg.tools=a', PAGE)).toBe(
      'https://cdn.example/gh/u/r@v1.2.3/dist/'
    );
  });

  it('prefers the base parameter and adds a missing trailing slash', () => {
    expect(resolveBase({ base: 'https://files.example/otg' }, 'https://cdn/x/bootstrap.js', PAGE)).toBe(
      'https://files.example/otg/'
    );
    expect(resolveBase({ base: 'https://files.example/otg/' }, '', PAGE)).toBe('https://files.example/otg/');
  });

  it('resolves a relative base against the page', () => {
    expect(resolveBase({ base: '../assets' }, '', 'https://site.example/a/b/page.html')).toBe(
      'https://site.example/a/assets/'
    );
  });

  it('returns null when there is neither a base nor a script URL (inline bootstrap)', () => {
    expect(resolveBase({}, '', PAGE)).toBeNull();
  });

  it('returns null for an unusable base', () => {
    expect(resolveBase({ base: 'http://[bad' }, '', PAGE)).toBeNull();
  });
});

describe('fileUrl', () => {
  const base = 'https://cdn.example/otg/';

  it('places files under the base', () => {
    expect(fileUrl({}, base, 'console', 'tools/console.js', PAGE)).toBe('https://cdn.example/otg/tools/console.js');
  });

  it('uses src.<name> when given, resolved against the base', () => {
    expect(fileUrl({ 'src.console': 'https://other.example/c.js' }, base, 'console', 'tools/console.js', PAGE)).toBe(
      'https://other.example/c.js'
    );
    expect(fileUrl({ 'src.console': 'alt/c.js' }, base, 'console', 'tools/console.js', PAGE)).toBe(
      'https://cdn.example/otg/alt/c.js'
    );
  });

  it('resolves src.<name> against the page when there is no base', () => {
    expect(fileUrl({ 'src.wrapper': '/w.js' }, null, 'wrapper', 'wrapper.js', PAGE)).toBe('https://cdpn.io/w.js');
  });

  it('returns null when nothing says where the file is', () => {
    expect(fileUrl({}, null, 'console', 'tools/console.js', PAGE)).toBeNull();
  });

  it('returns null for an unusable override', () => {
    expect(fileUrl({ 'src.console': 'http://[bad' }, null, 'console', 'tools/console.js', PAGE)).toBeNull();
  });
});

describe('parseTools', () => {
  it('returns null when the parameter is absent, so OnTheGo stays off', () => {
    expect(parseTools(undefined)).toBeNull();
  });

  it('trims, lowercases, drops empties, and keeps the first of duplicates in order', () => {
    expect(parseTools(' Elements, console ,,elements')).toEqual({ ids: ['elements', 'console'], invalid: [] });
  });

  it('separates names that are not valid ids', () => {
    expect(parseTools('console,../evil,a b')).toEqual({ ids: ['console'], invalid: ['../evil', 'a b'] });
  });

  it('names every shipped tool when the list is empty', () => {
    const shipped = entries.map((e) => /^tools\/(.+)\.js$/.exec(e.output)?.[1]).filter(Boolean);
    expect(ALL_TOOLS).toEqual(shipped);
    expect(parseTools('')).toEqual({ ids: ALL_TOOLS, invalid: [] });
    expect(parseTools(' , ,')).toEqual({ ids: ['console', 'elements', 'network', 'storage', 'workers', 'info'], invalid: [] });
  });
});

describe('isOff', () => {
  it.each(['0', 'false', 'No', 'off', 'hidden', 'hide', ' OFF '])('treats %j as off', (value) => {
    expect(isOff(value)).toBe(true);
  });

  it.each([undefined, '', '1', 'true', 'console'])('treats %j as not off', (value) => {
    expect(isOff(value)).toBe(false);
  });
});
