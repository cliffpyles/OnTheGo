import { evaluate, isIncomplete, isThenable, normalizePunctuation } from '../../../src/tools/console/evaluate.ts';

describe('evaluate', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__otgTest;
  });

  it('runs code in the global scope', () => {
    expect(evaluate('1 + 2')).toEqual({ value: 3 });
    evaluate('var __otgTest = 5');
    expect((globalThis as Record<string, unknown>).__otgTest).toBe(5);
  });

  it('treats a lone object literal as an object, but still runs blocks', () => {
    expect(evaluate('{a: 1, b: [2]}').value).toEqual({ a: 1, b: [2] });
    expect(evaluate('{ let x = 2; x * 3 }').value).toBe(6);
  });

  it('rethrows runtime errors from an object literal', () => {
    expect(() => evaluate('{a: missingVariable}')).toThrow(ReferenceError);
  });

  it('supports top-level await in expressions and statements', async () => {
    const expr = evaluate('await Promise.resolve(42)');
    expect(expr.awaited).toBe(true);
    await expect(expr.value).resolves.toBe(42);
    const statements = evaluate('const v = await Promise.resolve(1); globalThis.__otgTest = v + 1;');
    expect(statements.awaited).toBe(true);
    await statements.value;
    expect((globalThis as Record<string, unknown>).__otgTest).toBe(2);
  });

  it('rethrows non-syntax errors from the awaited form', () => {
    const run = vi.fn((code: string) => {
      if (code.startsWith('(async')) throw new TypeError('runtime');
      throw new SyntaxError('await outside async');
    });
    expect(() => evaluate('await x', run)).toThrow(TypeError);
  });

  it('rethrows real syntax errors that are not about await or punctuation', () => {
    expect(() => evaluate('1 +')).toThrow(SyntaxError);
  });

  it('repairs iOS smart quotes and dashes only after a syntax error', () => {
    expect(evaluate('“hi” + ‘!’').value).toBe('hi!');
    expect(evaluate('let n = 3; n—; n').value).toBe(2);
    // Valid code that contains curly quotes inside a string is left alone.
    expect(evaluate("'“quoted”'").value).toBe('“quoted”');
  });

  it('rethrows the original error when normalising changes nothing', () => {
    expect(() => evaluate('throw new RangeError("r")')).toThrow(RangeError);
  });
});

describe('normalizePunctuation', () => {
  it('maps typographic quotes, primes and dashes to ASCII', () => {
    expect(normalizePunctuation('“a” ‘b’ ″c″ ′d′ x—y a–b')).toBe('"a" \'b\' "c" \'d\' x--y a-b');
  });
});

describe('isIncomplete', () => {
  it.each([
    ['foo(', true],
    ['if (a) {', true],
    ['[1, 2', true],
    ['`multi', true],
    ['/* open comment', true],
    ['foo()', false],
    ['"(" + \')\'', false],
    ['call() // trailing (', false],
    ['// only a comment (\nfoo()', false],
    ['/* ( */ x', false],
    ['"esc\\"aped("', false],
    ['a)', false]
  ])('%j → %s', (code, expected) => {
    expect(isIncomplete(code)).toBe(expected);
  });
});

describe('isThenable', () => {
  it('detects promises and promise-likes safely', () => {
    expect(isThenable(Promise.resolve())).toBe(true);
    expect(isThenable({ then() {} })).toBe(true);
    const fn = Object.assign(() => 1, { then() {} });
    expect(isThenable(fn)).toBe(true);
    expect(isThenable({ then: 1 })).toBe(false);
    expect(isThenable(null)).toBe(false);
    expect(isThenable(5)).toBe(false);
    const hostile = new Proxy({}, { get() { throw new Error('no'); } });
    expect(isThenable(hostile)).toBe(false);
  });
});
