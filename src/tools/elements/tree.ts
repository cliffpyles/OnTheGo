import { h, span, truncate } from '../../shared/dom.ts';

export const CHILD_LIMIT = 200;
export const INLINE_TEXT_LIMIT = 80;
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'
]);

/** What a tap on a tree row asks for. */
export type TreeAction = { type: 'select'; element: Element } | { type: 'render' } | null;

export interface DomTree {
  /** Builds the tree for the document, marking selected (and hovered, the element under the picker). */
  render(selected: Element | null, hovered?: Element | null): HTMLElement;
  /** The element a tree row stands for (a text or comment row stands for its parent). */
  elementOf(target: Element): Element | null;
  /** Handles a click inside a rendered tree. */
  click(target: Element): TreeAction;
  /** Expands every ancestor of el, across shadow roots, so it shows in the tree. */
  reveal(el: Element): void;
  expand(node: Node): void;
  isExpanded(node: Node): boolean;
}

export function createTree(doc: Document, isOwn: (node: unknown) => boolean): DomTree {
  const expanded = new WeakSet<Node>();
  const childLimits = new WeakMap<Node, number>();
  const rowNodes = new WeakMap<Element, Node>();
  const toggles = new WeakSet<Element>();
  const moreRows = new WeakMap<Element, { node: Node; limit: number }>();

  function visibleChildren(node: Node): Node[] {
    const out: Node[] = [];
    if (node.nodeType === 1 && (node as Element).shadowRoot && !isOwn(node)) out.push((node as Element).shadowRoot as ShadowRoot);
    for (const child of Array.from(node.childNodes)) {
      if (isOwn(child)) continue;
      if (child.nodeType === 1 || child.nodeType === 8) out.push(child);
      else if (child.nodeType === 3 && (child.nodeValue as string).trim() !== '') out.push(child);
    }
    return out;
  }

  /** The text of an element whose only content is a short text node; it renders on one line. */
  function inlineText(el: Element): string | null {
    if (el.shadowRoot) return null;
    const kids = visibleChildren(el);
    if (kids.length !== 1 || kids[0]?.nodeType !== 3) return null;
    const text = (kids[0].nodeValue as string).trim();
    return text.length <= INLINE_TEXT_LIMIT ? text : null;
  }

  function isExpandable(node: Node): boolean {
    if (node.nodeType === 11) return visibleChildren(node).length > 0;
    if (node.nodeType !== 1) return false;
    return inlineText(node as Element) === null && visibleChildren(node).length > 0;
  }

  /** <tag attr="value">, plus closing text and tag when closed is given. */
  function openTag(el: Element, closed?: string): DocumentFragment {
    const frag = doc.createDocumentFragment();
    const tag = el.tagName.toLowerCase();
    frag.appendChild(span('v-tag', '<' + tag));
    for (const attr of Array.from(el.attributes)) {
      frag.appendChild(doc.createTextNode(' '));
      frag.appendChild(span('v-attr', attr.name));
      if (attr.value !== '') {
        frag.appendChild(doc.createTextNode('='));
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

  function rowLabel(node: Node, selected: Element | null): HTMLSpanElement {
    const label = span('el-label', '');
    switch (node.nodeType) {
      case 1: {
        const el = node as Element;
        const text = inlineText(el);
        if (text !== null) {
          label.appendChild(openTag(el, text));
        } else if (visibleChildren(el).length === 0) {
          const isVoid = VOID_ELEMENTS.has(el.tagName.toLowerCase()) && el.namespaceURI === HTML_NS;
          label.appendChild(openTag(el, isVoid ? undefined : ''));
        } else {
          label.appendChild(openTag(el));
          if (!expanded.has(el)) {
            label.appendChild(span('v-muted', '…'));
            label.appendChild(span('v-tag', '</' + el.tagName.toLowerCase() + '>'));
          }
        }
        if (el === selected) label.appendChild(span('el-sel-marker', '  == $0'));
        break;
      }
      case 3:
        label.appendChild(span('v-text', '"' + truncate((node.nodeValue as string).trim(), 300) + '"'));
        break;
      case 8:
        label.appendChild(span('v-muted', '<!--' + truncate(node.nodeValue as string, 200) + '-->'));
        break;
      default:
        label.appendChild(span('v-muted', '#shadow-root (' + (node as ShadowRoot).mode + ')'));
    }
    return label;
  }

  let hoveredNode: Node | null = null;

  function buildRow(node: Node, depth: number, selected: Element | null): HTMLElement {
    const expandable = isExpandable(node);
    const open = expandable && expanded.has(node);
    const caret = span('el-caret' + (open ? ' open' : ''), expandable ? '▸' : '');
    if (expandable) toggles.add(caret);
    const row = h('div', {
      class: 'el-row' + (node === selected ? ' selected' : '') + (node === hoveredNode ? ' hovered' : ''),
      role: 'treeitem',
      style: { paddingLeft: depth * 12 + 'px' }
    }, [caret, rowLabel(node, selected)]);
    if (expandable) row.setAttribute('aria-expanded', String(open));
    rowNodes.set(row, node);
    return row;
  }

  function walk(node: Node, depth: number, out: DocumentFragment, selected: Element | null): void {
    out.appendChild(buildRow(node, depth, selected));
    if (!isExpandable(node) || !expanded.has(node)) return;
    const kids = visibleChildren(node);
    const limit = childLimits.get(node) || CHILD_LIMIT;
    for (const child of kids.slice(0, limit)) walk(child, depth + 1, out, selected);
    const rest = kids.length - limit;
    if (rest > 0) {
      const more = h('div', { class: 'el-row', style: { paddingLeft: (depth + 1) * 12 + 'px' } }, [
        span('el-caret', ''),
        span('el-label el-more', 'Show ' + Math.min(CHILD_LIMIT, rest) + ' more of ' + rest)
      ]);
      moreRows.set(more, { node, limit: limit + CHILD_LIMIT });
      out.appendChild(more);
    }
  }

  return {
    render(selected, hovered = null) {
      const tree = h('div', { class: 'el-tree', role: 'tree' });
      const frag = doc.createDocumentFragment();
      hoveredNode = hovered;
      walk(doc.documentElement, 0, frag, selected);
      hoveredNode = null;
      tree.appendChild(frag);
      return tree;
    },

    click(target) {
      const row = target.closest('.el-row');
      if (!row) return null;
      const more = moreRows.get(row);
      if (more) {
        childLimits.set(more.node, more.limit);
        return { type: 'render' };
      }
      const node = rowNodes.get(row);
      if (!node) return null;
      const caret = target.closest('.el-caret');
      if ((caret && toggles.has(caret)) || node.nodeType === 11) {
        if (expanded.has(node)) expanded.delete(node);
        else expanded.add(node);
        return { type: 'render' };
      }
      const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
      return element ? { type: 'select', element } : null;
    },

    elementOf(target) {
      const row = target.closest('.el-row');
      const node = row ? rowNodes.get(row) : undefined;
      if (!node) return null;
      return node.nodeType === 1 ? (node as Element) : node.nodeType === 11 ? (node as ShadowRoot).host : node.parentElement;
    },

    reveal(el) {
      let node: Node | null = el.parentNode;
      while (node) {
        expanded.add(node);
        if (node.nodeType === 11 && (node as ShadowRoot).host) {
          const host = (node as ShadowRoot).host;
          expanded.add(host);
          node = host.parentNode;
        } else {
          node = node.parentNode;
        }
      }
    },

    expand: (node) => void expanded.add(node),
    isExpanded: (node) => expanded.has(node)
  };
}
