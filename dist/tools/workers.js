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
	// src/shared/format.ts
	/** A time of day to the millisecond, 24-hour: "14:03:09.042". */
	function clockTime(ms) {
		const d = new Date(ms);
		const pad = (n, width = 2) => String(n).padStart(width, "0");
		return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()) + "." + pad(d.getMilliseconds(), 3);
	}
	/** A span of time in words, to the second: "4 s", "2 min 5 s", "1 h 3 min". */
	function elapsed(ms) {
		const seconds = Math.max(0, Math.floor(ms / 1e3));
		if (seconds < 60) return seconds + " s";
		const minutes = Math.floor(seconds / 60);
		if (minutes < 60) return minutes + " min" + (seconds % 60 ? " " + seconds % 60 + " s" : "");
		return Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + minutes % 60 + " min" : "");
	}
	// src/shared/icons.ts
	/**
	* Icon buttons shared by the tools, in the style of desktop DevTools
	* toolbars. Each icon is the inside of a 24×24 stroked SVG; they are drawn
	* for OnTheGo. Every icon button carries an aria-label and a title, so
	* screen readers and long-press tooltips still say what it does.
	*/
	var ICON_REFRESH = "<path d=\"M19.5 12a7.5 7.5 0 1 1-2.2-5.3\"/><polyline points=\"19.5 4 19.5 9 14.5 9\"/>";
	var ICON_BACK = "<polyline points=\"15 5 8 12 15 19\"/>";
	var ICON_DELETE = "<line x1=\"4\" y1=\"7\" x2=\"20\" y2=\"7\"/><path d=\"M9 7V4.5h6V7\"/><path d=\"M6.5 7l1 13h9l1-13\"/><line x1=\"10\" y1=\"11\" x2=\"10\" y2=\"16\"/><line x1=\"14\" y1=\"11\" x2=\"14\" y2=\"16\"/>";
	var ICON_STOP = "<rect x=\"6.5\" y=\"6.5\" width=\"11\" height=\"11\" rx=\"1.5\"/>";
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
	/** Sets a toggle icon button's pressed state. */
	function setPressed(button, pressed) {
		button.setAttribute("aria-pressed", String(pressed));
	}
	/** How long a confirm button waits for its second tap, in ms. */
	var CONFIRM_TIMEOUT = 3e3;
	/**
	* An icon button for something that can't be undone: the first tap shows
	* "Tap again to …" beside the icon, and only a second tap within
	* CONFIRM_TIMEOUT runs action. text, if given, is shown beside the icon
	* until then.
	*/
	function confirmButton(paths, label, className, action, text) {
		let timer = null;
		const button = iconButton(paths, label, {
			className: "otg-ib-danger " + className,
			text
		});
		const prompt = "Tap again to " + label.charAt(0).toLowerCase() + label.slice(1);
		const setText = (value) => {
			button.querySelector(".otg-ib-text")?.remove();
			if (value) button.appendChild(h("span", { class: "otg-ib-text" }, value));
		};
		const reset = () => {
			clearTimeout(timer);
			timer = null;
			button.classList.remove("confirm");
			button.setAttribute("aria-label", label);
			setText(text);
		};
		button.addEventListener("click", () => {
			if (!timer) {
				button.classList.add("confirm");
				button.setAttribute("aria-label", prompt);
				setText(prompt);
				timer = setTimeout(reset, CONFIRM_TIMEOUT);
				return;
			}
			reset();
			action();
		});
		return button;
	}
	// src/tools/workers/styles.ts
	/** Styles for the workers tool (added to the wrapper's shadow root). */
	var CSS = `
  .wk { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .wk[hidden] { display: none; }
  .wk-toolbar { flex: none; display: flex; gap: 6px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
  .wk-btn {
    flex: none; height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--border);
    background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px;
  }
  .wk-btn[aria-pressed="true"], .wk-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  .wk-btn:disabled { opacity: .5; cursor: default; }
  .wk-btn.confirm, .wk-danger { background: var(--err-bg); border-color: var(--err-border); color: var(--err-fg); }
  .wk-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .wk-section-title {
    display: flex; justify-content: space-between; align-items: center; gap: 8px;
    padding: 10px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: .03em; text-transform: uppercase; color: var(--muted);
  }
  .wk-section-title .wk-btn { height: 26px; padding: 0 10px; text-transform: none; letter-spacing: 0; font-weight: 400; }
  .wk-note { padding: 4px 10px 8px; font-size: 12px; color: var(--muted); }
  .wk-row {
    display: grid; grid-template-columns: auto 1fr auto; gap: 2px 8px; align-items: baseline; padding: 6px 10px;
    border-top: 1px solid var(--bg3); cursor: pointer; min-height: 44px; box-sizing: border-box; font-family: var(--mono); font-size: 12px;
  }
  .wk-row.ended { opacity: .6; }
  .wk-row.failed .wk-name { color: var(--err-fg); }
  .wk-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--c-key); }
  .wk-meta { color: var(--muted); font-size: 11px; white-space: nowrap; }
  .wk-sub { grid-column: 2 / 4; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
  .wk-head {
    position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 6px 8px;
    background: var(--bg); border-bottom: 1px solid var(--border);
  }
  .wk-title { flex: 1; min-width: 0; font-family: var(--mono); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wk-kv { display: flex; gap: 8px; padding: 3px 10px; font-family: var(--mono); font-size: 12px; word-break: break-all; align-items: baseline; }
  .wk-kv .k { flex: none; min-width: 96px; color: var(--muted); }
  .wk-kv .v { flex: 1; min-width: 0; }
  .wk-error { color: var(--err-fg); }
  .wk-actions { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 10px; align-items: center; }
  .wk-form { display: flex; gap: 6px; padding: 4px 10px; }
  .wk-input {
    flex: 1; min-width: 0; box-sizing: border-box; height: 32px; padding: 0 8px; border: 1px solid var(--border); border-radius: 6px;
    background: var(--bg2); color: var(--fg); font: 16px/1.35 var(--mono);
  }
  .wk-msg { display: flex; gap: 6px; padding: 4px 10px; border-top: 1px solid var(--bg3); font-family: var(--mono); font-size: 12px; }
  .wk-msg-dir { flex: none; width: 12px; font-weight: 700; }
  .wk-msg.sent .wk-msg-dir { color: var(--c-str); }
  .wk-msg.received .wk-msg-dir { color: var(--info-fg); }
  .wk-msg-time { flex: none; color: var(--muted); font-size: 11px; }
  .wk-msg-data { flex: 1; min-width: 0; word-break: break-word; }
  .wk-toolbar { padding: 4px 6px; gap: 4px; }
  .wk-head .otg-ib { margin: -4px 0; }
  .wk-dot { width: 8px; height: 8px; border-radius: 4px; background: var(--muted); align-self: center; }
  .wk-row.ok .wk-dot { background: #22a06b; }
  .wk-row.warn .wk-dot { background: #e8912d; }
  .wk-row.error .wk-dot { background: var(--err-fg); }
  .wk-badge {
    flex: none; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; white-space: nowrap;
    background: var(--bg3); color: var(--muted);
  }
  .wk-badge.ok { background: color-mix(in srgb, #22a06b 18%, transparent); color: #15803d; }
  .wk-badge.warn { background: var(--warn-bg); color: var(--warn-fg); }
  .wk-badge.error { background: var(--err-bg); color: var(--err-fg); }
  @media (prefers-color-scheme: dark) { .wk-badge.ok { color: #6ee7a8; } }
  .wk-live { margin: 8px 10px 2px; padding: 8px 10px; border-radius: 8px; font-size: 13px; background: var(--bg2); color: var(--muted); }
  .wk-live.ok { background: color-mix(in srgb, #22a06b 12%, transparent); color: inherit; }
  .wk-live.warn { background: var(--warn-bg); color: var(--warn-fg); }
  .wk-log { display: flex; gap: 6px; padding: 4px 10px; border-top: 1px solid var(--bg3); font-family: var(--mono); font-size: 12px; }
  .wk-log.warn { background: var(--warn-bg); color: var(--warn-fg); }
  .wk-log.error { background: var(--err-bg); color: var(--err-fg); }
  .wk-log.info, .wk-log.debug { color: var(--info-fg); }
  .wk-log-text { white-space: pre-wrap; }
  .wk-source {
    margin: 0 10px 10px; padding: 6px 0; max-height: 50vh; overflow: auto; border-radius: 6px; background: var(--bg2);
    font: 12px/1.45 var(--mono); white-space: pre; tab-size: 2;
  }
  .wk-line { display: block; padding-right: 10px; }
  .wk-ln { display: inline-block; padding: 0 8px; margin-right: 6px; color: var(--muted); border-right: 1px solid var(--border); user-select: none; -webkit-user-select: none; }
`;
	/** How often an open worker's page asks the worker whether it is free, and updates its times, in ms. */
	var TICK = 1e3;
	/** At most this many characters of a script are shown. */
	var SOURCE_LIMIT = 2e5;
	var PLAIN_INPUT = {
		autocapitalize: "off",
		autocorrect: "off",
		autocomplete: "off",
		spellcheck: "false"
	};
	/** Reads a typed message: JSON when it parses, otherwise the text itself. */
	function parseMessage(text) {
		try {
			return JSON.parse(text);
		} catch {
			return text;
		}
	}
	function fileName(url) {
		return url.split(/[?#]/)[0]?.split("/").pop() || url;
	}
	function errorMessage(err) {
		const message = typeof err === "object" && err !== null ? err.message : void 0;
		return typeof message === "string" && message ? message : String(err);
	}
	/** What a worker is doing, in a word or two. */
	function stateLabel(entry) {
		return entry.state === "running" ? "Running" : entry.state === "closed" ? "Closed itself" : "Terminated";
	}
	/** Why a worker's console isn't shown, when it isn't. */
	function consoleNote(entry) {
		if (entry.consoleForwarded) return "Captured: shown here and in the Console tool.";
		if (entry.kind === "shared") return "Not captured: shared workers are shared by URL, so OnTheGo doesn’t wrap them.";
		return "Not captured: the worker started while Capture worker console was off.";
	}
	function createWorkersView(container, ctx, log, serviceWorkers, options = {}) {
		const { ui, settings } = ctx;
		const now = options.now ?? (() => Date.now());
		ui.addStyle(CSS, "tool:workers");
		let place = { page: "list" };
		let registrations = [];
		let swError = "";
		/** The outcome of the last Update or Unregister, kept across redraws of the service worker's page. */
		let serviceStatus = "";
		let redrawTimer = 0;
		let generation = 0;
		let visible = false;
		let ticker = 0;
		const sources = /* @__PURE__ */ new Map();
		const watched = /* @__PURE__ */ new WeakSet();
		const captureOn = () => settings.get("console", true) !== false;
		const forward = iconButton(ICON_CONSOLE, "Capture worker console: show console output from workers started from now on", {
			className: "wk-forward",
			pressed: captureOn(),
			text: "Console"
		});
		forward.addEventListener("click", () => {
			settings.set("console", !captureOn());
			setPressed(forward, captureOn());
			render();
		});
		const refresh = iconButton(ICON_REFRESH, "Refresh service workers", {
			className: "wk-refresh",
			onClick: () => void loadServiceWorkers()
		});
		refresh.hidden = !serviceWorkers;
		const toolbar = h("div", { class: "wk-toolbar" }, [forward, refresh]);
		const body = h("div", { class: "wk-body" });
		const root = h("div", { class: "wk" }, [toolbar, body]);
		container.appendChild(root);
		const note = (text, cls = "") => h("div", { class: "wk-note" + (cls ? " " + cls : "") }, text);
		const kv = (key, value, cls = "") => h("div", { class: "wk-kv" + (cls ? " " + cls : "") }, [span("k", key), h("span", { class: "v" }, [value])]);
		const title = (text, action) => h("div", { class: "wk-section-title" }, [span("", text), action ?? null]);
		const back = () => iconButton(ICON_BACK, "Back to the workers", {
			className: "wk-back",
			onClick: () => go({ page: "list" })
		});
		const badge = (text, tone) => span("wk-badge " + tone, text);
		function rowFor(nameText, meta, sub, tone, open, attrs = {}) {
			const row = h("div", {
				class: "wk-row " + tone,
				role: "button",
				tabindex: "0",
				...attrs
			}, [
				span("wk-dot", ""),
				span("wk-name", nameText),
				span("wk-meta", meta),
				span("wk-sub", sub)
			]);
			row.addEventListener("click", open);
			row.addEventListener("keydown", (event) => {
				if (event.key === "Enter") open();
			});
			return row;
		}
		function workerRow(entry) {
			const failed = entry.errors.length > 0;
			const meta = [
				entry.kind === "shared" ? "shared" : entry.type === "module" ? "module" : "dedicated",
				stateLabel(entry).toLowerCase(),
				entry.total + (entry.total === 1 ? " message" : " messages"),
				entry.logTotal ? entry.logTotal + " console" : "",
				failed ? entry.errors.length + (entry.errors.length === 1 ? " error" : " errors") : ""
			].filter(Boolean).join(" · ");
			const tone = failed ? "error" : entry.state === "running" ? "ok" : "off";
			const row = rowFor(entry.name || fileName(entry.url), meta, entry.url, tone, () => go({
				page: "worker",
				id: entry.id
			}), { "data-id": String(entry.id) });
			if (entry.state !== "running") row.classList.add("ended");
			if (failed) row.classList.add("failed");
			return row;
		}
		/** The newest of a registration's workers, and how it's doing. */
		function newest(registration) {
			return registration.installing ?? registration.waiting ?? registration.active;
		}
		function serviceMessages(registration) {
			const urls = [
				registration.active,
				registration.waiting,
				registration.installing
			].map((w) => w?.scriptURL).filter(Boolean);
			return log?.entries().find((e) => e.kind === "service" && urls.includes(e.url));
		}
		function serviceRow(registration) {
			const worker = newest(registration);
			const controlling = !!serviceWorkers?.controller && serviceWorkers.controller.scriptURL === registration.active?.scriptURL;
			const messages = serviceMessages(registration)?.total ?? 0;
			const meta = [
				worker?.state ?? "no worker",
				controlling ? "controls this page" : "",
				messages ? messages + (messages === 1 ? " message" : " messages") : ""
			].filter(Boolean).join(" · ");
			const tone = registration.active?.state === "activated" ? "ok" : worker ? "warn" : "off";
			return rowFor(registration.scope, meta, worker?.scriptURL ?? "", tone, () => go({
				page: "service",
				scope: registration.scope
			}));
		}
		function listPage() {
			const nodes = [title("Workers")];
			if (!log) nodes.push(note("Worker capture is off. Add \"workers\" to the otg.tools parameter in the page URL."));
			else {
				const entries = log.entries().filter((entry) => entry.kind !== "service");
				if (entries.length) nodes.push(...entries.map(workerRow));
				else nodes.push(note("No workers yet. Workers the page creates with new Worker() or new SharedWorker() show up here."));
			}
			nodes.push(note(captureOn() ? "Console output from dedicated workers started from now on is captured: it shows on each worker’s page and in the Console tool. Those workers start from a small wrapper script, so inside them self.location is a blob: URL." : "Capture worker console is off: workers started from now on keep their console output to themselves. Uncaught worker errors always show."));
			nodes.push(title("Service workers"));
			if (!serviceWorkers) nodes.push(note("Service workers aren’t available on this page (they need HTTPS)."));
			else if (swError) nodes.push(note(swError, "wk-error"));
			else if (!registrations.length) nodes.push(note("No service workers are registered for this origin."));
			else nodes.push(...registrations.map(serviceRow));
			return nodes;
		}
		let sendInput = null;
		function sendForm(post, label) {
			if (!sendInput) sendInput = h("input", {
				class: "wk-input wk-send-input",
				type: "text",
				placeholder: "Message (JSON or text)",
				"aria-label": label,
				enterkeyhint: "send",
				...PLAIN_INPUT
			});
			const input = sendInput;
			const form = h("form", { class: "wk-form" }, [input, h("button", {
				class: "wk-btn wk-primary wk-send",
				type: "submit"
			}, "Send")]);
			form.addEventListener("submit", (event) => {
				event.preventDefault();
				if (!input.value) return;
				try {
					post(parseMessage(input.value));
					input.value = "";
				} catch (err) {
					input.setCustomValidity(errorMessage(err));
					input.reportValidity();
					input.setCustomValidity("");
				}
			});
			return form;
		}
		function messageNodes(entry) {
			const kept = entry?.messages.length ?? 0;
			const total = entry?.total ?? 0;
			const nodes = [title(total === kept ? `Messages (${kept})` : `Messages (the last ${kept} of ${total})`)];
			if (!entry || !kept) nodes.push(note("No messages yet."));
			for (const message of entry?.messages ?? []) nodes.push(h("div", { class: "wk-msg " + message.dir }, [
				span("wk-msg-dir", message.dir === "sent" ? "↑" : "↓"),
				span("wk-msg-time", clockTime(message.time)),
				h("div", { class: "wk-msg-data" }, [ui.inspect(message.data)])
			]));
			return nodes;
		}
		function sourceNodes(url) {
			const state = sources.get(url);
			const load = h("button", {
				class: "wk-btn wk-source-load",
				type: "button",
				onclick: () => void loadSource(url)
			}, state ? "Reload" : "Show source");
			const nodes = [title("Source", state === "loading" ? null : load)];
			if (!state) nodes.push(note("The script, read again from " + (url.startsWith("blob:") ? "its blob: URL." : "the server.")));
			else if (state === "loading") nodes.push(note("Loading…"));
			else if ("error" in state) nodes.push(note(state.error, "wk-error"));
			else {
				const lines = state.text.split("\n");
				const width = String(lines.length).length;
				nodes.push(h("pre", { class: "wk-source" }, lines.map((line, i) => h("span", { class: "wk-line" }, [span("wk-ln", String(i + 1).padStart(width, " ")), line + "\n"]))));
				if (state.text.length >= 2e5) nodes.push(note("Only the first " + SOURCE_LIMIT.toLocaleString() + " characters are shown."));
			}
			return nodes;
		}
		async function loadSource(url) {
			const read = options.fetch ?? window.fetch.bind(window);
			sources.set(url, "loading");
			render();
			try {
				const response = await read(url);
				if (!response.ok) throw new Error("The server answered " + response.status + (response.statusText ? " " + response.statusText : "") + ".");
				sources.set(url, { text: (await response.text()).slice(0, SOURCE_LIMIT) });
			} catch (err) {
				sources.set(url, { error: "Couldn’t read the script: " + errorMessage(err) + (url.startsWith("blob:") ? " (the page may have revoked its blob: URL)." : "") });
			}
			render();
		}
		/** Elements on the open worker's page that the ticker updates in place. */
		let live = null;
		let ping = {
			generation: 0,
			waitingSince: null,
			roundTrip: null
		};
		function lastMessageText(entry) {
			const last = entry.messages[entry.messages.length - 1];
			return last ? elapsed(now() - last.time) + " ago (" + (last.dir === "sent" ? "sent" : "received") + ")" : "None yet";
		}
		function statusText() {
			if (ping.waitingSince !== null && now() - ping.waitingSince >= 1e3) return {
				text: "Busy: hasn’t answered for " + elapsed(now() - ping.waitingSince),
				tone: "warn"
			};
			if (ping.roundTrip !== null) return {
				text: "Responsive: answered in " + Math.max(0, Math.round(ping.roundTrip)) + " ms",
				tone: "ok"
			};
			return {
				text: "Checking whether it’s free…",
				tone: "off"
			};
		}
		function updateLive() {
			if (!live) return;
			const { entry } = live;
			live.uptime.textContent = elapsed((entry.endedAt ?? now()) - entry.time);
			live.last.textContent = lastMessageText(entry);
			if (live.status) {
				const { text, tone } = statusText();
				live.status.textContent = text;
				live.status.className = "wk-live " + tone;
			}
		}
		function tick() {
			if (!live) return;
			const pinger = live.entry.controls?.ping;
			if (pinger && live.entry.state === "running" && ping.waitingSince === null) {
				const mine = ping.generation;
				ping.waitingSince = now();
				pinger().then((ms) => {
					if (mine !== ping.generation) return;
					ping.waitingSince = null;
					ping.roundTrip = ms;
					updateLive();
				}, () => {});
			}
			updateLive();
		}
		function syncTicker() {
			const wanted = visible && place.page === "worker" && !!live;
			if (wanted && !ticker) {
				ticker = window.setInterval(tick, TICK);
				tick();
			} else if (!wanted && ticker) {
				window.clearInterval(ticker);
				ticker = 0;
			}
		}
		function workerPage(entry) {
			const tone = entry.errors.length ? "error" : entry.state === "running" ? "ok" : "off";
			const nodes = [h("div", { class: "wk-head" }, [
				back(),
				span("wk-title", entry.name || fileName(entry.url)),
				badge(stateLabel(entry), tone)
			])];
			const status = entry.state === "running" && !!entry.controls?.ping ? h("div", {
				class: "wk-live off",
				role: "status"
			}) : null;
			if (status) nodes.push(status);
			else if (entry.state === "running" && entry.kind === "dedicated") nodes.push(note("Whether it’s busy can only be checked for workers whose console is captured."));
			const sent = entry.messages.filter((m) => m.dir === "sent").length;
			const uptime = span("wk-uptime", "");
			const last = span("wk-last", "");
			nodes.push(title("Overview"));
			nodes.push(kv("Script", entry.url));
			if (entry.name) nodes.push(kv("Name", entry.name));
			nodes.push(kv("Kind", (entry.kind === "shared" ? "SharedWorker" : "Worker") + " (" + entry.type + ")"));
			nodes.push(kv("Started", clockTime(entry.time)));
			nodes.push(kv(entry.state === "running" ? "Running for" : "Ran for", uptime));
			nodes.push(kv("Messages", sent + " sent · " + (entry.messages.length - sent) + " received" + (entry.total > entry.messages.length ? " (of the last " + entry.messages.length + ")" : "")));
			nodes.push(kv("Last message", last));
			nodes.push(kv("Console", consoleNote(entry)));
			live = {
				entry,
				uptime,
				last,
				status
			};
			updateLive();
			const controls = entry.controls;
			if (controls) {
				const actions = [];
				const terminate = controls.terminate;
				if (terminate) actions.push(confirmButton(ICON_STOP, "Terminate", "wk-terminate", () => terminate(), "Terminate"));
				nodes.push(title("Send a message"), sendForm((data) => controls.post(data), "Message to send"));
				if (actions.length) nodes.push(h("div", { class: "wk-actions" }, actions));
			}
			if (entry.errors.length) {
				nodes.push(title(`Errors (${entry.errors.length})`));
				for (const error of entry.errors) {
					const where = error.filename ? " (" + fileName(error.filename) + (error.lineno ? ":" + error.lineno + (error.colno ? ":" + error.colno : "") : "") + ")" : "";
					nodes.push(kv(clockTime(error.time), error.message + where, "wk-error"));
				}
			}
			if (entry.kind === "dedicated") {
				const kept = entry.logs.length;
				nodes.push(title(entry.logTotal === kept ? `Console (${kept})` : `Console (the last ${kept} of ${entry.logTotal})`));
				if (!entry.consoleForwarded) nodes.push(note(consoleNote(entry)));
				else if (!kept) nodes.push(note("No console output yet."));
				for (const record of entry.logs) nodes.push(h("div", { class: "wk-log " + record.level }, [span("wk-msg-time", clockTime(record.time)), h("div", { class: "wk-msg-data" }, record.args.flatMap((arg, i) => [i ? " " : null, typeof arg === "string" ? span("wk-log-text", arg) : ui.inspect(arg)]))]));
			}
			nodes.push(...messageNodes(entry));
			nodes.push(...sourceNodes(entry.url));
			return nodes;
		}
		function servicePage(registration, scope) {
			const worker = registration ? newest(registration) : null;
			const nodes = [h("div", { class: "wk-head" }, [
				back(),
				span("wk-title", scope),
				registration ? badge(worker?.state ?? "no worker", registration.active?.state === "activated" ? "ok" : "warn") : null
			])];
			if (!registration) return [...nodes, note("This service worker is no longer registered.")];
			nodes.push(title("Registration"), kv("Scope", registration.scope));
			if (registration.updateViaCache) nodes.push(kv("Update via cache", registration.updateViaCache));
			const states = [
				["Active", registration.active],
				["Waiting", registration.waiting],
				["Installing", registration.installing]
			];
			for (const [label, sw] of states) if (sw) nodes.push(kv(label, sw.scriptURL + " (" + sw.state + ")"));
			const controller = serviceWorkers?.controller;
			nodes.push(kv("This page", controller ? "Controlled by " + controller.scriptURL : "Not controlled (it loaded before the service worker took over, or is outside its scope)"));
			const status = h("div", {
				class: "wk-note wk-status",
				role: "status"
			}, serviceStatus);
			const setStatus = (text) => {
				serviceStatus = text;
				status.textContent = text;
			};
			const update = iconButton(ICON_REFRESH, "Check for an update", {
				className: "wk-update",
				text: "Update",
				onClick: () => {
					setStatus("Checking for an update…");
					registration.update().then(() => {
						setStatus("Checked for an update.");
						loadServiceWorkers();
					}, (err) => setStatus(errorMessage(err)));
				}
			});
			const unregister = confirmButton(ICON_DELETE, "Unregister", "wk-unregister", () => {
				registration.unregister().then(() => {
					go({ page: "list" });
					loadServiceWorkers();
				}, (err) => setStatus(errorMessage(err)));
			}, "Unregister");
			nodes.push(h("div", { class: "wk-actions" }, [update, unregister]), status);
			nodes.push(note("Unregistering takes effect once no page is using the service worker. The cache it filled stays until the page clears it."));
			const active = registration.active;
			if (active) nodes.push(title("Send a message"), sendForm((data) => active.postMessage(data), "Message to the service worker"));
			nodes.push(...messageNodes(serviceMessages(registration)));
			if (worker) nodes.push(...sourceNodes(worker.scriptURL));
			return nodes;
		}
		/** Redraws when a registration's workers change state, or the page gets a new controller. */
		function watch(registration) {
			const reload = () => void loadServiceWorkers();
			const targets = [
				[registration, "updatefound"],
				[registration.installing, "statechange"],
				[registration.waiting, "statechange"],
				[registration.active, "statechange"]
			];
			for (const [target, type] of targets) {
				if (!target || watched.has(target)) continue;
				watched.add(target);
				if (typeof target.addEventListener === "function") target.addEventListener(type, reload);
			}
		}
		function render() {
			const scroll = body.scrollTop;
			let nodes;
			live = null;
			if (place.page === "worker") {
				const id = place.id;
				const entry = log?.entries().find((e) => e.id === id);
				nodes = entry ? workerPage(entry) : listPage();
			} else if (place.page === "service") {
				const scope = place.scope;
				nodes = servicePage(registrations.find((r) => r.scope === scope), scope);
			} else nodes = listPage();
			toolbar.hidden = place.page !== "list";
			body.replaceChildren(...nodes);
			body.scrollTop = scroll;
			syncTicker();
		}
		function go(next) {
			place = next;
			sendInput = null;
			serviceStatus = "";
			ping = {
				generation: ping.generation + 1,
				waitingSince: null,
				roundTrip: null
			};
			render();
			body.scrollTop = 0;
		}
		async function loadServiceWorkers() {
			if (!serviceWorkers) return;
			const mine = ++generation;
			try {
				const found = await serviceWorkers.getRegistrations();
				if (mine !== generation) return;
				registrations = found;
				found.forEach(watch);
				swError = "";
			} catch (err) {
				if (mine !== generation) return;
				registrations = [];
				swError = errorMessage(err);
			}
			if (place.page !== "worker") render();
		}
		function scheduleRender() {
			if (redrawTimer) return;
			redrawTimer = window.setTimeout(() => {
				redrawTimer = 0;
				if (sendInput && ui.root.activeElement === sendInput) {
					sendInput.addEventListener("blur", () => render(), { once: true });
					return;
				}
				render();
			}, 150);
		}
		const onControllerChange = () => void loadServiceWorkers();
		function safeListen(target, how) {
			const method = how === "add" ? target?.addEventListener : target?.removeEventListener;
			if (typeof method === "function") method.call(target, "controllerchange", onControllerChange);
		}
		safeListen(serviceWorkers, "add");
		const unsubscribe = log ? log.subscribe(scheduleRender) : () => {};
		render();
		return {
			show() {
				visible = true;
				render();
				loadServiceWorkers();
			},
			hide() {
				visible = false;
				syncTicker();
			},
			open: (id) => go({
				page: "worker",
				id
			}),
			back: () => go({ page: "list" }),
			destroy() {
				unsubscribe();
				safeListen(serviceWorkers, "remove");
				generation++;
				visible = false;
				syncTicker();
				window.clearTimeout(redrawTimer);
				root.remove();
			}
		};
	}
	// src/tools/workers/index.ts
	/*!
	* OnTheGo tool: Workers. Lists the workers the page creates, with their
	* state, console output, messages, errors and source, and the service
	* workers registered for the origin.
	*/
	/** navigator.serviceWorker, or undefined where it is missing or reading it throws. */
	function serviceWorkerContainer() {
		try {
			return navigator.serviceWorker;
		} catch {
			return;
		}
	}
	var otg = window.OnTheGo;
	if (!otg || !otg.__bootstrapped) console.warn("[OnTheGo] tools/workers.js needs bootstrap.js to run first.");
	else {
		let view = null;
		const log = otg.workers;
		otg.register({
			id: "workers",
			title: "Workers",
			mount(container, ctx) {
				view = createWorkersView(container, ctx, log, serviceWorkerContainer(), { fetch: otg.nativeFetch });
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
