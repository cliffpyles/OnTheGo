(function() {
	// src/shared/dom.ts
	/** Appends children (nodes, strings, numbers) to parent, skipping null/false. */
	function append(parent, children) {
		if (children == null || children === false) return parent;
		const list = Array.isArray(children) ? children : [children];
		for (const child of list) {
			if (child == null || child === false) continue;
			parent.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
		}
		return parent;
	}
	/**
	* Small DOM builder.
	*   h('button', { class: 'x', onclick: fn, 'aria-label': 'Close' }, ['text', node])
	* Attribute values of null, undefined or false are skipped; true sets an empty attribute.
	*/
	function h(tag, attrs, children) {
		const el = document.createElement(tag);
		if (attrs) for (const key of Object.keys(attrs)) {
			const value = attrs[key];
			if (value == null || value === false) continue;
			if (key === "class") el.className = String(value);
			else if (key === "text") el.textContent = String(value);
			else if (key === "style" && typeof value === "object") Object.assign(el.style, value);
			else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value);
			else el.setAttribute(key, value === true ? "" : String(value));
		}
		return append(el, children);
	}
	function span(className, text) {
		const el = document.createElement("span");
		el.className = className;
		el.textContent = text;
		return el;
	}
	function truncate(text, max) {
		return text.length > max ? text.slice(0, max) + "…" : text;
	}
	// src/tools/elements/labels.ts
	/** tag#id.class1.class2… for breadcrumbs and the overlay label. */
	function shortLabel(el) {
		if (!el || el.nodeType !== 1) return "";
		let text = el.tagName.toLowerCase();
		if (el.id) text += "#" + el.id;
		const classes = (el.getAttribute("class") || "").trim().split(/\s+/).filter(Boolean);
		if (classes.length) text += "." + classes.slice(0, 2).join(".") + (classes.length > 2 ? "…" : "");
		return text;
	}
	/** The element and its ancestors, outermost first, crossing shadow roots. */
	function ancestors(el) {
		const chain = [];
		let node = el;
		while (node) {
			if (node.nodeType === 1) chain.unshift(node);
			const parent = node.parentNode;
			node = parent && parent.nodeType === 11 ? parent.host ?? null : parent;
		}
		return chain;
	}
	var COLOR = /^(#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|hwb\(|lab\(|lch\(|oklab\(|oklch\(|color\()/i;
	/** A small colored square for CSS values that are colors. */
	function colorSwatch(value) {
		if (!COLOR.test(value.trim())) return null;
		const swatch = span("el-swatch", "");
		swatch.style.background = value;
		return swatch;
	}
	function px(value) {
		const n = parseFloat(value);
		return Number.isNaN(n) ? 0 : n;
	}
	/** Rounds to two decimals; zero shows as a dash, as in desktop DevTools. */
	function fmt(n) {
		const rounded = Math.round(n * 100) / 100;
		return rounded === 0 ? "–" : String(rounded);
	}
	function boxMetrics(el, win = window) {
		const cs = win.getComputedStyle(el);
		const rect = el.getBoundingClientRect();
		const side = (prefix, suffix = "") => [
			"top",
			"right",
			"bottom",
			"left"
		].map((s) => px(cs.getPropertyValue(prefix + s + suffix)));
		const margin = side("margin-");
		const border = side("border-", "-width");
		const padding = side("padding-");
		return {
			cs,
			rect,
			margin,
			border,
			padding,
			contentWidth: Math.max(0, rect.width - border[1] - border[3] - padding[1] - padding[3]),
			contentHeight: Math.max(0, rect.height - border[0] - border[2] - padding[0] - padding[2])
		};
	}
	// src/tools/elements/overlay.ts
	function place(el, x, y, w, height, ring) {
		Object.assign(el.style, {
			display: "block",
			left: x + "px",
			top: y + "px",
			width: Math.max(0, w) + "px",
			height: Math.max(0, height) + "px"
		});
		if (ring) {
			el.style.borderTopWidth = Math.max(0, ring[0]) + "px";
			el.style.borderRightWidth = Math.max(0, ring[1]) + "px";
			el.style.borderBottomWidth = Math.max(0, ring[2]) + "px";
			el.style.borderLeftWidth = Math.max(0, ring[3]) + "px";
		}
	}
	/** Highlights an element's margin, border, padding, and content boxes on the page. */
	function createOverlay({ ui, win = window, target, active, onCancel }) {
		const layer = ui.addLayer();
		const parts = {
			margin: h("div", { class: "el-ov margin" }),
			border: h("div", { class: "el-ov border" }),
			padding: h("div", { class: "el-ov padding" }),
			content: h("div", { class: "el-ov content" }),
			label: h("div", { class: "el-ov-label" })
		};
		const banner = h("div", {
			class: "el-banner",
			role: "status"
		}, [span("", "Tap an element to inspect"), h("button", {
			type: "button",
			onclick: () => onCancel()
		}, "Cancel")]);
		for (const part of Object.values(parts)) layer.appendChild(part);
		layer.appendChild(banner);
		let frame = 0;
		function hide() {
			for (const part of Object.values(parts)) part.style.display = "none";
		}
		function draw(el) {
			if (!el || el.nodeType !== 1 || !el.isConnected) {
				hide();
				return;
			}
			const m = boxMetrics(el, win);
			const r = m.rect;
			const [mt, mr, mb, ml] = m.margin;
			const [bt, br, bb, bl] = m.border;
			const [pt, pr, pb, pl] = m.padding;
			const outer = (n) => Math.max(0, n);
			place(parts.margin, r.left - outer(ml), r.top - outer(mt), r.width + outer(ml) + outer(mr), r.height + outer(mt) + outer(mb), m.margin);
			place(parts.border, r.left, r.top, r.width, r.height, m.border);
			place(parts.padding, r.left + bl, r.top + bt, r.width - bl - br, r.height - bt - bb, m.padding);
			place(parts.content, r.left + bl + pl, r.top + bt + pt, m.contentWidth, m.contentHeight);
			const label = parts.label;
			label.textContent = shortLabel(el) + "  ";
			label.appendChild(span("dim", fmt(r.width) + " × " + fmt(r.height)));
			label.style.display = "block";
			const lw = label.offsetWidth;
			const lh = label.offsetHeight;
			let top = r.top - outer(mt) - lh - 4;
			if (top < 4) top = r.bottom + outer(mb) + 4;
			if (top + lh > win.innerHeight - 4) top = Math.max(4, Math.min(r.top + 4, win.innerHeight - lh - 4));
			label.style.left = Math.max(4, Math.min(r.left, win.innerWidth - lw - 4)) + "px";
			label.style.top = top + "px";
		}
		function loop() {
			frame = 0;
			if (!active()) {
				hide();
				return;
			}
			draw(target());
			frame = win.requestAnimationFrame(loop);
		}
		return {
			draw,
			hide,
			parts,
			banner,
			showBanner(visible) {
				banner.style.display = visible ? "flex" : "none";
			},
			start() {
				if (!frame && active()) frame = win.requestAnimationFrame(loop);
			},
			stop() {
				if (frame) win.cancelAnimationFrame(frame);
				frame = 0;
				hide();
			}
		};
	}
	// src/tools/elements/pick.ts
	/**
	* Pick mode: while active, taps and clicks on the page choose an element
	* instead of reaching the page. OnTheGo's own UI keeps working.
	*/
	/** The page element at a point, looking inside open shadow roots and skipping OnTheGo's UI. */
	function elementAt(doc, x, y, isOwn) {
		let el = doc.elementFromPoint(x, y);
		if (!el || isOwn(el)) return null;
		while (el.shadowRoot) {
			const inner = el.shadowRoot.elementFromPoint(x, y);
			if (!inner || inner === el) break;
			el = inner;
		}
		return el;
	}
	var LISTEN = {
		capture: true,
		passive: false
	};
	function createPicker({ win = window, isOwn, onPick, onChange, onHover }) {
		let active = false;
		let hover = null;
		const at = (x, y) => elementAt(win.document, x, y, isOwn);
		function block(event) {
			if (event.cancelable) event.preventDefault();
			event.stopPropagation();
			event.stopImmediatePropagation();
		}
		function setHover(el) {
			if (el === hover) return;
			hover = el;
			onHover?.(el);
		}
		function track(event) {
			const t = event.touches[0];
			if (t) setHover(at(t.clientX, t.clientY));
		}
		function finish(el) {
			stop();
			onPick(el);
		}
		const handlers = {
			touchstart: track,
			touchmove: track,
			touchend: () => finish(hover),
			touchcancel: () => {},
			mousemove: (event) => {
				const e = event;
				setHover(at(e.clientX, e.clientY));
			},
			click: (event) => {
				const e = event;
				finish(at(e.clientX, e.clientY));
			},
			pointerdown: () => {},
			pointerup: () => {},
			mousedown: () => {},
			mouseup: () => {}
		};
		const passThrough = /* @__PURE__ */ new Set(["mousemove"]);
		function listener(event) {
			if (event.type === "keydown") {
				if (event.key === "Escape") stop();
				return;
			}
			if (isOwn(event.target)) return;
			if (!passThrough.has(event.type)) block(event);
			handlers[event.type]?.(event);
		}
		const types = [...Object.keys(handlers), "keydown"];
		function start() {
			if (active) return;
			active = true;
			hover = null;
			for (const type of types) win.addEventListener(type, listener, LISTEN);
			onChange?.(true);
		}
		function stop() {
			if (!active) return;
			active = false;
			hover = null;
			for (const type of types) win.removeEventListener(type, listener, LISTEN);
			onChange?.(false);
		}
		return {
			start,
			stop,
			get active() {
				return active;
			},
			get hover() {
				return hover;
			}
		};
	}
	// src/tools/elements/styles.ts
	/** Styles for the elements panel and its page overlay. */
	var CSS = `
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
  .el-row.hovered { box-shadow: inset 3px 0 0 var(--accent); background: var(--bg2); }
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
  .el-rule-head { align-items: flex-start; }
  .el-rule-add { height: 28px; min-width: 28px; padding: 0 4px; margin: -5px -6px 0 0; }
  .el-rule-add .otg-icon { width: 16px; height: 16px; }
  .el-decl { display: flex; align-items: flex-start; gap: 6px; padding-left: 2px; word-break: break-word; min-height: 26px; }
  .el-decl-toggle { flex: none; width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--accent); }
  .el-decl-text { flex: 1; min-width: 0; cursor: text; padding: 1px 0; }
  .el-decl.overridden .el-decl-text { text-decoration: line-through; opacity: .55; }
  .el-decl.disabled .el-decl-text { text-decoration: line-through; opacity: .45; }
  .el-decl.editing { padding: 2px 0; }
  .el-decl-input { flex: 1; font-family: var(--mono); font-size: 16px; height: 32px; }
  .el-rule-error { margin-top: 4px; }
  .el-prop { color: var(--c-key); }
  .el-decl { flex-wrap: wrap; }
  .el-resolved { flex-basis: 100%; color: var(--muted); font-size: 11px; padding-left: 32px; margin-top: -4px; word-break: break-word; }
  .el-decl.overridden .el-resolved, .el-decl.disabled .el-resolved { opacity: .55; }
  .el-inherited .el-section-title { text-transform: none; letter-spacing: 0; font-family: var(--mono); font-weight: 500; }
  .el-origin { display: block; color: var(--muted); font-size: 11px; font-family: var(--mono); word-break: break-word; }
  .el-origin.default { font-style: italic; }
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
  .el-actions { display: flex; gap: 6px; padding: 8px 10px; flex-wrap: wrap; }
  .el-deleted {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 10px 8px; padding: 6px 6px 6px 10px;
    border-radius: 8px; background: var(--bg2); font-size: 12px; font-family: var(--mono); word-break: break-all;
  }
  .el-html { min-height: 160px; font-size: 13px; line-height: 1.4; white-space: pre; overflow-wrap: normal; overflow-x: auto; }
  @media (pointer: coarse) { .el-html { font-size: 16px; } }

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
	/** Pointer in a box, the usual 'select an element' icon (inside a 24×24 SVG). */
	var ICON_PICK = "<path d=\"M10 20H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v5\"/><path d=\"M12 12l3.5 9 1.6-4.4L21.5 15z\"/>";
	// src/shared/icons.ts
	/**
	* Icon buttons shared by the tools, in the style of desktop DevTools
	* toolbars. Each icon is the inside of a 24×24 stroked SVG; they are drawn
	* for OnTheGo. Every icon button carries an aria-label and a title, so
	* screen readers and long-press tooltips still say what it does.
	*/
	var ICON_CLOSE = "<line x1=\"6.5\" y1=\"6.5\" x2=\"17.5\" y2=\"17.5\"/><line x1=\"17.5\" y1=\"6.5\" x2=\"6.5\" y2=\"17.5\"/>";
	var ICON_DELETE = "<line x1=\"4\" y1=\"7\" x2=\"20\" y2=\"7\"/><path d=\"M9 7V4.5h6V7\"/><path d=\"M6.5 7l1 13h9l1-13\"/><line x1=\"10\" y1=\"11\" x2=\"10\" y2=\"16\"/><line x1=\"14\" y1=\"11\" x2=\"14\" y2=\"16\"/>";
	var ICON_EYE = "<path d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>";
	var ICON_EYE_OFF = "<path d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/><line x1=\"4\" y1=\"4\" x2=\"20\" y2=\"20\"/>";
	var ICON_UNDO = "<polyline points=\"9 14 4 9 9 4\"/><path d=\"M4 9h10a5.5 5.5 0 0 1 0 11h-3\"/>";
	var ICON_PLUS = "<line x1=\"12\" y1=\"5\" x2=\"12\" y2=\"19\"/><line x1=\"5\" y1=\"12\" x2=\"19\" y2=\"12\"/>";
	var ICON_LOCATE = "<circle cx=\"12\" cy=\"12\" r=\"6.5\"/><circle cx=\"12\" cy=\"12\" r=\"1.5\" fill=\"currentColor\"/><line x1=\"12\" y1=\"2\" x2=\"12\" y2=\"5\"/><line x1=\"12\" y1=\"19\" x2=\"12\" y2=\"22\"/><line x1=\"2\" y1=\"12\" x2=\"5\" y2=\"12\"/><line x1=\"19\" y1=\"12\" x2=\"22\" y2=\"12\"/>";
	var ICON_CONSOLE = "<rect x=\"3\" y=\"4.5\" width=\"18\" height=\"15\" rx=\"2\"/><polyline points=\"7 9.5 10 12 7 14.5\"/><line x1=\"12\" y1=\"15\" x2=\"17\" y2=\"15\"/>";
	/** An <svg> for one of the icons above. */
	function icon(paths) {
		const holder = document.createElement("span");
		holder.innerHTML = "<svg class=\"otg-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\">" + paths + "</svg>";
		return holder.firstChild;
	}
	/** A DevTools-style icon button. label is its accessible name and tooltip. */
	function iconButton(paths, label, options = {}) {
		const button = h("button", {
			class: "otg-ib" + (options.className ? " " + options.className : ""),
			type: options.type ?? "button",
			"aria-label": label,
			title: label,
			"aria-pressed": options.pressed === void 0 ? null : String(options.pressed)
		});
		button.appendChild(icon(paths));
		if (options.text) button.appendChild(h("span", { class: "otg-ib-text" }, options.text));
		if (options.onClick) button.addEventListener("click", options.onClick);
		return button;
	}
	var HTML_NS = "http://www.w3.org/1999/xhtml";
	var VOID_ELEMENTS = /* @__PURE__ */ new Set([
		"area",
		"base",
		"br",
		"col",
		"embed",
		"hr",
		"img",
		"input",
		"link",
		"meta",
		"source",
		"track",
		"wbr"
	]);
	function createTree(doc, isOwn) {
		const expanded = /* @__PURE__ */ new WeakSet();
		const childLimits = /* @__PURE__ */ new WeakMap();
		const rowNodes = /* @__PURE__ */ new WeakMap();
		const toggles = /* @__PURE__ */ new WeakSet();
		const moreRows = /* @__PURE__ */ new WeakMap();
		function visibleChildren(node) {
			const out = [];
			if (node.nodeType === 1 && node.shadowRoot && !isOwn(node)) out.push(node.shadowRoot);
			for (const child of Array.from(node.childNodes)) {
				if (isOwn(child)) continue;
				if (child.nodeType === 1 || child.nodeType === 8) out.push(child);
				else if (child.nodeType === 3 && child.nodeValue.trim() !== "") out.push(child);
			}
			return out;
		}
		/** The text of an element whose only content is a short text node; it renders on one line. */
		function inlineText(el) {
			if (el.shadowRoot) return null;
			const kids = visibleChildren(el);
			if (kids.length !== 1 || kids[0]?.nodeType !== 3) return null;
			const text = kids[0].nodeValue.trim();
			return text.length <= 80 ? text : null;
		}
		function isExpandable(node) {
			if (node.nodeType === 11) return visibleChildren(node).length > 0;
			if (node.nodeType !== 1) return false;
			return inlineText(node) === null && visibleChildren(node).length > 0;
		}
		/** <tag attr="value">, plus closing text and tag when closed is given. */
		function openTag(el, closed) {
			const frag = doc.createDocumentFragment();
			const tag = el.tagName.toLowerCase();
			frag.appendChild(span("v-tag", "<" + tag));
			for (const attr of Array.from(el.attributes)) {
				frag.appendChild(doc.createTextNode(" "));
				frag.appendChild(span("v-attr", attr.name));
				if (attr.value !== "") {
					frag.appendChild(doc.createTextNode("="));
					frag.appendChild(span("v-str", "\"" + truncate(attr.value, 120) + "\""));
				}
			}
			frag.appendChild(span("v-tag", ">"));
			if (closed !== void 0) {
				if (closed) frag.appendChild(span("", closed));
				frag.appendChild(span("v-tag", "</" + tag + ">"));
			}
			return frag;
		}
		function rowLabel(node, selected) {
			const label = span("el-label", "");
			switch (node.nodeType) {
				case 1: {
					const el = node;
					const text = inlineText(el);
					if (text !== null) label.appendChild(openTag(el, text));
					else if (visibleChildren(el).length === 0) {
						const isVoid = VOID_ELEMENTS.has(el.tagName.toLowerCase()) && el.namespaceURI === HTML_NS;
						label.appendChild(openTag(el, isVoid ? void 0 : ""));
					} else {
						label.appendChild(openTag(el));
						if (!expanded.has(el)) {
							label.appendChild(span("v-muted", "…"));
							label.appendChild(span("v-tag", "</" + el.tagName.toLowerCase() + ">"));
						}
					}
					if (el === selected) label.appendChild(span("el-sel-marker", "  == $0"));
					break;
				}
				case 3:
					label.appendChild(span("v-text", "\"" + truncate(node.nodeValue.trim(), 300) + "\""));
					break;
				case 8:
					label.appendChild(span("v-muted", "<!--" + truncate(node.nodeValue, 200) + "-->"));
					break;
				default: label.appendChild(span("v-muted", "#shadow-root (" + node.mode + ")"));
			}
			return label;
		}
		let hoveredNode = null;
		function buildRow(node, depth, selected) {
			const expandable = isExpandable(node);
			const open = expandable && expanded.has(node);
			const caret = span("el-caret" + (open ? " open" : ""), expandable ? "▸" : "");
			if (expandable) toggles.add(caret);
			const row = h("div", {
				class: "el-row" + (node === selected ? " selected" : "") + (node === hoveredNode ? " hovered" : ""),
				role: "treeitem",
				style: { paddingLeft: depth * 12 + "px" }
			}, [caret, rowLabel(node, selected)]);
			if (expandable) row.setAttribute("aria-expanded", String(open));
			rowNodes.set(row, node);
			return row;
		}
		function walk(node, depth, out, selected) {
			out.appendChild(buildRow(node, depth, selected));
			if (!isExpandable(node) || !expanded.has(node)) return;
			const kids = visibleChildren(node);
			const limit = childLimits.get(node) || 200;
			for (const child of kids.slice(0, limit)) walk(child, depth + 1, out, selected);
			const rest = kids.length - limit;
			if (rest > 0) {
				const more = h("div", {
					class: "el-row",
					style: { paddingLeft: (depth + 1) * 12 + "px" }
				}, [span("el-caret", ""), span("el-label el-more", "Show " + Math.min(200, rest) + " more of " + rest)]);
				moreRows.set(more, {
					node,
					limit: limit + 200
				});
				out.appendChild(more);
			}
		}
		return {
			render(selected, hovered = null) {
				const tree = h("div", {
					class: "el-tree",
					role: "tree"
				});
				const frag = doc.createDocumentFragment();
				hoveredNode = hovered;
				walk(doc.documentElement, 0, frag, selected);
				hoveredNode = null;
				tree.appendChild(frag);
				return tree;
			},
			click(target) {
				const row = target.closest(".el-row");
				if (!row) return null;
				const more = moreRows.get(row);
				if (more) {
					childLimits.set(more.node, more.limit);
					return { type: "render" };
				}
				const node = rowNodes.get(row);
				if (!node) return null;
				const caret = target.closest(".el-caret");
				if (caret && toggles.has(caret) || node.nodeType === 11) {
					if (expanded.has(node)) expanded.delete(node);
					else expanded.add(node);
					return { type: "render" };
				}
				const element = node.nodeType === 1 ? node : node.parentElement;
				return element ? {
					type: "select",
					element
				} : null;
			},
			elementOf(target) {
				const row = target.closest(".el-row");
				const node = row ? rowNodes.get(row) : void 0;
				if (!node) return null;
				return node.nodeType === 1 ? node : node.nodeType === 11 ? node.host : node.parentElement;
			},
			reveal(el) {
				let node = el.parentNode;
				while (node) {
					expanded.add(node);
					if (node.nodeType === 11 && node.host) {
						const host = node.host;
						expanded.add(host);
						node = host.parentNode;
					} else node = node.parentNode;
				}
			},
			expand: (node) => void expanded.add(node),
			isExpanded: (node) => expanded.has(node)
		};
	}
	// src/tools/elements/html.ts
	/**
	* The HTML view: hide or delete the selected element, and edit its markup.
	* Markup is parsed in a <template>, so scripts in it don't run, as in
	* desktop DevTools.
	*/
	var PLAIN_INPUT$1 = {
		autocapitalize: "off",
		autocorrect: "off",
		autocomplete: "off",
		spellcheck: "false"
	};
	/** The inline visibility each hidden element had before, to restore on Show. */
	var hiddenElements = /* @__PURE__ */ new WeakMap();
	function isHidden(el) {
		return hiddenElements.has(el);
	}
	/** Hides el with visibility: hidden (so the layout keeps its space), or shows it again. Returns whether it is now hidden. */
	function toggleHidden(el) {
		const style = el.style;
		if (!style) return false;
		const before = hiddenElements.get(el);
		if (before) {
			hiddenElements.delete(el);
			if (before.value) style.setProperty("visibility", before.value, before.priority);
			else style.removeProperty("visibility");
			if (!el.getAttribute("style")) el.removeAttribute("style");
			return false;
		}
		hiddenElements.set(el, {
			value: style.getPropertyValue("visibility"),
			priority: style.getPropertyPriority("visibility")
		});
		style.setProperty("visibility", "hidden", "important");
		return true;
	}
	/** Elements that can't be deleted or replaced without breaking the page (or OnTheGo). */
	function isStructural(el) {
		const doc = el.ownerDocument;
		return el === doc.documentElement || el === doc.head || el === doc.body;
	}
	function canDelete(el) {
		return !isStructural(el) && !!el.parentNode;
	}
	/** Removes el, remembering where it was. */
	function deleteElement(el) {
		const deleted = {
			node: el,
			parent: el.parentNode,
			next: el.nextSibling
		};
		el.remove();
		return deleted;
	}
	/** Puts a deleted element back where it was, or at the end of its parent if its old neighbour is gone. */
	function restoreElement(deleted) {
		const next = deleted.next && deleted.next.parentNode === deleted.parent ? deleted.next : null;
		deleted.parent.insertBefore(deleted.node, next);
	}
	/** What can be edited for el: the whole element, or only its contents for <head> and <body>. Null for <html>. */
	function htmlMode(el) {
		if (el === el.ownerDocument.documentElement) return null;
		if (isStructural(el) || !el.parentNode) return "inner";
		return "outer";
	}
	/** The markup to edit, leaving out OnTheGo's own nodes. */
	function htmlText(el, mode, isOwn) {
		if (mode === "outer") return el.outerHTML;
		return Array.from(el.childNodes).filter((node) => !isOwn(node)).map((node) => node.nodeType === 1 ? node.outerHTML : node.nodeType === 3 ? escapeText(node.nodeValue ?? "") : serialize(node)).join("");
	}
	function escapeText(text) {
		return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");
	}
	function serialize(node) {
		const holder = node.ownerDocument?.createElement("div");
		holder.appendChild(node.cloneNode(true));
		return holder.innerHTML;
	}
	function parse(el, text) {
		const template = el.ownerDocument.createElement("template");
		template.innerHTML = text;
		return el.ownerDocument.importNode(template.content, true);
	}
	/**
	* Replaces el (outer) or its contents (inner) with text's markup. Returns the
	* element to select afterwards: the first new element, or the parent when the
	* markup had none.
	*/
	function applyHtml(el, mode, text, isOwn) {
		const fragment = parse(el, text);
		if (mode === "inner") {
			for (const node of Array.from(el.childNodes)) if (!isOwn(node)) node.remove();
			el.appendChild(fragment);
			return el;
		}
		const first = fragment.firstElementChild;
		const parent = el.parentNode;
		parent.insertBefore(fragment, el);
		el.remove();
		return first ?? (parent.nodeType === 1 ? parent : el.ownerDocument.documentElement);
	}
	function renderHtml(body, el, options) {
		const { state, isOwn, select, rerender } = options;
		const hidden = isHidden(el);
		const hide = iconButton(hidden ? ICON_EYE_OFF : ICON_EYE, hidden ? "Show the element again" : "Hide with visibility: hidden, keeping its space", {
			className: "el-hide",
			pressed: hidden,
			text: hidden ? "Hidden" : "Hide"
		});
		hide.disabled = !el.style;
		hide.addEventListener("click", () => {
			toggleHidden(el);
			rerender();
		});
		const remove = iconButton(ICON_DELETE, "Delete the element", {
			className: "el-delete otg-ib-danger",
			text: "Delete"
		});
		remove.disabled = !canDelete(el);
		remove.addEventListener("click", () => {
			const parent = el.parentElement;
			state.deleted = deleteElement(el);
			select(parent ?? el.ownerDocument.documentElement);
		});
		const actions = h("div", { class: "el-actions" }, [hide, remove]);
		body.appendChild(actions);
		const deleted = state.deleted;
		if (deleted) {
			const undo = iconButton(ICON_UNDO, "Undo delete", {
				className: "el-undo",
				text: "Undo"
			});
			undo.addEventListener("click", () => {
				state.deleted = null;
				restoreElement(deleted);
				select(deleted.node);
			});
			body.appendChild(h("div", { class: "el-deleted" }, [h("span", null, "Deleted " + shortLabel(deleted.node)), undo]));
		}
		const mode = htmlMode(el);
		if (!mode) {
			body.appendChild(h("div", { class: "el-note" }, "The <html> element can’t be edited as HTML. Select <head> or <body> to edit their contents."));
			return;
		}
		const textarea = h("textarea", {
			class: "el-textarea el-html",
			rows: "10",
			"aria-label": mode === "outer" ? "Outer HTML" : "Inner HTML",
			...PLAIN_INPUT$1
		});
		const original = htmlText(el, mode, isOwn);
		textarea.value = original;
		const apply = h("button", {
			class: "el-btn el-apply",
			type: "button"
		}, "Apply");
		const revert = h("button", {
			class: "el-btn el-revert",
			type: "button"
		}, "Revert");
		const sync = () => {
			const changed = textarea.value !== original;
			apply.disabled = !changed;
			revert.disabled = !changed;
		};
		textarea.addEventListener("input", sync);
		revert.addEventListener("click", () => {
			textarea.value = original;
			sync();
		});
		apply.addEventListener("click", () => select(applyHtml(el, mode, textarea.value, isOwn)));
		sync();
		body.appendChild(h("div", { class: "el-section" }, [
			h("div", { class: "el-section-title" }, mode === "outer" ? "HTML" : "Contents (" + el.tagName.toLowerCase() + ")"),
			h("div", { class: "el-pad" }, [textarea]),
			h("div", { class: "el-actions" }, [apply, revert]),
			h("div", { class: "el-note" }, "Scripts in the new markup don’t run. Event listeners on replaced elements are lost.")
		]));
	}
	// src/tools/elements/css.ts
	var IMPORTANT = /!\s*important\s*$/i;
	/** Splits text on a separator character that is outside quotes and brackets. */
	function splitTopLevel(text, separator, openers, closers) {
		const parts = [];
		let depth = 0;
		let quote = null;
		let start = 0;
		for (let i = 0; i < text.length; i++) {
			const ch = text[i];
			if (quote) {
				if (ch === "\\") i++;
				else if (ch === quote) quote = null;
			} else if (ch === "\"" || ch === "'") quote = ch;
			else if (openers.includes(ch)) depth++;
			else if (closers.includes(ch)) depth = Math.max(0, depth - 1);
			else if (ch === separator && depth === 0) {
				parts.push(text.slice(start, i));
				start = i + 1;
			}
		}
		parts.push(text.slice(start));
		return parts;
	}
	/** Parses a declaration block such as an inline style attribute. */
	function parseDeclarations(cssText) {
		const out = [];
		for (const chunk of splitTopLevel(cssText, ";", "(", ")")) {
			const index = chunk.indexOf(":");
			if (index <= 0) continue;
			const prop = chunk.slice(0, index).trim();
			if (!prop) continue;
			let value = chunk.slice(index + 1).trim();
			const important = IMPORTANT.test(value);
			if (important) value = value.replace(IMPORTANT, "").trim();
			out.push({
				prop: prop.startsWith("--") ? prop : prop.toLowerCase(),
				value,
				important
			});
		}
		return out;
	}
	/** Splits a selector list on top-level commas. */
	function splitSelectors(text) {
		return splitTopLevel(text, ",", "([", ")]").map((part) => part.trim()).filter(Boolean);
	}
	var SELECTOR_LIST_PSEUDO = /:(is|not|has|where|matches|-webkit-any|-moz-any)\(/;
	/**
	* Approximate specificity [ids, classes, types] of one complex selector.
	* :is(), :not(), and :has() count their most specific argument; :where() counts nothing.
	*/
	function specificity(selector) {
		let s = selector.replace(/\\./g, "x").replace(/"[^"]*"|'[^']*'/g, "\"\"");
		let a = 0;
		let b = 0;
		let c = 0;
		for (let m = SELECTOR_LIST_PSEUDO.exec(s); m; m = SELECTOR_LIST_PSEUDO.exec(s)) {
			const start = m.index + m[0].length;
			let depth = 1;
			let end = start;
			for (; end < s.length && depth; end++) if (s[end] === "(") depth++;
			else if (s[end] === ")") depth--;
			if (m[1] !== "where") {
				const best = splitSelectors(s.slice(start, depth ? end : end - 1)).map(specificity).reduce((top, spec) => compareSpecificity(spec, top) > 0 ? spec : top, [
					0,
					0,
					0
				]);
				a += best[0];
				b += best[1];
				c += best[2];
			}
			s = s.slice(0, m.index) + " " + s.slice(end);
		}
		s = s.replace(/\[[^\]]*\]/g, () => {
			b++;
			return " ";
		});
		s = s.replace(/::[\w-]+(\([^)]*\))?/g, () => {
			c++;
			return " ";
		});
		s = s.replace(/:(before|after|first-line|first-letter)\b/g, () => {
			c++;
			return " ";
		});
		a += (s.match(/#[\w-]+/g) || []).length;
		s = s.replace(/#[\w-]+/g, " ");
		b += (s.match(/\.[\w-]+/g) || []).length;
		s = s.replace(/\.[\w-]+/g, " ");
		b += (s.match(/:[\w-]+/g) || []).length;
		s = s.replace(/:[\w-]+(\([^)]*\))?/g, " ");
		c += (s.match(/(^|[\s>+~(])[a-zA-Z][\w-]*/g) || []).length;
		return [
			a,
			b,
			c
		];
	}
	function compareSpecificity(x, y) {
		return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
	}
	/** A short name for where a stylesheet came from. */
	function sheetLabel(sheet, index) {
		if (sheet.href) try {
			const url = new URL(sheet.href);
			return url.pathname.split("/").pop() || url.host;
		} catch {
			return sheet.href;
		}
		if (sheet.ownerNode) return "<style> #" + (index + 1);
		return "constructed sheet";
	}
	/** Whether a stylesheet comes from one of OnTheGo's own elements. */
	function isOwnSheet(sheet) {
		const owner = sheet.ownerNode;
		return !!owner && owner.nodeType === 1 && owner.hasAttribute("data-onthego");
	}
	/** Finds the style rules that match el, highest priority first. */
	function matchedRules(el, win = window) {
		const found = [];
		const pseudoFound = [];
		let order = 0;
		let blocked = 0;
		const root = el.getRootNode();
		const sheets = [];
		try {
			sheets.push(...Array.from(root.styleSheets || []).filter((sheet) => !isOwnSheet(sheet)));
			sheets.push(...Array.from(root.adoptedStyleSheets || []));
		} catch {}
		const matches = (selector) => {
			try {
				return el.matches(selector);
			} catch {
				return false;
			}
		};
		function visitStyleRule(rule, source, conditions) {
			const selectors = splitSelectors(rule.selectorText);
			let matched = selectors.map(matches);
			let pseudo;
			if (!matched.some(Boolean)) {
				const parts = selectors.map(pseudoElementOf);
				matched = parts.map((part) => part !== null && matches(part.base));
				pseudo = parts.find((part, i) => part && matched[i])?.name;
			}
			let best = null;
			selectors.forEach((selector, i) => {
				if (!matched[i]) return;
				const spec = specificity(selector);
				if (!best || compareSpecificity(spec, best) > 0) best = spec;
			});
			const position = order++;
			if (!best) return;
			(pseudo ? pseudoFound : found).push({
				...pseudo ? { pseudo } : {},
				selectors,
				matched,
				specificity: best,
				order: position,
				source,
				conditions: conditions.slice(),
				decls: parseDeclarations(rule.style.cssText),
				style: rule.style
			});
		}
		/** The condition label for a grouping rule, or null to skip its contents. */
		function groupCondition(rule) {
			if (rule.media && rule.media.mediaText) return win.matchMedia(rule.media.mediaText).matches ? "@media " + rule.media.mediaText : null;
			if (rule.conditionText !== void 0) {
				if (!(typeof win.CSSSupportsRule !== "undefined" && rule instanceof win.CSSSupportsRule)) return "@container " + rule.conditionText;
				return win.CSS.supports(rule.conditionText) ? "@supports " + rule.conditionText : null;
			}
			if (typeof win.CSSLayerBlockRule !== "undefined" && rule instanceof win.CSSLayerBlockRule) return "@layer " + rule.name;
		}
		function visit(rules, source, conditions) {
			for (const rule of Array.from(rules)) if (rule.selectorText !== void 0 && rule.style) visitStyleRule(rule, source, conditions);
			else if (rule.styleSheet) try {
				visit(rule.styleSheet.cssRules, source, conditions);
			} catch {
				blocked++;
			}
			else if (rule.cssRules) {
				const condition = groupCondition(rule);
				if (condition === null) continue;
				visit(rule.cssRules, source, condition ? conditions.concat(condition) : conditions);
			}
		}
		sheets.forEach((sheet, index) => {
			if (sheet.disabled) return;
			if (sheet.media && sheet.media.mediaText && !win.matchMedia(sheet.media.mediaText).matches) return;
			let rules;
			try {
				rules = sheet.cssRules;
			} catch {
				blocked++;
				return;
			}
			visit(rules, sheetLabel(sheet, index), []);
		});
		const byPriority = (x, y) => compareSpecificity(y.specificity, x.specificity) || y.order - x.order;
		found.sort(byPriority);
		pseudoFound.sort((x, y) => x.pseudo.localeCompare(y.pseudo) || byPriority(x, y));
		return {
			rules: found,
			pseudo: pseudoFound,
			blocked
		};
	}
	var PSEUDO_ELEMENT = /(?:::([\w-]+)(?:\([^)]*\))?|:(before|after|first-line|first-letter))$/i;
	/**
	* Splits "a > b::before" into the element part ("a > b") and the
	* pseudo-element ("::before"), or returns null when there is none.
	*/
	function pseudoElementOf(selector) {
		const m = PSEUDO_ELEMENT.exec(selector.trim());
		if (!m) return null;
		let base = selector.trim().slice(0, m.index);
		if (!base || /[\s>+~]$/.test(base)) base += "*";
		return {
			base,
			name: "::" + (m[1] ?? m[2]).toLowerCase()
		};
	}
	/** Properties whose value passes from parent to child when an element doesn't set them. */
	var INHERITED = /* @__PURE__ */ new Set([
		"border-collapse",
		"border-spacing",
		"caption-side",
		"caret-color",
		"accent-color",
		"color",
		"color-scheme",
		"cursor",
		"direction",
		"empty-cells",
		"font",
		"font-family",
		"font-feature-settings",
		"font-kerning",
		"font-language-override",
		"font-optical-sizing",
		"font-palette",
		"font-size",
		"font-size-adjust",
		"font-stretch",
		"font-style",
		"font-synthesis",
		"font-variant",
		"font-variant-alternates",
		"font-variant-caps",
		"font-variant-east-asian",
		"font-variant-ligatures",
		"font-variant-numeric",
		"font-variant-position",
		"font-variation-settings",
		"font-weight",
		"hyphens",
		"hyphenate-character",
		"image-rendering",
		"letter-spacing",
		"line-break",
		"line-height",
		"list-style",
		"list-style-image",
		"list-style-position",
		"list-style-type",
		"orphans",
		"overflow-wrap",
		"paint-order",
		"pointer-events",
		"print-color-adjust",
		"quotes",
		"tab-size",
		"text-align",
		"text-align-last",
		"text-combine-upright",
		"text-emphasis",
		"text-emphasis-color",
		"text-emphasis-position",
		"text-emphasis-style",
		"text-indent",
		"text-justify",
		"text-orientation",
		"text-rendering",
		"text-shadow",
		"text-size-adjust",
		"text-transform",
		"text-underline-offset",
		"text-underline-position",
		"text-wrap",
		"visibility",
		"white-space",
		"white-space-collapse",
		"widows",
		"word-break",
		"word-spacing",
		"word-wrap",
		"writing-mode",
		"fill",
		"fill-opacity",
		"fill-rule",
		"stroke",
		"stroke-dasharray",
		"stroke-dashoffset",
		"stroke-linecap",
		"stroke-linejoin",
		"stroke-miterlimit",
		"stroke-opacity",
		"stroke-width",
		"clip-rule",
		"shape-rendering",
		"text-anchor",
		"dominant-baseline",
		"marker",
		"marker-start",
		"marker-mid",
		"marker-end",
		"-webkit-font-smoothing",
		"-moz-osx-font-smoothing",
		"-webkit-text-fill-color",
		"-webkit-text-stroke",
		"-webkit-text-stroke-color",
		"-webkit-text-stroke-width",
		"-webkit-text-size-adjust",
		"-webkit-line-break",
		"-webkit-hyphens",
		"speak",
		"ruby-position",
		"math-style",
		"math-depth",
		"forced-color-adjust"
	]);
	/** Whether prop inherits by default. Custom properties do. */
	function isInherited(prop) {
		return prop.startsWith("--") || INHERITED.has(prop);
	}
	var SPECIAL_SHORTHANDS = {
		top: ["inset"],
		right: ["inset"],
		bottom: ["inset"],
		left: ["inset"],
		"row-gap": ["gap"],
		"column-gap": ["gap"],
		"align-items": ["place-items"],
		"justify-items": ["place-items"],
		"align-content": ["place-content"],
		"justify-content": ["place-content"],
		"align-self": ["place-self"],
		"justify-self": ["place-self"],
		"word-wrap": ["overflow-wrap"],
		"overflow-wrap": ["word-wrap"]
	};
	/**
	* Shorthands that can set prop, nearest first: margin-top ← margin,
	* border-top-color ← border-top, border-color, border.
	*/
	function shorthandsOf(prop) {
		if (prop.startsWith("--")) return [];
		const out = [...SPECIAL_SHORTHANDS[prop] ?? []];
		const parts = prop.split("-");
		if (/^border-(top|bottom|start|end)-(left|right|start|end)-radius$/.exec(prop)) out.push("border-radius");
		const side = /^border-(top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end)-(color|style|width)$/.exec(prop);
		if (side) out.push("border-" + side[1], "border-" + side[2]);
		for (let n = parts.length - 1; n > 0; n--) {
			const candidate = parts.slice(0, n).join("-");
			if (candidate && candidate !== "-webkit" && candidate !== "-moz" && !out.includes(candidate)) out.push(candidate);
		}
		if (/^border-/.test(prop) && !out.includes("border")) out.push("border");
		return out.filter((name) => name !== "" && name !== prop);
	}
	/**
	* Marks declarations that lose the cascade to another one. levels[0] holds
	* the element's own blocks (inline style first, then rules by priority);
	* later levels hold what each ancestor passes down, nearest first, and only
	* fill in properties no nearer level set. Within a block, later
	* declarations win. Approximate: shorthands and longhands are only partly
	* reconciled.
	*/
	function markCascade(levels) {
		const decided = /* @__PURE__ */ new Set();
		const isDecided = (prop) => decided.has(prop) || shorthandsOf(prop).some((name) => decided.has(name));
		for (const blocks of levels) {
			const winners = /* @__PURE__ */ new Map();
			for (const block of blocks) for (const decl of block.decls.slice().reverse()) {
				if (decl.disabled || isDecided(decl.prop)) continue;
				const current = winners.get(decl.prop);
				if (!current || decl.important && !current.important) winners.set(decl.prop, decl);
			}
			for (const block of blocks) for (const decl of block.decls) decl.overridden = !decl.disabled && winners.get(decl.prop) !== decl;
			for (const prop of winners.keys()) decided.add(prop);
		}
	}
	/**
	* Replaces each var(--name, fallback) in value with what lookup returns for
	* --name (its computed value), else the fallback, else leaves it as is.
	*/
	function resolveVars(value, lookup, depth = 0) {
		let out = "";
		let i = 0;
		for (let at = value.indexOf("var(", i); at >= 0; at = value.indexOf("var(", i)) {
			out += value.slice(i, at);
			let level = 1;
			let end = at + 4;
			for (; end < value.length && level; end++) if (value[end] === "(") level++;
			else if (value[end] === ")") level--;
			const comma = splitTopLevel(value.slice(at + 4, level ? end : end - 1), ",", "(", ")");
			const name = comma[0].trim();
			const fallback = comma.length > 1 ? comma.slice(1).join(",").trim() : null;
			const found = lookup(name).trim();
			if (found) out += found;
			else if (fallback !== null && depth < 10) out += resolveVars(fallback, lookup, depth + 1);
			else out += value.slice(at, end);
			i = end;
		}
		return out + value.slice(i);
	}
	/**
	* Finds the declaration that gives el its value for prop: el's own winning
	* declaration of prop or one of its shorthands, else (for inherited
	* properties) the nearest ancestor's, else the browser default.
	*/
	function traceProperty(el, prop, blocksOf, parentOf) {
		const names = /* @__PURE__ */ new Set([prop, ...shorthandsOf(prop)]);
		let inherited = false;
		for (let owner = el; owner; owner = parentOf(owner)) {
			const { inline, rules } = blocksOf(owner);
			const pick = (important) => {
				const blocks = [{
					decls: inline,
					rule: null
				}, ...rules.map((rule) => ({
					decls: rule.decls,
					rule
				}))];
				for (const block of blocks) {
					const decl = block.decls.slice().reverse().find((d) => !d.disabled && d.important === important && names.has(d.prop));
					if (decl) return {
						kind: block.rule ? "rule" : "inline",
						owner,
						inherited,
						decl,
						rule: block.rule
					};
				}
				return null;
			};
			const found = pick(true) ?? pick(false);
			if (found) return found;
			if (!isInherited(prop)) break;
			inherited = true;
		}
		return {
			kind: "default",
			owner: el,
			inherited: false,
			decl: null,
			rule: null
		};
	}
	// src/tools/elements/edit.ts
	/**
	* Live edits to CSS rules (and inline styles) through the CSSOM: turning a
	* declaration off and on, changing it, and adding new ones. The changes
	* last until the page reloads, as in desktop DevTools.
	*/
	/** Declarations turned off, per rule. Lives as long as the rule does. */
	var disabledByStyle = /* @__PURE__ */ new WeakMap();
	function disabledOf(style) {
		let list = disabledByStyle.get(style);
		if (!list) {
			list = [];
			disabledByStyle.set(style, list);
		}
		return list;
	}
	/** The rule's declarations with the ones turned off put back where they were. */
	function withDisabled(style, decls) {
		const out = decls.slice();
		const disabled = (disabledByStyle.get(style) ?? []).slice().sort((a, b) => a.index - b.index);
		for (const { decl, index } of disabled) out.splice(Math.min(index, out.length), 0, {
			...decl,
			disabled: true
		});
		return out;
	}
	function forget(style, prop) {
		const list = disabledByStyle.get(style);
		if (!list) return;
		const index = list.findIndex((d) => d.decl.prop === prop);
		if (index >= 0) list.splice(index, 1);
	}
	/** Turns a declaration off (removing it from the rule) or back on. */
	function setDeclarationEnabled(style, decl, enabled) {
		if (enabled) {
			forget(style, decl.prop);
			style.setProperty(decl.prop, decl.value, decl.important ? "important" : "");
			return;
		}
		const current = withDisabled(style, parseDeclarations(style.cssText));
		const index = current.findIndex((d) => d.prop === decl.prop && !d.disabled);
		forget(style, decl.prop);
		disabledOf(style).push({
			decl: {
				prop: decl.prop,
				value: decl.value,
				important: decl.important
			},
			index: index < 0 ? current.length : index
		});
		style.removeProperty(decl.prop);
	}
	/**
	* Replaces previous (or adds, when it is null) with the declarations in text,
	* such as "color: red; margin: 0 !important". Empty text deletes previous.
	*/
	function editDeclaration(style, previous, text) {
		const next = parseDeclarations(text);
		const rejected = [];
		if (!text.trim() || next.length) {
			if (previous) {
				forget(style, previous.prop);
				style.removeProperty(previous.prop);
			}
		} else return { rejected: [text.trim()] };
		for (const decl of next) {
			style.setProperty(decl.prop, decl.value, decl.important ? "important" : "");
			if (!style.getPropertyValue(decl.prop)) rejected.push(decl.prop + ": " + decl.value);
		}
		if (previous && rejected.length === next.length && next.length) {
			if (previous.disabled) setDeclarationEnabled(style, previous, false);
			else style.setProperty(previous.prop, previous.value, previous.important ? "important" : "");
		}
		return { rejected };
	}
	/** The text an editor starts with for decl. */
	function declarationText(decl) {
		return decl.prop + ": " + decl.value + (decl.important ? " !important" : "");
	}
	// src/tools/elements/views.ts
	var COMMON_PROPERTIES = [
		"display",
		"position",
		"box-sizing",
		"width",
		"height",
		"min-width",
		"max-width",
		"min-height",
		"max-height",
		"margin",
		"padding",
		"border",
		"border-radius",
		"top",
		"right",
		"bottom",
		"left",
		"z-index",
		"overflow",
		"flex",
		"flex-direction",
		"flex-wrap",
		"justify-content",
		"align-items",
		"align-self",
		"gap",
		"grid-template-columns",
		"grid-template-rows",
		"order",
		"font-family",
		"font-size",
		"font-weight",
		"line-height",
		"color",
		"text-align",
		"white-space",
		"background-color",
		"background-image",
		"opacity",
		"visibility",
		"transform",
		"transition",
		"pointer-events",
		"cursor"
	];
	var PLAIN_INPUT = {
		autocapitalize: "off",
		autocorrect: "off",
		autocomplete: "off",
		spellcheck: "false"
	};
	function section(title, children = []) {
		return h("div", { class: "el-section" }, [h("div", { class: "el-section-title" }, title), ...children]);
	}
	function note(text) {
		return h("div", { class: "el-note" }, text);
	}
	/** Replaces row's content with a text field for decl (or a new declaration) until it is committed or cancelled. */
	function startEditing(row, decl, editing) {
		const input = h("input", {
			class: "el-input el-decl-input",
			type: "text",
			placeholder: "property: value",
			enterkeyhint: "done",
			"aria-label": decl ? "Edit " + decl.prop : "New declaration",
			...PLAIN_INPUT
		});
		input.value = decl ? declarationText(decl) : "";
		let done = false;
		const finish = (commit) => {
			if (done) return;
			done = true;
			if (commit && (decl || input.value.trim())) {
				const { rejected } = editDeclaration(editing.style, decl, input.value);
				if (rejected.length) editing.state.notice = {
					style: editing.style,
					text: "Not applied: " + rejected.join("; ")
				};
			}
			editing.rerender();
		};
		input.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				finish(true);
			} else if (event.key === "Escape") {
				event.preventDefault();
				finish(false);
			}
		});
		input.addEventListener("blur", () => finish(true));
		row.classList.add("editing");
		row.textContent = "";
		row.appendChild(input);
		input.focus();
	}
	/** For a value that uses var(), the value it works out to, shown under it. */
	function resolvedValue(value, resolve) {
		if (!resolve || !value.includes("var(")) return null;
		const resolved = resolve(value);
		if (resolved === value) return null;
		return h("span", { class: "el-resolved" }, [
			span("el-resolved-arrow", "↳ "),
			colorSwatch(resolved),
			resolved
		]);
	}
	function declRow(decl, editing) {
		const text = h("span", { class: "el-decl-text" }, [
			span("el-prop", decl.prop),
			": ",
			colorSwatch(decl.value),
			decl.value,
			decl.important ? span("el-important", " !important") : null,
			";"
		]);
		const row = h("div", { class: "el-decl" + (decl.overridden ? " overridden" : "") + (decl.disabled ? " disabled" : "") }, [text, resolvedValue(decl.value, editing?.resolve)]);
		if (!editing) return row;
		const toggle = h("input", {
			class: "el-decl-toggle",
			type: "checkbox",
			"aria-label": (decl.disabled ? "Turn on " : "Turn off ") + decl.prop
		});
		toggle.checked = !decl.disabled;
		toggle.addEventListener("change", () => {
			setDeclarationEnabled(editing.style, decl, toggle.checked);
			editing.rerender();
		});
		row.insertBefore(toggle, text);
		text.setAttribute("role", "button");
		text.setAttribute("tabindex", "0");
		text.setAttribute("title", "Edit");
		text.addEventListener("click", () => startEditing(row, decl, editing));
		text.addEventListener("keydown", (event) => {
			if (event.key === "Enter") startEditing(row, decl, editing);
		});
		return row;
	}
	function ruleBlock(rule, state, rerender, resolve, decls = rule.decls) {
		const editing = {
			style: rule.style,
			state,
			rerender,
			resolve
		};
		const selector = span("el-selector", "");
		rule.selectors.forEach((part, i) => {
			if (i) selector.appendChild(span("dim", ", "));
			selector.appendChild(span(rule.matched[i] ? "" : "dim", part));
		});
		const list = h("div", { class: "el-decls" }, decls.map((decl) => declRow(decl, editing)));
		const add = iconButton(ICON_PLUS, "Add a declaration to " + rule.selectors.join(", "), { className: "el-rule-add" });
		add.addEventListener("click", () => {
			const row = h("div", { class: "el-decl" });
			list.appendChild(row);
			startEditing(row, null, editing);
		});
		let notice = null;
		if (state.notice?.style === rule.style) {
			notice = h("div", { class: "el-error el-rule-error" }, state.notice.text);
			state.notice = null;
		}
		return h("div", { class: "el-rule" }, [
			rule.conditions.length ? h("div", { class: "el-cond" }, rule.conditions.join(" › ")) : null,
			h("div", { class: "el-rule-head" }, [
				selector,
				span("el-source", rule.source),
				add
			]),
			list,
			notice
		]);
	}
	/** The element's parent, crossing out of a shadow root to its host. */
	function parentOf(el) {
		if (el.parentElement) return el.parentElement;
		const parent = el.parentNode;
		return parent && parent.nodeType === 11 ? parent.host ?? null : null;
	}
	/** Caches each element's inline style and matched rules for one render. */
	function styleBlocksCache(win) {
		const cache = /* @__PURE__ */ new Map();
		let blocked = 0;
		const load = (el) => {
			let entry = cache.get(el);
			if (!entry) {
				const matched = matchedRules(el, win);
				if (!cache.size) blocked = matched.blocked;
				for (const rule of [...matched.rules, ...matched.pseudo]) rule.decls = withDisabled(rule.style, rule.decls);
				entry = {
					inline: parseDeclarations(el.getAttribute("style") || ""),
					rules: matched.rules,
					pseudo: matched.pseudo
				};
				cache.set(el, entry);
			}
			return entry;
		};
		return {
			blocksOf: load,
			blocked: () => blocked,
			pseudoOf: (el) => load(el).pseudo
		};
	}
	/** A rule-shaped stand-in for an element's style attribute, so an ancestor's inline style can be listed and edited. */
	function inlineRule(el, decls) {
		const style = el.style;
		if (!style) return null;
		return {
			selectors: ["style attribute"],
			matched: [true],
			specificity: [
				1,
				0,
				0
			],
			order: -1,
			source: "",
			conditions: [],
			decls: withDisabled(style, decls),
			style
		};
	}
	function resolverFor(win, el, pseudo) {
		let style = null;
		return (value) => resolveVars(value, (name) => {
			style ?? (style = win.getComputedStyle(el, pseudo ?? null));
			return style.getPropertyValue(name);
		});
	}
	/**
	* The editable inline style, the rules that match the element in cascade
	* order, rules for its pseudo-elements, then what each ancestor passes down
	* (inherited properties and custom properties), each editable.
	*/
	function renderStyles(body, el, win = window, rerender = () => {}, state = { notice: null }) {
		const cache = styleBlocksCache(win);
		const own = cache.blocksOf(el);
		const inline = { decls: own.inline };
		const rules = own.rules;
		const inheritedLevels = [];
		for (let owner = parentOf(el); owner; owner = parentOf(owner)) {
			const blocks = cache.blocksOf(owner);
			const passed = [inlineRule(owner, blocks.inline), ...blocks.rules].filter((rule) => rule !== null).map((rule) => ({
				rule,
				decls: rule.decls.filter((decl) => isInherited(decl.prop))
			})).filter((block) => block.decls.length);
			if (passed.length) inheritedLevels.push({
				owner,
				blocks: passed
			});
		}
		markCascade([[inline, ...rules], ...inheritedLevels.map((level) => level.blocks)]);
		const textarea = h("textarea", {
			class: "el-textarea",
			rows: "2",
			placeholder: "color: red; padding: 8px",
			"aria-label": "Inline style",
			...PLAIN_INPUT
		});
		textarea.value = el.getAttribute("style") || "";
		textarea.addEventListener("input", () => {
			if (textarea.value.trim()) el.setAttribute("style", textarea.value);
			else el.removeAttribute("style");
		});
		body.appendChild(section("element.style (editable)", [h("div", { class: "el-pad" }, [textarea])]));
		const resolveOwn = resolverFor(win, el);
		const list = section("Matched rules");
		if (!rules.length) list.appendChild(note("No stylesheet rules match this element."));
		for (const rule of rules) list.appendChild(ruleBlock(rule, state, rerender, resolveOwn));
		const blocked = cache.blocked();
		if (blocked) list.appendChild(note(blocked + " stylesheet" + (blocked === 1 ? "" : "s") + " could not be read (cross-origin without CORS), so their rules are not listed."));
		body.appendChild(list);
		const pseudo = cache.pseudoOf(el);
		let current = "";
		let group = null;
		for (const rule of pseudo) {
			const name = rule.pseudo;
			if (name !== current || !group) {
				current = name;
				group = section("Pseudo-element " + name);
				body.appendChild(group);
			}
			markCascade([[rule]]);
			group.appendChild(ruleBlock(rule, state, rerender, resolverFor(win, el, name)));
		}
		for (const level of inheritedLevels) {
			const resolve = resolverFor(win, level.owner);
			const part = section("Inherited from " + shortLabel(level.owner));
			part.classList.add("el-inherited");
			for (const block of level.blocks) part.appendChild(ruleBlock(block.rule, state, rerender, resolve, block.decls));
			body.appendChild(part);
		}
		body.appendChild(note("Rules are ordered by specificity and source order. Struck-through declarations lose to another one; this is an approximation. Inherited sections list only what passes down to this element. Browser default styles cannot be read by a page; the Computed view shows where each value comes from. Tap a declaration to edit it, the box to turn it off, or + to add one. Edits last until the page reloads."));
	}
	/** Where a computed value comes from, in a few words. */
	function originLabel(origin) {
		if (origin.kind === "default") return "browser default";
		const where = origin.kind === "inline" ? "style attribute" : origin.rule.selectors.filter((_, i) => origin.rule.matched[i]).join(", ") + (origin.rule.source ? " · " + origin.rule.source : "");
		return (origin.inherited ? "inherited from " + shortLabel(origin.owner) + " · " : "") + where;
	}
	function renderComputed(body, el, state, win = window) {
		const style = win.getComputedStyle(el);
		const cache = styleBlocksCache(win);
		const filter = h("input", {
			class: "el-filter",
			type: "search",
			placeholder: "Filter properties",
			"aria-label": "Filter properties",
			...PLAIN_INPUT
		});
		filter.value = state.filter;
		const list = h("div", { class: "el-computed" });
		body.appendChild(h("div", {
			class: "el-pad",
			style: { paddingTop: "8px" }
		}, [filter]));
		body.appendChild(list);
		const all = Array.from({ length: style.length }, (_, i) => style.item(i)).sort();
		function draw() {
			list.textContent = "";
			const query = state.filter.trim().toLowerCase();
			const props = query ? all.filter((p) => p.includes(query) || style.getPropertyValue(p).toLowerCase().includes(query)) : state.showAll ? all : COMMON_PROPERTIES;
			let shown = 0;
			for (const prop of props) {
				const value = style.getPropertyValue(prop);
				if (!value) continue;
				shown++;
				const origin = traceProperty(el, prop, cache.blocksOf, parentOf);
				list.appendChild(h("div", { class: "el-kv el-computed-row" }, [span("k", prop), h("span", { class: "v" }, [
					colorSwatch(value),
					value,
					h("span", { class: "el-origin" + (origin.kind === "default" ? " default" : "") }, originLabel(origin))
				])]));
			}
			if (!shown) list.appendChild(note("No matching properties."));
			if (!query && !state.showAll) {
				const more = h("button", {
					class: "el-btn el-showall",
					type: "button"
				}, "Show all " + all.length + " properties");
				more.addEventListener("click", () => {
					state.showAll = true;
					draw();
				});
				list.appendChild(more);
			}
		}
		filter.addEventListener("input", () => {
			state.filter = filter.value;
			draw();
		});
		draw();
	}
	function boxLayer(name, values, inner) {
		const top = span("t", fmt(values[0]));
		top.style.gridRow = "1";
		return h("div", { class: "el-layer " + name }, [
			span("name", name),
			top,
			span("l", fmt(values[3])),
			inner,
			span("r", fmt(values[1])),
			span("b", fmt(values[2]))
		]);
	}
	function renderBox(body, el, win = window) {
		const m = boxMetrics(el, win);
		const content = h("div", { class: "el-content" }, fmt(m.contentWidth) + " × " + fmt(m.contentHeight));
		const diagram = boxLayer("margin", m.margin, boxLayer("border", m.border, boxLayer("padding", m.padding, content)));
		body.appendChild(h("div", { class: "el-box" }, [diagram]));
		const offsetParent = el instanceof HTMLElement ? el.offsetParent : null;
		const rows = [
			["size", fmt(m.rect.width) + " × " + fmt(m.rect.height)],
			["position (viewport)", "x " + fmt(m.rect.left) + ", y " + fmt(m.rect.top)],
			["display", m.cs.display],
			["position", m.cs.position],
			["box-sizing", m.cs.boxSizing],
			["z-index", m.cs.zIndex],
			["overflow", m.cs.overflowX + " / " + m.cs.overflowY],
			["offsetParent", offsetParent ? shortLabel(offsetParent) : "none"],
			["scroll size", el.scrollWidth + " × " + el.scrollHeight]
		];
		body.appendChild(h("div", { class: "el-section" }, rows.map(([k, v]) => h("div", { class: "el-kv" }, [span("k", k), span("v", v)]))));
	}
	function textInput(extra) {
		return h("input", {
			class: "el-input",
			type: "text",
			...PLAIN_INPUT,
			...extra
		});
	}
	/** Editable attributes, plus the text of elements whose only child is a text node. */
	function renderAttributes(body, el, rerender) {
		const error = h("div", {
			class: "el-error",
			hidden: true
		});
		const attempt = (fn) => {
			try {
				fn();
				error.hidden = true;
				return true;
			} catch (err) {
				error.textContent = err instanceof Error ? err.message : String(err);
				error.hidden = false;
				return false;
			}
		};
		const list = section("Attributes");
		const attrs = Array.from(el.attributes);
		if (!attrs.length) list.appendChild(note("No attributes."));
		for (const attr of attrs) {
			const name = attr.name;
			const input = textInput({ "aria-label": name });
			input.value = attr.value;
			input.addEventListener("change", () => attempt(() => el.setAttribute(name, input.value)));
			const remove = iconButton(ICON_CLOSE, "Remove " + name, { className: "el-attr-remove" });
			remove.addEventListener("click", () => {
				el.removeAttribute(name);
				rerender();
			});
			list.appendChild(h("div", { class: "el-attr" }, [
				span("name", name),
				input,
				remove
			]));
		}
		const nameInput = textInput({
			placeholder: "name",
			"aria-label": "New attribute name"
		});
		const valueInput = textInput({
			placeholder: "value",
			"aria-label": "New attribute value"
		});
		const add = iconButton(ICON_PLUS, "Add attribute", { className: "el-attr-add-btn" });
		add.addEventListener("click", () => {
			const name = nameInput.value.trim();
			if (name && attempt(() => el.setAttribute(name, valueInput.value))) rerender();
		});
		list.appendChild(h("div", { class: "el-attr-add" }, [
			nameInput,
			valueInput,
			add
		]));
		list.appendChild(error);
		body.appendChild(list);
		const kids = Array.from(el.childNodes);
		const only = kids[0];
		if (kids.length === 1 && only && only.nodeType === 3) {
			const textarea = h("textarea", {
				class: "el-textarea",
				"aria-label": "Text content",
				...PLAIN_INPUT
			});
			textarea.value = only.nodeValue;
			textarea.addEventListener("input", () => {
				only.nodeValue = textarea.value;
			});
			body.appendChild(section("Text", [h("div", { class: "el-pad" }, [textarea])]));
		}
	}
	// src/tools/elements/view.ts
	var VIEWS = [
		{
			id: "tree",
			label: "Tree"
		},
		{
			id: "styles",
			label: "Styles"
		},
		{
			id: "computed",
			label: "Computed"
		},
		{
			id: "box",
			label: "Box"
		},
		{
			id: "attrs",
			label: "Attributes"
		},
		{
			id: "html",
			label: "HTML"
		}
	];
	/**
	* How long the box model stays drawn over a newly selected element. Like
	* desktop DevTools, the highlight is brief, so it doesn't cover the
	* element while its styles are edited.
	*/
	var HIGHLIGHT_MS = 1500;
	/** Builds the elements UI into container. */
	function createElementsView(container, ctx, win = window) {
		const { ui } = ctx;
		const doc = win.document;
		ui.addStyle(CSS, "tool:elements");
		const isOwn = (node) => ui.isOwn(node);
		const tree = createTree(doc, isOwn);
		tree.expand(doc.documentElement);
		if (doc.body) tree.expand(doc.body);
		const saved = ctx.settings.get("view", "tree");
		let view = VIEWS.some((v) => v.id === saved) ? saved : "tree";
		let selected = null;
		let visible = false;
		let treeDirty = true;
		let detailsDirty = true;
		let refreshTimer = 0;
		let pickTreeTimer = 0;
		let highlightUntil = 0;
		/** The element of the tree row under the mouse. */
		let hovered = null;
		const now = () => win.performance.now();
		const computed = {
			filter: "",
			showAll: false
		};
		const styles = { notice: null };
		const html = { deleted: null };
		const pickButton = iconButton(ICON_PICK, "Pick an element on the page", {
			className: "el-pick",
			pressed: false
		});
		pickButton.addEventListener("click", () => picker.active ? stopPick() : startPick());
		const crumbs = h("div", { class: "el-crumbs" });
		const scrollButton = iconButton(ICON_LOCATE, "Scroll the page to this element", { className: "el-scroll" });
		scrollButton.addEventListener("click", () => {
			if (!selected || !selected.isConnected) return;
			selected.scrollIntoView({
				block: "center",
				inline: "nearest"
			});
			const area = ui.visibleArea();
			const rect = selected.getBoundingClientRect();
			const span = area.bottom - area.top;
			win.scrollBy(0, rect.top - (area.top + span / 2 - Math.min(rect.height, span) / 2));
			highlight();
		});
		const logButton = iconButton(ICON_CONSOLE, "Log to the console as $0", { className: "el-log" });
		logButton.addEventListener("click", () => {
			if (!selected) return;
			win.$0 = selected;
			win.console.log("$0 =", selected);
		});
		const views = h("div", {
			class: "el-views",
			role: "tablist"
		});
		for (const entry of VIEWS) views.appendChild(h("button", {
			class: "el-view",
			type: "button",
			role: "tab",
			"data-view": entry.id,
			"aria-selected": String(entry.id === view),
			onclick: () => setView(entry.id)
		}, entry.label));
		const body = h("div", { class: "el-body" });
		body.addEventListener("click", (event) => {
			if (view !== "tree") return;
			const action = tree.click(event.target);
			if (action?.type === "render") renderTree();
			else if (action?.type === "select") select(action.element, { keepScroll: true });
		});
		body.addEventListener("pointerover", (event) => {
			if (event.pointerType !== "mouse") return;
			hovered = view === "tree" ? tree.elementOf(event.target) : null;
		});
		body.addEventListener("pointerleave", () => {
			hovered = null;
		});
		body.addEventListener("focusin", () => {
			highlightUntil = 0;
		});
		container.appendChild(h("div", { class: "el" }, [
			h("div", { class: "el-toolbar" }, [
				pickButton,
				crumbs,
				scrollButton,
				logButton
			]),
			views,
			body
		]));
		const overlay = createOverlay({
			ui,
			win,
			target: () => {
				if (picker.active) return picker.hover;
				if (hovered) return hovered;
				return now() < highlightUntil ? selected : null;
			},
			active: () => visible || picker.active,
			onCancel: () => stopPick()
		});
		const picker = createPicker({
			win,
			isOwn,
			onPick(el) {
				if (el) select(el);
				ui.open("elements");
			},
			onChange(active) {
				overlay.showBanner(active);
				updateButtons();
				if (!active) {
					win.clearTimeout(pickTreeTimer);
					pickTreeTimer = 0;
					if (!visible) overlay.hide();
				}
			},
			onHover() {
				if (!pickTreeTimer && visible && view === "tree") pickTreeTimer = win.setTimeout(followPick, 120);
			}
		});
		function renderTree(hover = null) {
			const scroll = body.scrollTop;
			body.textContent = "";
			body.appendChild(tree.render(selected, hover));
			body.scrollTop = scroll;
			treeDirty = false;
		}
		/** While picking, expands the tree to the element under the finger or mouse and marks its row. */
		function followPick() {
			pickTreeTimer = 0;
			const el = picker.hover;
			if (!el || !visible || view !== "tree") return;
			tree.reveal(el);
			renderTree(el);
			scrollRowIntoView(".el-row.hovered");
		}
		function renderDetails() {
			body.textContent = "";
			const el = selected;
			if (!el) body.appendChild(h("div", { class: "el-empty" }, "Select an element in the tree, or tap Pick and then tap something on the page."));
			else {
				if (!el.isConnected) body.appendChild(h("div", { class: "el-note" }, "This element is no longer in the document."));
				if (view === "styles") renderStyles(body, el, win, rerenderKeepingScroll, styles);
				else if (view === "computed") renderComputed(body, el, computed, win);
				else if (view === "box") renderBox(body, el, win);
				else if (view === "html") renderHtml(body, el, {
					state: html,
					isOwn,
					select,
					rerender: rerenderKeepingScroll
				});
				else renderAttributes(body, el, renderView);
			}
			detailsDirty = false;
		}
		function rerenderKeepingScroll() {
			const scroll = body.scrollTop;
			renderView();
			body.scrollTop = scroll;
		}
		function renderView() {
			if (view === "tree") renderTree();
			else renderDetails();
		}
		function scrollSelectedRowIntoView() {
			scrollRowIntoView(".el-row.selected");
		}
		function scrollRowIntoView(selector) {
			const row = body.querySelector(selector);
			if (!row) return;
			const rowRect = row.getBoundingClientRect();
			const bodyRect = body.getBoundingClientRect();
			const top = rowRect.top - bodyRect.top + body.scrollTop;
			if (top < body.scrollTop || top + rowRect.height > body.scrollTop + body.clientHeight) body.scrollTop = Math.max(0, top - body.clientHeight / 3);
		}
		function renderCrumbs() {
			crumbs.textContent = "";
			if (!selected) {
				crumbs.appendChild(h("span", { class: "el-none" }, "Nothing selected"));
				return;
			}
			for (const el of ancestors(selected)) crumbs.appendChild(h("button", {
				class: "el-crumb" + (el === selected ? " current" : ""),
				type: "button",
				onclick: () => select(el)
			}, shortLabel(el)));
			crumbs.scrollLeft = crumbs.scrollWidth;
		}
		function updateButtons() {
			scrollButton.disabled = !(selected && selected.isConnected);
			logButton.disabled = !selected;
			pickButton.setAttribute("aria-pressed", String(picker.active));
		}
		function select(el, options = {}) {
			selected = el;
			win.$0 = el ?? void 0;
			if (el) tree.reveal(el);
			renderCrumbs();
			treeDirty = true;
			detailsDirty = true;
			if (visible) {
				renderView();
				if (view === "tree" && !options.keepScroll) scrollSelectedRowIntoView();
			}
			updateButtons();
			highlight();
		}
		/** Draws the selected element's box model for HIGHLIGHT_MS. */
		function highlight() {
			highlightUntil = selected ? now() + HIGHLIGHT_MS : 0;
			overlay.start();
		}
		function setView(id) {
			view = id;
			ctx.settings.set("view", id);
			for (const button of Array.from(views.children)) button.setAttribute("aria-selected", String(button.getAttribute("data-view") === id));
			body.scrollTop = 0;
			renderView();
			if (id === "tree") scrollSelectedRowIntoView();
		}
		function startPick() {
			if (picker.active) return;
			highlightUntil = 0;
			hovered = null;
			picker.start();
			overlay.start();
		}
		function stopPick() {
			picker.stop();
		}
		function refresh() {
			refreshTimer = 0;
			treeDirty = true;
			detailsDirty = true;
			if (!visible) return;
			if (selected) renderCrumbs();
			updateButtons();
			const active = ui.root.activeElement;
			if (active && body.contains(active)) return;
			renderView();
		}
		const observer = new win.MutationObserver((mutations) => {
			for (const mutation of mutations) {
				if (isOwn(mutation.target)) continue;
				if (mutation.type === "childList") {
					const nodes = [...Array.from(mutation.addedNodes), ...Array.from(mutation.removedNodes)];
					if (nodes.length && nodes.every(isOwn)) continue;
				}
				if (!refreshTimer) refreshTimer = win.setTimeout(refresh, 300);
				return;
			}
		});
		observer.observe(doc.documentElement, {
			childList: true,
			subtree: true,
			attributes: true,
			characterData: true
		});
		const offOpen = ctx.events.on("ui:open", () => stopPick());
		renderCrumbs();
		updateButtons();
		return {
			select,
			get selected() {
				return selected;
			},
			get picking() {
				return picker.active;
			},
			startPick,
			stopPick,
			setView,
			show() {
				visible = true;
				if (treeDirty || detailsDirty) renderView();
				if (view === "tree") scrollSelectedRowIntoView();
				updateButtons();
				overlay.start();
			},
			hide() {
				visible = false;
				hovered = null;
				stopPick();
				overlay.hide();
			},
			destroy() {
				stopPick();
				observer.disconnect();
				offOpen();
				win.clearTimeout(refreshTimer);
				win.clearTimeout(pickTreeTimer);
				overlay.stop();
			}
		};
	}
	// src/tools/elements/index.ts
	/*!
	* OnTheGo tool: Elements. Browse the DOM as a tree, pick an element by tapping
	* it on the page, and see its matched CSS rules, computed styles, box model,
	* and attributes. The selected element is highlighted on the page and is
	* available as $0 in the console.
	*/
	var otg = window.OnTheGo;
	if (!otg || !otg.__bootstrapped) console.warn("[OnTheGo] tools/elements.js needs bootstrap.js to run first.");
	else {
		let view = null;
		otg.register({
			id: "elements",
			title: "Elements",
			install(ctx) {
				ctx.events.on("elements:select", (el) => {
					if (!el || el.nodeType !== 1 || !ctx.ui) return;
					ctx.ui.open("elements");
					view?.select(el);
				});
			},
			mount(container, ctx) {
				view = createElementsView(container, ctx);
			},
			show() {
				view?.show();
			},
			hide() {
				view?.hide();
			}
		});
	}
})();
