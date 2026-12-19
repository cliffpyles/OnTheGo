import type { ErrorRecord, InspectOptions } from '../../types.ts';

type Inspect = (value: unknown, options?: InspectOptions) => Node;

/** Keeps %c styling to appearance; layout properties could cover the tool's controls. */
export function sanitizeStyle(css: string): string {
  return css
    .split(';')
    .filter((rule) => !/^\s*(position|inset|top|left|right|bottom|z-index|transform|display|float|width|height)\s*:/i.test(rule))
    .join(';');
}

/** String conversion used by %s for non-strings, safe for hostile objects. */
export function stringify(value: unknown): string {
  try {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return String(value);
    if (typeof value === 'function') return 'ƒ ' + (value.name || '') + '()';
    if (value instanceof Error) return String(value);
    return Object.prototype.toString.call(value);
  } catch {
    return '[object]';
  }
}

/**
 * Applies console format specifiers (%s %d %i %f %o %O %c) to the first
 * argument the way browsers do, and renders the remaining arguments.
 */
export function formatArgs(args: unknown[], inspect: Inspect): Node[] {
  const nodes: Node[] = [];
  let rest = args;
  const first = args[0];
  if (typeof first === 'string' && first.includes('%') && args.length > 1) {
    rest = args.slice(1);
    const container = document.createElement('span');
    let style = '';
    let buffer = '';
    let segment = document.createElement('span');
    const flush = () => {
      if (buffer) {
        segment.appendChild(document.createTextNode(buffer));
        buffer = '';
      }
    };
    const newSegment = () => {
      flush();
      if (segment.childNodes.length) container.appendChild(segment);
      segment = document.createElement('span');
      if (style) segment.style.cssText = style;
    };
    const re = /%([sdifoOc%])/g;
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(first))) {
      buffer += first.slice(last, match.index);
      last = re.lastIndex;
      const spec = match[1];
      if (spec === '%') {
        buffer += '%';
        continue;
      }
      if (!rest.length) {
        buffer += match[0];
        continue;
      }
      const arg = rest.shift();
      if (spec === 's') buffer += typeof arg === 'string' ? arg : stringify(arg);
      else if (spec === 'd' || spec === 'i') buffer += typeof arg === 'symbol' ? 'NaN' : String(parseInt(String(arg), 10));
      else if (spec === 'f') buffer += typeof arg === 'symbol' ? 'NaN' : String(parseFloat(String(arg)));
      else if (spec === 'c') {
        style = sanitizeStyle(String(arg));
        newSegment();
      } else {
        flush();
        segment.appendChild(inspect(arg));
      }
    }
    buffer += first.slice(last);
    newSegment();
    nodes.push(container);
  }
  for (const arg of rest) nodes.push(inspect(arg, { raw: typeof arg === 'string' }));
  return nodes;
}

/** "Name: message" for errors, String() for everything else. */
export function textOf(value: unknown): string {
  try {
    if (typeof value === 'string') return value;
    if (value instanceof Error) return (value.name || 'Error') + ': ' + value.message;
    return String(value);
  } catch {
    return '';
  }
}

/** The stack of an error, without a first line that only repeats "Name: message". */
export function stackOf(err: unknown, cleanStack: (stack: unknown) => string): string {
  let stack: string;
  try {
    stack = cleanStack((err as Error).stack);
  } catch {
    return '';
  }
  const lines = stack.split('\n');
  if (lines.length && (lines[0] ?? '').trim() === textOf(err)) lines.shift();
  return lines.join('\n').trim();
}

/** "file.js:3:9" for an error record, using only the file name of a URL. */
export function locationText(record: Pick<ErrorRecord, 'filename' | 'lineno' | 'colno'>): string {
  if (!record.filename) return '';
  let file = record.filename;
  try {
    const url = new URL(file);
    file = url.pathname.split('/').pop() || url.host;
  } catch {
    /* keep raw */
  }
  return file + (record.lineno ? ':' + record.lineno : '') + (record.colno ? ':' + record.colno : '');
}
