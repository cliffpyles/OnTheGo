import {
  CHUNK,
  constructorName,
  createInspector,
  entriesOf,
  errorLabel,
  functionLabel,
  isExpandable,
  keyText,
  kindOf,
  nodePreview,
  preview
} from '../../../src/wrapper/inspector.ts';

const text = (node: Node) => node.textContent ?? '';
const previewText = (value: unknown, depth = 0, quote = true) => text(preview(value, depth, quote));

/** A proxy whose every trap throws, to prove rendering never crashes. */
const hostile = new Proxy(
  {},
  {
    get() {
      throw new Error('get');
    },
    getPrototypeOf() {
      throw new Error('proto');
    },
    ownKeys() {
      throw new Error('keys');
    },
    getOwnPropertyDescriptor() {
      throw new Error('desc');
    },
    has() {
      throw new Error('has');
    }
  }
);

describe('kindOf', () => {
  it.each([
    [null, 'null'],
    [undefined, 'undefined'],
    ['s', 'string'],
    [1, 'number'],
    [1n, 'bigint'],
    [true, 'boolean'],
    [Symbol('x'), 'symbol'],
    [() => 1, 'function'],
    [[1], 'array'],
    [new Uint8Array(2), 'typedarray'],
    [new DataView(new ArrayBuffer(2)), 'object'],
    [document.createElement('div'), 'node'],
    [new Map(), 'map'],
    [new Set(), 'set'],
    [new WeakMap(), 'weak'],
    [new WeakSet(), 'weak'],
    [new Date(0), 'date'],
    [/x/, 'regexp'],
    [Promise.resolve(), 'promise'],
    [new TypeError('x'), 'error'],
    [{}, 'object']
  ])('classifies %o as %s', (value, kind) => {
    expect(kindOf(value)).toBe(kind);
  });

  it('recognises errors whose tag was changed', () => {
    const err = new Error('x');
    Object.defineProperty(err, Symbol.toStringTag, { value: 'Custom' });
    expect(kindOf(err)).toBe('error');
  });

  it('treats a hostile proxy as a plain object', () => {
    expect(kindOf(hostile)).toBe('object');
  });
});

describe('labels', () => {
  it('names objects after their constructor, prototypes after their own constructor', () => {
    class Point {}
    expect(constructorName(new Point())).toBe('Point');
    expect(constructorName(Point.prototype)).toBe('Point');
    expect(constructorName(Object.create(null))).toBe('Object');
    expect(constructorName(Object.create({ constructor: 5 }))).toBe('Object');
    expect(constructorName(hostile)).toBe('Object');
  });

  it('quotes keys that are not identifiers or indexes', () => {
    expect(keyText('name')).toBe('name');
    expect(keyText('12')).toBe('12');
    expect(keyText('my-key')).toBe('"my-key"');
    expect(keyText(Symbol('s'))).toBe('Symbol(s)');
  });

  it('describes functions, arrows, async functions and classes', () => {
    function add(a: number, b: number) {
      return a + b;
    }
    expect(functionLabel(add)).toBe('ƒ add(a, b)');
    expect(functionLabel(async function load() {})).toBe('async ƒ load()');
    const arrow = (x: number) => x;
    expect(functionLabel(arrow)).toBe('ƒ arrow(x)');
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const bare = eval('(value => value)');
    expect(functionLabel(bare)).toBe('ƒ (value)');
    expect(functionLabel(class Widget {})).toBe('class Widget');
    expect(functionLabel(Math.max)).toBe('ƒ max()');
  });

  it('describes errors with and without a message', () => {
    expect(errorLabel(new RangeError('too big'))).toBe('RangeError: too big');
    expect(errorLabel(new Error())).toBe('Error');
    expect(errorLabel(hostile)).toBe('Error');
  });
});

describe('nodePreview', () => {
  it('shows an element as its opening tag, or as a selector when short', () => {
    const el = document.createElement('div');
    el.id = 'app';
    el.className = 'card  main';
    el.setAttribute('hidden', '');
    expect(text(nodePreview(el, false))).toBe('<div id="app" class="card  main" hidden>');
    expect(text(nodePreview(el, true))).toBe('div#app.card.main');
    expect(text(nodePreview(document.createElement('p'), true))).toBe('p');
  });

  it('limits attributes and long values', () => {
    const el = document.createElement('a');
    for (let i = 0; i < 8; i++) el.setAttribute('data-' + i, 'v');
    el.setAttribute('title', 'x'.repeat(50));
    const out = text(nodePreview(el, false));
    expect(out.endsWith(' …>')).toBe(true);
    expect(out).not.toContain('title');
  });

  it('describes the other node types', () => {
    expect(text(nodePreview(document.createTextNode('hi'), false))).toBe('#text "hi"');
    expect(text(nodePreview(document.createComment('note'), false))).toBe('<!-- note -->');
    expect(text(nodePreview(document, false))).toBe('#document');
    expect(text(nodePreview(document.implementation.createDocumentType('html', '', ''), false))).toBe('<!DOCTYPE html>');
    expect(text(nodePreview(document.createDocumentFragment(), false))).toBe('#document-fragment');
    expect(text(nodePreview(document.createAttribute('x'), false))).toBe('x');
  });
});

describe('preview', () => {
  it('renders primitives the way DevTools does', () => {
    expect(previewText('hi')).toBe('"hi"');
    expect(previewText('hi', 0, false)).toBe('hi');
    expect(previewText(-0)).toBe('-0');
    expect(previewText(3.5)).toBe('3.5');
    expect(previewText(10n)).toBe('10n');
    expect(previewText(null)).toBe('null');
    expect(previewText(undefined)).toBe('undefined');
    expect(previewText(Symbol('s'))).toBe('Symbol(s)');
    expect(previewText(new Date(0))).toBe('1970-01-01T00:00:00.000Z');
    expect(previewText(new Date(NaN))).toBe('Invalid Date');
    expect(previewText(/a+/g)).toBe('/a+/g');
    expect(previewText(Promise.resolve())).toBe('Promise');
  });

  it('truncates long nested strings only', () => {
    const long = 'x'.repeat(150);
    expect(previewText(long, 1)).toHaveLength(103);
    expect(previewText(long, 0)).toHaveLength(152);
  });

  it('summarises arrays at the top level and collapses them when nested', () => {
    expect(previewText([1, 'a', null])).toBe('(3) [1, "a", null]');
    expect(previewText([1, 2, 3, 4, 5, 6, 7])).toBe('(7) [1, 2, 3, 4, 5, …]');
    expect(previewText([1, 2], 1)).toBe('Array(2)');
    expect(previewText(new Uint8Array([1, 2]))).toBe('Uint8Array(2) [1, 2]');
    // eslint-disable-next-line no-sparse-arrays
    expect(previewText([1, , 3])).toBe('(3) [1, empty, 3]');
    const withGetter = [0];
    Object.defineProperty(withGetter, 0, { get: () => 1 });
    expect(previewText(withGetter)).toBe('(1) [(…)]');
  });

  it('summarises maps and sets', () => {
    expect(previewText(new Map([['a', 1]]))).toBe('Map(1) {"a" => 1}');
    expect(previewText(new Set([1, 2, 3, 4, 5, 6]))).toBe('Set(6) {1, 2, 3, 4, 5, …}');
    expect(previewText(new Map(), 1)).toBe('Map(0)');
  });

  it('summarises objects without running getters', () => {
    const getter = vi.fn(() => 1);
    const obj = { a: 1, b: { deep: true } };
    Object.defineProperty(obj, 'c', { get: getter, enumerable: true });
    expect(previewText(obj)).toBe('{a: 1, b: {…}, c: (…)}');
    expect(getter).not.toHaveBeenCalled();
    expect(previewText({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 })).toBe('{a: 1, b: 2, c: 3, d: 4, e: 5, …}');
    class Point {
      x = 1;
    }
    expect(previewText(new Point())).toBe('Point {x: 1}');
    expect(previewText(new Point(), 1)).toBe('Point');
    expect(previewText({}, 1)).toBe('{…}');
    expect(previewText(Object.prototype, 1)).toBe('Object');
    expect(previewText(Point.prototype, 1)).toBe('Point');
  });

  it('renders functions, errors and nodes', () => {
    expect(previewText(function f() {})).toBe('ƒ f()');
    expect(previewText(new Error('bad'))).toBe('Error: bad');
    expect(previewText(document.createElement('b'))).toBe('<b>');
    expect(previewText(document.createElement('b'), 1)).toBe('b');
  });

  it('survives hostile objects', () => {
    expect(() => preview(hostile, 0, true)).not.toThrow();
  });
});

describe('isExpandable', () => {
  it('expands containers, functions, errors and elements, not primitives or leaf nodes', () => {
    for (const value of [[], new Uint8Array(1), new Map(), new Set(), {}, () => 1, new Error(), Promise.resolve(), new WeakMap(), document.createElement('div')]) {
      expect(isExpandable(value)).toBe(true);
    }
    for (const value of [1, 's', null, undefined, new Date(), /x/, document.createTextNode('t'), document.createComment('c')]) {
      expect(isExpandable(value)).toBe(false);
    }
    const parentText = document.createDocumentFragment();
    parentText.appendChild(document.createTextNode('x'));
    expect(isExpandable(parentText)).toBe(true);
  });
});

describe('entriesOf', () => {
  it('lists own properties, marks non-enumerable ones, keeps getters unrun, and adds the prototype', () => {
    const getter = vi.fn(() => 2);
    const obj: Record<string, unknown> = { a: 1 };
    Object.defineProperty(obj, 'hidden', { value: 3, enumerable: false });
    Object.defineProperty(obj, 'lazy', { get: getter, enumerable: true });
    const entries = entriesOf(obj, obj);
    expect(entries.map((e) => [e.key, e.dim])).toEqual([
      ['a', false],
      ['hidden', true],
      ['lazy', false],
      ['[[Prototype]]', true]
    ]);
    expect(entries[2]?.getter).toBe(getter);
    expect(getter).not.toHaveBeenCalled();
    expect(entries[3]?.prototypeOf).toBe(obj);
  });

  it('lists map entries as pairs and set values by index', () => {
    expect(entriesOf(new Map([['k', 'v']]), null)[0]).toEqual({ key: '0', pair: ['k', 'v'] });
    expect(entriesOf(new Set(['x']), null)[0]).toEqual({ key: '0', value: 'x' });
  });

  it('puts the stack first for errors and skips the duplicate message and stack properties', () => {
    const err = new Error('m');
    (err as Error & { code: number }).code = 7;
    const entries = entriesOf(err, err);
    expect(entries[0]).toMatchObject({ special: 'stack' });
    expect(entries.map((e) => e.key)).toContain('code');
    expect(entries.map((e) => e.key)).not.toContain('message');
  });

  it('lists child nodes for an element, but properties when browsing its prototype', () => {
    const el = document.createElement('ul');
    el.innerHTML = '<li>a</li><li>b</li>';
    expect(entriesOf(el, el).filter((e) => e.key !== '[[Prototype]]').map((e) => e.key)).toEqual(['0', '1']);
    const proto = Object.getPrototypeOf(el);
    expect(entriesOf(proto, el).some((e) => e.getter)).toBe(true);
  });

  it('returns nothing usable for a hostile proxy without throwing', () => {
    expect(entriesOf(hostile, hostile)).toEqual([]);
  });
});

describe('createInspector', () => {
  const inspect = createInspector();
  const click = (el: Element | null) => (el as HTMLElement).click();

  it('renders primitives as a plain value, raw strings without quotes', () => {
    expect(inspect('hi').textContent).toBe('"hi"');
    expect(inspect('hi', { raw: true }).textContent).toBe('hi');
    expect(inspect(5).className).toBe('i-value');
  });

  it('builds children lazily on first expand, and toggles afterwards', () => {
    const getEntries = vi.fn();
    const node = inspect({ a: 1, nested: { b: 2 } });
    const head = node.querySelector('.i-head') as HTMLElement;
    const body = node.querySelector('.i-body') as HTMLElement;
    expect(body.hidden).toBe(true);
    expect(body.children).toHaveLength(0);
    click(head);
    expect(body.hidden).toBe(false);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(Array.from(body.children).map((c) => c.textContent)).toEqual([
      'a: 1',
      'nested: {…}',
      '[[Prototype]]: Object'
    ]);
    click(head);
    expect(body.hidden).toBe(true);
    click(head);
    expect(body.children).toHaveLength(3);
    expect(getEntries).not.toHaveBeenCalled();
  });

  it('opens with the keyboard and can start expanded', () => {
    const node = inspect([1]);
    const head = node.querySelector('.i-head') as HTMLElement;
    head.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(node.classList.contains('i-open')).toBe(true);
    head.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(node.classList.contains('i-open')).toBe(false);
    head.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(node.classList.contains('i-open')).toBe(false);
    expect(inspect([1], { expand: true }).classList.contains('i-open')).toBe(true);
  });

  it('shows large collections in chunks', () => {
    const big = Array.from({ length: CHUNK + 30 }, (_, i) => i);
    const node = inspect(big, { expand: true });
    const body = node.querySelector('.i-body') as HTMLElement;
    const more = body.querySelector('.i-more') as HTMLElement;
    // 130 items + length + [[Prototype]] = 132 entries; 32 remain after the first chunk.
    expect(more.textContent).toBe('Show 32 more of 32');
    expect(body.querySelectorAll(':scope > .i-line')).toHaveLength(CHUNK);
    click(more);
    expect(body.querySelector('.i-more')).toBeNull();
    expect(body.querySelectorAll(':scope > .i-line, :scope > .i-tree')).toHaveLength(CHUNK + 32);
  });

  it('runs a getter only when asked, on the original object, and shows thrown errors', () => {
    const target = {
      secret: 42,
      get value() {
        return this.secret;
      },
      get broken(): number {
        throw new Error('nope');
      }
    };
    const proto = { get viaProto() { return (this as unknown as { secret: number }).secret + 1; } };
    Object.setPrototypeOf(target, proto);
    const node = inspect(target, { expand: true });
    const getters = node.querySelectorAll<HTMLElement>(':scope > .i-body > .i-line .i-getter');
    expect(getters).toHaveLength(2);
    click(getters[0] as HTMLElement);
    expect(node.textContent).toContain('value: 42');
    click(node.querySelector(':scope > .i-body > .i-line .i-getter'));
    expect(node.textContent).toContain('broken: Error: nope');
    // Expand [[Prototype]] and run its getter: it must see the original object.
    const protoTree = Array.from(node.querySelectorAll<HTMLElement>(':scope > .i-body > .i-tree')).find((t) =>
      t.textContent?.startsWith('[[Prototype]]')
    ) as HTMLElement;
    click(protoTree.querySelector('.i-head'));
    click(protoTree.querySelector('.i-getter'));
    expect(protoTree.textContent).toContain('viaProto: 43');
  });

  it('expands map pairs into key and value', () => {
    const node = inspect(new Map([[{ id: 1 }, 'v']]), { expand: true });
    const pair = node.querySelector('.i-body > .i-tree') as HTMLElement;
    expect(pair.querySelector('.i-head')?.textContent).toBe('0: {…} => "v"');
    click(pair.querySelector('.i-head'));
    expect(pair.querySelector('.i-body')?.textContent).toContain('value: "v"');
  });

  it('shows error stacks when expanded', () => {
    const node = inspect(new Error('boom'), { expand: true });
    expect(node.querySelector('.i-stack')?.textContent).toContain('boom');
  });

  describe('reveal buttons', () => {
    afterEach(() => {
      document.body.textContent = '';
    });

    it('adds a reveal button to connected elements and keeps it from toggling', () => {
      const reveal = vi.fn();
      const withReveal = createInspector({ canReveal: () => true, reveal });
      const el = document.body.appendChild(document.createElement('div'));
      const node = withReveal(el);
      const button = node.querySelector('.i-reveal') as HTMLElement;
      button.click();
      expect(reveal).toHaveBeenCalledWith(el);
      expect(node.classList.contains('i-open')).toBe(false);
    });

    it('adds reveal buttons to elements found inside other values', () => {
      const reveal = vi.fn();
      const withReveal = createInspector({ reveal });
      const el = document.body.appendChild(document.createElement('span'));
      const node = withReveal({ el }, { expand: true });
      (node.querySelector('.i-body .i-reveal') as HTMLElement).click();
      expect(reveal).toHaveBeenCalledWith(el);
    });

    it('skips detached elements, non-elements, and refused elements', () => {
      const withReveal = createInspector({ canReveal: () => false, reveal: vi.fn() });
      const connected = document.body.appendChild(document.createElement('div'));
      expect(withReveal(connected).querySelector('.i-reveal')).toBeNull();
      const always = createInspector({ reveal: vi.fn() });
      expect(always(document.createElement('div')).querySelector('.i-reveal')).toBeNull();
      const frag = document.createDocumentFragment();
      frag.appendChild(document.createElement('i'));
      expect(always(frag).querySelector('.i-reveal')).toBeNull();
    });
  });
});
