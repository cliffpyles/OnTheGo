/*!
 * OnTheGo tool: Elements
 *
 * Browse the DOM as a tree, pick an element by tapping it on the page, and
 * see its matched CSS rules, computed styles, box model, and attributes.
 * The selected element is highlighted on the page (margin, border, padding,
 * content) and is available as $0 in the console.
 */
(function () {
  'use strict';

  const OTG = window.OnTheGo;
  if (!OTG || !OTG.__bootstrapped) {
    if (window.console) console.warn('[OnTheGo] tools/elements.js needs bootstrap.js to run first.');
    return;
  }

  const CHILD_LIMIT = 200;
  const INLINE_TEXT_LIMIT = 80;
  const VIEWS = [
    { id: 'tree', label: 'Tree' },
    { id: 'styles', label: 'Styles' },
    { id: 'computed', label: 'Computed' },
    { id: 'box', label: 'Box' },
    { id: 'attrs', label: 'Attributes' }
  ];
  const COMMON_PROPERTIES = [
    'display', 'position', 'box-sizing', 'width', 'height', 'min-width', 'max-width',
    'min-height', 'max-height', 'margin', 'padding', 'border', 'border-radius',
    'top', 'right', 'bottom', 'left', 'z-index', 'overflow',
    'flex', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-self', 'gap',
    'grid-template-columns', 'grid-template-rows', 'order',
    'font-family', 'font-size', 'font-weight', 'line-height', 'color', 'text-align', 'white-space',
    'background-color', 'background-image', 'opacity', 'visibility', 'transform', 'transition',
    'pointer-events', 'cursor'
  ];

  const VOID_ELEMENTS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'
  ]);

  const ICON_PICK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true"><path d="M4 4l7 17 2.5-7.5L21 11z"></path></svg>';

  const CSS = `
    .el { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .el-toolbar {
      flex: none; display: flex; align-items: center; gap: 6px; padding: 6px 8px;
      border-bottom: 1px solid var(--border);
    }
    .el-btn {
      flex: none; height: 32px; min-width: 32px; padding: 0 10px; border-radius: 16px;
      border: 1px solid var(--border); background: var(--bg); color: var(--fg); cursor: pointer;
      font-size: 13px; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    }
    .el-btn[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
    .el-btn:disabled { opacity: .45; cursor: default; }
    .el-btn svg { width: 16px; height: 16px; }
    .el-crumbs {
      flex: 1; min-width: 0; display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none;
      font-family: var(--mono); font-size: 12px;
    }
    .el-crumbs::-webkit-scrollbar { display: none; }
    .el-crumb {
      flex: none; border: 0; background: none; padding: 6px; border-radius: 4px; cursor: pointer;
      color: var(--c-tag); white-space: nowrap; font: inherit;
    }
    .el-crumb.current { background: var(--bg3); }
    .el-crumbs .el-none { color: var(--muted); padding: 6px; font-family: inherit; }
    .el-views { flex: none; display: flex; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid var(--border); }
    .el-views::-webkit-scrollbar { display: none; }
    .el-view {
      flex: none; height: 34px; padding: 0 12px; border: 0; background: none; cursor: pointer;
      color: var(--muted); border-bottom: 2px solid transparent; font-size: 13px;
    }
    .el-view[aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent); }
    .el-body {
      flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
    }
    .el-empty { padding: 16px; color: var(--muted); }
    .el-note { padding: 6px 10px; color: var(--muted); font-size: 12px; }

    .el-tree { font-family: var(--mono); font-size: 12px; padding: 2px 0 8px; }
    .el-row {
      display: flex; align-items: flex-start; min-height: 30px; padding: 6px 8px 6px 0;
      cursor: pointer; word-break: break-word;
    }
    .el-row.selected { background: var(--bg3); }
    .el-caret {
      flex: none; width: 26px; margin: -6px 0; align-self: stretch; display: flex;
      align-items: center; justify-content: center; color: var(--muted);
    }
    .el-caret.open { transform: rotate(90deg); }
    .el-label { flex: 1; min-width: 0; white-space: pre-wrap; }
    .el-sel-marker { color: var(--muted); }
    .el-more { color: var(--accent); }

    .el-section { border-bottom: 1px solid var(--border); }
    .el-section-title {
      padding: 8px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: .03em;
      text-transform: uppercase; color: var(--muted);
    }
    .el-rule { padding: 6px 10px 8px; border-top: 1px solid var(--bg3); font-family: var(--mono); font-size: 12px; }
    .el-rule-head { display: flex; justify-content: space-between; gap: 8px; }
    .el-selector { color: var(--c-tag); word-break: break-word; }
    .el-selector .dim { color: var(--muted); }
    .el-source { flex: none; color: var(--muted); font-size: 11px; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .el-cond { color: var(--muted); font-size: 11px; }
    .el-decl { padding-left: 14px; word-break: break-word; }
    .el-decl.overridden { text-decoration: line-through; opacity: .55; }
    .el-prop { color: var(--c-key); }
    .el-important { color: var(--c-kw); }
    .el-textarea, .el-input {
      width: 100%; border: 1px solid var(--border); border-radius: 6px; background: var(--bg2);
      color: var(--fg); padding: 6px 8px; font: 16px/1.35 var(--mono);
    }
    .el-textarea { min-height: 60px; resize: vertical; }
    .el-pad { padding: 4px 10px 10px; }
    .el-filter {
      width: 100%; height: 34px; padding: 0 10px; border-radius: 17px; border: 1px solid var(--border);
      background: var(--bg2); color: var(--fg); font: 16px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .el-kv {
      display: flex; gap: 8px; padding: 4px 10px; font-family: var(--mono); font-size: 12px;
      border-top: 1px solid var(--bg3); word-break: break-word; align-items: baseline;
    }
    .el-kv .k { flex: none; width: 42%; color: var(--c-key); }
    .el-kv .v { flex: 1; min-width: 0; }
    .el-swatch {
      display: inline-block; width: 11px; height: 11px; margin-right: 5px; border-radius: 2px;
      border: 1px solid var(--border); vertical-align: -1px;
    }
    .el-showall { margin: 8px 10px; }

    .el-box { padding: 12px 10px; display: flex; justify-content: center; font-family: var(--mono); font-size: 11px; }
    .el-layer {
      display: grid; grid-template-columns: auto 1fr auto; grid-template-rows: auto 1fr auto;
      border: 1px dashed rgba(0,0,0,.35); text-align: center; align-items: center; min-width: 0;
    }
    .el-layer > .t, .el-layer > .b { grid-column: 1 / 4; padding: 2px 4px; }
    .el-layer > .l, .el-layer > .r { padding: 0 6px; }
    .el-layer > .name {
      grid-column: 1 / 4; grid-row: 1; justify-self: start; padding: 2px 4px; font-size: 10px; opacity: .8;
    }
    .el-layer.margin { background: rgba(246,178,107,.45); width: 100%; max-width: 360px; }
    .el-layer.border { background: rgba(255,229,153,.7); }
    .el-layer.padding { background: rgba(147,196,125,.55); }
    .el-content { background: rgba(111,168,220,.6); padding: 8px 6px; border: 1px solid rgba(0,0,0,.35); white-space: nowrap; }
    .el-layer, .el-content { color: #1f2328; }

    .el-attr { display: flex; gap: 6px; padding: 6px 10px; border-top: 1px solid var(--bg3); align-items: center; }
    .el-attr .name { flex: none; max-width: 38%; font-family: var(--mono); font-size: 12px; color: var(--c-attr); word-break: break-all; }
    .el-attr .el-input { flex: 1; min-width: 0; }
    .el-attr-add { display: flex; gap: 6px; padding: 8px 10px; border-top: 1px solid var(--border); }
    .el-attr-add .el-input { flex: 1; min-width: 0; }
    .el-error { padding: 4px 10px; color: var(--err-fg); font-size: 12px; }

    /* Page overlay (lives in the wrapper's layer) */
    .el-ov { position: fixed; display: none; box-sizing: border-box; border-style: solid; }
    .el-ov.margin { border-color: rgba(246,178,107,.55); }
    .el-ov.border { border-color: rgba(255,229,153,.65); }
    .el-ov.padding { border-color: rgba(147,196,125,.55); }
    .el-ov.content { background: rgba(111,168,220,.55); border: 0; }
    .el-ov-label {
      position: fixed; display: none; max-width: calc(100vw - 16px); padding: 3px 7px; border-radius: 4px;
      background: #1f2328; color: #fff; font: 11px/1.4 var(--mono); white-space: nowrap; overflow: hidden;
      text-overflow: ellipsis; box-shadow: 0 2px 6px rgba(0,0,0,.3);
    }
    .el-ov-label .dim { color: #9aa1ab; }
    .el-ov.flash { animation: el-flash .9s ease-out 1; }
    @keyframes el-flash { 0%, 40% { background: rgba(37,99,235,.55); } 100% { background: rgba(111,168,220,.55); } }
    .el-banner {
      position: fixed; left: 50%; transform: translateX(-50%); top: calc(10px + env(safe-area-inset-top));
      display: none; align-items: center; gap: 10px; padding: 6px 6px 6px 14px; border-radius: 22px;
      background: #1f2328; color: #fff; font-size: 14px; pointer-events: auto;
      box-shadow: 0 4px 14px rgba(0,0,0,.3); white-space: nowrap;
    }
    .el-banner button {
      height: 32px; padding: 0 14px; border-radius: 16px; border: 0; background: #fff; color: #1f2328;
      font-weight: 600; cursor: pointer;
    }
  `;

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  const S = {
    ctx: null,
    ui: null,
    selected: null,
    expanded: new WeakSet(),
    childLimits: new WeakMap(),
    view: 'tree',
    visible: false,
    picking: false,
    hover: null,
    treeDirty: true,
    detailsDirty: true,
    showAllComputed: false,
    computedFilter: '',
    els: {}
  };

  const h = (...args) => S.ui.h(...args);
  const isOwn = (node) => S.ui.isOwn(node);

  // ---------------------------------------------------------------------------
  // Labels
  // ---------------------------------------------------------------------------

  function shortLabel(el) {
    if (!el || el.nodeType !== 1) return '';
    let text = el.tagName.toLowerCase();
    if (el.id) text += '#' + el.id;
    const cls = typeof el.className === 'string' ? el.className : el.getAttribute('class') || '';
    const classes = cls.trim() ? cls.trim().split(/\s+/) : [];
    if (classes.length) text += '.' + classes.slice(0, 2).join('.') + (classes.length > 2 ? '…' : '');
    return text;
  }

  function span(cls, text) {
    const el = document.createElement('span');
    el.className = cls;
    el.textContent = text;
    return el;
  }

  function truncate(text, max) {
    return text.length > max ? text.slice(0, max) + '…' : text;
  }

  // ---------------------------------------------------------------------------
  // DOM tree
  // ---------------------------------------------------------------------------

  function visibleChildren(node) {
    const out = [];
    if (node.nodeType === 1 && node.shadowRoot && !isOwn(node)) out.push(node.shadowRoot);
    for (const child of node.childNodes) {
      if (isOwn(child)) continue;
      if (child.nodeType === 1) out.push(child);
      else if (child.nodeType === 3 && child.nodeValue.trim() !== '') out.push(child);
      else if (child.nodeType === 8) out.push(child);
    }
    return out;
  }

  // An element whose only content is a short text node renders on one line.
  function inlineText(el) {
    if (el.nodeType !== 1 || el.shadowRoot) return null;
    const kids = visibleChildren(el);
    if (kids.length !== 1 || kids[0].nodeType !== 3) return null;
    const text = kids[0].nodeValue.trim();
    return text.length <= INLINE_TEXT_LIMIT ? text : null;
  }

  function isExpandable(node) {
    if (node.nodeType === 11) return visibleChildren(node).length > 0;
    if (node.nodeType !== 1) return false;
    return inlineText(node) === null && visibleChildren(node).length > 0;
  }

  function openTagNodes(el, closed) {
    const frag = document.createDocumentFragment();
    const tag = el.tagName.toLowerCase();
    frag.appendChild(span('v-tag', '<' + tag));
    for (const attr of Array.from(el.attributes)) {
      frag.appendChild(document.createTextNode(' '));
      frag.appendChild(span('v-attr', attr.name));
      if (attr.value !== '') {
        frag.appendChild(document.createTextNode('='));
        frag.appendChild(span('v-str', '"' + truncate(attr.value, 120) + '"'));
      }
    }
    frag.appendChild(span('v-tag', '>'));
    if (closed !== undefined) {
      if (closed) frag.appendChild(span('', closed));
      frag.appendChild(span('v-tag', '</' + tag + '>'));
    }
    return frag;
  }

  function rowLabel(node) {
    const label = span('el-label', '');
    switch (node.nodeType) {
      case 1: {
        const text = inlineText(node);
        if (text !== null) {
          label.appendChild(openTagNodes(node, text));
        } else if (visibleChildren(node).length === 0) {
          const isVoid = VOID_ELEMENTS.has(node.tagName.toLowerCase()) && node.namespaceURI === 'http://www.w3.org/1999/xhtml';
          label.appendChild(openTagNodes(node, isVoid ? undefined : ''));
        } else {
          label.appendChild(openTagNodes(node));
          if (!S.expanded.has(node)) {
            label.appendChild(span('v-muted', '…'));
            label.appendChild(span('v-tag', '</' + node.tagName.toLowerCase() + '>'));
          }
        }
        if (node === S.selected) label.appendChild(span('el-sel-marker', '  == $0'));
        break;
      }
      case 3:
        label.appendChild(span('v-text', '"' + truncate(node.nodeValue.trim(), 300) + '"'));
        break;
      case 8:
        label.appendChild(span('v-muted', '<!--' + truncate(node.nodeValue, 200) + '-->'));
        break;
      case 11:
        label.appendChild(span('v-muted', '#shadow-root (' + (node.mode || 'open') + ')'));
        break;
      default:
        label.appendChild(span('v-muted', node.nodeName));
    }
    return label;
  }

  function buildRow(node, depth) {
    const expandable = isExpandable(node);
    const open = expandable && S.expanded.has(node);
    const caret = span('el-caret' + (open ? ' open' : ''), expandable ? '▸' : '');
    const row = h('div', {
      class: 'el-row' + (node === S.selected ? ' selected' : ''),
      style: { paddingLeft: depth * 12 + 'px' }
    }, [caret, rowLabel(node)]);
    row._otgNode = node;
    caret._otgToggle = expandable;
    return row;
  }

  function walk(node, depth, frag) {
    frag.appendChild(buildRow(node, depth));
    if (!isExpandable(node) || !S.expanded.has(node)) return;
    const kids = visibleChildren(node);
    const limit = S.childLimits.get(node) || CHILD_LIMIT;
    kids.slice(0, limit).forEach((child) => walk(child, depth + 1, frag));
    if (kids.length > limit) {
      const more = h('div', { class: 'el-row', style: { paddingLeft: (depth + 1) * 12 + 'px' } }, [
        span('el-caret', ''),
        span('el-label el-more', 'Show ' + Math.min(CHILD_LIMIT, kids.length - limit) + ' more of ' + (kids.length - limit))
      ]);
      more._otgMore = { node, limit: limit + CHILD_LIMIT };
      frag.appendChild(more);
    }
  }

  function renderTree() {
    const body = S.els.body;
    const tree = h('div', { class: 'el-tree', role: 'tree' });
    const frag = document.createDocumentFragment();
    walk(document.documentElement, 0, frag);
    tree.appendChild(frag);
    const scroll = body.scrollTop;
    body.textContent = '';
    body.appendChild(tree);
    body.scrollTop = scroll;
    S.treeDirty = false;
  }

  function onTreeClick(event) {
    const row = event.target.closest('.el-row');
    if (!row) return;
    if (row._otgMore) {
      S.childLimits.set(row._otgMore.node, row._otgMore.limit);
      renderTree();
      return;
    }
    const node = row._otgNode;
    if (!node) return;
    const onCaret = event.target.closest('.el-caret');
    if ((onCaret && onCaret._otgToggle) || node.nodeType === 11) {
      if (S.expanded.has(node)) S.expanded.delete(node);
      else S.expanded.add(node);
      renderTree();
      return;
    }
    const element = node.nodeType === 1 ? node : node.parentElement;
    if (element) select(element, { keepScroll: true });
  }

  // Expands every ancestor of el (across shadow roots) so it shows in the tree.
  function reveal(el) {
    let node = el.parentNode;
    while (node) {
      S.expanded.add(node);
      if (node.nodeType === 11 && node.host) {
        S.expanded.add(node.host);
        node = node.host.parentNode;
      } else {
        node = node.parentNode;
      }
    }
  }

  function scrollSelectedRowIntoView() {
    const body = S.els.body;
    const rows = body.querySelectorAll('.el-row.selected');
    const row = rows[0];
    if (!row) return;
    const top = row.offsetTop;
    if (top < body.scrollTop || top + row.offsetHeight > body.scrollTop + body.clientHeight) {
      body.scrollTop = Math.max(0, top - body.clientHeight / 3);
    }
  }

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------

  function select(el, options) {
    const opts = options || {};
    S.selected = el;
    window.$0 = el;
    if (el) reveal(el);
    renderCrumbs();
    S.treeDirty = true;
    S.detailsDirty = true;
    if (S.visible) {
      renderView();
      if (S.view === 'tree' && !opts.keepScroll) scrollSelectedRowIntoView();
    }
    updateButtons();
    startOverlay();
  }

  function ancestors(el) {
    const chain = [];
    let node = el;
    while (node) {
      if (node.nodeType === 1) chain.unshift(node);
      node = node.parentNode && node.parentNode.nodeType === 11 ? node.parentNode.host : node.parentNode;
    }
    return chain;
  }

  function renderCrumbs() {
    const crumbs = S.els.crumbs;
    crumbs.textContent = '';
    if (!S.selected) {
      crumbs.appendChild(span('el-none', 'Nothing selected'));
      return;
    }
    for (const el of ancestors(S.selected)) {
      const button = h('button', { class: 'el-crumb' + (el === S.selected ? ' current' : ''), type: 'button' }, shortLabel(el));
      button.addEventListener('click', () => select(el));
      crumbs.appendChild(button);
    }
    crumbs.scrollLeft = crumbs.scrollWidth;
  }

  function updateButtons() {
    const has = !!(S.selected && S.selected.isConnected);
    S.els.scrollButton.disabled = !has;
    S.els.logButton.disabled = !S.selected;
    S.els.pickButton.setAttribute('aria-pressed', String(S.picking));
  }

  // ---------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------

  function setView(id) {
    S.view = id;
    S.ctx.settings.set('view', id);
    for (const button of S.els.views.children) {
      button.setAttribute('aria-selected', String(button.getAttribute('data-view') === id));
    }
    S.els.body.scrollTop = 0;
    S.detailsDirty = true;
    renderView();
    if (id === 'tree') scrollSelectedRowIntoView();
  }

  function renderView() {
    if (S.view === 'tree') {
      renderTree();
      return;
    }
    const body = S.els.body;
    body.textContent = '';
    const el = S.selected;
    if (!el) {
      body.appendChild(h('div', { class: 'el-empty' }, 'Select an element in the tree, or tap Pick and then tap something on the page.'));
    } else {
      if (!el.isConnected) body.appendChild(h('div', { class: 'el-note' }, 'This element is no longer in the document.'));
      if (S.view === 'styles') renderStyles(body, el);
      else if (S.view === 'computed') renderComputed(body, el);
      else if (S.view === 'box') renderBox(body, el);
      else if (S.view === 'attrs') renderAttributes(body, el);
    }
    S.detailsDirty = false;
  }

  // --- Styles: inline style and matched rules -------------------------------

  // Splits a declaration block on semicolons that are outside quotes and parentheses.
  function parseDeclarations(cssText) {
    const out = [];
    let depth = 0;
    let quote = null;
    let start = 0;
    const push = (chunk) => {
      const index = chunk.indexOf(':');
      if (index <= 0) return;
      const prop = chunk.slice(0, index).trim();
      let value = chunk.slice(index + 1).trim();
      const important = /!\s*important\s*$/i.test(value);
      if (important) value = value.replace(/!\s*important\s*$/i, '').trim();
      if (prop) out.push({ prop: prop.toLowerCase().indexOf('--') === 0 ? prop : prop.toLowerCase(), value, important });
    };
    for (let i = 0; i < cssText.length; i++) {
      const ch = cssText[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ';' && depth === 0) {
        push(cssText.slice(start, i));
        start = i + 1;
      }
    }
    push(cssText.slice(start));
    return out;
  }

  // Splits a selector list on top-level commas.
  function splitSelectors(text) {
    const parts = [];
    let depth = 0;
    let quote = null;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth--;
      else if (ch === ',' && depth === 0) {
        parts.push(text.slice(start, i).trim());
        start = i + 1;
      }
    }
    parts.push(text.slice(start).trim());
    return parts.filter(Boolean);
  }

  // Approximate specificity [ids, classes, types] of one complex selector.
  function specificity(selector) {
    let s = selector.replace(/\\./g, 'x').replace(/"[^"]*"|'[^']*'/g, '""');
    s = s.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '');
    s = s.replace(/:(?:is|not|has|matches|-webkit-any|-moz-any)\(/g, ' (');
    let b = 0;
    let c = 0;
    s = s.replace(/\[[^\]]*\]/g, () => { b++; return ' '; });
    s = s.replace(/::[\w-]+(\([^)]*\))?/g, () => { c++; return ' '; });
    s = s.replace(/:(before|after|first-line|first-letter)\b/g, () => { c++; return ' '; });
    const a = (s.match(/#[\w-]+/g) || []).length;
    s = s.replace(/#[\w-]+/g, ' ');
    b += (s.match(/\.[\w-]+/g) || []).length;
    s = s.replace(/\.[\w-]+/g, ' ');
    b += (s.match(/:[\w-]+/g) || []).length;
    s = s.replace(/:[\w-]+(\([^)]*\))?/g, ' ');
    c += (s.match(/(^|[\s>+~(])[a-zA-Z][\w-]*/g) || []).length;
    return [a, b, c];
  }

  function compareSpecificity(x, y) {
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  }

  function sheetLabel(sheet, index) {
    if (sheet.href) {
      try {
        const url = new URL(sheet.href);
        return url.pathname.split('/').pop() || url.host;
      } catch (err) {
        return sheet.href;
      }
    }
    if (sheet.ownerNode) return '<style> #' + (index + 1);
    return 'constructed sheet';
  }

  function matchedRules(el) {
    const found = [];
    let order = 0;
    let blocked = 0;
    const root = el.getRootNode();
    const sheets = [];
    try {
      Array.from(root.styleSheets || []).forEach((sheet) => sheets.push(sheet));
      Array.from(root.adoptedStyleSheets || []).forEach((sheet) => sheets.push(sheet));
    } catch (err) { /* ignore */ }

    function visit(rules, source, conditions) {
      for (const rule of Array.from(rules)) {
        if (rule.selectorText !== undefined && rule.style) {
          const parts = splitSelectors(rule.selectorText);
          let best = null;
          const matched = [];
          for (const part of parts) {
            let ok = false;
            try {
              ok = el.matches(part);
            } catch (err) {
              ok = false;
            }
            matched.push(ok);
            if (ok) {
              const spec = specificity(part);
              if (!best || compareSpecificity(spec, best) > 0) best = spec;
            }
          }
          if (best) {
            found.push({
              selectors: parts, matched, specificity: best, order: order++, source,
              conditions: conditions.slice(), decls: parseDeclarations(rule.style.cssText)
            });
          } else {
            order++;
          }
          continue;
        }
        if (rule.styleSheet) {
          // @import
          try {
            visit(rule.styleSheet.cssRules, source, conditions);
          } catch (err) {
            blocked++;
          }
          continue;
        }
        if (rule.cssRules) {
          const next = conditions.slice();
          if (rule.media && rule.media.mediaText) {
            if (!window.matchMedia(rule.media.mediaText).matches) continue;
            next.push('@media ' + rule.media.mediaText);
          } else if (rule.conditionText !== undefined) {
            const name = typeof CSSSupportsRule !== 'undefined' && rule instanceof CSSSupportsRule ? '@supports' : '@container';
            if (name === '@supports' && window.CSS && CSS.supports && !CSS.supports(rule.conditionText)) continue;
            next.push(name + ' ' + rule.conditionText);
          } else if (rule.name !== undefined && typeof CSSLayerBlockRule !== 'undefined' && rule instanceof CSSLayerBlockRule) {
            next.push('@layer ' + rule.name);
          }
          try {
            visit(rule.cssRules, source, next);
          } catch (err) { /* ignore */ }
        }
      }
    }

    sheets.forEach((sheet, index) => {
      if (sheet.disabled) return;
      try {
        if (sheet.media && sheet.media.mediaText && !window.matchMedia(sheet.media.mediaText).matches) return;
      } catch (err) { /* ignore */ }
      let rules;
      try {
        rules = sheet.cssRules;
      } catch (err) {
        blocked++;
        return;
      }
      visit(rules, sheetLabel(sheet, index), []);
    });

    // Highest priority first: specificity, then later source order.
    found.sort((x, y) => compareSpecificity(y.specificity, x.specificity) || y.order - x.order);
    return { rules: found, blocked };
  }

  // Marks declarations that lose the cascade to another one (approximate:
  // shorthands and longhands are not reconciled).
  function markOverridden(blocks) {
    const winners = Object.create(null);
    for (const block of blocks) {
      for (const decl of block.decls) {
        const current = winners[decl.prop];
        if (!current || (decl.important && !current.important)) winners[decl.prop] = decl;
      }
    }
    for (const block of blocks) {
      for (const decl of block.decls) decl.overridden = winners[decl.prop] !== decl;
    }
  }

  function declNodes(decl) {
    return h('div', { class: 'el-decl' + (decl.overridden ? ' overridden' : '') }, [
      span('el-prop', decl.prop),
      ': ',
      colorSwatch(decl.value),
      decl.value,
      decl.important ? span('el-important', ' !important') : null,
      ';'
    ]);
  }

  function renderStyles(body, el) {
    const inline = { inline: true, decls: parseDeclarations(el.getAttribute('style') || '') };
    const { rules, blocked } = matchedRules(el);
    markOverridden([inline].concat(rules));

    const textarea = h('textarea', {
      class: 'el-textarea', rows: '2', placeholder: 'color: red; padding: 8px',
      autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Inline style'
    });
    textarea.value = el.getAttribute('style') || '';
    textarea.addEventListener('input', () => {
      const value = textarea.value.trim();
      if (value) el.setAttribute('style', textarea.value);
      else el.removeAttribute('style');
    });
    body.appendChild(h('div', { class: 'el-section' }, [
      h('div', { class: 'el-section-title' }, 'element.style (editable)'),
      h('div', { class: 'el-pad' }, [textarea])
    ]));

    const section = h('div', { class: 'el-section' }, [h('div', { class: 'el-section-title' }, 'Matched rules')]);
    if (!rules.length) section.appendChild(h('div', { class: 'el-note' }, 'No stylesheet rules match this element.'));
    for (const rule of rules) {
      const selector = span('el-selector', '');
      rule.selectors.forEach((part, i) => {
        if (i) selector.appendChild(span('dim', ', '));
        selector.appendChild(span(rule.matched[i] ? '' : 'dim', part));
      });
      const box = h('div', { class: 'el-rule' }, [
        rule.conditions.length ? h('div', { class: 'el-cond' }, rule.conditions.join(' › ')) : null,
        h('div', { class: 'el-rule-head' }, [selector, span('el-source', rule.source)])
      ]);
      rule.decls.forEach((decl) => box.appendChild(declNodes(decl)));
      section.appendChild(box);
    }
    if (blocked) {
      section.appendChild(h('div', { class: 'el-note' },
        blocked + ' stylesheet' + (blocked === 1 ? '' : 's') + ' could not be read (cross-origin without CORS), so their rules are not listed.'));
    }
    section.appendChild(h('div', { class: 'el-note' },
      'Rules are ordered by specificity and source order. Struck-through declarations lose to another one; this is an approximation.'));
    body.appendChild(section);
  }

  // --- Computed --------------------------------------------------------------

  function colorSwatch(value) {
    if (!/^(#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|hwb\(|lab\(|lch\(|oklab\(|oklch\(|color\()/i.test(String(value).trim())) return null;
    const swatch = span('el-swatch', '');
    swatch.style.background = value;
    return swatch;
  }

  function renderComputed(body, el) {
    const style = window.getComputedStyle(el);
    const filter = h('input', {
      class: 'el-filter', type: 'search', placeholder: 'Filter properties', 'aria-label': 'Filter properties',
      autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false'
    });
    filter.value = S.computedFilter;
    const list = h('div');
    body.appendChild(h('div', { class: 'el-pad', style: { paddingTop: '8px' } }, [filter]));
    body.appendChild(list);

    const all = [];
    for (let i = 0; i < style.length; i++) all.push(style[i]);
    all.sort();

    function draw() {
      list.textContent = '';
      const query = S.computedFilter.trim().toLowerCase();
      let props;
      if (query) props = all.filter((p) => p.indexOf(query) !== -1 || style.getPropertyValue(p).toLowerCase().indexOf(query) !== -1);
      else props = S.showAllComputed ? all : COMMON_PROPERTIES;
      let shown = 0;
      for (const prop of props) {
        const value = style.getPropertyValue(prop);
        if (!value) continue;
        shown++;
        list.appendChild(h('div', { class: 'el-kv' }, [
          span('k', prop),
          h('span', { class: 'v' }, [colorSwatch(value), value])
        ]));
      }
      if (!shown) list.appendChild(h('div', { class: 'el-note' }, 'No matching properties.'));
      if (!query && !S.showAllComputed) {
        const more = h('button', { class: 'el-btn el-showall', type: 'button' }, 'Show all ' + all.length + ' properties');
        more.addEventListener('click', () => {
          S.showAllComputed = true;
          draw();
        });
        list.appendChild(more);
      }
    }
    filter.addEventListener('input', () => {
      S.computedFilter = filter.value;
      draw();
    });
    draw();
  }

  // --- Box model -------------------------------------------------------------

  function px(value) {
    const n = parseFloat(value);
    return isNaN(n) ? 0 : n;
  }

  function fmt(n) {
    const rounded = Math.round(n * 100) / 100;
    return rounded === 0 ? '–' : String(rounded);
  }

  function boxMetrics(el) {
    const cs = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const side = (prefix, suffix) => ['top', 'right', 'bottom', 'left'].map((s) => px(cs.getPropertyValue(prefix + s + (suffix || ''))));
    const margin = side('margin-');
    const border = side('border-', '-width');
    const padding = side('padding-');
    const contentWidth = Math.max(0, rect.width - border[1] - border[3] - padding[1] - padding[3]);
    const contentHeight = Math.max(0, rect.height - border[0] - border[2] - padding[0] - padding[2]);
    return { cs, rect, margin, border, padding, contentWidth, contentHeight };
  }

  function boxLayer(name, values, inner) {
    return h('div', { class: 'el-layer ' + name }, [
      span('name', name),
      span('t', fmt(values[0])),
      span('l', fmt(values[3])),
      inner,
      span('r', fmt(values[1])),
      span('b', fmt(values[2]))
    ]);
  }

  function renderBox(body, el) {
    const m = boxMetrics(el);
    const content = h('div', { class: 'el-content' }, fmt(m.contentWidth) + ' × ' + fmt(m.contentHeight));
    // Grid areas: name and top on row 1, left/inner/right on row 2, bottom on row 3.
    const layer = (name, values, inner) => {
      const node = boxLayer(name, values, inner);
      node.children[1].style.gridRow = '1';
      return node;
    };
    const diagram = layer('margin', m.margin, layer('border', m.border, layer('padding', m.padding, content)));
    body.appendChild(h('div', { class: 'el-box' }, [diagram]));

    const offsetParent = el.offsetParent;
    const rows = [
      ['size', fmt(m.rect.width) + ' × ' + fmt(m.rect.height)],
      ['position (viewport)', 'x ' + fmt(m.rect.left) + ', y ' + fmt(m.rect.top)],
      ['display', m.cs.display],
      ['position', m.cs.position],
      ['box-sizing', m.cs.boxSizing],
      ['z-index', m.cs.zIndex],
      ['overflow', m.cs.overflowX + ' / ' + m.cs.overflowY],
      ['offsetParent', offsetParent ? shortLabel(offsetParent) : 'none'],
      ['scroll size', el.scrollWidth + ' × ' + el.scrollHeight]
    ];
    const section = h('div', { class: 'el-section' });
    rows.forEach(([k, v]) => section.appendChild(h('div', { class: 'el-kv' }, [span('k', k), span('v', String(v))])));
    body.appendChild(section);
  }

  // --- Attributes --------------------------------------------------------------

  function inputAttrs(extra) {
    return Object.assign({
      class: 'el-input', autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false'
    }, extra);
  }

  function renderAttributes(body, el) {
    const error = h('div', { class: 'el-error', hidden: true });
    const showError = (err) => {
      error.textContent = err && err.message ? err.message : String(err);
      error.hidden = false;
    };
    const section = h('div', { class: 'el-section' }, [h('div', { class: 'el-section-title' }, 'Attributes')]);
    const attrs = Array.from(el.attributes);
    if (!attrs.length) section.appendChild(h('div', { class: 'el-note' }, 'No attributes.'));
    for (const attr of attrs) {
      const input = h('input', inputAttrs({ type: 'text', 'aria-label': attr.name }));
      input.value = attr.value;
      input.addEventListener('change', () => {
        try {
          el.setAttribute(attr.name, input.value);
          error.hidden = true;
        } catch (err) {
          showError(err);
        }
      });
      const remove = h('button', { class: 'el-btn', type: 'button', 'aria-label': 'Remove ' + attr.name }, '×');
      remove.addEventListener('click', () => {
        el.removeAttribute(attr.name);
        renderView();
      });
      section.appendChild(h('div', { class: 'el-attr' }, [span('name', attr.name), input, remove]));
    }
    const nameInput = h('input', inputAttrs({ type: 'text', placeholder: 'name', 'aria-label': 'New attribute name' }));
    const valueInput = h('input', inputAttrs({ type: 'text', placeholder: 'value', 'aria-label': 'New attribute value' }));
    const add = h('button', { class: 'el-btn', type: 'button' }, 'Add');
    add.addEventListener('click', () => {
      const name = nameInput.value.trim();
      if (!name) return;
      try {
        el.setAttribute(name, valueInput.value);
        renderView();
      } catch (err) {
        showError(err);
      }
    });
    section.appendChild(h('div', { class: 'el-attr-add' }, [nameInput, valueInput, add]));
    section.appendChild(error);
    body.appendChild(section);

    // Text editing for elements whose only child is a text node.
    const kids = Array.from(el.childNodes);
    if (kids.length === 1 && kids[0].nodeType === 3) {
      const textNode = kids[0];
      const textarea = h('textarea', inputAttrs({ class: 'el-textarea', 'aria-label': 'Text content' }));
      textarea.value = textNode.nodeValue;
      textarea.addEventListener('input', () => {
        textNode.nodeValue = textarea.value;
      });
      body.appendChild(h('div', { class: 'el-section' }, [
        h('div', { class: 'el-section-title' }, 'Text'),
        h('div', { class: 'el-pad' }, [textarea])
      ]));
    }
  }

  // ---------------------------------------------------------------------------
  // Page overlay
  // ---------------------------------------------------------------------------

  let overlayFrame = 0;

  function createOverlay() {
    const layer = S.ui.addLayer();
    const parts = {
      margin: h('div', { class: 'el-ov margin' }),
      border: h('div', { class: 'el-ov border' }),
      padding: h('div', { class: 'el-ov padding' }),
      content: h('div', { class: 'el-ov content' }),
      label: h('div', { class: 'el-ov-label' })
    };
    const cancel = h('button', { type: 'button' }, 'Cancel');
    cancel.addEventListener('click', () => stopPick());
    const banner = h('div', { class: 'el-banner', role: 'status' }, [span('', 'Tap an element to inspect'), cancel]);
    Object.values(parts).forEach((part) => layer.appendChild(part));
    layer.appendChild(banner);
    S.els.overlay = parts;
    S.els.banner = banner;
  }

  function place(el, x, y, w, h2, ring) {
    el.style.display = 'block';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.width = Math.max(0, w) + 'px';
    el.style.height = Math.max(0, h2) + 'px';
    if (ring) {
      el.style.borderTopWidth = Math.max(0, ring[0]) + 'px';
      el.style.borderRightWidth = Math.max(0, ring[1]) + 'px';
      el.style.borderBottomWidth = Math.max(0, ring[2]) + 'px';
      el.style.borderLeftWidth = Math.max(0, ring[3]) + 'px';
    }
  }

  function hideOverlay() {
    if (!S.els.overlay) return;
    Object.values(S.els.overlay).forEach((part) => { part.style.display = 'none'; });
  }

  function drawOverlay() {
    const target = S.picking ? S.hover : S.selected;
    if (!target || target.nodeType !== 1 || !target.isConnected) {
      hideOverlay();
      return;
    }
    const o = S.els.overlay;
    const m = boxMetrics(target);
    const r = m.rect;
    const [mt, mr, mb, ml] = m.margin;
    const [bt, br, bb, bl] = m.border;
    const [pt, pr, pb, pl] = m.padding;
    place(o.margin, r.left - Math.max(0, ml), r.top - Math.max(0, mt), r.width + Math.max(0, ml) + Math.max(0, mr),
      r.height + Math.max(0, mt) + Math.max(0, mb), [mt, mr, mb, ml]);
    place(o.border, r.left, r.top, r.width, r.height, [bt, br, bb, bl]);
    place(o.padding, r.left + bl, r.top + bt, r.width - bl - br, r.height - bt - bb, [pt, pr, pb, pl]);
    place(o.content, r.left + bl + pl, r.top + bt + pt, m.contentWidth, m.contentHeight);

    const label = o.label;
    label.textContent = '';
    label.appendChild(document.createTextNode(shortLabel(target) + '  '));
    label.appendChild(span('dim', fmt(r.width) + ' × ' + fmt(r.height)));
    label.style.display = 'block';
    const lw = label.offsetWidth;
    const lh = label.offsetHeight;
    const vw = window.innerWidth;
    let top = r.top - Math.max(0, mt) - lh - 4;
    if (top < 4) top = r.bottom + Math.max(0, mb) + 4;
    if (top + lh > window.innerHeight - 4) top = Math.max(4, Math.min(r.top + 4, window.innerHeight - lh - 4));
    label.style.left = Math.max(4, Math.min(r.left, vw - lw - 4)) + 'px';
    label.style.top = top + 'px';
  }

  function overlayLoop() {
    overlayFrame = 0;
    if (!(S.visible || S.picking)) {
      hideOverlay();
      return;
    }
    drawOverlay();
    overlayFrame = window.requestAnimationFrame(overlayLoop);
  }

  function startOverlay() {
    if (!overlayFrame && S.els.overlay && (S.visible || S.picking)) overlayFrame = window.requestAnimationFrame(overlayLoop);
  }

  function flash() {
    const content = S.els.overlay && S.els.overlay.content;
    if (!content) return;
    content.classList.remove('flash');
    void content.offsetWidth; // restart the animation
    content.classList.add('flash');
  }

  // ---------------------------------------------------------------------------
  // Pick mode
  // ---------------------------------------------------------------------------

  // Finds the page element at a point, looking inside open shadow roots and
  // skipping OnTheGo's own UI.
  function elementAt(x, y) {
    let el = document.elementFromPoint(x, y);
    if (!el || isOwn(el)) return null;
    while (el.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  function fromOwnUi(event) {
    return isOwn(event.target);
  }

  function block(event) {
    if (fromOwnUi(event)) return;
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  const pickHandlers = {
    touchstart(event) {
      if (fromOwnUi(event)) return;
      block(event);
      const t = event.touches[0];
      if (t) S.hover = elementAt(t.clientX, t.clientY);
    },
    touchmove(event) {
      if (fromOwnUi(event)) return;
      block(event);
      const t = event.touches[0];
      if (t) S.hover = elementAt(t.clientX, t.clientY);
    },
    touchend(event) {
      if (fromOwnUi(event)) return;
      block(event);
      finishPick(S.hover);
    },
    touchcancel(event) {
      if (fromOwnUi(event)) return;
      block(event);
    },
    mousemove(event) {
      if (fromOwnUi(event)) return;
      S.hover = elementAt(event.clientX, event.clientY);
    },
    click(event) {
      if (fromOwnUi(event)) return;
      block(event);
      finishPick(elementAt(event.clientX, event.clientY));
    },
    pointerdown: block,
    pointerup: block,
    mousedown: block,
    mouseup: block,
    keydown(event) {
      if (event.key === 'Escape') stopPick();
    }
  };

  function startPick() {
    if (S.picking) return;
    S.picking = true;
    S.hover = null;
    for (const type of Object.keys(pickHandlers)) {
      window.addEventListener(type, pickHandlers[type], { capture: true, passive: false });
    }
    S.els.banner.style.display = 'flex';
    updateButtons();
    S.ui.close();
    startOverlay();
  }

  function stopPick() {
    if (!S.picking) return;
    S.picking = false;
    S.hover = null;
    for (const type of Object.keys(pickHandlers)) {
      window.removeEventListener(type, pickHandlers[type], { capture: true, passive: false });
    }
    S.els.banner.style.display = 'none';
    updateButtons();
    if (!S.visible) hideOverlay();
  }

  function finishPick(el) {
    stopPick();
    if (el) select(el);
    S.ui.open('elements');
  }

  // ---------------------------------------------------------------------------
  // Live updates
  // ---------------------------------------------------------------------------

  let refreshTimer = 0;

  function scheduleRefresh() {
    if (refreshTimer) return;
    refreshTimer = window.setTimeout(() => {
      refreshTimer = 0;
      S.treeDirty = true;
      S.detailsDirty = true;
      if (!S.visible) return;
      if (S.selected) renderCrumbs();
      updateButtons();
      // Don't rebuild a view while the user is typing in it.
      const active = S.ui.root.activeElement;
      if (active && S.els.body.contains(active)) return;
      renderView();
    }, 300);
  }

  function observe() {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (isOwn(mutation.target)) continue;
        if (mutation.type === 'childList') {
          const nodes = Array.from(mutation.addedNodes).concat(Array.from(mutation.removedNodes));
          if (nodes.length && nodes.every(isOwn)) continue;
        }
        scheduleRefresh();
        return;
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
  }

  // ---------------------------------------------------------------------------
  // Mount
  // ---------------------------------------------------------------------------

  function mount(container, ctx) {
    S.ctx = ctx;
    S.ui = ctx.ui;
    S.view = ctx.settings.get('view', 'tree');
    if (!VIEWS.some((v) => v.id === S.view)) S.view = 'tree';
    S.ui.addStyle(CSS, 'tool:elements');

    S.expanded.add(document.documentElement);
    if (document.body) S.expanded.add(document.body);

    const pickButton = h('button', { class: 'el-btn', type: 'button', 'aria-pressed': 'false', title: 'Pick an element on the page' });
    pickButton.innerHTML = ICON_PICK;
    pickButton.appendChild(document.createTextNode('Pick'));
    pickButton.addEventListener('click', () => (S.picking ? stopPick() : startPick()));

    const crumbs = h('div', { class: 'el-crumbs' });

    const scrollButton = h('button', { class: 'el-btn', type: 'button', title: 'Scroll the page to this element' }, 'Show');
    scrollButton.addEventListener('click', () => {
      const el = S.selected;
      if (!el || !el.isConnected) return;
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const area = S.ui.visibleArea();
      const rect = el.getBoundingClientRect();
      const target = area.top + (area.bottom - area.top) / 2 - Math.min(rect.height, area.bottom - area.top) / 2;
      window.scrollBy(0, rect.top - target);
      flash();
    });

    const logButton = h('button', { class: 'el-btn', type: 'button', title: 'Log to the console as $0' }, '$0');
    logButton.addEventListener('click', () => {
      if (!S.selected) return;
      window.$0 = S.selected;
      console.log('$0 =', S.selected);
    });

    const views = h('div', { class: 'el-views', role: 'tablist' });
    for (const view of VIEWS) {
      const button = h('button', {
        class: 'el-view', type: 'button', role: 'tab', 'data-view': view.id, 'aria-selected': String(view.id === S.view)
      }, view.label);
      button.addEventListener('click', () => setView(view.id));
      views.appendChild(button);
    }

    const body = h('div', { class: 'el-body' });
    body.addEventListener('click', (event) => {
      if (S.view === 'tree') onTreeClick(event);
    });

    container.appendChild(h('div', { class: 'el' }, [
      h('div', { class: 'el-toolbar' }, [pickButton, crumbs, scrollButton, logButton]),
      views,
      body
    ]));

    Object.assign(S.els, { pickButton, crumbs, scrollButton, logButton, views, body });
    createOverlay();
    renderCrumbs();
    updateButtons();
    observe();
    S.ctx.events.on('ui:open', () => {
      if (S.picking) stopPick();
    });
  }

  OTG.register({
    id: 'elements',
    title: 'Elements',
    install(ctx) {
      // Other tools (the console's element links) ask to show an element here.
      // Opening the tab mounts the tool first if needed.
      ctx.events.on('elements:select', (el) => {
        if (!el || el.nodeType !== 1 || !ctx.ui) return;
        ctx.ui.open('elements');
        if (S.ui) select(el);
      });
    },
    mount,
    show() {
      S.visible = true;
      if (S.treeDirty || S.detailsDirty) renderView();
      if (S.view === 'tree') scrollSelectedRowIntoView();
      updateButtons();
      startOverlay();
    },
    hide() {
      S.visible = false;
      if (!S.picking) hideOverlay();
    }
  });
})();
