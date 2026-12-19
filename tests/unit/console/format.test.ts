import { formatArgs, locationText, sanitizeStyle, stackOf, stringify, textOf } from '../../../src/tools/console/format.ts';
import { createInspector } from '../../../src/wrapper/inspector.ts';

const inspect = createInspector();
const render = (...args: unknown[]) => {
  const out = document.createElement('div');
  formatArgs(args, inspect).forEach((node) => out.appendChild(node));
  return out;
};

describe('formatArgs', () => {
  it('renders plain arguments, strings without quotes', () => {
    expect(render('hello', 42, 'world').textContent).toBe('hello42world');
    expect(render({ a: 1 }).textContent).toBe('{a: 1}');
  });

  it('substitutes %s, %d, %i and %f', () => {
    expect(render('%s is %d years and %f m', 'Ada', 36.7, '1.5x').textContent).toBe('Ada is 36 years and 1.5 m');
    expect(render('%i items', '12abc').textContent).toBe('12 items');
    expect(render('%s', { a: 1 }).textContent).toBe('[object Object]');
    expect(render('%d %f', Symbol('s'), Symbol('t')).textContent).toBe('NaN NaN');
  });

  it('renders %o and %O as inspectable values', () => {
    const out = render('value: %o!', { a: 1 });
    expect(out.textContent).toBe('value: {a: 1}!');
    expect(out.querySelector('.i-tree')).not.toBeNull();
  });

  it('applies %c styles to the text that follows, without layout properties', () => {
    const out = render('%cbig%c plain', 'font-weight: bold; position: fixed; top: 0', '');
    const spans = out.querySelectorAll('span > span');
    expect(spans[0]?.textContent).toBe('big');
    expect((spans[0] as HTMLElement).style.fontWeight).toBe('bold');
    expect((spans[0] as HTMLElement).style.position).toBe('');
    expect(spans[1]?.getAttribute('style')).toBeNull();
  });

  it('keeps %% and specifiers without arguments literally, and appends leftover arguments', () => {
    expect(render('100%% sure %s %s', 'yes').textContent).toBe('100% sure yes %s');
    expect(render('%s', 'a', 'b', 3).textContent).toBe('ab3');
  });

  it('ignores % in a lone string', () => {
    expect(render('50% off').textContent).toBe('50% off');
  });
});

describe('sanitizeStyle', () => {
  it('drops layout properties and keeps appearance', () => {
    expect(sanitizeStyle('color: red; display:none; Z-INDEX: 9; background: blue')).toBe('color: red; background: blue');
  });
});

describe('stringify', () => {
  it('converts values like String() but safely', () => {
    expect(stringify(null)).toBe('null');
    expect(stringify(5)).toBe('5');
    expect(stringify(function named() {})).toBe('ƒ named()');
    expect(stringify(() => 1)).toBe('ƒ ()');
    expect(stringify(new Error('x'))).toBe('Error: x');
    expect(stringify([1])).toBe('[object Array]');
    const hostile = new Proxy({}, { get() { throw new Error('no'); } });
    expect(stringify(hostile)).toBe('[object]');
  });
});

describe('textOf', () => {
  it('describes errors as Name: message and stringifies the rest', () => {
    expect(textOf('s')).toBe('s');
    expect(textOf(new TypeError('bad'))).toBe('TypeError: bad');
    const nameless = new Error('m');
    nameless.name = '';
    expect(textOf(nameless)).toBe('Error: m');
    expect(textOf(7)).toBe('7');
    expect(textOf({ toString() { throw new Error('x'); } })).toBe('');
  });
});

describe('stackOf', () => {
  const clean = (s: unknown) => String(s ?? '');

  it('drops a first line that repeats the message', () => {
    const err = new Error('boom');
    err.stack = 'Error: boom\n    at a (x.js:1:1)';
    expect(stackOf(err, clean)).toBe('at a (x.js:1:1)');
  });

  it('keeps Safari-style stacks that have no header line', () => {
    const err = new Error('boom');
    err.stack = 'a@x.js:1:1\nb@x.js:2:2';
    expect(stackOf(err, clean)).toBe('a@x.js:1:1\nb@x.js:2:2');
  });

  it('returns an empty string when the stack cannot be read', () => {
    const hostile = new Proxy({}, { get() { throw new Error('no'); } });
    expect(stackOf(hostile, clean)).toBe('');
  });
});

describe('locationText', () => {
  it('shows the file name of a URL with line and column', () => {
    expect(locationText({ filename: 'https://cdpn.io/pen/index.html?x=1', lineno: 3, colno: 9 })).toBe('index.html:3:9');
    expect(locationText({ filename: 'https://cdpn.io/', lineno: 3 })).toBe('cdpn.io:3');
    expect(locationText({ filename: 'local-file.js' })).toBe('local-file.js');
    expect(locationText({})).toBe('');
  });
});
