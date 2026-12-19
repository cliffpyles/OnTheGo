(function() {
	// src/tools/console/preserve.ts
	var STORAGE_KEY = "onthego:console:preserved";
	/** At most this many records are kept across all preserved pages. */
	var PRESERVE_LIMIT = 1e3;
	var DEPTH = 4;
	var BREADTH = 100;
	function describeElement(el) {
		const id = el.id ? "#" + el.id : "";
		const classes = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).join(".") : "";
		return "<" + el.tagName.toLowerCase() + id + classes + ">";
	}
	/** A JSON-safe copy of value. */
	function serialize(value, depth = DEPTH, seen = /* @__PURE__ */ new WeakSet()) {
		switch (typeof value) {
			case "undefined": return { $otg: "undefined" };
			case "bigint": return {
				$otg: "bigint",
				text: value.toString()
			};
			case "number": return Number.isFinite(value) ? value : {
				$otg: "number",
				text: String(value)
			};
			case "function": return "ƒ " + (value.name || "anonymous") + "()";
			case "symbol": return value.toString();
			case "string":
			case "boolean": return value;
		}
		if (value === null) return null;
		const obj = value;
		try {
			if (obj instanceof Date) return {
				$otg: "date",
				iso: Number.isNaN(obj.getTime()) ? "" : obj.toISOString()
			};
			if (obj instanceof Error) return {
				$otg: "error",
				name: obj.name,
				message: obj.message,
				stack: String(obj.stack ?? "")
			};
			if (typeof Element !== "undefined" && obj instanceof Element) return describeElement(obj);
			if (typeof Node !== "undefined" && obj instanceof Node) return obj.nodeName;
			if (obj instanceof RegExp) return String(obj);
			if (seen.has(obj)) return "[Circular]";
			if (depth <= 0) return Array.isArray(obj) ? "[Array]" : "[Object]";
			seen.add(obj);
			if (obj instanceof Map) return Object.fromEntries(Array.from(obj).slice(0, BREADTH).map(([k, v]) => [String(k), serialize(v, depth - 1, seen)]));
			if (obj instanceof Set) return Array.from(obj).slice(0, BREADTH).map((v) => serialize(v, depth - 1, seen));
			if (Array.isArray(obj)) return obj.slice(0, BREADTH).map((v) => serialize(v, depth - 1, seen));
			const out = {};
			for (const key of Object.keys(obj).slice(0, BREADTH)) out[key] = serialize(obj[key], depth - 1, seen);
			return out;
		} catch {
			return "[Unreadable]";
		}
	}
	/** Turns markers back into the values they stand for. */
	function revive(value) {
		if (Array.isArray(value)) return value.map(revive);
		if (value === null || typeof value !== "object") return value;
		const marker = value;
		switch (marker.$otg) {
			case "undefined": return;
			case "bigint": return BigInt(marker.text);
			case "number": return Number(marker.text);
			case "date": return new Date(marker.iso || NaN);
			case "error": {
				const err = new Error(marker.message);
				err.name = marker.name;
				err.stack = marker.stack;
				return err;
			}
		}
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v)]));
	}
	/** The fields of each record type that hold page values. */
	var VALUE_FIELDS = {
		console: ["args"],
		error: ["error"],
		rejection: ["reason"],
		repl: ["value"]
	};
	/** A copy of record that survives JSON. */
	function toPreserved(record) {
		const copy = { ...record };
		for (const field of VALUE_FIELDS[record.type] ?? []) if (field in copy) copy[field] = serialize(copy[field]);
		return copy;
	}
	/** The record toPreserved copied, with its values turned back into objects. */
	function fromPreserved(record) {
		const copy = { ...record };
		for (const field of VALUE_FIELDS[record.type] ?? []) if (field in copy) copy[field] = revive(copy[field]);
		return copy;
	}
	/** Drops the oldest records beyond the limit, and pages left with no records after them. */
	function trimEntries(entries, limit = PRESERVE_LIMIT) {
		let records = entries.filter((e) => e.kind === "record").length;
		const out = entries.slice();
		while (records > limit) {
			const index = out.findIndex((e) => e.kind === "record");
			out.splice(index, 1);
			records--;
		}
		return out.filter((entry, i) => entry.kind === "record" || i === out.length - 1 || out[i + 1]?.kind === "record");
	}
	function isEntry(value) {
		if (value === null || typeof value !== "object") return false;
		const entry = value;
		if (entry.kind === "page") return typeof entry.url === "string";
		return entry.kind === "record" && typeof entry.record?.type === "string";
	}
	/** Reads (and removes) what the previous page saved, and saves this page's records on request. */
	function createPreservation(options) {
		const store = () => {
			try {
				return options.storage();
			} catch {
				return null;
			}
		};
		let on = options.settings.get("preserve", false) === true;
		let previous = [];
		let clearedThrough = 0;
		const raw = store()?.getItem("onthego:console:preserved") ?? null;
		store()?.removeItem(STORAGE_KEY);
		if (on && raw) try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) previous = parsed.filter(isEntry);
		} catch {
			previous = [];
		}
		return {
			enabled: () => on,
			setEnabled(next) {
				on = next;
				options.settings.set("preserve", next);
				if (!next) {
					previous = [];
					store()?.removeItem(STORAGE_KEY);
				}
			},
			previous: () => previous.map((e) => e.kind === "record" ? {
				kind: "record",
				record: fromPreserved(e.record)
			} : e),
			clear(throughId) {
				previous = [];
				clearedThrough = Math.max(clearedThrough, throughId);
				store()?.removeItem(STORAGE_KEY);
			},
			discardSaved() {
				store()?.removeItem(STORAGE_KEY);
			},
			save(records) {
				if (!on) return;
				const entries = trimEntries([
					...previous,
					{
						kind: "page",
						url: options.url,
						time: options.startedAt
					},
					...records.filter((r) => r.id > clearedThrough).map((record) => ({
						kind: "record",
						record: toPreserved(record)
					}))
				]);
				try {
					store()?.setItem(STORAGE_KEY, JSON.stringify(entries));
				} catch {}
			}
		};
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
	// src/shared/icons.ts
	/**
	* Icon buttons shared by the tools, in the style of desktop DevTools
	* toolbars. Each icon is the inside of a 24×24 stroked SVG; they are drawn
	* for OnTheGo. Every icon button carries an aria-label and a title, so
	* screen readers and long-press tooltips still say what it does.
	*/
	var ICON_CLEAR = "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"/>";
	var ICON_PRESERVE = "<path d=\"M9 3.5h6l-1 5.5 3.5 4h-11L10 9z\"/><line x1=\"12\" y1=\"13\" x2=\"12\" y2=\"20.5\"/>";
	var ICON_RUN = "<polygon points=\"7.5 4.5 19 12 7.5 19.5\" fill=\"currentColor\"/>";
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
	/** Sets a toggle icon button's pressed state. */
	function setPressed(button, pressed) {
		button.setAttribute("aria-pressed", String(pressed));
	}
	// src/tools/console/evaluate.ts
	/**
	* Running code typed at the console prompt.
	*/
	/**
	* iOS "smart punctuation" turns quotes and double dashes into typographic
	* characters, which breaks code typed on an iPhone or iPad.
	*/
	function normalizePunctuation(code) {
		return code.replace(/[\u201C\u201D\u201E\u201F\u2033]/g, "\"").replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/\u2014/g, "--").replace(/\u2013/g, "-");
	}
	/**
	* True when code has more opening than closing brackets, or an unclosed
	* template literal or block comment (strings and comments are skipped
	* roughly), so Enter should insert a newline instead of running it.
	*/
	function isIncomplete(code) {
		let depth = 0;
		let quote = null;
		for (let i = 0; i < code.length; i++) {
			const ch = code[i];
			if (quote) {
				if (ch === "\\") i++;
				else if (ch === quote) quote = null;
				continue;
			}
			if (ch === "\"" || ch === "'" || ch === "`") quote = ch;
			else if (ch === "/" && code[i + 1] === "/") {
				const end = code.indexOf("\n", i);
				if (end === -1) break;
				i = end;
			} else if (ch === "/" && code[i + 1] === "*") {
				const end = code.indexOf("*/", i + 2);
				if (end === -1) return true;
				i = end + 1;
			} else if (ch === "(" || ch === "[" || ch === "{") depth++;
			else if (ch === ")" || ch === "]" || ch === "}") depth--;
		}
		return depth > 0 || quote === "`";
	}
	var indirectEval = globalThis.eval;
	function evaluateOnce(code, run) {
		if (/^\s*\{[\s\S]*\}\s*$/.test(code)) try {
			return { value: run("(" + code + "\n)") };
		} catch (err) {
			if (!(err instanceof SyntaxError)) throw err;
		}
		try {
			return { value: run(code) };
		} catch (err) {
			if (err instanceof SyntaxError && /\bawait\b/.test(code)) try {
				return {
					value: run("(async () => (" + code + "\n))()"),
					awaited: true
				};
			} catch (inner) {
				if (!(inner instanceof SyntaxError)) throw inner;
				return {
					value: run("(async () => {\n" + code + "\n})()"),
					awaited: true
				};
			}
			throw err;
		}
	}
	/**
	* Evaluates code in the global scope. On a syntax error caused by iOS smart
	* punctuation, retries with straight quotes and dashes.
	*/
	function evaluate(code, run = indirectEval) {
		try {
			return evaluateOnce(code, run);
		} catch (err) {
			const normalized = normalizePunctuation(code);
			if (err instanceof SyntaxError && normalized !== code) return evaluateOnce(normalized, run);
			throw err;
		}
	}
	function isThenable(value) {
		try {
			return value !== null && (typeof value === "object" || typeof value === "function") && typeof value.then === "function";
		} catch {
			return false;
		}
	}
	// src/tools/console/format.ts
	/** Keeps %c styling to appearance; layout properties could cover the tool's controls. */
	function sanitizeStyle(css) {
		return css.split(";").filter((rule) => !/^\s*(position|inset|top|left|right|bottom|z-index|transform|display|float|width|height)\s*:/i.test(rule)).join(";");
	}
	/** String conversion used by %s for non-strings, safe for hostile objects. */
	function stringify(value) {
		try {
			if (value === null || typeof value !== "object" && typeof value !== "function") return String(value);
			if (typeof value === "function") return "ƒ " + (value.name || "") + "()";
			if (value instanceof Error) return String(value);
			return Object.prototype.toString.call(value);
		} catch {
			return "[object]";
		}
	}
	/**
	* Applies console format specifiers (%s %d %i %f %o %O %c) to the first
	* argument the way browsers do, and renders the remaining arguments.
	*/
	function formatArgs(args, inspect) {
		const nodes = [];
		let rest = args;
		const first = args[0];
		if (typeof first === "string" && first.includes("%") && args.length > 1) {
			rest = args.slice(1);
			const container = document.createElement("span");
			let style = "";
			let buffer = "";
			let segment = document.createElement("span");
			const flush = () => {
				if (buffer) {
					segment.appendChild(document.createTextNode(buffer));
					buffer = "";
				}
			};
			const newSegment = () => {
				flush();
				if (segment.childNodes.length) container.appendChild(segment);
				segment = document.createElement("span");
				if (style) segment.style.cssText = style;
			};
			const re = /%([sdifoOc%])/g;
			let last = 0;
			let match;
			while (match = re.exec(first)) {
				buffer += first.slice(last, match.index);
				last = re.lastIndex;
				const spec = match[1];
				if (spec === "%") {
					buffer += "%";
					continue;
				}
				if (!rest.length) {
					buffer += match[0];
					continue;
				}
				const arg = rest.shift();
				if (spec === "s") buffer += typeof arg === "string" ? arg : stringify(arg);
				else if (spec === "d" || spec === "i") buffer += typeof arg === "symbol" ? "NaN" : String(parseInt(String(arg), 10));
				else if (spec === "f") buffer += typeof arg === "symbol" ? "NaN" : String(parseFloat(String(arg)));
				else if (spec === "c") {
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
		for (const arg of rest) nodes.push(inspect(arg, { raw: typeof arg === "string" }));
		return nodes;
	}
	/** "Name: message" for errors, String() for everything else. */
	function textOf(value) {
		try {
			if (typeof value === "string") return value;
			if (value instanceof Error) return (value.name || "Error") + ": " + value.message;
			return String(value);
		} catch {
			return "";
		}
	}
	/** The stack of an error, without a first line that only repeats "Name: message". */
	function stackOf(err, cleanStack) {
		let stack;
		try {
			stack = cleanStack(err.stack);
		} catch {
			return "";
		}
		const lines = stack.split("\n");
		if (lines.length && (lines[0] ?? "").trim() === textOf(err)) lines.shift();
		return lines.join("\n").trim();
	}
	/** "file.js:3:9" for an error record, using only the file name of a URL. */
	function locationText(record) {
		if (!record.filename) return "";
		let file = record.filename;
		try {
			const url = new URL(file);
			file = url.pathname.split("/").pop() || url.host;
		} catch {}
		return file + (record.lineno ? ":" + record.lineno : "") + (record.colno ? ":" + record.colno : "");
	}
	// src/tools/console/styles.ts
	/** Styles for the console tool (added to the wrapper's shadow root). */
	var CSS = `
    .con { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .con-toolbar {
      flex: none; display: flex; gap: 6px; align-items: center; padding: 6px 8px;
      border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none;
    }
    .con-toolbar { gap: 4px; padding: 4px 6px; }
    .con-toolbar .con-chip, .con-toolbar .con-filter { margin-left: 2px; }
    .con-toolbar::-webkit-scrollbar { display: none; }
    .con-filter {
      flex: 1 0 120px; min-width: 0; height: 32px; padding: 0 10px; border-radius: 16px;
      border: 1px solid var(--border); background: var(--bg2); color: var(--fg);
      font: 16px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .con-chip {
      flex: none; height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--border);
      background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px;
    }
    .con-chip[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
    .con-chip .n { opacity: .8; margin-left: 4px; font-variant-numeric: tabular-nums; }
    .con-list {
      flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch; font-family: var(--mono); font-size: 12px;
    }
    .con-row {
      display: flex; gap: 6px; padding: 4px 8px; border-bottom: 1px solid var(--bg3);
      align-items: flex-start; min-height: 24px;
    }
    .con-row.filtered, .con-group.filtered { display: none; }
    .con-icon { flex: none; width: 14px; text-align: center; color: var(--muted); user-select: none; }
    .con-msg { flex: 1; min-width: 0; white-space: pre-wrap; word-break: break-word; }
    .con-msg > * + * { margin-left: 6px; }
    .con-src { display: block; margin: 2px 0 0; color: var(--muted); font-size: 11px; margin-left: 0 !important; }
    .con-row.lvl-error { background: var(--err-bg); color: var(--err-fg); border-bottom-color: var(--err-border); }
    .con-row.lvl-warn { background: var(--warn-bg); color: var(--warn-fg); border-bottom-color: var(--warn-border); }
    .con-row.lvl-info .con-icon { color: var(--info-fg); }
    .con-row.lvl-debug { color: var(--muted); }
    .con-row.lvl-error .con-icon, .con-row.lvl-warn .con-icon { color: inherit; }
    .con-row.kind-input .con-icon, .con-row.kind-result .con-icon { color: var(--accent); }
    .con-row.kind-input .con-msg { color: var(--fg); }
    .con-row.kind-internal { color: var(--muted); font-style: italic; }
    .con-row.kind-cleared { color: var(--muted); font-style: italic; }
    .con-row.kind-navigation { color: var(--info-fg); background: var(--bg2); font-weight: 600; }
    .con-row.kind-navigation .con-icon { color: inherit; }
    .con-stack { margin: 2px 0 0; display: block; margin-left: 0 !important; }
    .con-stack summary { cursor: pointer; color: var(--muted); font-size: 11px; list-style-position: inside; }
    .con-stack pre { margin: 2px 0 0; white-space: pre-wrap; word-break: break-word; font: inherit; font-size: 11px; color: var(--muted); }
    .con-group > summary {
      list-style: none; cursor: pointer; padding: 4px 8px; border-bottom: 1px solid var(--bg3);
      font-weight: 600; display: flex; gap: 6px;
    }
    .con-group > summary::-webkit-details-marker { display: none; }
    .con-group > summary::before { content: "▸"; width: 14px; text-align: center; color: var(--muted); }
    .con-group[open] > summary::before { content: "▾"; }
    .con-group-body { border-left: 2px solid var(--bg3); margin-left: 14px; }
    .con-table-wrap { overflow-x: auto; margin-top: 4px; margin-left: 0 !important; display: block; }
    .con-table { border-collapse: collapse; font-size: 11px; }
    .con-table th, .con-table td {
      border: 1px solid var(--border); padding: 2px 6px; text-align: left; vertical-align: top;
      white-space: nowrap; max-width: 240px; overflow: hidden; text-overflow: ellipsis;
    }
    .con-table th { background: var(--bg2); font-weight: 600; }
    .con-repl {
      flex: none; display: flex; gap: 6px; align-items: flex-end; padding: 6px 8px;
      border-top: 1px solid var(--border); background: var(--bg);
    }
    .con-prompt { flex: none; color: var(--accent); font-family: var(--mono); line-height: 36px; }
    .con-input {
      flex: 1; min-width: 0; min-height: 36px; max-height: 40vh; resize: none; padding: 7px 10px;
      border-radius: 8px; border: 1px solid var(--border); background: var(--bg2); color: var(--fg);
      font: 16px/1.35 var(--mono);
    }
    .con-run { background: var(--accent); color: var(--accent-fg); }
    .con-run:active { background: var(--accent); opacity: .85; }
    @media (hover: hover) { .con-run:hover { background: var(--accent); color: var(--accent-fg); opacity: .9; } }
`;
	var LEVELS = [
		{
			id: "all",
			label: "All"
		},
		{
			id: "error",
			label: "Errors"
		},
		{
			id: "warn",
			label: "Warnings"
		},
		{
			id: "info",
			label: "Info"
		},
		{
			id: "log",
			label: "Logs"
		},
		{
			id: "debug",
			label: "Debug"
		}
	];
	var ICONS = {
		error: "✕",
		warn: "⚠",
		info: "ℹ",
		debug: "·",
		log: ""
	};
	/** Builds the console UI into container and starts rendering captured records. */
	function createConsoleView(container, ctx, preservation) {
		const { ui, capture } = ctx;
		ui.addStyle(CSS, "tool:console");
		const counts = {
			error: 0,
			warn: 0,
			info: 0,
			log: 0,
			debug: 0
		};
		const chips = {};
		let level = "all";
		let text = "";
		let groupStack = [];
		let clearedThrough = 0;
		let rowCount = 0;
		const history = ctx.settings.get("history", []) || [];
		let historyIndex = -1;
		let draft = "";
		const plainInput = {
			autocapitalize: "off",
			autocorrect: "off",
			autocomplete: "off",
			spellcheck: "false"
		};
		const filterInput = h("input", {
			class: "con-filter",
			type: "search",
			placeholder: "Filter",
			"aria-label": "Filter messages",
			...plainInput
		});
		const toolbar = h("div", { class: "con-toolbar" }, [filterInput]);
		for (const entry of LEVELS) {
			const chip = h("button", {
				class: "con-chip",
				type: "button",
				"data-level": entry.id,
				"aria-pressed": String(entry.id === "all")
			}, [entry.label, h("span", { class: "n" })]);
			chip.addEventListener("click", () => {
				level = entry.id;
				for (const [id, el] of Object.entries(chips)) el?.setAttribute("aria-pressed", String(id === entry.id));
				applyFilterAll();
			});
			chips[entry.id] = chip;
			toolbar.appendChild(chip);
		}
		const clearButton = iconButton(ICON_CLEAR, "Clear console", { className: "con-clear" });
		toolbar.insertBefore(clearButton, filterInput);
		if (preservation) {
			const keeper = preservation;
			const button = iconButton(ICON_PRESERVE, "Preserve log: keep messages when the page reloads or navigates", {
				className: "con-preserve",
				pressed: keeper.enabled()
			});
			button.addEventListener("click", () => {
				keeper.setEnabled(!keeper.enabled());
				setPressed(button, keeper.enabled());
			});
			toolbar.insertBefore(button, filterInput);
		}
		toolbar.insertBefore(h("span", { class: "otg-sep" }), filterInput);
		const list = h("div", {
			class: "con-list",
			role: "log",
			"aria-live": "polite"
		});
		const input = h("textarea", {
			class: "con-input",
			rows: "1",
			placeholder: "Run JavaScript",
			"aria-label": "JavaScript to run",
			enterkeyhint: "go",
			...plainInput
		});
		const runButton = iconButton(ICON_RUN, "Run", { className: "con-run otg-ib-primary" });
		const repl = h("div", { class: "con-repl" }, [
			h("span", { class: "con-prompt" }, "›"),
			input,
			runButton
		]);
		container.appendChild(h("div", { class: "con" }, [
			toolbar,
			list,
			repl
		]));
		const current = () => groupStack[groupStack.length - 1] ?? list;
		const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 40;
		const scrollToBottom = () => {
			list.scrollTop = list.scrollHeight;
		};
		function matches(el) {
			if (level !== "all" && el.getAttribute("data-level") !== level) return false;
			return !text || (el.textContent ?? "").toLowerCase().includes(text);
		}
		const applyFilter = (el) => el.classList.toggle("filtered", !matches(el));
		const applyFilterAll = () => list.querySelectorAll(".con-row").forEach(applyFilter);
		function updateCounts() {
			for (const entry of LEVELS) {
				if (entry.id === "all") continue;
				const n = chips[entry.id]?.querySelector(".n");
				if (n) n.textContent = counts[entry.id] ? String(counts[entry.id]) : "";
			}
		}
		function trim() {
			while (rowCount > 1e3 && list.firstElementChild) {
				const first = list.firstElementChild;
				rowCount -= first.classList.contains("con-row") ? 1 : first.querySelectorAll(".con-row").length + 1;
				first.remove();
			}
		}
		function addRow(rowLevel, content, opts = {}) {
			const msg = h("div", { class: "con-msg" }, content);
			const row = h("div", {
				class: "con-row lvl-" + rowLevel + (opts.kind ? " kind-" + opts.kind : ""),
				"data-level": rowLevel
			}, [h("span", { class: "con-icon" }, opts.icon ?? ICONS[rowLevel]), msg]);
			if (opts.location) msg.appendChild(h("span", { class: "con-src" }, opts.location));
			if (opts.stack) msg.appendChild(h("details", { class: "con-stack" }, [h("summary", null, "Stack trace"), h("pre", null, opts.stack)]));
			const pinned = nearBottom();
			current().appendChild(row);
			rowCount++;
			if (!opts.uncounted) counts[rowLevel]++;
			applyFilter(row);
			trim();
			updateCounts();
			if (pinned) scrollToBottom();
			return row;
		}
		function clearList(showNotice) {
			list.textContent = "";
			groupStack = [];
			rowCount = 0;
			for (const key of Object.keys(counts)) counts[key] = 0;
			updateCounts();
			if (showNotice) addRow("log", ["Console was cleared"], {
				kind: "cleared",
				uncounted: true
			});
		}
		function renderTable(data, columnsArg) {
			const rows = data;
			const rowKeys = (Array.isArray(data) ? data.map((_, i) => String(i)) : Object.keys(data)).slice(0, 200);
			const columns = [];
			let hasValues = false;
			for (const key of rowKeys) {
				const row = rows[key];
				if (row !== null && typeof row === "object") {
					for (const col of Object.keys(row)) if (!columns.includes(col)) columns.push(col);
				} else hasValues = true;
			}
			const cols = (Array.isArray(columnsArg) ? columnsArg.map(String) : columns).slice(0, 20);
			const cell = (value) => h("td", null, [ui.inspect(value)]);
			const head = h("tr", null, [h("th", null, "(index)"), ...cols.map((c) => h("th", null, c))]);
			if (hasValues) head.appendChild(h("th", null, "Value"));
			return h("div", { class: "con-table-wrap" }, [h("table", { class: "con-table" }, [head, ...rowKeys.map((key) => {
				const row = rows[key];
				const isObj = row !== null && typeof row === "object";
				const tr = h("tr", null, [h("td", null, key)]);
				for (const col of cols) tr.appendChild(isObj && col in row ? cell(row[col]) : h("td"));
				if (hasValues) tr.appendChild(isObj ? h("td") : cell(row));
				return tr;
			})])]);
		}
		function renderConsole(record) {
			switch (record.method) {
				case "clear":
					if (preservation?.enabled()) addRow("log", ["console.clear() was ignored because Preserve log is on"], {
						kind: "cleared",
						uncounted: true
					});
					else clearList(true);
					return;
				case "group":
				case "groupCollapsed": {
					const body = h("div", { class: "con-group-body" });
					const group = h("details", {
						class: "con-group",
						"data-level": "log"
					}, [h("summary", null, formatArgs(record.args, ui.inspect)), body]);
					group.open = record.method === "group";
					current().appendChild(group);
					rowCount++;
					groupStack.push(body);
					return;
				}
				case "groupEnd":
					groupStack.pop();
					return;
				case "table": {
					const data = record.args[0];
					if (data !== null && typeof data === "object") {
						const table = renderTable(data, record.args[1]);
						if (table) {
							addRow(record.level, [ui.inspect(data), table]);
							return;
						}
					}
					break;
				}
				case "dir":
				case "dirxml":
					addRow(record.level, record.args.map((arg) => ui.inspect(arg, { expand: record.method === "dir" })));
					return;
			}
			addRow(record.level, formatArgs(record.args, ui.inspect), {
				stack: record.stack,
				location: record.source
			});
		}
		function renderRepl(record) {
			if (record.kind === "input") addRow("log", [record.code ?? ""], {
				kind: "input",
				icon: "›",
				uncounted: true
			});
			else if (record.kind === "result") addRow("log", record.label ? [record.label + " ", ui.inspect(record.value)] : [ui.inspect(record.value)], {
				kind: "result",
				icon: "‹",
				uncounted: true
			});
			else {
				const err = record.value;
				const isErr = err instanceof Error;
				addRow("error", [(record.label ? record.label + " " : "Uncaught ") + (isErr ? textOf(err) : ""), isErr ? null : ui.inspect(err)], { stack: isErr ? stackOf(err, capture.cleanStack) : "" });
			}
		}
		function renderRecord(record) {
			if (record.id > clearedThrough) renderAny(record);
		}
		function addNavigation(url) {
			groupStack = [];
			addRow("info", ["Navigated to " + url], {
				kind: "navigation",
				icon: "↻",
				uncounted: true
			});
		}
		function renderAny(record) {
			switch (record.type) {
				case "console":
					renderConsole(record);
					break;
				case "error": {
					const err = record.error;
					const hasError = err !== null && typeof err === "object";
					addRow("error", ["Uncaught " + (hasError ? textOf(err) : record.message)], {
						location: record.source ? record.source + " · " + locationText(record) : locationText(record),
						stack: hasError ? stackOf(err, capture.cleanStack) : ""
					});
					break;
				}
				case "rejection": {
					const reason = record.reason;
					const isErr = reason instanceof Error;
					addRow("error", ["Uncaught (in promise) ", isErr ? textOf(reason) : ui.inspect(reason)], {
						stack: isErr ? stackOf(reason, capture.cleanStack) : "",
						location: record.source
					});
					break;
				}
				case "resource-error":
					addRow("error", ["Failed to load <" + record.tag + "> " + (record.url || "(no URL)")]);
					break;
				case "onthego":
					addRow(record.level === "error" || record.level === "warn" ? record.level : "info", ["OnTheGo: " + record.message], { kind: "internal" });
					break;
				case "repl": renderRepl(record);
			}
		}
		function pushHistory(code) {
			if (history[history.length - 1] !== code) history.push(code);
			if (history.length > 50) history.splice(0, history.length - 50);
			historyIndex = -1;
			draft = "";
			ctx.settings.set("history", history);
		}
		function autosize() {
			input.style.height = "auto";
			input.style.height = input.scrollHeight + 2 + "px";
		}
		function setInput(value) {
			input.value = value;
			autosize();
		}
		/** Steps through history; returns false when there is nothing to recall. */
		function recall(direction) {
			if (!history.length) return false;
			if (historyIndex === -1) {
				if (direction > 0) return false;
				draft = input.value;
				historyIndex = history.length - 1;
			} else {
				historyIndex += direction;
				if (historyIndex >= history.length) {
					historyIndex = -1;
					setInput(draft);
					return true;
				}
				if (historyIndex < 0) historyIndex = 0;
			}
			setInput(history[historyIndex]);
			return true;
		}
		function run(code) {
			if (!code.trim()) return;
			pushHistory(code);
			capture.add({
				type: "repl",
				kind: "input",
				level: "log",
				code
			});
			let outcome;
			try {
				outcome = evaluate(code);
			} catch (err) {
				capture.add({
					type: "repl",
					kind: "error",
					level: "error",
					value: err
				});
				return;
			}
			const { value, awaited } = outcome;
			if (!awaited) capture.add({
				type: "repl",
				kind: "result",
				level: "log",
				value
			});
			if (isThenable(value)) Promise.resolve(value).then((resolved) => capture.add({
				type: "repl",
				kind: "result",
				level: "log",
				value: resolved,
				label: awaited ? "" : "Promise resolved:"
			}), (err) => capture.add({
				type: "repl",
				kind: "error",
				level: "error",
				value: err,
				label: awaited ? "Uncaught" : "Promise rejected:"
			}));
		}
		function submit() {
			const code = input.value;
			setInput("");
			run(code);
			scrollToBottom();
		}
		filterInput.addEventListener("input", () => {
			text = filterInput.value.trim().toLowerCase();
			applyFilterAll();
		});
		clearButton.addEventListener("click", () => {
			const all = capture.all();
			clearedThrough = all.length ? all[all.length - 1].id : clearedThrough;
			preservation?.clear(clearedThrough);
			clearList(false);
		});
		runButton.addEventListener("click", () => {
			submit();
			input.focus();
		});
		input.addEventListener("input", autosize);
		input.addEventListener("keydown", (event) => {
			if (event.isComposing) return;
			if (event.key === "Enter" && !event.shiftKey) {
				if (isIncomplete(input.value)) return;
				event.preventDefault();
				submit();
			} else if (event.key === "ArrowUp") {
				if (!input.value.slice(0, input.selectionStart).includes("\n") && recall(-1)) event.preventDefault();
			} else if (event.key === "ArrowDown") {
				if (!input.value.slice(input.selectionEnd).includes("\n") && recall(1)) event.preventDefault();
			}
		});
		const previous = preservation?.previous() ?? [];
		for (const entry of previous) if (entry.kind === "page") addNavigation(entry.url);
		else renderAny(entry.record);
		if (previous.length) addNavigation(location.href);
		capture.all().forEach(renderRecord);
		const unsubscribe = capture.subscribe(renderRecord);
		scrollToBottom();
		return {
			show: scrollToBottom,
			run,
			destroy() {
				unsubscribe();
				container.textContent = "";
			}
		};
	}
	// src/tools/console/index.ts
	/*!
	* OnTheGo tool: Console. Shows captured console output, errors, and failed
	* loads (including those from before this file loaded), and runs JavaScript.
	* With "Preserve log" on, the log carries over reloads and navigations.
	*/
	var otg = window.OnTheGo;
	if (!otg || !otg.__bootstrapped) console.warn("[OnTheGo] tools/console.js needs bootstrap.js to run first.");
	else {
		let view = null;
		let preservation;
		otg.register({
			id: "console",
			title: "Console",
			install(ctx) {
				const keeper = createPreservation({
					storage: () => window.sessionStorage,
					settings: ctx.settings,
					url: location.href,
					startedAt: Date.now()
				});
				preservation = keeper;
				window.addEventListener("pagehide", () => keeper.save(ctx.capture.all()));
				window.addEventListener("pageshow", (event) => {
					if (event.persisted) keeper.discardSaved();
				});
			},
			mount(container, ctx) {
				view = createConsoleView(container, ctx, preservation);
			},
			show() {
				view?.show();
			}
		});
	}
})();
