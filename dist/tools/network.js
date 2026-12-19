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
	// src/shared/json.ts
	/** Parses text that looks like a JSON object, array, or string; numbers and words are left as text. */
	function parseJson(text) {
		const trimmed = text.trim();
		if (!trimmed || !/^[[{"]/.test(trimmed)) return { ok: false };
		try {
			return {
				ok: true,
				value: JSON.parse(trimmed)
			};
		} catch {
			return { ok: false };
		}
	}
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
	// src/tools/network/format.ts
	/** A short name for a row (last path segment and query) and where it lives. */
	function splitUrl(url) {
		let parsed;
		try {
			parsed = new URL(url);
		} catch {
			return {
				name: url,
				location: ""
			};
		}
		if (parsed.protocol === "data:") return {
			name: url.length > 60 ? url.slice(0, 60) + "…" : url,
			location: "data URL"
		};
		if (parsed.protocol === "blob:") return {
			name: url.slice(url.lastIndexOf("/") + 1),
			location: "blob URL"
		};
		const path = parsed.pathname;
		const slash = path.lastIndexOf("/");
		const file = path.slice(slash + 1);
		return {
			name: (file || parsed.host + path) + parsed.search,
			location: parsed.origin + (file ? path.slice(0, slash + 1) : "")
		};
	}
	/** Failed requests: network errors, aborts, and HTTP 4xx/5xx. */
	function isFailed(entry) {
		return entry.state === "error" || entry.state === "aborted" || (entry.status ?? 0) >= 400;
	}
	/** The status column: the HTTP status, or what happened instead. */
	function statusLabel(entry) {
		if (entry.state === "error") return "failed";
		if (entry.state === "aborted") return "aborted";
		if (entry.status === void 0) return entry.state === "pending" ? "…" : "–";
		return String(entry.status);
	}
	/** Total time, or time to headers while the body is still loading. */
	function durationOf(entry) {
		const end = entry.endAt ?? entry.headersAt;
		return end === void 0 ? null : end - entry.start;
	}
	var BY_EXTENSION = [
		[/\.(m?js|cjs)$/, "js"],
		[/\.css$/, "css"],
		[/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|apng|jxl)$/, "img"],
		[/\.(woff2?|ttf|otf|eot)$/, "font"],
		[/\.(mp4|webm|ogv|mov|m4v|mp3|m4a|aac|oga|ogg|opus|wav|flac|vtt)$/, "media"],
		[/\.(html?|xhtml)$/, "doc"]
	];
	var BY_INITIATOR = {
		script: "js",
		img: "img",
		image: "img",
		input: "img",
		video: "media",
		audio: "media",
		track: "media",
		iframe: "doc",
		frame: "doc",
		navigation: "doc"
	};
	/** Which filter chip a request belongs to: from how it was made, then its file extension, then its initiator. */
	function categoryOf(entry) {
		if (entry.kind === "fetch" || entry.kind === "xhr") return "fetch";
		if (entry.kind === "document") return "doc";
		if (entry.kind === "websocket" || entry.kind === "eventsource") return "ws";
		let path = "";
		try {
			path = new URL(entry.url).pathname.toLowerCase();
		} catch {
			path = "";
		}
		for (const [pattern, category] of BY_EXTENSION) if (pattern.test(path)) return category;
		return BY_INITIATOR[entry.timing?.initiator ?? ""] ?? "other";
	}
	/** The type column: fetch, xhr, or what started a resource load. */
	function typeLabel(entry) {
		if (entry.kind === "document") return "document";
		if (entry.kind === "resource") return entry.timing?.initiator ?? "resource";
		return entry.kind;
	}
	/** Whether a resource came from the browser's cache (nothing was transferred, but there was a body). */
	function isCached(entry) {
		return !!entry.timing && entry.timing.transferSize === 0 && entry.timing.decodedSize > 0;
	}
	/** A time of day to the millisecond, 24-hour: "14:03:09.042". */
	function clockTime(ms) {
		const d = new Date(ms);
		const pad = (n, width = 2) => String(n).padStart(width, "0");
		return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()) + "." + pad(d.getMilliseconds(), 3);
	}
	// src/tools/network/replay.ts
	/**
	* Replaying requests: sends a logged fetch or XMLHttpRequest again through
	* the page's fetch, so the new request is logged like any other.
	*/
	var PLAIN_INPUT$2 = {
		autocapitalize: "off",
		autocorrect: "off",
		autocomplete: "off",
		spellcheck: "false"
	};
	/** Why a request can't be sent again as it was, or null when it can. */
	function replayProblem(entry) {
		if (entry.kind !== "fetch" && entry.kind !== "xhr") return "Only fetch and XMLHttpRequest requests can be replayed.";
		const body = entry.requestBody;
		if (!body) return null;
		if (body.text === null || body.note) return "The request body (" + (body.note ?? "not captured") + ") can’t be sent again. Use Edit and resend to type a body.";
		if (body.truncated) return "Only part of the request body was kept, so it can’t be sent again.";
		return null;
	}
	/** The request entry describes, as far as it was captured. */
	function requestOf(entry) {
		const body = entry.requestBody;
		return {
			method: entry.method,
			url: entry.url,
			headers: entry.requestHeaders.slice(),
			body: body && body.text !== null && !body.note && !body.truncated ? body.text : null
		};
	}
	/** Parses "name: value" lines; lines without a name are skipped. */
	function parseHeaderLines(text) {
		const out = [];
		for (const line of text.split(/\r?\n/)) {
			const index = line.indexOf(":");
			const name = (index < 0 ? "" : line.slice(0, index)).trim();
			if (name) out.push([name, line.slice(index + 1).trim()]);
		}
		return out;
	}
	function headerLines(headers) {
		return headers.map(([name, value]) => name + ": " + value).join("\n");
	}
	var BODYLESS = /* @__PURE__ */ new Set(["GET", "HEAD"]);
	/**
	* Sends request with fetchFn. Returns the promise so callers can ignore it:
	* failures show up in the log like any other request.
	*/
	function sendRequest(fetchFn, request) {
		const method = request.method.trim().toUpperCase() || "GET";
		const init = {
			method,
			headers: request.headers
		};
		if (request.body !== null && !BODYLESS.has(method)) init.body = request.body;
		try {
			return Promise.resolve(fetchFn(request.url, init)).catch(() => void 0);
		} catch {
			return Promise.resolve(void 0);
		}
	}
	/** A form for changing a request before sending it. */
	function editForm(options) {
		const { request } = options;
		const field = (label, control) => h("label", { class: "net-field" }, [h("span", null, label), control]);
		const method = h("input", {
			class: "net-input",
			type: "text",
			"aria-label": "Method",
			...PLAIN_INPUT$2
		});
		method.value = request.method;
		const url = h("input", {
			class: "net-input",
			type: "url",
			"aria-label": "URL",
			...PLAIN_INPUT$2
		});
		url.value = request.url;
		const headers = h("textarea", {
			class: "net-input net-textarea",
			rows: "4",
			placeholder: "name: value",
			"aria-label": "Headers",
			...PLAIN_INPUT$2
		});
		headers.value = headerLines(request.headers);
		const body = h("textarea", {
			class: "net-input net-textarea",
			rows: "6",
			"aria-label": "Body",
			...PLAIN_INPUT$2
		});
		body.value = request.body ?? "";
		const send = h("button", {
			class: "net-btn net-primary net-send",
			type: "submit"
		}, "Send");
		const cancel = h("button", {
			class: "net-btn net-cancel",
			type: "button",
			onclick: () => options.onCancel()
		}, "Cancel");
		const form = h("form", { class: "net-edit" }, [
			field("Method", method),
			field("URL", url),
			field("Headers", headers),
			field("Body", body),
			h("div", { class: "net-note" }, "GET and HEAD requests are sent without a body. The browser drops headers pages aren’t allowed to set."),
			h("div", { class: "net-actions" }, [send, cancel])
		]);
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			options.onSend({
				method: method.value,
				url: url.value.trim(),
				headers: parseHeaderLines(headers.value),
				body: body.value === "" ? null : body.value
			});
		});
		return form;
	}
	// src/tools/network/socket-view.ts
	/** The detail page of a WebSocket or EventSource connection: its messages, and controls while it is open. */
	var PLAIN_INPUT$1 = {
		autocapitalize: "off",
		autocorrect: "off",
		autocomplete: "off",
		spellcheck: "false"
	};
	/** Whether a message's text is long enough to clamp until tapped. */
	var expanded = /* @__PURE__ */ new WeakSet();
	function messageRow(message) {
		const content = message.text !== null ? h("pre", { class: "net-msg-text" }, message.text === "" ? "(empty)" : message.text + (message.truncated ? "…" : "")) : span("net-msg-binary", (message.note ?? "Binary data") + (message.size != null ? " · " + formatBytes(message.size) : ""));
		const row = h("div", {
			class: "net-msg " + message.dir + (expanded.has(message) ? " expanded" : ""),
			role: "button",
			tabindex: "0",
			"aria-label": (message.dir === "sent" ? "Sent" : "Received") + " at " + clockTime(message.time)
		}, [span("net-msg-dir", message.dir === "sent" ? "↑" : "↓"), h("div", { class: "net-msg-body" }, [h("div", { class: "net-msg-meta" }, [
			span("net-msg-time", clockTime(message.time)),
			message.event ? span("net-msg-event", message.event) : null,
			message.lastEventId ? span("net-msg-id", "id " + message.lastEventId) : null,
			message.text !== null && message.size != null ? span("net-msg-size", formatBytes(message.size)) : null
		]), content])]);
		row.addEventListener("click", () => {
			if (expanded.has(message)) expanded.delete(message);
			else expanded.add(message);
			row.classList.toggle("expanded");
		});
		return row;
	}
	function createSocketDetail(entry, options) {
		const generalHolder = h("div", { class: "net-general" });
		const list = h("div", { class: "net-msgs" });
		const summary = h("div", { class: "net-section-title" });
		const messages = h("div", { class: "net-section net-messages" }, [summary, list]);
		const input = h("input", {
			class: "net-input net-msg-input",
			type: "text",
			placeholder: "Message to send",
			"aria-label": "Message to send",
			enterkeyhint: "send",
			...PLAIN_INPUT$1
		});
		const send = h("button", {
			class: "net-btn net-primary net-msg-send",
			type: "submit"
		}, "Send");
		const form = h("form", { class: "net-msg-form" }, [input, send]);
		const close = h("button", {
			class: "net-btn net-socket-close",
			type: "button"
		}, "Close connection");
		const controls = h("div", { class: "net-actions net-socket-controls" });
		let current = entry;
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			const sendFn = current.socket?.controls?.send;
			if (!sendFn || !input.value) return;
			try {
				sendFn(input.value);
				input.value = "";
			} catch (err) {
				input.setCustomValidity(err instanceof Error ? err.message : String(err));
				input.reportValidity();
				input.setCustomValidity("");
			}
		});
		close.addEventListener("click", () => current.socket?.controls?.close());
		if (entry.kind === "websocket") controls.appendChild(form);
		controls.appendChild(close);
		function update(next) {
			current = next;
			const socket = next.socket;
			const scroller = options.scroller;
			const pinned = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
			generalHolder.replaceChildren(options.general(next));
			const open = !!socket.controls;
			controls.hidden = !open;
			input.disabled = !open;
			send.disabled = !open;
			close.disabled = !open;
			const kept = socket.messages.length;
			summary.textContent = socket.total === kept ? `Messages (${kept})` : `Messages (the last ${kept} of ${socket.total})`;
			list.replaceChildren(...kept ? socket.messages.map(messageRow) : [h("div", { class: "net-note" }, "No messages yet.")]);
			if (pinned) scroller.scrollTop = scroller.scrollHeight;
		}
		const root = h("div", { class: "net-socket" }, [
			generalHolder,
			controls,
			messages
		]);
		update(entry);
		return {
			id: entry.id,
			root,
			update
		};
	}
	// src/tools/network/styles.ts
	/** Styles for the network tool (added to the wrapper's shadow root). */
	var CSS = `
  .net { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .net-toolbar {
    flex: none; display: flex; gap: 6px; align-items: center; padding: 6px 8px;
    border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none;
  }
  .net-toolbar::-webkit-scrollbar { display: none; }
  .net-filter {
    flex: 1 0 120px; min-width: 0; height: 32px; padding: 0 10px; border-radius: 16px;
    border: 1px solid var(--border); background: var(--bg2); color: var(--fg);
    font: 16px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .net-chip, .net-btn {
    flex: none; height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--border);
    background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px;
  }
  .net-chip[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  .net-summary { flex: none; padding: 4px 10px; font-size: 11px; color: var(--muted); border-bottom: 1px solid var(--bg3); }
  .net-list {
    flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
    font-family: var(--mono); font-size: 12px;
  }
  .net-empty, .net-off { padding: 16px; color: var(--muted); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 13px; }
  .net-row {
    display: grid; grid-template-columns: auto auto 1fr auto; gap: 2px 8px; align-items: baseline;
    padding: 6px 10px; border-bottom: 1px solid var(--bg3); cursor: pointer; min-height: 44px;
  }
  .net-row.filtered { display: none; }
  .net-row.failed { background: var(--err-bg); color: var(--err-fg); border-bottom-color: var(--err-border); }
  .net-row.pending { color: var(--muted); }
  .net-status { font-weight: 600; font-variant-numeric: tabular-nums; }
  .net-method { color: var(--c-kw); }
  .net-row.failed .net-method { color: inherit; }
  .net-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .net-time { text-align: right; font-variant-numeric: tabular-nums; }
  .net-loc {
    grid-column: 1 / 4; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    color: var(--muted); font-size: 11px;
  }
  .net-size { text-align: right; color: var(--muted); font-size: 11px; white-space: nowrap; }
  .net-row.failed .net-loc, .net-row.failed .net-size { color: inherit; opacity: .8; }

  .net-detail { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .net-detail-head {
    position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 6px 8px;
    background: var(--bg); border-bottom: 1px solid var(--border);
  }
  .net-detail-title { flex: 1; min-width: 0; font-family: var(--mono); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .net-section { border-bottom: 1px solid var(--border); padding-bottom: 6px; }
  .net-section-title {
    display: flex; justify-content: space-between; align-items: center;
    padding: 8px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: .03em; text-transform: uppercase; color: var(--muted);
  }
  .net-msg-form { display: flex; gap: 6px; flex: 1 1 100%; }
  .net-msg-form .net-input { flex: 1; min-width: 0; height: 32px; padding: 0 8px; }
  .net-msgs { font-family: var(--mono); font-size: 12px; }
  .net-msg { display: flex; gap: 6px; padding: 4px 10px; border-top: 1px solid var(--bg3); cursor: pointer; }
  .net-msg-dir { flex: none; width: 12px; font-weight: 700; }
  .net-msg.sent .net-msg-dir { color: var(--c-str); }
  .net-msg.received .net-msg-dir { color: var(--info-fg); }
  .net-msg-body { flex: 1; min-width: 0; }
  .net-msg-meta { display: flex; gap: 8px; color: var(--muted); font-size: 11px; }
  .net-msg-event { color: var(--c-key); }
  .net-msg-text {
    margin: 2px 0 0; white-space: pre-wrap; word-break: break-all; font: inherit;
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  }
  .net-msg.expanded .net-msg-text { display: block; }
  .net-msg-binary { color: var(--muted); font-style: italic; }
  .net-actions { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 10px; align-items: center; }
  .net-actions .net-note { flex-basis: 100%; padding: 0; }
  .net-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  .net-btn:disabled { opacity: .45; cursor: default; }
  .net-edit { display: flex; flex-direction: column; gap: 10px; padding: 10px; }
  .net-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
  .net-input {
    width: 100%; box-sizing: border-box; border: 1px solid var(--border); border-radius: 6px; background: var(--bg2);
    color: var(--fg); padding: 6px 8px; font: 16px/1.35 var(--mono);
  }
  .net-textarea { resize: vertical; }
  .net-edit .net-actions, .net-edit .net-note { padding: 0; }
  .net-section-title .net-btn { height: 26px; padding: 0 10px; text-transform: none; letter-spacing: 0; font-weight: 400; }
  .net-kv {
    display: flex; gap: 8px; padding: 3px 10px; font-family: var(--mono); font-size: 12px; word-break: break-all; align-items: baseline;
  }
  .net-kv .k { flex: none; width: 34%; color: var(--c-key); word-break: break-word; }
  .net-kv .v { flex: 1; min-width: 0; }
  .net-note { padding: 3px 10px; font-size: 12px; color: var(--muted); }
  .net-error { color: var(--err-fg); }
  .net-pre {
    margin: 0; padding: 6px 10px; font: 12px/1.45 var(--mono); white-space: pre-wrap; word-break: break-word;
  }
  .net-tree { padding: 2px 6px; font-family: var(--mono); font-size: 12px; }
`;
	var KINDS = [
		{
			id: "all",
			label: "All"
		},
		{
			id: "fetch",
			label: "Fetch/XHR"
		},
		{
			id: "doc",
			label: "Doc"
		},
		{
			id: "js",
			label: "JS"
		},
		{
			id: "css",
			label: "CSS"
		},
		{
			id: "img",
			label: "Img"
		},
		{
			id: "font",
			label: "Font"
		},
		{
			id: "media",
			label: "Media"
		},
		{
			id: "ws",
			label: "WS"
		},
		{
			id: "other",
			label: "Other"
		},
		{
			id: "failed",
			label: "Failed"
		}
	];
	var TYPE_NAMES = {
		fetch: "fetch",
		xhr: "XMLHttpRequest",
		resource: "Loaded by the page",
		document: "The page itself",
		websocket: "WebSocket",
		eventsource: "EventSource"
	};
	var PHASE_NAMES = {
		redirect: "Redirects",
		dns: "DNS lookup",
		connect: "Connecting",
		tls: "TLS",
		waiting: "Waiting for the server",
		download: "Downloading"
	};
	var PLAIN_INPUT = {
		autocapitalize: "off",
		autocorrect: "off",
		autocomplete: "off",
		spellcheck: "false"
	};
	/** Builds the network UI into container and renders requests as they are logged. */
	function createNetworkView(container, ctx, log, options = {}) {
		const getFetch = options.fetch ?? (() => window.fetch.bind(window));
		const { ui } = ctx;
		ui.addStyle(CSS, "tool:network");
		const root = h("div", { class: "net" });
		container.appendChild(root);
		if (!log) {
			root.appendChild(h("div", { class: "net-off" }, "Network capture is off. Add \"network\" to the otg.tools parameter in the page URL, so requests are captured from the moment the page starts."));
			return {
				open() {},
				back() {},
				destroy() {}
			};
		}
		const requests = log;
		let kind = "all";
		let text = "";
		let clearedThrough = 0;
		let openId = null;
		let editing = false;
		let socketDetail = null;
		let socketTimer = 0;
		const rows = /* @__PURE__ */ new Map();
		const entries = /* @__PURE__ */ new Map();
		const rawBodies = /* @__PURE__ */ new Set();
		const filterInput = h("input", {
			class: "net-filter",
			type: "search",
			placeholder: "Filter URLs",
			"aria-label": "Filter requests",
			...PLAIN_INPUT
		});
		filterInput.addEventListener("input", () => {
			text = filterInput.value.trim().toLowerCase();
			applyFilters();
		});
		const chips = KINDS.map((entry) => h("button", {
			class: "net-chip",
			type: "button",
			"data-kind": entry.id,
			"aria-pressed": String(entry.id === kind),
			onclick: () => {
				kind = entry.id;
				for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset.kind === kind));
				applyFilters();
			}
		}, entry.label));
		const clear = h("button", {
			class: "net-btn net-clear",
			type: "button",
			onclick: () => clearAll()
		}, "Clear");
		const toolbar = h("div", { class: "net-toolbar" }, [
			filterInput,
			...chips,
			clear
		]);
		const summary = h("div", {
			class: "net-summary",
			role: "status"
		});
		const empty = h("div", { class: "net-empty" }, "No requests yet. Requests and the files the page loads show up here.");
		const list = h("div", { class: "net-list" }, [empty]);
		const listView = h("div", {
			class: "net",
			"data-view": "list"
		}, [
			toolbar,
			summary,
			list
		]);
		const detail = h("div", {
			class: "net-detail",
			"data-view": "detail",
			hidden: true
		});
		root.append(listView, detail);
		list.addEventListener("click", (event) => {
			const row = event.target.closest(".net-row");
			if (row) open(Number(row.dataset.id));
		});
		function matches(entry) {
			if (kind === "failed" ? !isFailed(entry) : kind !== "all" && categoryOf(entry) !== kind) return false;
			return !text || entry.url.toLowerCase().includes(text);
		}
		function sizeLabel(entry) {
			if (entry.socket) return entry.socket.total + (entry.socket.total === 1 ? " message · " : " messages · ");
			const size = entry.responseBody?.size;
			const cached = isCached(entry);
			return (size != null ? formatBytes(size) + " · " : "") + (cached ? "cache · " : "");
		}
		function buildRow(entry) {
			const { name, location } = splitUrl(entry.url);
			const row = h("div", {
				class: "net-row " + (isFailed(entry) ? "failed" : entry.state === "pending" ? "pending" : "done"),
				"data-id": String(entry.id),
				role: "button",
				tabindex: "0"
			}, [
				span("net-status", statusLabel(entry)),
				span("net-method", entry.method),
				span("net-name", name),
				span("net-time", formatDuration(durationOf(entry))),
				span("net-loc", location),
				span("net-size", sizeLabel(entry) + typeLabel(entry))
			]);
			row.title = entry.url;
			row.classList.toggle("filtered", !matches(entry));
			return row;
		}
		/** Resource loads are reported when they finish, so new rows go in order of when they started. */
		function insertRow(row, entry) {
			let before = null;
			for (let other = list.lastElementChild; other?.classList.contains("net-row"); other = other.previousElementSibling) {
				if (entries.get(Number(other.dataset.id)).start <= entry.start) break;
				before = other;
			}
			list.insertBefore(row, before);
		}
		function render(entry) {
			if (entry.id <= clearedThrough) return;
			const existing = rows.get(entry.id);
			const row = buildRow(entry);
			if (existing) existing.replaceWith(row);
			else {
				insertRow(row, entry);
				entries.set(entry.id, entry);
			}
			rows.set(entry.id, row);
			for (const [id, old] of rows) {
				if (rows.size <= 500) break;
				old.remove();
				rows.delete(id);
				entries.delete(id);
			}
			empty.remove();
			updateSummary();
			if (openId === entry.id && !editing) {
				if (socketDetail?.id === entry.id) scheduleSocketUpdate();
				else renderDetail(entry);
			}
		}
		function applyFilters() {
			for (const [id, row] of rows) row.classList.toggle("filtered", !matches(entries.get(id)));
			updateSummary();
		}
		function updateSummary() {
			const all = Array.from(entries.values());
			const shown = all.filter(matches);
			const bytes = shown.reduce((sum, entry) => sum + (entry.responseBody?.size ?? 0), 0);
			const pending = shown.filter((entry) => entry.state === "pending").length;
			summary.textContent = (shown.length === all.length ? `${all.length}` : `${shown.length} of ${all.length}`) + ` request${all.length === 1 ? "" : "s"} · ${formatBytes(bytes)}` + (pending ? ` · ${pending} pending` : "");
		}
		function clearAll() {
			const all = requests.entries();
			clearedThrough = all.length ? all[all.length - 1].id : clearedThrough;
			for (const row of rows.values()) row.remove();
			rows.clear();
			entries.clear();
			list.appendChild(empty);
			updateSummary();
		}
		function section(title, children, action) {
			return h("div", { class: "net-section" }, [h("div", { class: "net-section-title" }, [span("", title), action ?? null]), ...children]);
		}
		function kv(key, value, cls = "") {
			return h("div", { class: "net-kv" + (cls ? " " + cls : "") }, [span("k", key), h("span", { class: "v" }, [value])]);
		}
		function note(textContent) {
			return h("div", { class: "net-note" }, textContent);
		}
		function headerRows(headers) {
			if (!headers || !headers.length) return [note("None")];
			return headers.map(([name, value]) => kv(name, value));
		}
		function bodySection(title, key, body) {
			const children = [];
			const info = [body.note, body.size != null ? formatBytes(body.size) : null].filter(Boolean).join(" · ");
			if (info) children.push(note(info));
			let toggle;
			if (body.text !== null) {
				const json = body.truncated ? { ok: false } : parseJson(body.text);
				const raw = rawBodies.has(key);
				if (json.ok) toggle = h("button", {
					class: "net-btn",
					type: "button",
					"aria-pressed": String(raw),
					onclick: () => {
						if (raw) rawBodies.delete(key);
						else rawBodies.add(key);
						renderDetail(entries.get(openId));
					}
				}, raw ? "Parsed" : "Raw");
				if (json.ok && !raw) children.push(h("div", { class: "net-tree" }, [ui.inspect(json.value, { expand: true })]));
				else children.push(h("pre", { class: "net-pre" }, body.text === "" ? "(empty)" : body.text));
				if (body.truncated) children.push(note("Only the first part of the body was kept."));
			}
			return section(title, children, toggle);
		}
		function statusText(entry) {
			if (entry.status !== void 0) return `${entry.status}${entry.statusText ? " " + entry.statusText : ""}`;
			if (entry.state !== "pending") return "–";
			return entry.socket ? "Connecting" : "Pending";
		}
		function closedText(closed) {
			return ([closed.code !== void 0 ? String(closed.code) : "", closed.reason ?? ""].filter(Boolean).join(" ") || "Closed") + (closed.clean === false ? " (not cleanly)" : "");
		}
		function generalSection(entry) {
			const socket = entry.socket;
			return section("General", [
				kv("URL", entry.url),
				entry.responseUrl ? kv("Final URL", entry.responseUrl) : null,
				socket ? null : kv("Method", entry.method),
				kv("Status", statusText(entry), isFailed(entry) ? "net-error" : ""),
				entry.error ? kv(entry.state === "aborted" ? "Aborted" : "Error", entry.error, "net-error") : null,
				socket?.closed ? kv("Closed", closedText(socket.closed)) : null,
				socket?.protocol ? kv("Protocol", socket.protocol) : null,
				kv("Type", TYPE_NAMES[entry.kind] + (entry.timing && entry.kind === "resource" ? " (" + entry.timing.initiator + ")" : "")),
				entry.contentType ? kv("Content type", entry.contentType) : null,
				kv("Started", new Date(entry.time).toLocaleTimeString()),
				entry.headersAt !== void 0 ? kv(socket ? "Connected after" : "Waiting", formatDuration(entry.headersAt - entry.start)) : null,
				entry.endAt !== void 0 ? kv(socket ? "Open for" : "Total", formatDuration(entry.endAt - (socket ? entry.headersAt ?? entry.start : entry.start))) : null,
				entry.responseBody?.size != null ? kv("Size", formatBytes(entry.responseBody.size)) : null
			]);
		}
		function timingSection(entry) {
			const timing = entry.timing;
			const phases = timing.phases;
			return section("Timing and size", [
				...phases ? Object.keys(PHASE_NAMES).filter((key) => phases[key] > 0 || key === "waiting" || key === "download").map((key) => kv(PHASE_NAMES[key], formatDuration(phases[key]))) : [note("The server doesn’t allow the timing breakdown to be read (no Timing-Allow-Origin header).")],
				timing.protocol ? kv("Protocol", timing.protocol) : null,
				kv("Transferred", isCached(entry) ? "From the cache" : formatBytes(timing.transferSize)),
				kv("Body", formatBytes(timing.encodedSize) + (timing.decodedSize !== timing.encodedSize ? " (" + formatBytes(timing.decodedSize) + " decoded)" : "")),
				note("Headers and bodies of files the page loads itself aren’t visible to scripts. Sizes are 0 for cross-origin files unless the server sends Timing-Allow-Origin.")
			]);
		}
		function replay(request) {
			const all = requests.entries();
			const lastId = all.length ? all[all.length - 1].id : 0;
			sendRequest(getFetch(), request);
			editing = false;
			const sent = requests.entries().find((e) => e.id > lastId && entries.has(e.id));
			if (sent) open(sent.id);
			else if (openId !== null) renderDetail(entries.get(openId));
		}
		function replayActions(entry) {
			const problem = replayProblem(entry);
			const again = h("button", {
				class: "net-btn net-primary net-replay",
				type: "button",
				onclick: () => replay(requestOf(entry))
			}, "Replay");
			again.disabled = !!problem;
			return h("div", { class: "net-actions" }, [
				again,
				h("button", {
					class: "net-btn net-edit-btn",
					type: "button",
					onclick: () => {
						editing = true;
						detail.textContent = "";
						detail.appendChild(h("div", { class: "net-detail-head" }, [h("span", { class: "net-detail-title" }, "Edit and resend")]));
						detail.appendChild(editForm({
							request: requestOf(entry),
							onSend: replay,
							onCancel: () => {
								editing = false;
								renderDetail(entries.get(openId) ?? entry);
							}
						}));
						detail.scrollTop = 0;
					}
				}, "Edit and resend"),
				problem ? h("div", { class: "net-note net-replay-note" }, problem) : null
			]);
		}
		/** Messages can arrive quickly, so a connection's page redraws at most every SOCKET_REDRAW ms. */
		function scheduleSocketUpdate() {
			if (socketTimer) return;
			socketTimer = window.setTimeout(() => {
				socketTimer = 0;
				const entry = openId === null ? void 0 : entries.get(openId);
				if (entry && socketDetail?.id === entry.id && !editing) socketDetail.update(entry);
			}, 150);
		}
		function renderDetail(entry) {
			const scroll = detail.scrollTop;
			detail.textContent = "";
			socketDetail = null;
			const back = h("button", {
				class: "net-btn net-back",
				type: "button",
				onclick: () => showList()
			}, "‹ Requests");
			detail.appendChild(h("div", { class: "net-detail-head" }, [back, h("span", { class: "net-detail-title" }, entry.method + " " + splitUrl(entry.url).name)]));
			if (entry.kind === "fetch" || entry.kind === "xhr") detail.appendChild(replayActions(entry));
			if (entry.socket) {
				socketDetail = createSocketDetail(entry, {
					general: generalSection,
					scroller: detail
				});
				detail.appendChild(socketDetail.root);
				detail.scrollTop = scroll;
				return;
			}
			detail.appendChild(generalSection(entry));
			if (entry.timing) {
				detail.appendChild(timingSection(entry));
				detail.scrollTop = scroll;
				return;
			}
			detail.appendChild(section("Request headers", [...headerRows(entry.requestHeaders), note("The browser also sends headers that pages cannot see, such as cookies and the user agent.")]));
			if (entry.requestBody) detail.appendChild(bodySection("Request body", entry.id + ":request", entry.requestBody));
			if (entry.responseHeaders) {
				let crossOrigin = false;
				try {
					crossOrigin = new URL(entry.url).origin !== new URL(window.location.href).origin;
				} catch {}
				detail.appendChild(section("Response headers", [...headerRows(entry.responseHeaders), crossOrigin ? note("Cross-origin responses only show the headers the server exposes to the page.") : null]));
			}
			if (entry.responseBody) detail.appendChild(bodySection("Response body", entry.id + ":response", entry.responseBody));
			detail.scrollTop = scroll;
		}
		function open(id) {
			const entry = entries.get(id);
			if (!entry) return;
			openId = id;
			renderDetail(entry);
			detail.scrollTop = 0;
			listView.hidden = true;
			detail.hidden = false;
		}
		function showList() {
			openId = null;
			editing = false;
			socketDetail = null;
			detail.hidden = true;
			detail.textContent = "";
			listView.hidden = false;
		}
		for (const entry of requests.entries()) render(entry);
		updateSummary();
		const unsubscribe = requests.subscribe(render);
		return {
			open,
			back: showList,
			destroy() {
				unsubscribe();
				window.clearTimeout(socketTimer);
			}
		};
	}
	// src/tools/network/index.ts
	/*!
	* OnTheGo tool: Network. Lists fetch and XMLHttpRequest requests, including
	* those made before this file loaded, with headers, bodies, and timing.
	*/
	var otg = window.OnTheGo;
	if (!otg || !otg.__bootstrapped) console.warn("[OnTheGo] tools/network.js needs bootstrap.js to run first.");
	else {
		const log = otg.network;
		otg.register({
			id: "network",
			title: "Network",
			mount(container, ctx) {
				createNetworkView(container, ctx, log);
			}
		});
	}
})();
