/**
 * Running code typed at the console prompt.
 */

/**
 * iOS "smart punctuation" turns quotes and double dashes into typographic
 * characters, which breaks code typed on an iPhone or iPad.
 */
export function normalizePunctuation(code: string): string {
  return code
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/\u2014/g, '--')
    .replace(/\u2013/g, '-');
}

/**
 * True when code has more opening than closing brackets, or an unclosed
 * template literal or block comment (strings and comments are skipped
 * roughly), so Enter should insert a newline instead of running it.
 */
export function isIncomplete(code: string): boolean {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i);
      if (end === -1) break;
      i = end;
    } else if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end === -1) return true;
      i = end + 1;
    } else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
  }
  return depth > 0 || quote === '`';
}

export interface Evaluation {
  value: unknown;
  /** True when the code ran inside an async wrapper (top-level await). */
  awaited?: boolean;
}

type EvalFn = (code: string) => unknown;

// Calling eval through another name makes it an indirect eval, which runs
// in the global scope like code typed into a real console.
const indirectEval: EvalFn = globalThis.eval;

function evaluateOnce(code: string, run: EvalFn): Evaluation {
  // A lone object literal is an object, not a block: {a: 1}.
  if (/^\s*\{[\s\S]*\}\s*$/.test(code)) {
    try {
      return { value: run('(' + code + '\n)') };
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
    }
  }
  try {
    return { value: run(code) };
  } catch (err) {
    // Top-level await: run the code in an async function, first as an
    // expression (so its value comes back), then as statements.
    if (err instanceof SyntaxError && /\bawait\b/.test(code)) {
      try {
        return { value: run('(async () => (' + code + '\n))()'), awaited: true };
      } catch (inner) {
        if (!(inner instanceof SyntaxError)) throw inner;
        return { value: run('(async () => {\n' + code + '\n})()'), awaited: true };
      }
    }
    throw err;
  }
}

/**
 * Evaluates code in the global scope. On a syntax error caused by iOS smart
 * punctuation, retries with straight quotes and dashes.
 */
export function evaluate(code: string, run: EvalFn = indirectEval): Evaluation {
  try {
    return evaluateOnce(code, run);
  } catch (err) {
    const normalized = normalizePunctuation(code);
    if (err instanceof SyntaxError && normalized !== code) return evaluateOnce(normalized, run);
    throw err;
  }
}

export function isThenable(value: unknown): value is PromiseLike<unknown> {
  try {
    return (
      value !== null &&
      (typeof value === 'object' || typeof value === 'function') &&
      typeof (value as { then?: unknown }).then === 'function'
    );
  } catch {
    return false;
  }
}
