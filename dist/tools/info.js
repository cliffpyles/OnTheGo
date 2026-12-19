(function() {
	// src/shared/format.ts
	/** Sizes in the units desktop DevTools use (1 kB = 1000 bytes). */
	function formatBytes(bytes) {
		if (bytes == null) return "–";
		if (bytes < 1e3) return bytes + " B";
		if (bytes < 1e6) return (bytes / 1e3).toFixed(1) + " kB";
		return (bytes / 1e3 / 1e3).toFixed(1) + " MB";
	}
	function formatDuration(ms) {
		if (ms == null) return "";
		if (ms < 1e3) return Math.round(ms) + " ms";
		return (ms / 1e3).toFixed(2) + " s";
	}
	// src/tools/info/collect.ts
	/**
	* Collects facts about the page, the viewport, the browser, the user's
	* preferences, and performance. Every reader is guarded: a property a
	* browser lacks, or one that throws, leaves its row out.
	*/
	/** Reads a value, treating a throw as "not available". */
	function read(fn) {
		try {
			return fn();
		} catch {
			return;
		}
	}
	/** Builds rows, leaving out values that are missing or empty. */
	function rows(pairs) {
		const out = [];
		for (const [label, value] of pairs) {
			if (value == null || value === "" || typeof value === "number" && !Number.isFinite(value)) continue;
			out.push({
				label,
				value: typeof value === "boolean" ? value ? "Yes" : "No" : String(value)
			});
		}
		return out;
	}
	var size = (w, h) => typeof w === "number" && typeof h === "number" ? `${round(w)} × ${round(h)}` : null;
	var round = (n) => Number.isInteger(n) ? String(n) : n.toFixed(1);
	var loose = (value) => value;
	function pageSection(win) {
		const doc = win.document;
		const nav = loose(win.navigator);
		const doctype = doc.doctype;
		return {
			id: "page",
			title: "Page",
			rows: rows([
				["URL", read(() => win.location.href)],
				["Title", doc.title || "(none)"],
				["Referrer", read(() => doc.referrer || "(none)")],
				["Ready state", doc.readyState],
				["Doctype", doctype ? `<!DOCTYPE ${doctype.name}>` : "None"],
				["Rendering mode", doc.compatMode === "BackCompat" ? "Quirks mode" : "Standards mode"],
				["Character set", doc.characterSet],
				["Language", doc.documentElement.lang || "(not set)"],
				["Viewport meta", read(() => doc.querySelector("meta[name=\"viewport\"]")?.getAttribute("content") ?? "None")],
				["Secure context", read(() => win.isSecureContext)],
				["Cross-origin isolated", read(() => win.crossOriginIsolated)],
				["Service worker", read(() => nav.serviceWorker ? nav.serviceWorker.controller ? "Controls this page" : "None" : "Not supported")],
				["In a frame", read(() => win.top !== win.self)],
				["Last modified", doc.lastModified]
			])
		};
	}
	function viewportSection(win, probeInsets) {
		const vv = loose(win).visualViewport;
		const scr = loose(win.screen);
		const orientation = read(() => scr.orientation);
		const root = win.document.documentElement;
		return {
			id: "viewport",
			title: "Viewport and screen",
			rows: rows([
				["Window", size(win.innerWidth, win.innerHeight)],
				["Layout viewport", size(root.clientWidth, root.clientHeight)],
				["Visual viewport", vv ? size(vv.width, vv.height) + (vv.scale !== 1 ? ` at ${round(vv.scale * 100)}% zoom` : "") : null],
				["Scroll position", `${round(win.scrollX)}, ${round(win.scrollY)}`],
				["Screen", size(scr.width, scr.height)],
				["Available screen", size(scr.availWidth, scr.availHeight)],
				["Device pixel ratio", win.devicePixelRatio],
				["Orientation", orientation ? `${orientation.type} (${orientation.angle}°)` : null],
				["Safe-area insets", probeInsets ? read(probeInsets) : null],
				["Color depth", typeof scr.colorDepth === "number" ? `${scr.colorDepth}-bit` : null]
			])
		};
	}
	function connectionText(connection) {
		if (!connection) return null;
		const parts = [
			connection.effectiveType,
			typeof connection.downlink === "number" ? `${connection.downlink} Mb/s` : null,
			typeof connection.rtt === "number" ? `${connection.rtt} ms RTT` : null,
			connection.saveData ? "Data Saver on" : null
		].filter(Boolean);
		return parts.length ? parts.join(" · ") : null;
	}
	/** The UTC offset of a date, as "UTC+05:30". */
	function utcOffset(date) {
		const minutes = -date.getTimezoneOffset();
		const sign = minutes < 0 ? "-" : "+";
		const abs = Math.abs(minutes);
		return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
	}
	function browserSection(win, now = /* @__PURE__ */ new Date()) {
		const nav = loose(win.navigator);
		const hints = nav.userAgentData;
		const brands = Array.isArray(hints?.brands) ? hints.brands.filter((b) => !/not.?a.?brand/i.test(b.brand)).map((b) => `${b.brand} ${b.version}`).join(", ") : null;
		const standalone = read(() => win.matchMedia("(display-mode: standalone)").matches) || nav.standalone === true;
		return {
			id: "browser",
			title: "Browser and device",
			rows: rows([
				["User agent", nav.userAgent],
				["Brands", brands],
				["Mobile", hints ? hints.mobile : null],
				["Platform", hints?.platform || nav.platform],
				["Languages", Array.isArray(nav.languages) && nav.languages.length ? nav.languages.join(", ") : nav.language],
				["Time zone", read(() => Intl.DateTimeFormat().resolvedOptions().timeZone)],
				["UTC offset", utcOffset(now)],
				["CPU cores", nav.hardwareConcurrency],
				["Memory", typeof nav.deviceMemory === "number" ? `At least ${nav.deviceMemory} GB` : null],
				["Touch points", nav.maxTouchPoints],
				["Cookies enabled", nav.cookieEnabled],
				["Online", nav.onLine],
				["Connection", connectionText(nav.connection)],
				["Installed app", standalone]
			])
		};
	}
	var PREFERENCES = [
		[
			"Color scheme",
			"prefers-color-scheme",
			["dark", "light"]
		],
		[
			"Reduced motion",
			"prefers-reduced-motion",
			["reduce", "no-preference"]
		],
		[
			"Contrast",
			"prefers-contrast",
			[
				"more",
				"less",
				"custom",
				"no-preference"
			]
		],
		[
			"Reduced transparency",
			"prefers-reduced-transparency",
			["reduce", "no-preference"]
		],
		[
			"Forced colors",
			"forced-colors",
			["active", "none"]
		],
		[
			"Inverted colors",
			"inverted-colors",
			["inverted", "none"]
		],
		[
			"Pointer",
			"pointer",
			[
				"coarse",
				"fine",
				"none"
			]
		],
		[
			"Any pointer",
			"any-pointer",
			[
				"coarse",
				"fine",
				"none"
			]
		],
		[
			"Hover",
			"hover",
			["hover", "none"]
		],
		[
			"Color gamut",
			"color-gamut",
			[
				"rec2020",
				"p3",
				"srgb"
			]
		],
		[
			"Dynamic range",
			"dynamic-range",
			["high", "standard"]
		],
		[
			"Display mode",
			"display-mode",
			[
				"fullscreen",
				"standalone",
				"minimal-ui",
				"browser"
			]
		]
	];
	function preferencesSection(win) {
		const match = (query) => read(() => win.matchMedia(query).matches) === true;
		return {
			id: "preferences",
			title: "Preferences",
			rows: rows(PREFERENCES.map(([label, feature, values]) => [label, values.find((v) => match(`(${feature}: ${v})`))]))
		};
	}
	function performanceSection(win) {
		const perf = loose(win).performance;
		const entries = (type) => read(() => perf?.getEntriesByType(type) ?? []) ?? [];
		const nav = entries("navigation")[0];
		const paint = (name) => entries("paint").find((e) => e.name === name)?.startTime;
		const ms = (value) => value ? formatDuration(value) : null;
		const memory = perf?.memory;
		return {
			id: "performance",
			title: "Performance",
			rows: rows([
				["Navigation type", nav?.type],
				["Time to first byte", ms(nav?.responseStart)],
				["DOM content loaded", ms(nav?.domContentLoadedEventEnd)],
				["Load", nav ? nav.loadEventEnd ? formatDuration(nav.loadEventEnd) : "Not finished" : null],
				["Page transfer size", nav && nav.transferSize ? formatBytes(nav.transferSize) : null],
				["First paint", ms(paint("first-paint"))],
				["First contentful paint", ms(paint("first-contentful-paint"))],
				["Resources loaded", perf ? entries("resource").length : null],
				["JS heap", memory && memory.usedJSHeapSize ? `${formatBytes(memory.usedJSHeapSize)} of ${formatBytes(memory.jsHeapSizeLimit)}` : null]
			])
		};
	}
	async function storageSection(win) {
		const storage = loose(win.navigator).storage;
		if (!storage || typeof storage.estimate !== "function") return null;
		try {
			const estimate = await storage.estimate();
			const persisted = typeof storage.persisted === "function" ? await storage.persisted() : null;
			return {
				id: "storage",
				title: "Storage quota",
				rows: rows([
					["Used", estimate.usage != null ? formatBytes(estimate.usage) : null],
					["Quota", estimate.quota != null ? formatBytes(estimate.quota) : null],
					["Persistent", persisted]
				])
			};
		} catch {
			return null;
		}
	}
	function onTheGoSection(otg) {
		const params = Object.entries(otg.config).map(([key, value]) => value === "" ? `otg.${key}` : `otg.${key}=${value}`);
		return {
			id: "onthego",
			title: "OnTheGo",
			rows: rows([
				["Version", otg.version],
				["Tools", otg.tools().map((tool) => tool.id).join(", ") || "(none)"],
				["Loaded from", otg.base ?? "(inline)"],
				["Parameters", params.join(" ") || "(none)"]
			])
		};
	}
	/** The sections as plain text, for pasting into a bug report. */
	function toText(sections, now = /* @__PURE__ */ new Date()) {
		const lines = [`OnTheGo info, ${now.toISOString()}`];
		for (const section of sections) {
			lines.push("", `## ${section.title}`);
			for (const row of section.rows) lines.push(`${row.label}: ${row.value}`);
		}
		return lines.join("\n") + "\n";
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
	// src/shared/icons.ts
	/**
	* Icon buttons shared by the tools, in the style of desktop DevTools
	* toolbars. Each icon is the inside of a 24×24 stroked SVG; they are drawn
	* for OnTheGo. Every icon button carries an aria-label and a title, so
	* screen readers and long-press tooltips still say what it does.
	*/
	var ICON_COPY = "<rect x=\"9\" y=\"9\" width=\"11\" height=\"11\" rx=\"2\"/><path d=\"M15 5.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h.5\"/>";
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
	// src/tools/info/styles.ts
	/** Styles for the info tool (added to the wrapper's shadow root). */
	var CSS = `
  .info { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .info-toolbar {
    flex: none; display: flex; gap: 8px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--border);
  }
  .info-btn {
    flex: none; height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--border);
    background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px;
  }
  .info-status { flex: 1; min-width: 0; font-size: 12px; color: var(--muted); }
  .info-manual {
    flex: none; margin: 6px 8px; padding: 8px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--bg2); color: var(--fg); font: 12px/1.4 var(--mono); resize: vertical;
  }
  .info-manual[hidden] { display: none; }
  .info-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .info-section { border-bottom: 1px solid var(--border); padding-bottom: 6px; }
  .info-title {
    margin: 0; padding: 8px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: .03em;
    text-transform: uppercase; color: var(--muted);
  }
  .info-row {
    display: flex; gap: 8px; padding: 3px 10px; font-size: 12px; align-items: baseline;
    -webkit-user-select: text; user-select: text;
  }
  .info-label { flex: none; width: 38%; color: var(--muted); }
  .info-value { flex: 1; min-width: 0; font-family: var(--mono); word-break: break-word; }
`;
	/** Copies text, falling back to a selected textarea and execCommand. Resolves to whether it worked. */
	async function copyText(text, win, scratch) {
		try {
			await win.navigator.clipboard.writeText(text);
			return true;
		} catch {
			const area = win.document.createElement("textarea");
			area.value = text;
			area.setAttribute("readonly", "");
			Object.assign(area.style, {
				position: "fixed",
				top: "0",
				left: "0",
				opacity: "0"
			});
			scratch.appendChild(area);
			area.select();
			let ok = false;
			try {
				ok = win.document.execCommand("copy");
			} catch {
				ok = false;
			}
			area.remove();
			return ok;
		}
	}
	/** Builds the info UI into container. */
	function createInfoView(container, ctx, source, options = {}) {
		const { ui } = ctx;
		ui.addStyle(CSS, "tool:info");
		const win = options.win ?? window;
		const interval = options.interval ?? 2e3;
		let syncSections = [];
		let asyncSections = [];
		let lastText = "";
		let timer = null;
		let asyncRun = 0;
		const status = h("span", {
			class: "info-status",
			role: "status"
		});
		const toolbar = h("div", { class: "info-toolbar" }, [iconButton(ICON_COPY, "Copy all as text", {
			className: "info-copy",
			text: "Copy all",
			onClick: () => void copy()
		}), status]);
		const body = h("div", { class: "info-body" });
		const manual = h("textarea", {
			class: "info-manual",
			readonly: "",
			rows: "8",
			hidden: true,
			"aria-label": "Info as text"
		});
		const root = h("div", { class: "info" }, [
			toolbar,
			manual,
			body
		]);
		container.appendChild(root);
		const all = () => [...syncSections, ...asyncSections];
		function render() {
			const sections = all();
			const text = JSON.stringify(sections);
			if (text === lastText) return;
			lastText = text;
			body.replaceChildren(...sections.filter((s) => s.rows.length).map((section) => h("section", {
				class: "info-section",
				"data-section": section.id
			}, [h("h3", { class: "info-title" }, section.title), ...section.rows.map((row) => h("div", { class: "info-row" }, [span("info-label", row.label), span("info-value", row.value)]))])));
		}
		function refresh() {
			syncSections = source.sync();
			render();
		}
		function refreshAsync() {
			if (!source.async) return;
			const run = ++asyncRun;
			source.async().then((sections) => {
				if (run !== asyncRun) return;
				asyncSections = sections.filter((s) => s !== null);
				render();
			});
		}
		async function copy() {
			const text = source.text(all());
			manual.hidden = true;
			if (await copyText(text, win, ui.root)) {
				status.textContent = "Copied.";
				return;
			}
			status.textContent = "Couldn’t copy automatically. Select the text below and copy it.";
			manual.value = text;
			manual.hidden = false;
			manual.focus();
			manual.select();
		}
		const onChange = () => refresh();
		const events = [
			"resize",
			"orientationchange",
			"online",
			"offline"
		];
		function show() {
			refresh();
			refreshAsync();
			if (timer) return;
			for (const name of events) win.addEventListener(name, onChange);
			win.visualViewport?.addEventListener("resize", onChange);
			if (interval > 0) timer = setInterval(refresh, interval);
		}
		function hide() {
			for (const name of events) win.removeEventListener(name, onChange);
			win.visualViewport?.removeEventListener("resize", onChange);
			if (timer) clearInterval(timer);
			timer = null;
		}
		refresh();
		return {
			refresh,
			show,
			hide,
			destroy() {
				hide();
				root.remove();
			}
		};
	}
	// src/tools/info/index.ts
	/*!
	* OnTheGo tool: Info. Facts about the page, viewport, browser, preferences,
	* and performance, with a button that copies them all as text.
	*/
	var otg = window.OnTheGo;
	if (!otg || !otg.__bootstrapped) console.warn("[OnTheGo] tools/info.js needs bootstrap.js to run first.");
	else {
		let view = null;
		otg.register({
			id: "info",
			title: "Info",
			mount(container, ctx) {
				const probe = ctx.ui.h("div", { "aria-hidden": "true" });
				probe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0) env(safe-area-inset-right,0) env(safe-area-inset-bottom,0) env(safe-area-inset-left,0)";
				ctx.ui.root.appendChild(probe);
				const insets = () => {
					const style = getComputedStyle(probe);
					return [
						style.paddingTop,
						style.paddingRight,
						style.paddingBottom,
						style.paddingLeft
					].join(" ");
				};
				view = createInfoView(container, ctx, {
					sync: () => [
						pageSection(window),
						viewportSection(window, insets),
						browserSection(window),
						preferencesSection(window),
						performanceSection(window),
						onTheGoSection(otg)
					],
					async: async () => [await storageSection(window)],
					text: toText
				});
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
