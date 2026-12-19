/*!
 * OnTheGo wrapper
 *
 * The shared UI layer for OnTheGo tools: a floating launcher button, a
 * resizable bottom sheet with one tab per tool, and helpers tools use to
 * render (a value inspector, a DOM builder, style injection).
 *
 * Everything renders inside a Shadow DOM root, so page CSS and OnTheGo CSS
 * do not affect each other.
 *
 * Exposes window.OnTheGo.ui:
 *   open(toolId?)  close()  toggle()  isOpen()  select(toolId)
 *   inspect(value, options)  h(tag, attrs, children)  addStyle(css)
 *   isOwn(node)  addLayer()  visibleArea()  root  host
 */
(function () {
  'use strict';

  const OTG = window.OnTheGo;
  if (!OTG || !OTG.__bootstrapped) {
    if (window.console) console.warn('[OnTheGo] wrapper.js needs bootstrap.js to run first.');
    return;
  }
  if (OTG.ui) return;

  const config = OTG.config || {};
  const settings = OTG.settings('wrapper');
  const MIN_SHEET_HEIGHT = 160;
  const DRAG_THRESHOLD = 6;

  // ---------------------------------------------------------------------------
  // DOM helpers
  // ---------------------------------------------------------------------------

  function append(parent, children) {
    if (children == null || children === false) return parent;
    if (!Array.isArray(children)) children = [children];
    for (const child of children) {
      if (child == null || child === false) continue;
      parent.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
    }
    return parent;
  }

  // h('button', { class: 'x', onclick: fn, 'aria-label': 'Close' }, ['text', node])
  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        const value = attrs[key];
        if (value == null || value === false) continue;
        if (key === 'class') el.className = value;
        else if (key === 'text') el.textContent = value;
        else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
        else if (key.slice(0, 2) === 'on' && typeof value === 'function') el.addEventListener(key.slice(2), value);
        else el.setAttribute(key, value === true ? '' : value);
      }
    }
    return append(el, children);
  }

  function span(className, text) {
    const el = document.createElement('span');
    el.className = className;
    el.textContent = text;
    return el;
  }

  // ---------------------------------------------------------------------------
  // Value inspector
  // ---------------------------------------------------------------------------

  const PREVIEW_PROPS = 5;
  const PREVIEW_STRING = 100;
  const CHUNK = 100;

  function safe(fn, fallback) {
    try {
      return fn();
    } catch (err) {
      return fallback;
    }
  }

  function tagOf(value) {
    return safe(() => Object.prototype.toString.call(value).slice(8, -1), 'Object');
  }

  function isNode(value) {
    return safe(() => typeof value.nodeType === 'number' && typeof value.nodeName === 'string', false);
  }

  function kindOf(value) {
    if (value === null) return 'null';
    const type = typeof value;
    if (type === 'function') return 'function';
    if (type !== 'object') return type;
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

  function constructorName(value) {
    const name = safe(() => {
      // A prototype object owns its constructor; name it after that
      // (HTMLDivElement.prototype reads as HTMLDivElement).
      const own = Object.getOwnPropertyDescriptor(value, 'constructor');
      if (own && typeof own.value === 'function' && own.value.name) return own.value.name;
      const proto = Object.getPrototypeOf(value);
      if (proto === null) return 'Object';
      const ctor = proto.constructor;
      return typeof ctor === 'function' && ctor.name ? ctor.name : '';
    }, '');
    return name || tagOf(value);
  }

  function truncate(text, max) {
    return text.length > max ? text.slice(0, max) + '…' : text;
  }

  function keyText(key) {
    if (typeof key === 'symbol') return safe(() => key.toString(), 'Symbol()');
    return /^[A-Za-z_$][\w$]*$|^\d+$/.test(key) ? key : JSON.stringify(key);
  }

  function functionLabel(fn) {
    const source = safe(() => Function.prototype.toString.call(fn), '');
    const name = safe(() => fn.name, '') || '';
    if (/^class\b/.test(source)) return 'class ' + name;
    let params = '';
    const arrow = source.match(/^(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/);
    if (arrow) {
      params = arrow[1];
    } else {
      const match = source.match(/^[^(]*\(([^)]*)\)/);
      if (match) params = match[1].replace(/\s+/g, ' ').trim();
    }
    const prefix = /^async\b/.test(source) ? 'async ƒ ' : 'ƒ ';
    return prefix + name + '(' + truncate(params, 60) + ')';
  }

  function errorLabel(err) {
    const name = safe(() => err.name, 'Error') || 'Error';
    const message = safe(() => err.message, '');
    return message ? name + ': ' + message : String(name);
  }

  function nodePreview(node, short) {
    const type = safe(() => node.nodeType, 0);
    const frag = document.createDocumentFragment();
    if (type === 1) {
      const tag = safe(() => node.tagName.toLowerCase(), 'element');
      const id = safe(() => node.id, '');
      const cls = safe(() => (typeof node.className === 'string' ? node.className : node.getAttribute('class')) || '', '');
      if (short) {
        let text = tag;
        if (id) text += '#' + id;
        if (cls.trim()) text += '.' + cls.trim().split(/\s+/).join('.');
        frag.appendChild(span('v-tag', text));
        return frag;
      }
      frag.appendChild(span('v-tag', '<' + tag));
      const attrs = safe(() => Array.prototype.slice.call(node.attributes), []);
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
      frag.appendChild(span('v-str', '"' + truncate(safe(() => node.nodeValue, ''), PREVIEW_STRING) + '"'));
      return frag;
    }
    if (type === 8) {
      frag.appendChild(span('v-muted', '<!-- ' + truncate(safe(() => node.nodeValue, ''), 60) + ' -->'));
      return frag;
    }
    if (type === 9) return span('v-tag', '#document');
    if (type === 10) return span('v-tag', '<!DOCTYPE ' + safe(() => node.name, 'html') + '>');
    if (type === 11) return span('v-tag', '#document-fragment');
    return span('v-tag', safe(() => node.nodeName, 'node'));
  }

  // Short inline rendering of a value. depth > 0 means it sits inside another
  // value's preview, so objects collapse to their type name.
  function preview(value, depth, quoteStrings) {
    const kind = kindOf(value);
    switch (kind) {
      case 'string':
        return quoteStrings
          ? span('v-str', '"' + (depth > 0 ? truncate(value, PREVIEW_STRING) : value) + '"')
          : span('v-text', value);
      case 'number':
        return span('v-num', Object.is(value, -0) ? '-0' : String(value));
      case 'bigint':
        return span('v-num', String(value) + 'n');
      case 'boolean':
      case 'undefined':
      case 'null':
        return span('v-kw', String(value));
      case 'symbol':
        return span('v-sym', safe(() => value.toString(), 'Symbol()'));
      case 'function':
        return span('v-fn', functionLabel(value));
      case 'date':
        return span('v-date', safe(() => value.toISOString(), 'Invalid Date'));
      case 'regexp':
        return span('v-re', safe(() => String(value), '/(?:)/'));
      case 'error':
        return span('v-err', errorLabel(value));
      case 'node':
        return nodePreview(value, depth > 0);
      case 'promise':
      case 'weak':
        return span('v-type', constructorName(value));
      default:
        break;
    }
    return collectionPreview(value, kind, depth);
  }

  function collectionPreview(value, kind, depth) {
    const frag = document.createDocumentFragment();
    const name = constructorName(value);
    if (kind === 'array' || kind === 'typedarray') {
      const length = safe(() => value.length, 0);
      // Top level reads "(3) [1, 2, 3]"; nested reads "Array(3)", as in desktop DevTools.
      const label = (kind === 'array' && name === 'Array' && depth === 0 ? '' : name) + '(' + length + ')';
      frag.appendChild(span('v-type', label));
      if (depth > 0) return frag;
      frag.appendChild(document.createTextNode(' ['));
      const count = Math.min(length, PREVIEW_PROPS);
      for (let i = 0; i < count; i++) {
        if (i) frag.appendChild(document.createTextNode(', '));
        const desc = safe(() => Object.getOwnPropertyDescriptor(value, i), null);
        if (!desc) frag.appendChild(span('v-muted', 'empty'));
        else frag.appendChild('value' in desc ? preview(desc.value, depth + 1, true) : span('v-muted', '(…)'));
      }
      if (length > count) frag.appendChild(document.createTextNode(', …'));
      frag.appendChild(document.createTextNode(']'));
      return frag;
    }
    if (kind === 'map' || kind === 'set') {
      const size = safe(() => value.size, 0);
      frag.appendChild(span('v-type', name + '(' + size + ')'));
      if (depth > 0) return frag;
      frag.appendChild(document.createTextNode(' {'));
      let shown = 0;
      safe(() => {
        value.forEach((v, k) => {
          if (shown >= PREVIEW_PROPS) return;
          if (shown) frag.appendChild(document.createTextNode(', '));
          if (kind === 'map') {
            frag.appendChild(preview(k, depth + 1, true));
            frag.appendChild(document.createTextNode(' => '));
          }
          frag.appendChild(preview(v, depth + 1, true));
          shown++;
        });
      });
      if (size > shown) frag.appendChild(document.createTextNode(', …'));
      frag.appendChild(document.createTextNode('}'));
      return frag;
    }
    // Plain objects and class instances.
    if (depth > 0) {
      frag.appendChild(span('v-type', name === 'Object' ? '{…}' : name));
      return frag;
    }
    if (name !== 'Object') frag.appendChild(span('v-type', name + ' '));
    frag.appendChild(document.createTextNode('{'));
    const keys = safe(() => Object.keys(value), []);
    keys.slice(0, PREVIEW_PROPS).forEach((key, i) => {
      if (i) frag.appendChild(document.createTextNode(', '));
      frag.appendChild(span('v-key', keyText(key)));
      frag.appendChild(document.createTextNode(': '));
      const desc = safe(() => Object.getOwnPropertyDescriptor(value, key), null);
      frag.appendChild(desc && 'value' in desc ? preview(desc.value, depth + 1, true) : span('v-muted', '(…)'));
    });
    if (keys.length > PREVIEW_PROPS) frag.appendChild(document.createTextNode(', …'));
    frag.appendChild(document.createTextNode('}'));
    return frag;
  }

  function isExpandable(value) {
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
      case 'node':
        return safe(() => value.childNodes.length > 0 || value.nodeType === 1, false);
      default:
        return false;
    }
  }

  // Builds the child entries of an expanded value. `receiver` is the object
  // getters are called on, so prototype getters (element.id, etc.) still work.
  function entriesOf(value, receiver) {
    const kind = kindOf(value);
    const entries = [];
    if (kind === 'error') {
      const stack = safe(() => value.stack, '');
      if (stack) entries.push({ special: 'stack', text: String(stack) });
    }
    if (kind === 'map' || kind === 'set') {
      let index = 0;
      safe(() => {
        value.forEach((v, k) => {
          entries.push(kind === 'map'
            ? { key: String(index++), pair: [k, v] }
            : { key: String(index++), value: v });
        });
      });
    }
    if (kind === 'node' && receiver === value) {
      const children = safe(() => Array.prototype.slice.call(value.childNodes), []);
      children.forEach((child, i) => entries.push({ key: String(i), value: child }));
    } else {
      const keys = safe(() => Reflect.ownKeys(value), []);
      for (const key of keys) {
        if (kind === 'error' && (key === 'stack' || key === 'message')) continue;
        const desc = safe(() => Object.getOwnPropertyDescriptor(value, key), null);
        if (!desc) continue;
        const entry = { key: keyText(key), dim: !desc.enumerable };
        if ('value' in desc) entry.value = desc.value;
        else entry.getter = desc.get;
        entries.push(entry);
      }
    }
    const proto = safe(() => Object.getPrototypeOf(value), null);
    if (proto) entries.push({ key: '[[Prototype]]', value: proto, dim: true, prototypeOf: receiver });
    return entries;
  }

  function lineFor(key, dim, valueNode) {
    const line = h('div', { class: 'i-line' + (dim ? ' i-dim' : '') }, [span('i-caret i-caret-none', '')]);
    if (key != null) {
      line.appendChild(span('v-key', key));
      line.appendChild(document.createTextNode(': '));
    }
    line.appendChild(valueNode);
    return line;
  }

  function renderEntries(body, entries, receiver) {
    let index = 0;
    function renderChunk() {
      const end = Math.min(entries.length, index + CHUNK);
      for (; index < end; index++) body.appendChild(renderEntry(entries[index], receiver));
      if (index < entries.length) {
        const remaining = entries.length - index;
        const more = h('button', { class: 'i-more', type: 'button' }, 'Show ' + Math.min(CHUNK, remaining) + ' more of ' + remaining);
        more.addEventListener('click', () => {
          more.remove();
          renderChunk();
        });
        body.appendChild(more);
      }
    }
    renderChunk();
  }

  function renderEntry(entry, receiver) {
    if (entry.special === 'stack') {
      return h('pre', { class: 'i-stack' }, entry.text);
    }
    if (entry.pair) {
      const [k, v] = entry.pair;
      const head = document.createDocumentFragment();
      head.appendChild(preview(k, 1, true));
      head.appendChild(document.createTextNode(' => '));
      head.appendChild(preview(v, 1, true));
      return tree(entry.key, head, false, () => [
        { key: 'key', value: k },
        { key: 'value', value: v }
      ]);
    }
    if (entry.getter) {
      const button = h('button', { class: 'i-getter', type: 'button', title: 'Run getter' }, '(…)');
      const line = lineFor(entry.key, entry.dim, button);
      button.addEventListener('click', () => {
        let result;
        try {
          result = entry.getter.call(receiver);
        } catch (err) {
          result = err;
        }
        line.replaceWith(renderValue(entry.key, result, entry.dim, undefined));
      });
      return line;
    }
    return renderValue(entry.key, entry.value, entry.dim, entry.prototypeOf);
  }

  function renderValue(key, value, dim, getterReceiver) {
    if (!isExpandable(value)) return lineFor(key, dim, preview(value, 1, true));
    const receiver = getterReceiver !== undefined ? getterReceiver : value;
    const node = tree(key, preview(value, key == null ? 0 : 1, true), dim, () => entriesOf(value, receiver), receiver);
    if (getterReceiver === undefined) addRevealButton(node, value);
    return node;
  }

  // Elements get a button that shows them in the Elements tool, when it is loaded.
  function addRevealButton(treeNode, value) {
    if (!safe(() => value.nodeType === 1 && value.isConnected, false)) return;
    if (!OTG.tools().some((tool) => tool.id === 'elements')) return;
    const button = h('button', { class: 'i-reveal', type: 'button', title: 'Show in Elements', 'aria-label': 'Show in Elements' }, '⌖');
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      OTG.events.emit('elements:select', value);
    });
    treeNode.firstChild.appendChild(button);
  }

  function tree(key, headContent, dim, getEntries, receiver, startOpen) {
    const caret = span('i-caret', '');
    const head = h('div', { class: 'i-head', role: 'button', tabindex: '0', 'aria-expanded': 'false' }, [caret]);
    if (key != null) {
      head.appendChild(span('v-key', key));
      head.appendChild(document.createTextNode(': '));
    }
    head.appendChild(headContent);
    const body = h('div', { class: 'i-body', hidden: true });
    const node = h('div', { class: 'i-tree' + (dim ? ' i-dim' : '') }, [head, body]);
    let built = false;
    function toggle() {
      const open = body.hidden;
      if (open && !built) {
        built = true;
        renderEntries(body, safe(getEntries, []), receiver);
      }
      body.hidden = !open;
      node.classList.toggle('i-open', open);
      head.setAttribute('aria-expanded', String(open));
    }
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

  // Public entry point.
  // options.raw: show a top-level string without quotes (console style).
  // options.expand: start expanded.
  function inspect(value, options) {
    const opts = options || {};
    if (!isExpandable(value)) {
      const node = preview(value, 0, !opts.raw);
      const wrap = span('i-value', '');
      wrap.appendChild(node);
      return wrap;
    }
    const node = tree(null, preview(value, 0, true), false, () => entriesOf(value, value), value, !!opts.expand);
    addRevealButton(node, value);
    return node;
  }

  // ---------------------------------------------------------------------------
  // Styles
  // ---------------------------------------------------------------------------

  const CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .otg {
      --bg: #ffffff; --bg2: #f4f5f7; --bg3: #e9ebef; --fg: #1f2328; --muted: #6b7280;
      --border: #d5d9e0; --accent: #2563eb; --accent-fg: #ffffff;
      --err-bg: #fdf0f0; --err-fg: #b42318; --err-border: #f5c2c0;
      --warn-bg: #fffaeb; --warn-fg: #8a5a00; --warn-border: #f3dc9b;
      --info-fg: #1d4ed8;
      --c-str: #0b7a3e; --c-num: #1c49c4; --c-kw: #8e44ad; --c-key: #881280;
      --c-fn: #9a3412; --c-tag: #8e2a83; --c-attr: #a0522d; --c-type: #4b5563;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
      font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: var(--fg);
      -webkit-text-size-adjust: 100%;
      text-size-adjust: 100%;
      -webkit-tap-highlight-color: transparent;
    }
    @media (prefers-color-scheme: dark) {
      .otg {
        --bg: #1d1f23; --bg2: #26292e; --bg3: #31353b; --fg: #e4e6ea; --muted: #9aa1ab;
        --border: #3a3f46; --accent: #7aa2f7; --accent-fg: #10131a;
        --err-bg: #3a1f1f; --err-fg: #ff9b93; --err-border: #5c2b2b;
        --warn-bg: #36301a; --warn-fg: #f2cc60; --warn-border: #5a4b1f;
        --info-fg: #8fb4ff;
        --c-str: #8fd19e; --c-num: #9ab8ff; --c-kw: #d19ae8; --c-key: #e7a6e0;
        --c-fn: #f0a875; --c-tag: #e7a6e0; --c-attr: #e8bf8a; --c-type: #aab1bb;
      }
    }
    button { font: inherit; color: inherit; }

    .launcher {
      position: fixed; width: 48px; height: 48px; border-radius: 24px;
      border: 1px solid var(--border); background: var(--bg); color: var(--fg);
      box-shadow: 0 4px 14px rgba(0,0,0,.25); display: flex; align-items: center; justify-content: center;
      padding: 0; cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none;
    }
    .launcher svg { width: 24px; height: 24px; }
    .launcher .badge {
      position: absolute; top: -4px; right: -4px; min-width: 20px; height: 20px; padding: 0 5px;
      border-radius: 10px; background: #d92d20; color: #fff; font-size: 11px; font-weight: 600;
      line-height: 20px; text-align: center;
    }

    .sheet {
      position: fixed; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column;
      background: var(--bg); border-top: 1px solid var(--border); border-radius: 12px 12px 0 0;
      box-shadow: 0 -6px 24px rgba(0,0,0,.18);
      padding-left: env(safe-area-inset-left); padding-right: env(safe-area-inset-right);
      padding-bottom: env(safe-area-inset-bottom);
    }
    .grabber {
      flex: none; height: 20px; display: flex; align-items: center; justify-content: center;
      cursor: ns-resize; touch-action: none;
    }
    .grabber span { width: 40px; height: 5px; border-radius: 3px; background: var(--border); }
    .bar { flex: none; display: flex; align-items: stretch; border-bottom: 1px solid var(--border); }
    .tabs {
      flex: 1; display: flex; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch;
    }
    .tabs::-webkit-scrollbar { display: none; }
    .tab {
      flex: none; min-height: 40px; padding: 0 14px; border: 0; background: none; cursor: pointer;
      color: var(--muted); border-bottom: 2px solid transparent; font-weight: 500;
    }
    .tab[aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent); }
    .close {
      flex: none; width: 44px; min-height: 40px; border: 0; background: none; cursor: pointer;
      font-size: 22px; line-height: 1; color: var(--muted);
    }
    .panels { flex: 1; position: relative; min-height: 0; }
    .panel { position: absolute; inset: 0; display: none; flex-direction: column; min-height: 0; }
    .panel.active { display: flex; }
    .panel-error { padding: 12px; color: var(--err-fg); font-family: var(--mono); white-space: pre-wrap; }
    .empty { padding: 16px; color: var(--muted); }
    .layer { position: fixed; inset: 0; pointer-events: none; }

    /* Value inspector */
    .i-value, .i-tree { font-family: var(--mono); font-size: 12px; }
    .i-tree { display: inline-block; vertical-align: top; max-width: 100%; }
    .i-head { cursor: pointer; white-space: pre-wrap; word-break: break-word; }
    .i-line { white-space: pre-wrap; word-break: break-word; }
    .i-body { padding-left: 14px; }
    .i-body > .i-tree { display: block; }
    .i-caret { display: inline-block; width: 12px; color: var(--muted); }
    .i-caret::before { content: "▸"; display: inline-block; transition: transform .1s; }
    .i-open > .i-head > .i-caret::before { transform: rotate(90deg); }
    .i-caret-none::before { content: ""; }
    .i-dim { opacity: .65; }
    .i-stack { margin: 2px 0 4px; white-space: pre-wrap; word-break: break-word; color: var(--muted); font: inherit; }
    .i-more, .i-getter {
      border: 1px solid var(--border); background: var(--bg2); border-radius: 4px;
      padding: 2px 8px; margin: 2px 0; font-family: var(--mono); font-size: 12px; cursor: pointer;
    }
    .i-getter { padding: 0 6px; margin: 0; }
    .i-reveal {
      margin-left: 6px; padding: 0 6px; border: 1px solid var(--border); border-radius: 4px;
      background: var(--bg2); color: var(--accent); cursor: pointer; font-size: 12px; line-height: 18px;
    }
    .v-str { color: var(--c-str); }
    .v-text { white-space: pre-wrap; }
    .v-num { color: var(--c-num); }
    .v-kw { color: var(--c-kw); }
    .v-sym { color: var(--c-kw); }
    .v-key { color: var(--c-key); }
    .v-fn { color: var(--c-fn); font-style: italic; }
    .v-tag { color: var(--c-tag); }
    .v-attr { color: var(--c-attr); }
    .v-type { color: var(--c-type); }
    .v-date, .v-re { color: var(--c-num); }
    .v-err { color: var(--err-fg); }
    .v-muted { color: var(--muted); }
  `;

  const LAUNCHER_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polyline points="8 7 3 12 8 17"></polyline><polyline points="16 7 21 12 16 17"></polyline>' +
    '<line x1="13.5" y1="5" x2="10.5" y2="19"></line></svg>';

  // ---------------------------------------------------------------------------
  // Shell
  // ---------------------------------------------------------------------------

  // A custom element name keeps page selectors like `div { … }` off the host,
  // and inline styles beat ordinary page rules.
  const host = document.createElement('onthego-root');
  host.setAttribute('data-onthego', 'root');
  host.style.cssText =
    'all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; ' +
    'width: 0 !important; height: 0 !important; z-index: 2147483647 !important; display: block !important;';
  const root = host.attachShadow({ mode: 'open' });
  root.appendChild(h('style', null, CSS));

  const app = h('div', { class: 'otg' });
  root.appendChild(app);

  const badge = h('span', { class: 'badge', hidden: true });
  const launcher = h('button', { class: 'launcher', type: 'button', 'aria-label': 'Open OnTheGo developer tools' });
  launcher.innerHTML = LAUNCHER_ICON;
  launcher.appendChild(badge);

  const tabs = h('nav', { class: 'tabs', role: 'tablist' });
  const closeButton = h('button', { class: 'close', type: 'button', 'aria-label': 'Close' }, '×');
  const grabber = h('div', { class: 'grabber', 'aria-hidden': 'true' }, [h('span')]);
  const panels = h('div', { class: 'panels' });
  const emptyNotice = h('div', { class: 'empty' }, 'No tools loaded yet.');
  panels.appendChild(emptyNotice);
  const sheet = h('section', { class: 'sheet', hidden: true, 'aria-label': 'OnTheGo developer tools' }, [
    grabber,
    h('header', { class: 'bar' }, [tabs, closeButton]),
    panels
  ]);

  app.appendChild(launcher);
  app.appendChild(sheet);
  document.documentElement.appendChild(host);

  // Keep the host attached if the page replaces large parts of the document.
  new MutationObserver(() => {
    if (!host.isConnected) document.documentElement.appendChild(host);
  }).observe(document.documentElement, { childList: true });

  const launcherHidden = /^(hidden|hide|0|false|off)$/i.test(config.launcher || '');

  // ---------------------------------------------------------------------------
  // Tool tabs
  // ---------------------------------------------------------------------------

  const entries = new Map(); // id -> { tool, tab, panel, mounted }
  let activeId = null;
  let openState = false;

  function call(entry, method) {
    const fn = entry.tool.definition[method];
    if (typeof fn !== 'function') return;
    try {
      fn.call(entry.tool.definition, entry.panel, entry.tool.ctx);
    } catch (err) {
      OTG.nativeConsole.error && OTG.nativeConsole.error.call(console, '[OnTheGo]', entry.tool.id, method, err);
    }
  }

  function ensureMounted(entry) {
    if (entry.mounted) return;
    entry.mounted = true;
    const mount = entry.tool.definition.mount;
    if (typeof mount !== 'function') return;
    try {
      mount.call(entry.tool.definition, entry.panel, entry.tool.ctx);
    } catch (err) {
      entry.panel.textContent = '';
      entry.panel.appendChild(h('div', { class: 'panel-error' },
        'The "' + entry.tool.id + '" tool failed to start.\n' + (err && err.stack ? err.stack : String(err))));
    }
  }

  function select(id) {
    const next = entries.get(id);
    if (!next) return;
    const previous = activeId ? entries.get(activeId) : null;
    if (previous && previous !== next) {
      previous.tab.setAttribute('aria-selected', 'false');
      previous.panel.classList.remove('active');
      if (openState) call(previous, 'hide');
    }
    activeId = id;
    settings.set('active', id);
    next.tab.setAttribute('aria-selected', 'true');
    next.panel.classList.add('active');
    if (openState) {
      ensureMounted(next);
      if (previous !== next) call(next, 'show');
    }
  }

  function addTool(tool) {
    if (entries.has(tool.id)) return;
    emptyNotice.remove();
    const tab = h('button', {
      class: 'tab', type: 'button', role: 'tab', 'aria-selected': 'false', 'data-tool': tool.id
    }, tool.title);
    const panel = h('div', { class: 'panel', role: 'tabpanel', 'data-tool': tool.id });
    tab.addEventListener('click', () => select(tool.id));
    tabs.appendChild(tab);
    panels.appendChild(panel);
    const entry = { tool, tab, panel, mounted: false };
    entries.set(tool.id, entry);
    const remembered = settings.get('active', null);
    if (!activeId || tool.id === remembered) select(tool.id);
    if (pendingOpen && (pendingOpen === true || pendingOpen === tool.id)) {
      const target = pendingOpen === true ? activeId : tool.id;
      pendingOpen = null;
      open(target);
    }
  }

  // ---------------------------------------------------------------------------
  // Open / close
  // ---------------------------------------------------------------------------

  function open(id) {
    if (id && entries.has(id) && id !== activeId) select(id);
    if (openState) return;
    openState = true;
    sheet.hidden = false;
    launcher.hidden = true;
    applySheetGeometry();
    clearBadge();
    const entry = activeId ? entries.get(activeId) : null;
    if (entry) {
      ensureMounted(entry);
      call(entry, 'show');
    }
    OTG.events.emit('ui:open', { tool: activeId });
  }

  function close() {
    if (!openState) return;
    openState = false;
    sheet.hidden = true;
    launcher.hidden = launcherHidden;
    const entry = activeId ? entries.get(activeId) : null;
    if (entry) call(entry, 'hide');
    OTG.events.emit('ui:close', { tool: activeId });
  }

  function toggle() {
    if (openState) close();
    else open();
  }

  closeButton.addEventListener('click', close);

  // ---------------------------------------------------------------------------
  // Sheet geometry: resizable height, kept above the on-screen keyboard
  // ---------------------------------------------------------------------------

  let heightRatio = Number(settings.get('height', 0.5)) || 0.5;

  function viewport() {
    const vv = window.visualViewport;
    if (!vv) return { height: window.innerHeight, keyboardOffset: 0 };
    // On iOS the layout viewport does not shrink for the keyboard; the visual
    // viewport does. Lift the sheet by the difference so it stays visible.
    const keyboardOffset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    return { height: vv.height, keyboardOffset };
  }

  function clampHeight(px, viewportHeight) {
    return Math.max(Math.min(MIN_SHEET_HEIGHT, viewportHeight), Math.min(px, viewportHeight - 8));
  }

  function applySheetGeometry() {
    if (!openState) return;
    const vp = viewport();
    sheet.style.bottom = vp.keyboardOffset + 'px';
    sheet.style.height = clampHeight(heightRatio * window.innerHeight, vp.height) + 'px';
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', applySheetGeometry);
    window.visualViewport.addEventListener('scroll', applySheetGeometry);
  }
  window.addEventListener('resize', () => {
    applySheetGeometry();
    placeLauncher();
  });

  grabber.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    grabber.setPointerCapture(event.pointerId);
    const startY = event.clientY;
    const startHeight = sheet.getBoundingClientRect().height;
    function move(e) {
      const vp = viewport();
      const height = clampHeight(startHeight + (startY - e.clientY), vp.height);
      sheet.style.height = height + 'px';
      heightRatio = height / window.innerHeight;
    }
    function end() {
      grabber.removeEventListener('pointermove', move);
      grabber.removeEventListener('pointerup', end);
      grabber.removeEventListener('pointercancel', end);
      settings.set('height', Number(heightRatio.toFixed(3)));
    }
    grabber.addEventListener('pointermove', move);
    grabber.addEventListener('pointerup', end);
    grabber.addEventListener('pointercancel', end);
  });

  // ---------------------------------------------------------------------------
  // Launcher: tap to open, drag to move
  // ---------------------------------------------------------------------------

  // Offsets from the right and bottom edges, in px.
  let launcherPos = settings.get('launcher', null) || { right: 16, bottom: 16 };

  function placeLauncher() {
    const size = 48;
    const maxRight = Math.max(0, window.innerWidth - size);
    const maxBottom = Math.max(0, window.innerHeight - size);
    launcherPos = {
      right: Math.min(Math.max(0, launcherPos.right), maxRight),
      bottom: Math.min(Math.max(0, launcherPos.bottom), maxBottom)
    };
    launcher.style.right = 'calc(' + launcherPos.right + 'px + env(safe-area-inset-right))';
    launcher.style.bottom = 'calc(' + launcherPos.bottom + 'px + env(safe-area-inset-bottom))';
  }

  launcher.addEventListener('pointerdown', (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    launcher.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startY = event.clientY;
    const start = { right: launcherPos.right, bottom: launcherPos.bottom };
    let dragging = false;
    function move(e) {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      dragging = true;
      launcherPos = { right: start.right - dx, bottom: start.bottom - dy };
      placeLauncher();
    }
    function end(e) {
      launcher.removeEventListener('pointermove', move);
      launcher.removeEventListener('pointerup', end);
      launcher.removeEventListener('pointercancel', end);
      if (dragging) settings.set('launcher', launcherPos);
      else if (e.type === 'pointerup') open();
    }
    launcher.addEventListener('pointermove', move);
    launcher.addEventListener('pointerup', end);
    launcher.addEventListener('pointercancel', end);
  });
  // Keyboard activation (pointer taps are handled above).
  launcher.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  });

  placeLauncher();
  launcher.hidden = launcherHidden;

  // ---------------------------------------------------------------------------
  // Error badge on the launcher
  // ---------------------------------------------------------------------------

  let unseenErrors = 0;

  function renderBadge() {
    badge.hidden = unseenErrors === 0;
    badge.textContent = unseenErrors > 99 ? '99+' : String(unseenErrors);
    launcher.setAttribute('aria-label', 'Open OnTheGo developer tools' +
      (unseenErrors ? ' (' + unseenErrors + ' new errors)' : ''));
  }

  function clearBadge() {
    unseenErrors = 0;
    renderBadge();
  }

  OTG.capture.all().forEach((record) => {
    if (record.level === 'error') unseenErrors++;
  });
  OTG.capture.subscribe((record) => {
    if (record.level === 'error' && !openState) {
      unseenErrors++;
      renderBadge();
    }
  });
  renderBadge();

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  const styled = new Set();

  OTG.ui = {
    root,
    host,
    h,
    inspect,
    open,
    close,
    toggle,
    select,
    isOpen: () => openState,
    // Adds a stylesheet to the shadow root once per key.
    addStyle(css, key) {
      const id = key || css;
      if (styled.has(id)) return;
      styled.add(id);
      root.insertBefore(h('style', null, css), app);
    },
    // True for nodes that belong to OnTheGo itself (its UI and its scripts),
    // so tools such as an element inspector can skip them.
    isOwn(node) {
      if (!node) return false;
      if (node === host || host.contains(node)) return true;
      if (safe(() => node.getRootNode() === root, false)) return true;
      return safe(() => node.nodeType === 1 && node.hasAttribute('data-onthego'), false);
    },
    // A full-viewport layer that sits above the page and below the launcher
    // and panel. It ignores pointer events; children can opt back in.
    addLayer() {
      const layer = h('div', { class: 'layer' });
      app.insertBefore(layer, app.firstChild);
      return layer;
    },
    // The vertical span of the viewport not covered by the panel, in px.
    visibleArea() {
      const bottom = openState ? sheet.getBoundingClientRect().top : window.innerHeight;
      return { top: 0, bottom: Math.max(0, bottom) };
    }
  };

  // Open at startup when asked: open=1 / true opens the active tool,
  // open=<tool id> opens that tool once it registers.
  let pendingOpen = null;
  if (config.open != null && !/^(0|false|no|off)$/i.test(config.open)) {
    pendingOpen = /^(1|true|yes|on|)$/i.test(config.open) ? true : String(config.open).toLowerCase();
  }

  OTG.onRegister(addTool);
})();
