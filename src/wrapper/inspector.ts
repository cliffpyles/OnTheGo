/**
 * DevTools-style rendering of any JavaScript value: a one-line preview plus,
 * for objects, a lazily built expandable tree. Rendering never runs getters
 * on its own; the user taps "(…)" to run one.
 */
import type { InspectOptions } from '../types.ts';
import { h, safe, span, truncate } from '../shared/dom.ts';

export const PREVIEW_PROPS = 5;
export const PREVIEW_STRING = 100;
export const CHUNK = 100;

export type Kind =
  | 'null' | 'undefined' | 'string' | 'number' | 'bigint' | 'boolean' | 'symbol' | 'function'
  | 'array' | 'typedarray' | 'node' | 'map' | 'set' | 'weak' | 'date' | 'regexp' | 'promise'
  | 'error' | 'object';

type AnyObject = Record<PropertyKey, unknown>;

export function tagOf(value: unknown): string {
  return safe(() => Object.prototype.toString.call(value).slice(8, -1), 'Object');
}

function isNode(value: unknown): value is Node {
  return safe(() => {
    const v = value as AnyObject;
    return typeof v.nodeType === 'number' && typeof v.nodeName === 'string';
  }, false);
}

export function kindOf(value: unknown): Kind {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'function') return 'function';
  if (type !== 'object') return type as Kind;
  if (safe(() => Array.isArray(value), false)) return 'array';
  if (safe(() => ArrayBuffer.isView(value) && !(value instanceof DataView), false)) return 'typedarray';
  if (isNode(value)) return 'node';
  switch (tagOf(value)) {
    case 'Map': return 'map';
    case 'Set': return 'set';
    case 'WeakMap':
    case 'WeakSet': return 'weak';
    case 'Date': return 'date';
    case 'RegExp': return 'regexp';
    case 'Promise': return 'promise';
    case 'Error': return 'error';
    default: break;
  }
  if (safe(() => value instanceof Error, false)) return 'error';
  return 'object';
}

export function constructorName(value: unknown): string {
  const name = safe(() => {
    // A prototype object owns its constructor; name it after that
    // (HTMLDivElement.prototype reads as HTMLDivElement).
    const own = Object.getOwnPropertyDescriptor(value, 'constructor');
    if (own && typeof own.value === 'function' && own.value.name) return own.value.name as string;
    const proto = Object.getPrototypeOf(value) as AnyObject | null;
    if (proto === null) return 'Object';
    const ctor = proto.constructor as { name?: string } | undefined;
    return typeof ctor === 'function' && ctor.name ? ctor.name : '';
  }, '');
  return name || tagOf(value);
}

export function keyText(key: PropertyKey): string {
  if (typeof key === 'symbol') return key.toString();
  const text = String(key);
  return /^[A-Za-z_$][\w$]*$|^\d+$/.test(text) ? text : JSON.stringify(text);
}

export function functionLabel(fn: unknown): string {
  const source = safe(() => Function.prototype.toString.call(fn), '');
  const name = safe(() => (fn as { name?: string }).name, '') || '';
  if (/^class\b/.test(source)) return 'class ' + name;
  let params = '';
  const arrow = source.match(/^(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/);
  if (arrow) {
    params = arrow[1] ?? '';
  } else {
    const match = source.match(/^[^(]*\(([^)]*)\)/);
    if (match) params = (match[1] ?? '').replace(/\s+/g, ' ').trim();
  }
  const prefix = /^async\b/.test(source) ? 'async ƒ ' : 'ƒ ';
  return prefix + name + '(' + truncate(params, 60) + ')';
}

export function errorLabel(err: unknown): string {
  const name = safe(() => (err as Error).name, 'Error') || 'Error';
  const message = safe(() => (err as Error).message, '');
  return message ? name + ': ' + message : String(name);
}

export function nodePreview(node: Node, short: boolean): Node {
  const type = safe(() => node.nodeType, 0);
  const frag = document.createDocumentFragment();
  if (type === 1) {
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    const id = el.id;
    const cls = el.getAttribute('class') || '';
    if (short) {
      let text = tag;
      if (id) text += '#' + id;
      if (cls.trim()) text += '.' + cls.trim().split(/\s+/).join('.');
      frag.appendChild(span('v-tag', text));
      return frag;
    }
    frag.appendChild(span('v-tag', '<' + tag));
    const attrs = Array.from(el.attributes);
    attrs.slice(0, 6).forEach((attr) => {
      frag.appendChild(document.createTextNode(' '));
      frag.appendChild(span('v-attr', attr.name));
      if (attr.value !== '') {
        frag.appendChild(document.createTextNode('='));
        frag.appendChild(span('v-str', '"' + truncate(attr.value, 40) + '"'));
      }
    });
    if (attrs.length > 6) frag.appendChild(document.createTextNode(' …'));
    frag.appendChild(span('v-tag', '>'));
    return frag;
  }
  if (type === 3) {
    frag.appendChild(span('v-tag', '#text '));
    frag.appendChild(span('v-str', '"' + truncate(node.nodeValue ?? '', PREVIEW_STRING) + '"'));
    return frag;
  }
  if (type === 8) return span('v-muted', '<!-- ' + truncate(node.nodeValue ?? '', 60) + ' -->');
  if (type === 9) return span('v-tag', '#document');
  if (type === 10) return span('v-tag', '<!DOCTYPE ' + (node as DocumentType).name + '>');
  if (type === 11) return span('v-tag', '#document-fragment');
  return span('v-tag', safe(() => node.nodeName, 'node'));
}

/**
 * Short inline rendering of a value. depth > 0 means the value sits inside
 * another value's preview, so objects collapse to their type name.
 */
export function preview(value: unknown, depth: number, quoteStrings: boolean): Node {
  const kind = kindOf(value);
  switch (kind) {
    case 'string': {
      const text = value as string;
      return quoteStrings
        ? span('v-str', '"' + (depth > 0 ? truncate(text, PREVIEW_STRING) : text) + '"')
        : span('v-text', text);
    }
    case 'number':
      return span('v-num', Object.is(value, -0) ? '-0' : String(value));
    case 'bigint':
      return span('v-num', String(value) + 'n');
    case 'boolean':
    case 'undefined':
    case 'null':
      return span('v-kw', String(value));
    case 'symbol':
      return span('v-sym', (value as symbol).toString());
    case 'function':
      return span('v-fn', functionLabel(value));
    case 'date':
      return span('v-date', safe(() => (value as Date).toISOString(), 'Invalid Date'));
    case 'regexp':
      return span('v-re', String(value));
    case 'error':
      return span('v-err', errorLabel(value));
    case 'node':
      return nodePreview(value as Node, depth > 0);
    case 'promise':
    case 'weak':
      return span('v-type', constructorName(value));
    default:
      return collectionPreview(value as AnyObject, kind, depth);
  }
}

function propertyPreview(owner: object, key: PropertyKey, depth: number): Node {
  const desc = safe(() => Object.getOwnPropertyDescriptor(owner, key), undefined);
  if (!desc) return span('v-muted', 'empty');
  return 'value' in desc ? preview(desc.value, depth + 1, true) : span('v-muted', '(…)');
}

function collectionPreview(value: AnyObject, kind: Kind, depth: number): Node {
  const frag = document.createDocumentFragment();
  const name = constructorName(value);
  const text = (t: string) => frag.appendChild(document.createTextNode(t));

  if (kind === 'array' || kind === 'typedarray') {
    const length = safe(() => (value as unknown as unknown[]).length, 0);
    // Top level reads "(3) [1, 2, 3]"; nested reads "Array(3)", as in desktop DevTools.
    const label = (kind === 'array' && name === 'Array' && depth === 0 ? '' : name) + '(' + length + ')';
    frag.appendChild(span('v-type', label));
    if (depth > 0) return frag;
    text(' [');
    const count = Math.min(length, PREVIEW_PROPS);
    for (let i = 0; i < count; i++) {
      if (i) text(', ');
      frag.appendChild(propertyPreview(value, i, depth));
    }
    if (length > count) text(', …');
    text(']');
    return frag;
  }

  if (kind === 'map' || kind === 'set') {
    const collection = value as unknown as Map<unknown, unknown>;
    const size = safe(() => collection.size, 0);
    frag.appendChild(span('v-type', name + '(' + size + ')'));
    if (depth > 0) return frag;
    text(' {');
    let shown = 0;
    safe(() => {
      collection.forEach((v, k) => {
        if (shown >= PREVIEW_PROPS) return;
        if (shown) text(', ');
        if (kind === 'map') {
          frag.appendChild(preview(k, depth + 1, true));
          text(' => ');
        }
        frag.appendChild(preview(v, depth + 1, true));
        shown++;
      });
    }, undefined);
    if (size > shown) text(', …');
    text('}');
    return frag;
  }

  // Plain objects and class instances. Prototype objects read as their
  // constructor's name (Object.prototype reads as "Object").
  if (depth > 0) {
    frag.appendChild(span('v-type', name === 'Object' && !isPrototypeObject(value) ? '{…}' : name));
    return frag;
  }
  if (name !== 'Object') frag.appendChild(span('v-type', name + ' '));
  text('{');
  const keys = safe(() => Object.keys(value), [] as string[]);
  keys.slice(0, PREVIEW_PROPS).forEach((key, i) => {
    if (i) text(', ');
    frag.appendChild(span('v-key', keyText(key)));
    text(': ');
    frag.appendChild(propertyPreview(value, key, depth));
  });
  if (keys.length > PREVIEW_PROPS) text(', …');
  text('}');
  return frag;
}

function isPrototypeObject(value: object): boolean {
  return safe(() => typeof Object.getOwnPropertyDescriptor(value, 'constructor')?.value === 'function', false);
}

export function isExpandable(value: unknown): boolean {
  switch (kindOf(value)) {
    case 'array':
    case 'typedarray':
    case 'map':
    case 'set':
    case 'object':
    case 'function':
    case 'error':
    case 'promise':
    case 'weak':
      return true;
    case 'node': {
      const node = value as Node;
      return node.childNodes.length > 0 || node.nodeType === 1;
    }
    default:
      return false;
  }
}

export interface Entry {
  key?: string;
  value?: unknown;
  getter?: () => unknown;
  dim?: boolean;
  pair?: [unknown, unknown];
  special?: 'stack';
  text?: string;
  /** For [[Prototype]] entries: the object getters should run on. */
  prototypeOf?: unknown;
}

/**
 * Child entries of an expanded value. `receiver` is the object getters run
 * on, so prototype getters (element.id and so on) still work.
 */
export function entriesOf(value: unknown, receiver: unknown): Entry[] {
  const kind = kindOf(value);
  const entries: Entry[] = [];
  const obj = value as AnyObject;
  if (kind === 'error') {
    const stack = safe(() => (value as Error).stack, '');
    if (stack) entries.push({ special: 'stack', text: String(stack) });
  }
  if (kind === 'map' || kind === 'set') {
    let index = 0;
    safe(() => {
      (value as Map<unknown, unknown>).forEach((v, k) => {
        entries.push(kind === 'map' ? { key: String(index++), pair: [k, v] } : { key: String(index++), value: v });
      });
    }, undefined);
  }
  if (kind === 'node' && receiver === value) {
    Array.from((value as Node).childNodes).forEach((child, i) => entries.push({ key: String(i), value: child }));
  } else {
    const keys = safe(() => Reflect.ownKeys(obj), [] as PropertyKey[]);
    for (const key of keys) {
      if (kind === 'error' && (key === 'stack' || key === 'message')) continue;
      const desc = safe(() => Object.getOwnPropertyDescriptor(obj, key), undefined);
      if (!desc) continue;
      const entry: Entry = { key: keyText(key), dim: !desc.enumerable };
      if ('value' in desc) entry.value = desc.value;
      else entry.getter = desc.get;
      entries.push(entry);
    }
  }
  const proto = safe(() => Object.getPrototypeOf(obj) as unknown, null);
  if (proto) entries.push({ key: '[[Prototype]]', value: proto, dim: true, prototypeOf: receiver });
  return entries;
}

export interface InspectorOptions {
  /** Whether an element can be shown elsewhere (the Elements tool is loaded). */
  canReveal?: (el: Element) => boolean;
  reveal?: (el: Element) => void;
}

/** Creates the inspect() function, wired to optional element revealing. */
export function createInspector(options: InspectorOptions = {}) {
  function lineFor(key: string | undefined, dim: boolean | undefined, valueNode: Node): HTMLElement {
    const line = h('div', { class: 'i-line' + (dim ? ' i-dim' : '') }, [span('i-caret i-caret-none', '')]);
    if (key != null) {
      line.appendChild(span('v-key', key));
      line.appendChild(document.createTextNode(': '));
    }
    line.appendChild(valueNode);
    return line;
  }

  function renderEntries(body: HTMLElement, entries: Entry[], receiver: unknown): void {
    let index = 0;
    const renderChunk = () => {
      const end = Math.min(entries.length, index + CHUNK);
      for (; index < end; index++) body.appendChild(renderEntry(entries[index] as Entry, receiver));
      if (index < entries.length) {
        const remaining = entries.length - index;
        const more = h('button', { class: 'i-more', type: 'button' },
          'Show ' + Math.min(CHUNK, remaining) + ' more of ' + remaining);
        more.addEventListener('click', () => {
          more.remove();
          renderChunk();
        });
        body.appendChild(more);
      }
    };
    renderChunk();
  }

  function renderEntry(entry: Entry, receiver: unknown): HTMLElement {
    if (entry.special === 'stack') return h('pre', { class: 'i-stack' }, entry.text);
    if (entry.pair) {
      const [k, v] = entry.pair;
      const head = document.createDocumentFragment();
      head.appendChild(preview(k, 1, true));
      head.appendChild(document.createTextNode(' => '));
      head.appendChild(preview(v, 1, true));
      return tree(entry.key, head, false, () => [{ key: 'key', value: k }, { key: 'value', value: v }], undefined);
    }
    if (entry.getter) {
      const getter = entry.getter;
      const button = h('button', { class: 'i-getter', type: 'button', title: 'Run getter' }, '(…)');
      const line = lineFor(entry.key, entry.dim, button);
      button.addEventListener('click', () => {
        let result: unknown;
        try {
          result = getter.call(receiver);
        } catch (err) {
          result = err;
        }
        line.replaceWith(renderValue(entry.key, result, entry.dim, undefined));
      });
      return line;
    }
    return renderValue(entry.key, entry.value, entry.dim, entry.prototypeOf);
  }

  function renderValue(key: string | undefined, value: unknown, dim: boolean | undefined, getterReceiver: unknown): HTMLElement {
    if (!isExpandable(value)) return lineFor(key, dim, preview(value, 1, true));
    const receiver = getterReceiver !== undefined ? getterReceiver : value;
    const node = tree(key, preview(value, 1, true), dim, () => entriesOf(value, receiver), receiver);
    if (getterReceiver === undefined) addRevealButton(node, value);
    return node;
  }

  // Elements get a button that shows them in the Elements tool.
  function addRevealButton(treeNode: HTMLElement, value: unknown): void {
    if (!options.reveal || kindOf(value) !== 'node') return;
    const el = value as Element;
    if (el.nodeType !== 1 || !el.isConnected) return;
    if (options.canReveal && !options.canReveal(el)) return;
    const reveal = options.reveal;
    const button = h('button', { class: 'i-reveal', type: 'button', title: 'Show in Elements', 'aria-label': 'Show in Elements' }, '⌖');
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      reveal(el);
    });
    (treeNode.firstChild as HTMLElement).appendChild(button);
  }

  function tree(
    key: string | undefined,
    headContent: Node,
    dim: boolean | undefined,
    getEntries: () => Entry[],
    receiver: unknown,
    startOpen = false
  ): HTMLElement {
    const head = h('div', { class: 'i-head', role: 'button', tabindex: '0', 'aria-expanded': 'false' }, [span('i-caret', '')]);
    if (key != null) {
      head.appendChild(span('v-key', key));
      head.appendChild(document.createTextNode(': '));
    }
    head.appendChild(headContent);
    const body = h('div', { class: 'i-body', hidden: true });
    const node = h('div', { class: 'i-tree' + (dim ? ' i-dim' : '') }, [head, body]);
    let built = false;
    const toggle = () => {
      const open = body.hidden === true;
      if (open && !built) {
        built = true;
        renderEntries(body, safe(getEntries, []), receiver);
      }
      body.hidden = !open;
      node.classList.toggle('i-open', open);
      head.setAttribute('aria-expanded', String(open));
    };
    head.addEventListener('click', toggle);
    head.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggle();
      }
    });
    if (startOpen) toggle();
    return node;
  }

  return function inspect(value: unknown, opts: InspectOptions = {}): HTMLElement {
    if (!isExpandable(value)) {
      const wrap = span('i-value', '');
      wrap.appendChild(preview(value, 0, !opts.raw));
      return wrap;
    }
    const node = tree(undefined, preview(value, 0, true), false, () => entriesOf(value, value), value, !!opts.expand);
    addRevealButton(node, value);
    return node;
  };
}
