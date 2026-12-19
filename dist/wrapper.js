(function() {
	// src/bootstrap/config.ts
	/** True for values that turn an option off: 0, false, no, off. */
	function isOff(value) {
		return value != null && /^(0|false|no|off|hidden|hide)$/i.test(value.trim());
	}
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
	/** Runs fn and returns its result, or fallback if it throws. */
	function safe(fn, fallback) {
		try {
			return fn();
		} catch {
			return fallback;
		}
	}
	// src/shared/icons.ts
	/**
	* Icon buttons shared by the tools, in the style of desktop DevTools
	* toolbars. Each icon is the inside of a 24×24 stroked SVG; they are drawn
	* for OnTheGo. Every icon button carries an aria-label and a title, so
	* screen readers and long-press tooltips still say what it does.
	*/
	var ICON_CLOSE = "<line x1=\"6.5\" y1=\"6.5\" x2=\"17.5\" y2=\"17.5\"/><line x1=\"17.5\" y1=\"6.5\" x2=\"6.5\" y2=\"17.5\"/>";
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
	function tagOf(value) {
		return safe(() => Object.prototype.toString.call(value).slice(8, -1), "Object");
	}
	function isNode(value) {
		return safe(() => {
			const v = value;
			return typeof v.nodeType === "number" && typeof v.nodeName === "string";
		}, false);
	}
	function kindOf(value) {
		if (value === null) return "null";
		const type = typeof value;
		if (type === "function") return "function";
		if (type !== "object") return type;
		if (safe(() => Array.isArray(value), false)) return "array";
		if (safe(() => ArrayBuffer.isView(value) && !(value instanceof DataView), false)) return "typedarray";
		if (isNode(value)) return "node";
		switch (tagOf(value)) {
			case "Map": return "map";
			case "Set": return "set";
			case "WeakMap":
			case "WeakSet": return "weak";
			case "Date": return "date";
			case "RegExp": return "regexp";
			case "Promise": return "promise";
			case "Error": return "error";
		}
		if (safe(() => value instanceof Error, false)) return "error";
		return "object";
	}
	function constructorName(value) {
		return safe(() => {
			const own = Object.getOwnPropertyDescriptor(value, "constructor");
			if (own && typeof own.value === "function" && own.value.name) return own.value.name;
			const proto = Object.getPrototypeOf(value);
			if (proto === null) return "Object";
			const ctor = proto.constructor;
			return typeof ctor === "function" && ctor.name ? ctor.name : "";
		}, "") || tagOf(value);
	}
	function keyText(key) {
		if (typeof key === "symbol") return key.toString();
		const text = String(key);
		return /^[A-Za-z_$][\w$]*$|^\d+$/.test(text) ? text : JSON.stringify(text);
	}
	function functionLabel(fn) {
		const source = safe(() => Function.prototype.toString.call(fn), "");
		const name = safe(() => fn.name, "") || "";
		if (/^class\b/.test(source)) return "class " + name;
		let params = "";
		const arrow = source.match(/^(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/);
		if (arrow) params = arrow[1] ?? "";
		else {
			const match = source.match(/^[^(]*\(([^)]*)\)/);
			if (match) params = (match[1] ?? "").replace(/\s+/g, " ").trim();
		}
		return (/^async\b/.test(source) ? "async ƒ " : "ƒ ") + name + "(" + truncate(params, 60) + ")";
	}
	function errorLabel(err) {
		const name = safe(() => err.name, "Error") || "Error";
		const message = safe(() => err.message, "");
		return message ? name + ": " + message : String(name);
	}
	function nodePreview(node, short) {
		const type = safe(() => node.nodeType, 0);
		const frag = document.createDocumentFragment();
		if (type === 1) {
			const el = node;
			const tag = el.tagName.toLowerCase();
			const id = el.id;
			const cls = el.getAttribute("class") || "";
			if (short) {
				let text = tag;
				if (id) text += "#" + id;
				if (cls.trim()) text += "." + cls.trim().split(/\s+/).join(".");
				frag.appendChild(span("v-tag", text));
				return frag;
			}
			frag.appendChild(span("v-tag", "<" + tag));
			const attrs = Array.from(el.attributes);
			attrs.slice(0, 6).forEach((attr) => {
				frag.appendChild(document.createTextNode(" "));
				frag.appendChild(span("v-attr", attr.name));
				if (attr.value !== "") {
					frag.appendChild(document.createTextNode("="));
					frag.appendChild(span("v-str", "\"" + truncate(attr.value, 40) + "\""));
				}
			});
			if (attrs.length > 6) frag.appendChild(document.createTextNode(" …"));
			frag.appendChild(span("v-tag", ">"));
			return frag;
		}
		if (type === 3) {
			frag.appendChild(span("v-tag", "#text "));
			frag.appendChild(span("v-str", "\"" + truncate(node.nodeValue ?? "", 100) + "\""));
			return frag;
		}
		if (type === 8) return span("v-muted", "<!-- " + truncate(node.nodeValue ?? "", 60) + " -->");
		if (type === 9) return span("v-tag", "#document");
		if (type === 10) return span("v-tag", "<!DOCTYPE " + node.name + ">");
		if (type === 11) return span("v-tag", "#document-fragment");
		return span("v-tag", safe(() => node.nodeName, "node"));
	}
	/**
	* Short inline rendering of a value. depth > 0 means the value sits inside
	* another value's preview, so objects collapse to their type name.
	*/
	function preview(value, depth, quoteStrings) {
		const kind = kindOf(value);
		switch (kind) {
			case "string": {
				const text = value;
				return quoteStrings ? span("v-str", "\"" + (depth > 0 ? truncate(text, 100) : text) + "\"") : span("v-text", text);
			}
			case "number": return span("v-num", Object.is(value, -0) ? "-0" : String(value));
			case "bigint": return span("v-num", String(value) + "n");
			case "boolean":
			case "undefined":
			case "null": return span("v-kw", String(value));
			case "symbol": return span("v-sym", value.toString());
			case "function": return span("v-fn", functionLabel(value));
			case "date": return span("v-date", safe(() => value.toISOString(), "Invalid Date"));
			case "regexp": return span("v-re", String(value));
			case "error": return span("v-err", errorLabel(value));
			case "node": return nodePreview(value, depth > 0);
			case "promise":
			case "weak": return span("v-type", constructorName(value));
			default: return collectionPreview(value, kind, depth);
		}
	}
	function propertyPreview(owner, key, depth) {
		const desc = safe(() => Object.getOwnPropertyDescriptor(owner, key), void 0);
		if (!desc) return span("v-muted", "empty");
		return "value" in desc ? preview(desc.value, depth + 1, true) : span("v-muted", "(…)");
	}
	function collectionPreview(value, kind, depth) {
		const frag = document.createDocumentFragment();
		const name = constructorName(value);
		const text = (t) => frag.appendChild(document.createTextNode(t));
		if (kind === "array" || kind === "typedarray") {
			const length = safe(() => value.length, 0);
			const label = (kind === "array" && name === "Array" && depth === 0 ? "" : name) + "(" + length + ")";
			frag.appendChild(span("v-type", label));
			if (depth > 0) return frag;
			text(" [");
			const count = Math.min(length, 5);
			for (let i = 0; i < count; i++) {
				if (i) text(", ");
				frag.appendChild(propertyPreview(value, i, depth));
			}
			if (length > count) text(", …");
			text("]");
			return frag;
		}
		if (kind === "map" || kind === "set") {
			const collection = value;
			const size = safe(() => collection.size, 0);
			frag.appendChild(span("v-type", name + "(" + size + ")"));
			if (depth > 0) return frag;
			text(" {");
			let shown = 0;
			safe(() => {
				collection.forEach((v, k) => {
					if (shown >= 5) return;
					if (shown) text(", ");
					if (kind === "map") {
						frag.appendChild(preview(k, depth + 1, true));
						text(" => ");
					}
					frag.appendChild(preview(v, depth + 1, true));
					shown++;
				});
			}, void 0);
			if (size > shown) text(", …");
			text("}");
			return frag;
		}
		if (depth > 0) {
			frag.appendChild(span("v-type", name === "Object" && !isPrototypeObject(value) ? "{…}" : name));
			return frag;
		}
		if (name !== "Object") frag.appendChild(span("v-type", name + " "));
		text("{");
		const keys = safe(() => Object.keys(value), []);
		keys.slice(0, 5).forEach((key, i) => {
			if (i) text(", ");
			frag.appendChild(span("v-key", keyText(key)));
			text(": ");
			frag.appendChild(propertyPreview(value, key, depth));
		});
		if (keys.length > 5) text(", …");
		text("}");
		return frag;
	}
	function isPrototypeObject(value) {
		return safe(() => typeof Object.getOwnPropertyDescriptor(value, "constructor")?.value === "function", false);
	}
	function isExpandable(value) {
		switch (kindOf(value)) {
			case "array":
			case "typedarray":
			case "map":
			case "set":
			case "object":
			case "function":
			case "error":
			case "promise":
			case "weak": return true;
			case "node": {
				const node = value;
				return node.childNodes.length > 0 || node.nodeType === 1;
			}
			default: return false;
		}
	}
	/**
	* Child entries of an expanded value. `receiver` is the object getters run
	* on, so prototype getters (element.id and so on) still work.
	*/
	function entriesOf(value, receiver) {
		const kind = kindOf(value);
		const entries = [];
		const obj = value;
		if (kind === "error") {
			const stack = safe(() => value.stack, "");
			if (stack) entries.push({
				special: "stack",
				text: String(stack)
			});
		}
		if (kind === "map" || kind === "set") {
			let index = 0;
			safe(() => {
				value.forEach((v, k) => {
					entries.push(kind === "map" ? {
						key: String(index++),
						pair: [k, v]
					} : {
						key: String(index++),
						value: v
					});
				});
			}, void 0);
		}
		if (kind === "node" && receiver === value) Array.from(value.childNodes).forEach((child, i) => entries.push({
			key: String(i),
			value: child
		}));
		else {
			const keys = safe(() => Reflect.ownKeys(obj), []);
			for (const key of keys) {
				if (kind === "error" && (key === "stack" || key === "message")) continue;
				const desc = safe(() => Object.getOwnPropertyDescriptor(obj, key), void 0);
				if (!desc) continue;
				const entry = {
					key: keyText(key),
					dim: !desc.enumerable
				};
				if ("value" in desc) entry.value = desc.value;
				else entry.getter = desc.get;
				entries.push(entry);
			}
		}
		const proto = safe(() => Object.getPrototypeOf(obj), null);
		if (proto) entries.push({
			key: "[[Prototype]]",
			value: proto,
			dim: true,
			prototypeOf: receiver
		});
		return entries;
	}
	/** Creates the inspect() function, wired to optional element revealing. */
	function createInspector(options = {}) {
		function lineFor(key, dim, valueNode) {
			const line = h("div", { class: "i-line" + (dim ? " i-dim" : "") }, [span("i-caret i-caret-none", "")]);
			if (key != null) {
				line.appendChild(span("v-key", key));
				line.appendChild(document.createTextNode(": "));
			}
			line.appendChild(valueNode);
			return line;
		}
		function renderEntries(body, entries, receiver) {
			let index = 0;
			const renderChunk = () => {
				const end = Math.min(entries.length, index + 100);
				for (; index < end; index++) body.appendChild(renderEntry(entries[index], receiver));
				if (index < entries.length) {
					const remaining = entries.length - index;
					const more = h("button", {
						class: "i-more",
						type: "button"
					}, "Show " + Math.min(100, remaining) + " more of " + remaining);
					more.addEventListener("click", () => {
						more.remove();
						renderChunk();
					});
					body.appendChild(more);
				}
			};
			renderChunk();
		}
		function renderEntry(entry, receiver) {
			if (entry.special === "stack") return h("pre", { class: "i-stack" }, entry.text);
			if (entry.pair) {
				const [k, v] = entry.pair;
				const head = document.createDocumentFragment();
				head.appendChild(preview(k, 1, true));
				head.appendChild(document.createTextNode(" => "));
				head.appendChild(preview(v, 1, true));
				return tree(entry.key, head, false, () => [{
					key: "key",
					value: k
				}, {
					key: "value",
					value: v
				}], void 0);
			}
			if (entry.getter) {
				const getter = entry.getter;
				const button = h("button", {
					class: "i-getter",
					type: "button",
					title: "Run getter"
				}, "(…)");
				const line = lineFor(entry.key, entry.dim, button);
				button.addEventListener("click", () => {
					let result;
					try {
						result = getter.call(receiver);
					} catch (err) {
						result = err;
					}
					line.replaceWith(renderValue(entry.key, result, entry.dim, void 0));
				});
				return line;
			}
			return renderValue(entry.key, entry.value, entry.dim, entry.prototypeOf);
		}
		function renderValue(key, value, dim, getterReceiver) {
			if (!isExpandable(value)) return lineFor(key, dim, preview(value, 1, true));
			const receiver = getterReceiver !== void 0 ? getterReceiver : value;
			const node = tree(key, preview(value, 1, true), dim, () => entriesOf(value, receiver), receiver);
			if (getterReceiver === void 0) addRevealButton(node, value);
			return node;
		}
		function addRevealButton(treeNode, value) {
			if (!options.reveal || kindOf(value) !== "node") return;
			const el = value;
			if (el.nodeType !== 1 || !el.isConnected) return;
			if (options.canReveal && !options.canReveal(el)) return;
			const reveal = options.reveal;
			const button = h("button", {
				class: "i-reveal",
				type: "button",
				title: "Show in Elements",
				"aria-label": "Show in Elements"
			}, "⌖");
			button.addEventListener("click", (event) => {
				event.stopPropagation();
				reveal(el);
			});
			treeNode.firstChild.appendChild(button);
		}
		function tree(key, headContent, dim, getEntries, receiver, startOpen = false) {
			const head = h("div", {
				class: "i-head",
				role: "button",
				tabindex: "0",
				"aria-expanded": "false"
			}, [span("i-caret", "")]);
			if (key != null) {
				head.appendChild(span("v-key", key));
				head.appendChild(document.createTextNode(": "));
			}
			head.appendChild(headContent);
			const body = h("div", {
				class: "i-body",
				hidden: true
			});
			const node = h("div", { class: "i-tree" + (dim ? " i-dim" : "") }, [head, body]);
			let built = false;
			const toggle = () => {
				const open = body.hidden === true;
				if (open && !built) {
					built = true;
					renderEntries(body, safe(getEntries, []), receiver);
				}
				body.hidden = !open;
				node.classList.toggle("i-open", open);
				head.setAttribute("aria-expanded", String(open));
			};
			head.addEventListener("click", toggle);
			head.addEventListener("keydown", (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					toggle();
				}
			});
			if (startOpen) toggle();
			return node;
		}
		return function inspect(value, opts = {}) {
			if (!isExpandable(value)) {
				const wrap = span("i-value", "");
				wrap.appendChild(preview(value, 0, !opts.raw));
				return wrap;
			}
			const node = tree(void 0, preview(value, 0, true), false, () => entriesOf(value, value), value, !!opts.expand);
			addRevealButton(node, value);
			return node;
		};
	}
	// src/wrapper/styles.ts
	/** Styles for the wrapper shell and the shared value inspector (inside the shadow root). */
	var CSS = `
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

    /* Icon buttons (src/shared/icons.ts), shared by every tool */
    .otg-ib {
      flex: none; height: 36px; min-width: 36px; padding: 0 8px; border: 0; border-radius: 8px;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      background: transparent; color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 12px;
    }
    .otg-ib .otg-icon { flex: none; width: 20px; height: 20px; }
    .otg-ib:active { background: var(--bg3); }
    @media (hover: hover) { .otg-ib:hover { background: var(--bg3); color: var(--fg); } }
    .otg-ib:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .otg-ib[aria-pressed="true"] { color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
    .otg-ib:disabled { opacity: .4; cursor: default; background: transparent; }
    .otg-ib-danger { color: var(--err-fg); }
    .otg-ib.confirm { background: var(--err-bg); color: var(--err-fg); box-shadow: inset 0 0 0 1px var(--err-border); }
    .otg-ib-primary { color: var(--accent); }
    .otg-sep { flex: none; width: 1px; align-self: stretch; margin: 6px 2px; background: var(--border); }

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
      overscroll-behavior: contain;
    }
    /* A tall, full-width handle; ::before reaches above the sheet's edge so a
       thumb landing just over the sheet still grabs it (about 44px in all). */
    .grabber {
      flex: none; position: relative; height: 26px; display: flex; align-items: center; justify-content: center;
      cursor: ns-resize; touch-action: none; user-select: none; -webkit-user-select: none;
    }
    .grabber::before { content: ""; position: absolute; left: 0; right: 0; top: -18px; bottom: 0; }
    .grabber span { width: 44px; height: 5px; border-radius: 3px; background: var(--border); transition: background .1s, width .1s; }
    .grabber.dragging span, .grabber:active span { background: var(--accent); width: 56px; }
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
    .close { margin: 2px 4px 2px 0; }
    .panels { flex: 1; position: relative; min-height: 0; }
    .panel { position: absolute; inset: 0; display: none; flex-direction: column; min-height: 0; overscroll-behavior: contain; }
    .panel * { overscroll-behavior: contain; }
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
	var LAUNCHER_ICON = "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><polyline points=\"8 7 3 12 8 17\"></polyline><polyline points=\"16 7 21 12 16 17\"></polyline><line x1=\"13.5\" y1=\"5\" x2=\"10.5\" y2=\"19\"></line></svg>";
	var LAUNCHER_LABEL = "Open OnTheGo developer tools";
	/** Where the launcher starts: the bottom-left corner, clear of CodePen's own console button at the bottom right. */
	var DEFAULT_LAUNCHER_POSITION = {
		left: 16,
		bottom: 16
	};
	/** Clamps a sheet height to [min(MIN, viewport), viewport - 8]. */
	function clampHeight(px, viewportHeight) {
		return Math.max(Math.min(160, viewportHeight), Math.min(px, viewportHeight - 8));
	}
	/** Keeps the launcher fully on screen. */
	function clampLauncher(pos, width, height) {
		return {
			left: Math.min(Math.max(0, pos.left), Math.max(0, width - 48)),
			bottom: Math.min(Math.max(0, pos.bottom), Math.max(0, height - 48))
		};
	}
	/**
	* The saved launcher position, or the default. Positions saved before the
	* launcher moved to the left were offsets from the right edge; they are
	* converted so a launcher someone dragged stays where they put it.
	*/
	function savedLauncherPosition(saved, width) {
		const pos = saved;
		if (!pos || typeof pos.bottom !== "number") return { ...DEFAULT_LAUNCHER_POSITION };
		if (typeof pos.left === "number") return {
			left: pos.left,
			bottom: pos.bottom
		};
		if (typeof pos.right === "number") return {
			left: width - 48 - pos.right,
			bottom: pos.bottom
		};
		return { ...DEFAULT_LAUNCHER_POSITION };
	}
	/**
	* How far the on-screen keyboard covers the bottom of the layout viewport.
	* On iOS the layout viewport keeps its height when the keyboard opens and
	* only the visual viewport shrinks.
	*/
	function keyboardOffset(innerHeight, vv) {
		return vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
	}
	/** The sheet's CSS height for a share of the viewport, kept between MIN_SHEET_HEIGHT and 8px short of the top. */
	function sheetHeight(ratio, unit) {
		const share = Math.round(ratio * 1e4) / 100;
		return "clamp(min(160px, 100" + unit + "), " + share + unit + ", calc(100" + unit + " - 8px))";
	}
	/** Whether an element takes typed text (and so opens the on-screen keyboard). */
	function isEditable(el) {
		if (!el) return false;
		if (el.tagName === "TEXTAREA") return true;
		if (el.tagName === "INPUT") return !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i.test(el.type);
		return el.isContentEditable === true;
	}
	/** Parses otg.open: null (stay closed), true (open the active tool) or a tool id. */
	function parseOpen(value) {
		if (value == null || isOff(value)) return null;
		return /^(1|true|yes|on|)$/i.test(value.trim()) ? true : value.trim().toLowerCase();
	}
	/** The page's bottom padding plus room for the open sheet. */
	function reservedPadding(base, sheetPx) {
		const px = Math.max(0, Math.round(sheetPx));
		return /^0(px)?$/.test(base.trim()) || base.trim() === "" ? px + "px" : "calc(" + base.trim() + " + " + px + "px)";
	}
	function createShell(otg, win) {
		const doc = win.document;
		const settings = otg.settings("wrapper");
		const config = otg.config;
		const launcherHidden = isOff(config.launcher);
		const host = doc.createElement("onthego-root");
		host.setAttribute("data-onthego", "root");
		host.style.cssText = "all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important; display: block !important;";
		const root = host.attachShadow({ mode: "open" });
		root.appendChild(h("style", null, CSS));
		const app = h("div", { class: "otg" });
		root.appendChild(app);
		const badge = h("span", {
			class: "badge",
			hidden: true
		});
		const launcher = h("button", {
			class: "launcher",
			type: "button",
			"aria-label": LAUNCHER_LABEL
		});
		launcher.innerHTML = LAUNCHER_ICON;
		launcher.appendChild(badge);
		const tabs = h("nav", {
			class: "tabs",
			role: "tablist"
		});
		const closeButton = iconButton(ICON_CLOSE, "Close", { className: "close" });
		const grabber = h("div", {
			class: "grabber",
			"aria-hidden": "true"
		}, [h("span")]);
		const panels = h("div", { class: "panels" });
		const emptyNotice = h("div", { class: "empty" }, "No tools loaded yet.");
		panels.appendChild(emptyNotice);
		const sheet = h("section", {
			class: "sheet",
			hidden: true,
			"aria-label": "OnTheGo developer tools"
		}, [
			grabber,
			h("header", { class: "bar" }, [tabs, closeButton]),
			panels
		]);
		app.appendChild(launcher);
		app.appendChild(sheet);
		doc.documentElement.appendChild(host);
		const keepAttached = new MutationObserver(() => {
			if (!host.isConnected) doc.documentElement.appendChild(host);
		});
		keepAttached.observe(doc.documentElement, { childList: true });
		const entries = /* @__PURE__ */ new Map();
		let activeId = null;
		let isOpenNow = false;
		let pendingOpen = parseOpen(config.open);
		const rememberedTab = settings.get("active", null);
		const nativeError = (...args) => otg.nativeConsole.error?.call(win.console, "[OnTheGo]", ...args);
		function call(entry, method) {
			const fn = entry.tool.definition[method];
			if (typeof fn !== "function") return;
			try {
				fn.call(entry.tool.definition, entry.panel, entry.tool.ctx);
			} catch (err) {
				nativeError(entry.tool.id, method, err);
			}
		}
		function ensureMounted(entry) {
			if (entry.mounted) return;
			entry.mounted = true;
			const mount = entry.tool.definition.mount;
			if (typeof mount !== "function") return;
			try {
				mount.call(entry.tool.definition, entry.panel, entry.tool.ctx);
			} catch (err) {
				entry.panel.textContent = "";
				entry.panel.appendChild(h("div", { class: "panel-error" }, "The \"" + entry.tool.id + "\" tool failed to start.\n" + (err instanceof Error && err.stack ? err.stack : String(err))));
			}
		}
		function select(id) {
			const next = entries.get(id);
			if (!next) return;
			const previous = activeId ? entries.get(activeId) : void 0;
			if (previous && previous !== next) {
				previous.tab.setAttribute("aria-selected", "false");
				previous.panel.classList.remove("active");
				if (isOpenNow) call(previous, "hide");
			}
			activeId = id;
			settings.set("active", id);
			next.tab.setAttribute("aria-selected", "true");
			next.panel.classList.add("active");
			if (isOpenNow) {
				ensureMounted(next);
				if (previous !== next) call(next, "show");
			}
		}
		function addTool(tool) {
			if (entries.has(tool.id)) return;
			emptyNotice.remove();
			const tab = h("button", {
				class: "tab",
				type: "button",
				role: "tab",
				"aria-selected": "false",
				"data-tool": tool.id
			}, tool.title);
			const panel = h("div", {
				class: "panel",
				role: "tabpanel",
				"data-tool": tool.id
			});
			tab.addEventListener("click", () => select(tool.id));
			tabs.appendChild(tab);
			panels.appendChild(panel);
			entries.set(tool.id, {
				tool,
				tab,
				panel,
				mounted: false
			});
			if (!activeId || tool.id === rememberedTab) select(tool.id);
			if (pendingOpen === true || pendingOpen === tool.id) {
				const target = pendingOpen === true ? activeId : tool.id;
				pendingOpen = null;
				open(target ?? void 0);
			}
		}
		function open(id) {
			if (id && entries.has(id) && id !== activeId) select(id);
			if (isOpenNow) return;
			isOpenNow = true;
			sheet.hidden = false;
			launcher.hidden = true;
			applySheetGeometry();
			measurePagePadding();
			reserveSpace();
			clearBadge();
			const entry = activeId ? entries.get(activeId) : void 0;
			if (entry) {
				ensureMounted(entry);
				call(entry, "show");
			}
			otg.events.emit("ui:open", { tool: activeId });
		}
		function close() {
			if (!isOpenNow) return;
			isOpenNow = false;
			sheet.hidden = true;
			launcher.hidden = launcherHidden;
			reserveSpace();
			const entry = activeId ? entries.get(activeId) : void 0;
			if (entry) call(entry, "hide");
			otg.events.emit("ui:close", { tool: activeId });
		}
		closeButton.addEventListener("click", close);
		let heightRatio = Number(settings.get("height", .5)) || .5;
		function viewportHeight() {
			return win.visualViewport ? win.visualViewport.height : win.innerHeight;
		}
		/** True while one of OnTheGo's own text fields has focus, so the on-screen keyboard is ours. */
		function typing() {
			return isEditable(root.activeElement);
		}
		/**
		* Normally the sheet is sized and pinned by CSS alone (a share of the
		* dynamic viewport height, bottom: 0), so the browser keeps it in place
		* while the page scrolls or the toolbars collapse. Only while the
		* keyboard is open for one of our fields does it move, in pixels, to sit
		* above the keyboard.
		*/
		function applySheetGeometry() {
			if (!isOpenNow) return;
			const lift = typing() ? keyboardOffset(win.innerHeight, win.visualViewport) : 0;
			if (lift > 0) {
				sheet.style.bottom = lift + "px";
				sheet.style.height = clampHeight(heightRatio * win.innerHeight, viewportHeight()) + "px";
				return;
			}
			sheet.style.bottom = "";
			sheet.style.height = sheetHeight(heightRatio, "vh");
			sheet.style.height = sheetHeight(heightRatio, "dvh");
			reserveSpace();
		}
		let spaceStyle = null;
		let spaceRule = null;
		let pagePadding = "0px";
		let reserved = -1;
		function spaceSheetRule() {
			if (spaceRule && spaceStyle?.isConnected) return spaceRule;
			spaceStyle = doc.createElement("style");
			spaceStyle.setAttribute("data-onthego", "page-space");
			(doc.head || doc.documentElement).appendChild(spaceStyle);
			const sheetObj = spaceStyle.sheet;
			sheetObj.insertRule("html {}", 0);
			spaceRule = sheetObj.cssRules[0];
			reserved = -1;
			return spaceRule;
		}
		/** The page's own bottom padding on the root element, read with OnTheGo's rule off. */
		function measurePagePadding() {
			spaceSheetRule().style.removeProperty("padding-bottom");
			reserved = -1;
			pagePadding = win.getComputedStyle(doc.documentElement).paddingBottom || "0px";
		}
		function reserveSpace() {
			const height = isOpenNow ? Math.max(0, win.innerHeight - sheet.getBoundingClientRect().top) : 0;
			const px = Math.round(height);
			const rule = spaceSheetRule();
			if (px === reserved) return;
			reserved = px;
			if (px > 0) rule.style.setProperty("padding-bottom", reservedPadding(pagePadding, px), "important");
			else rule.style.removeProperty("padding-bottom");
		}
		const onResize = () => {
			applySheetGeometry();
			placeLauncher();
		};
		win.visualViewport?.addEventListener("resize", applySheetGeometry);
		win.visualViewport?.addEventListener("scroll", applySheetGeometry);
		win.addEventListener("resize", onResize);
		const onFocusChange = () => {
			applySheetGeometry();
			win.setTimeout(applySheetGeometry, 300);
		};
		root.addEventListener("focusin", onFocusChange);
		root.addEventListener("focusout", onFocusChange);
		grabber.addEventListener("pointerdown", (event) => {
			event.preventDefault();
			safe(() => grabber.setPointerCapture(event.pointerId), void 0);
			grabber.classList.add("dragging");
			const startY = event.clientY;
			const startHeight = sheet.getBoundingClientRect().height;
			const move = (e) => {
				const height = clampHeight(startHeight + (startY - e.clientY), viewportHeight());
				sheet.style.height = height + "px";
				heightRatio = height / win.innerHeight;
				reserveSpace();
			};
			const end = () => {
				grabber.classList.remove("dragging");
				grabber.removeEventListener("pointermove", move);
				grabber.removeEventListener("pointerup", end);
				grabber.removeEventListener("pointercancel", end);
				heightRatio = Number(heightRatio.toFixed(3));
				settings.set("height", heightRatio);
				applySheetGeometry();
			};
			grabber.addEventListener("pointermove", move);
			grabber.addEventListener("pointerup", end);
			grabber.addEventListener("pointercancel", end);
		});
		let launcherPos = savedLauncherPosition(settings.get("launcher", null), win.innerWidth);
		function placeLauncher() {
			launcherPos = clampLauncher(launcherPos, win.innerWidth, win.innerHeight);
			launcher.style.left = "calc(" + launcherPos.left + "px + env(safe-area-inset-left))";
			launcher.style.bottom = "calc(" + launcherPos.bottom + "px + env(safe-area-inset-bottom))";
		}
		launcher.addEventListener("pointerdown", (event) => {
			if (event.button !== 0) return;
			safe(() => launcher.setPointerCapture(event.pointerId), void 0);
			const startX = event.clientX;
			const startY = event.clientY;
			const start = { ...launcherPos };
			let dragging = false;
			const move = (e) => {
				const dx = e.clientX - startX;
				const dy = e.clientY - startY;
				if (!dragging && Math.hypot(dx, dy) < 6) return;
				dragging = true;
				launcherPos = {
					left: start.left + dx,
					bottom: start.bottom - dy
				};
				placeLauncher();
			};
			const end = (e) => {
				launcher.removeEventListener("pointermove", move);
				launcher.removeEventListener("pointerup", end);
				launcher.removeEventListener("pointercancel", end);
				if (dragging) settings.set("launcher", launcherPos);
				else if (e.type === "pointerup") open();
			};
			launcher.addEventListener("pointermove", move);
			launcher.addEventListener("pointerup", end);
			launcher.addEventListener("pointercancel", end);
		});
		launcher.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				open();
			}
		});
		placeLauncher();
		launcher.hidden = launcherHidden;
		let unseenErrors = otg.capture.all().filter((record) => record.level === "error").length;
		function renderBadge() {
			badge.hidden = unseenErrors === 0;
			badge.textContent = unseenErrors > 99 ? "99+" : String(unseenErrors);
			launcher.setAttribute("aria-label", LAUNCHER_LABEL + (unseenErrors ? " (" + unseenErrors + " new errors)" : ""));
		}
		function clearBadge() {
			unseenErrors = 0;
			renderBadge();
		}
		const stopBadge = otg.capture.subscribe((record) => {
			if (record.level === "error" && !isOpenNow) {
				unseenErrors++;
				renderBadge();
			}
		});
		renderBadge();
		const styled = /* @__PURE__ */ new Set();
		function isOwn(node) {
			if (!node || typeof node !== "object") return false;
			const n = node;
			if (n === host || safe(() => host.contains(n), false)) return true;
			if (safe(() => n.getRootNode() === root, false)) return true;
			return safe(() => n.nodeType === 1 && n.hasAttribute("data-onthego"), false);
		}
		const ui = {
			root,
			host,
			h,
			inspect: createInspector({
				canReveal: () => otg.tools().some((tool) => tool.id === "elements"),
				reveal: (el) => otg.events.emit("elements:select", el)
			}),
			open,
			close,
			toggle: () => isOpenNow ? close() : open(),
			select,
			isOpen: () => isOpenNow,
			addStyle(css, key) {
				const id = key || css;
				if (styled.has(id)) return;
				styled.add(id);
				root.insertBefore(h("style", null, css), app);
			},
			isOwn,
			addLayer() {
				const layer = h("div", { class: "layer" });
				app.insertBefore(layer, app.firstChild);
				return layer;
			},
			visibleArea() {
				const bottom = isOpenNow ? sheet.getBoundingClientRect().top : win.innerHeight;
				return {
					top: 0,
					bottom: Math.max(0, bottom)
				};
			},
			destroy() {
				keepAttached.disconnect();
				stopBadge();
				win.visualViewport?.removeEventListener("resize", applySheetGeometry);
				win.visualViewport?.removeEventListener("scroll", applySheetGeometry);
				win.removeEventListener("resize", onResize);
				root.removeEventListener("focusin", onFocusChange);
				root.removeEventListener("focusout", onFocusChange);
				spaceStyle?.remove();
				host.remove();
				if (otg.ui === ui) otg.ui = null;
			}
		};
		otg.ui = ui;
		otg.onRegister(addTool);
		return ui;
	}
	// src/wrapper/index.ts
	/*!
	* OnTheGo wrapper: the shared panel UI for OnTheGo tools.
	*/
	var otg = window.OnTheGo;
	if (!otg || !otg.__bootstrapped) console.warn("[OnTheGo] wrapper.js needs bootstrap.js to run first.");
	else if (!otg.ui) createShell(otg, window);
})();
