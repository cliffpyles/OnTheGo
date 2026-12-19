(function() {
	// src/tools/network/preserve.ts
	var STORAGE_KEY = "onthego:network:preserved";
	/** Bodies longer than this many characters are cut when preserved. */
	var PRESERVED_BODY_LIMIT = 16384;
	/** A copy of body that fits in storage. */
	function shortBody(body) {
		if (!body || body.text === null || body.text.length <= 16384) return body;
		return {
			...body,
			text: body.text.slice(0, PRESERVED_BODY_LIMIT),
			truncated: true
		};
	}
	/** A JSON-safe, size-limited copy of entry, without live controls. */
	function toPreserved(entry) {
		const copy = {
			...entry,
			requestBody: shortBody(entry.requestBody),
			responseBody: shortBody(entry.responseBody)
		};
		if (entry.socket) {
			const { controls: _controls, ...socket } = entry.socket;
			copy.socket = {
				...socket,
				messages: socket.messages.slice(-50)
			};
		}
		if (copy.state === "pending") copy.state = "aborted";
		return copy;
	}
	/** Drops the oldest requests beyond the limit, and pages left with no requests after them. */
	function trimItems(items, limit = 300) {
		let count = items.filter((item) => item.kind === "entry").length;
		const out = items.slice();
		while (count > limit) {
			out.splice(out.findIndex((item) => item.kind === "entry"), 1);
			count--;
		}
		return out.filter((item, i) => item.kind === "entry" || out[i + 1]?.kind === "entry");
	}
	function isItem(value) {
		if (value === null || typeof value !== "object") return false;
		const item = value;
		if (item.kind === "page") return typeof item.url === "string" && typeof item.timeOrigin === "number";
		return item.kind === "entry" && typeof item.entry?.url === "string" && typeof item.entry.start === "number";
	}
	/** Reads (and removes) what the previous page saved, and saves this page's requests on request. */
	function createNetworkPreservation(options) {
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
		const raw = store()?.getItem("onthego:network:preserved") ?? null;
		store()?.removeItem(STORAGE_KEY);
		if (on && raw) try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) previous = parsed.filter(isItem);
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
			previous: () => previous.slice(),
			clear(throughId) {
				previous = [];
				clearedThrough = Math.max(clearedThrough, throughId);
				store()?.removeItem(STORAGE_KEY);
			},
			discardSaved() {
				store()?.removeItem(STORAGE_KEY);
			},
			save(entries) {
				if (!on) return;
				let items = trimItems([
					...previous,
					{
						kind: "page",
						url: options.url,
						time: Math.round(options.timeOrigin),
						timeOrigin: options.timeOrigin
					},
					...entries.filter((entry) => entry.id > clearedThrough).map((entry) => ({
						kind: "entry",
						entry: toPreserved(entry)
					}))
				]);
				for (let limit = 300; limit >= 10; limit = Math.floor(limit / 2)) try {
					store()?.setItem(STORAGE_KEY, JSON.stringify(items));
					return;
				} catch {
					items = trimItems(items, Math.floor(limit / 2));
				}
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
	/** A time of day to the millisecond, 24-hour: "14:03:09.042". */
	function clockTime(ms) {
		const d = new Date(ms);
		const pad = (n, width = 2) => String(n).padStart(width, "0");
		return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()) + "." + pad(d.getMilliseconds(), 3);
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
	// src/shared/icons.ts
	/**
	* Icon buttons shared by the tools, in the style of desktop DevTools
	* toolbars. Each icon is the inside of a 24×24 stroked SVG; they are drawn
	* for OnTheGo. Every icon button carries an aria-label and a title, so
	* screen readers and long-press tooltips still say what it does.
	*/
	var ICON_CLEAR = "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"/>";
	var ICON_PRESERVE = "<path d=\"M9 3.5h6l-1 5.5 3.5 4h-11L10 9z\"/><line x1=\"12\" y1=\"13\" x2=\"12\" y2=\"20.5\"/>";
	var ICON_BACK = "<polyline points=\"15 5 8 12 15 19\"/>";
	var ICON_REPLAY = "<path d=\"M4.5 12a7.5 7.5 0 1 0 2.2-5.3\"/><polyline points=\"4.5 4 4.5 9 9.5 9\"/><polygon points=\"10.5 9.5 15 12 10.5 14.5\" fill=\"currentColor\"/>";
	var ICON_EDIT = "<path d=\"M4 20h4L19 9l-4-4L4 16z\"/><line x1=\"13\" y1=\"7\" x2=\"17\" y2=\"11\"/>";
	var ICON_STOP = "<rect x=\"6.5\" y=\"6.5\" width=\"11\" height=\"11\" rx=\"1.5\"/>";
	var ICON_TIMELINE = "<line x1=\"3.5\" y1=\"6\" x2=\"11\" y2=\"6\"/><line x1=\"7.5\" y1=\"11\" x2=\"16.5\" y2=\"11\"/><line x1=\"12\" y1=\"16\" x2=\"20.5\" y2=\"16\"/><line x1=\"3.5\" y1=\"20.5\" x2=\"20.5\" y2=\"20.5\" stroke-width=\"1.2\"/>";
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
		const close = iconButton(ICON_STOP, "Close the connection", {
			className: "net-socket-close otg-ib-danger",
			text: "Close connection"
		});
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
  .net-toolbar { gap: 4px; padding: 4px 6px; }
  .net-summary {
    flex: none; display: flex; align-items: center; min-height: 24px; padding: 2px 10px; font-size: 11px; color: var(--muted);
    border-bottom: 1px solid var(--bg3);
  }
  .net-range-text { color: var(--accent); font-variant-numeric: tabular-nums; }
  .net-range-clear { height: 22px; min-width: 22px; padding: 0 2px; margin-left: 4px; }
  .net-range-clear .otg-icon { width: 14px; height: 14px; }

  /* Timeline overview */
  .net-tl {
    flex: none; position: relative; height: 64px; border-bottom: 1px solid var(--border); background: var(--bg);
    touch-action: none; user-select: none; -webkit-user-select: none; cursor: crosshair; overflow: hidden;
  }
  .net-tl-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .net-tl-labels { position: absolute; left: 0; right: 0; top: 0; height: 16px; pointer-events: none; }
  .net-tl-label {
    position: absolute; top: 1px; padding-left: 3px; font-size: 10px; line-height: 14px; color: var(--muted);
    white-space: nowrap; font-variant-numeric: tabular-nums;
  }
  .net-tl-dim { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--bg) 65%, transparent); pointer-events: none; }
  .net-tl-dim.left { left: 0; }
  .net-tl-dim.right { right: 0; }
  .net-tl-sel {
    position: absolute; top: 0; bottom: 0; pointer-events: none;
    background: color-mix(in srgb, var(--accent) 10%, transparent);
    border-left: 2px solid var(--accent); border-right: 2px solid var(--accent);
  }
  .net-tl-edge {
    position: absolute; top: 50%; width: 8px; height: 22px; margin-top: -11px; border-radius: 4px; background: var(--accent);
  }
  .net-tl-edge.left { left: -5px; }
  .net-tl-edge.right { right: -5px; }

  /* Each row's bar on the same axis (--t0 and --span on the list, --s, --e and --w on the row) */
  .net-wf { grid-column: 1 / -1; position: relative; height: 4px; margin-top: 3px; border-radius: 2px; background: var(--bg2); overflow: hidden; }
  .net-wf-bar {
    position: absolute; top: 0; bottom: 0; min-width: 2px; border-radius: 2px;
    left: calc((var(--s) - var(--t0)) / var(--span) * 100%);
    width: calc((var(--e) - var(--s)) / var(--span) * 100%);
    background: linear-gradient(to right, color-mix(in srgb, var(--wf) 40%, transparent) var(--w), var(--wf) var(--w));
  }
  .net-row { --wf: #94a3b8; }
  .net-row.cat-fetch { --wf: #c99a00; }
  .net-row.cat-doc { --wf: #3b82f6; }
  .net-row.cat-js { --wf: #e8912d; }
  .net-row.cat-css { --wf: #a855f7; }
  .net-row.cat-img { --wf: #22a06b; }
  .net-row.cat-font { --wf: #db2777; }
  .net-row.cat-media { --wf: #0d9488; }
  .net-row.cat-ws { --wf: #64748b; }
  .net-row.failed { --wf: #e5484d; }
  .net-row.pending .net-wf-bar { animation: net-pulse 1.2s ease-in-out infinite; }
  @keyframes net-pulse { 50% { opacity: .55; } }
  @media (prefers-reduced-motion: reduce) { .net-row.pending .net-wf-bar { animation: none; } }
  .net-row.preserved { opacity: .8; }

  .net-nav {
    display: flex; gap: 6px; align-items: baseline; padding: 6px 10px; border-bottom: 1px solid var(--bg3);
    background: var(--bg2); color: var(--info-fg); font-size: 11px;
  }
  .net-nav-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .net-nav-time { flex: none; color: var(--muted); }
  .net-detail-head .otg-ib { margin: -4px 0; }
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
	var LABEL_HEIGHT = 16;
	var BAR = 3;
	/** The shortest axis, so a few quick requests don't fill it edge to edge. */
	var MIN_SPAN = 1e3;
	/** The narrowest range that can be chosen, in px. */
	var MIN_RANGE_PX = 8;
	/** How close to a range edge a touch grabs the edge, in px. */
	var EDGE_PX = 18;
	var DRAG_PX = 4;
	var CATEGORY_COLORS = {
		fetch: "#c99a00",
		doc: "#3b82f6",
		js: "#e8912d",
		css: "#a855f7",
		img: "#22a06b",
		font: "#db2777",
		media: "#0d9488",
		ws: "#64748b",
		other: "#94a3b8"
	};
	var FAILED_COLOR = "#e5484d";
	/** A round step between ticks: 1, 2 or 5 times a power of ten, giving at most maxTicks ticks. */
	function niceStep(span, maxTicks) {
		const raw = span / Math.max(1, maxTicks);
		const power = 10 ** Math.floor(Math.log10(raw));
		for (const m of [
			1,
			2,
			5
		]) if (m * power >= raw) return m * power;
		return 10 * power;
	}
	/** Tick times inside range, about minSpacing px apart. */
	function tickTimes(range, width, minSpacing = 72) {
		const span = range.end - range.start;
		if (!(span > 0) || width <= 0) return {
			step: 0,
			times: []
		};
		const step = niceStep(span, Math.max(1, Math.floor(width / minSpacing)));
		const times = [];
		for (let t = Math.ceil(range.start / step) * step; t <= range.end && times.length < 100; t += step) times.push(t);
		return {
			step,
			times
		};
	}
	/** "250 ms", "1.5 s", "2 s", "−3 s" */
	function tickLabel(time, step) {
		const sign = time < 0 ? "−" : "";
		const value = Math.abs(time);
		if (step < 1e3) return sign + Math.round(value) + " ms";
		return sign + Number((value / 1e3).toFixed(1)) + " s";
	}
	/** Puts each span in the first lane free at its start, so bars don't overlap; when lanes run out, in the one that frees up first. */
	function packLanes(spans, lanes) {
		const order = spans.map((_, i) => i).sort((a, b) => spans[a].start - spans[b].start);
		const ends = [];
		const out = new Array(spans.length).fill(0);
		for (const i of order) {
			const span = spans[i];
			let lane = ends.findIndex((end) => end <= span.start);
			if (lane < 0 && ends.length < lanes) lane = ends.length;
			if (lane < 0) lane = ends.indexOf(Math.min(...ends));
			ends[lane] = span.end;
			out[i] = lane;
		}
		return out;
	}
	/** The whole axis: from the earliest start (or page start) to just past the latest end. */
	function fullRange(spans) {
		let start = 0;
		let end = 0;
		for (const span of spans) {
			start = Math.min(start, span.start);
			end = Math.max(end, span.end);
		}
		end = Math.max(end, start + MIN_SPAN);
		return {
			start,
			end: end + (end - start) * .03
		};
	}
	function overlaps(span, range) {
		return span.start <= range.end && span.end >= range.start;
	}
	function createTimeline(options) {
		const canvas = h("canvas", {
			class: "net-tl-canvas",
			"aria-hidden": "true"
		});
		const labels = h("div", {
			class: "net-tl-labels",
			"aria-hidden": "true"
		});
		const dimLeft = h("div", { class: "net-tl-dim left" });
		const dimRight = h("div", { class: "net-tl-dim right" });
		const selection = h("div", { class: "net-tl-sel" }, [h("span", { class: "net-tl-edge left" }), h("span", { class: "net-tl-edge right" })]);
		const root = h("div", {
			class: "net-tl",
			role: "group",
			"aria-label": "Timeline. Drag across it to show only the requests in a time range."
		}, [
			canvas,
			labels,
			dimLeft,
			dimRight,
			selection
		]);
		let full = {
			start: 0,
			end: MIN_SPAN
		};
		let range = null;
		function place() {
			const shown = !!range;
			for (const el of [
				dimLeft,
				dimRight,
				selection
			]) el.hidden = !shown;
			if (!range) return;
			const span = full.end - full.start;
			const left = Math.max(0, (range.start - full.start) / span) * 100;
			const right = Math.min(1, (range.end - full.start) / span) * 100;
			dimLeft.style.width = left + "%";
			dimRight.style.left = right + "%";
			selection.style.left = left + "%";
			selection.style.width = Math.max(0, right - left) + "%";
		}
		function color(name, fallback) {
			return getComputedStyle(root).getPropertyValue(name).trim() || fallback;
		}
		function draw(spans, axis, markers = []) {
			full = axis;
			const width = root.clientWidth;
			const dpr = window.devicePixelRatio || 1;
			canvas.width = Math.max(1, Math.round(width * dpr));
			canvas.height = Math.round(64 * dpr);
			const ctx = canvas.getContext("2d");
			const span = axis.end - axis.start;
			const x = (t) => (t - axis.start) / span * width;
			const { step, times } = tickTimes(axis, width);
			labels.replaceChildren(...times.map((t) => {
				const label = h("span", { class: "net-tl-label" }, tickLabel(t, step));
				label.style.left = x(t) / Math.max(1, width) * 100 + "%";
				return label;
			}));
			if (!ctx) return;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, width, 64);
			ctx.fillStyle = color("--border", "#d5d9e0");
			for (const t of times) ctx.fillRect(Math.round(x(t)), 0, 1, 64);
			const laneOf = packLanes(spans, Math.max(1, Math.floor(11.5)));
			spans.forEach((item, i) => {
				const y = LABEL_HEIGHT + laneOf[i] * 4;
				const fill = item.failed ? FAILED_COLOR : CATEGORY_COLORS[item.category];
				const left = x(item.start);
				const headers = item.headers !== void 0 ? Math.min(Math.max(item.headers, item.start), item.end) : item.start;
				ctx.globalAlpha = .4;
				ctx.fillStyle = fill;
				ctx.fillRect(left, y, Math.max(0, x(headers) - left), BAR);
				ctx.globalAlpha = 1;
				ctx.fillRect(x(headers), y, Math.max(1.5, x(item.end) - x(headers)), BAR);
			});
			for (const marker of markers) {
				ctx.fillStyle = marker.color;
				ctx.fillRect(Math.round(x(marker.time)), 14, 1.5, 64);
			}
			place();
		}
		function setRange(next, notify = false) {
			range = next;
			place();
			if (notify) options.onRange(range);
		}
		root.addEventListener("pointerdown", (event) => {
			if (event.button !== 0) return;
			event.preventDefault();
			try {
				root.setPointerCapture(event.pointerId);
			} catch {}
			const box = root.getBoundingClientRect();
			const width = Math.max(1, box.width);
			const span = full.end - full.start;
			const timeAt = (clientX) => full.start + Math.min(Math.max(clientX - box.left, 0), width) / width * span;
			const xOf = (t) => box.left + (t - full.start) / span * width;
			const startX = event.clientX;
			const before = range;
			let mode = "new";
			if (before) {
				const left = xOf(before.start);
				const right = xOf(before.end);
				if (Math.abs(startX - left) <= EDGE_PX && Math.abs(startX - left) <= Math.abs(startX - right)) mode = "left";
				else if (Math.abs(startX - right) <= EDGE_PX) mode = "right";
				else if (startX > left && startX < right) mode = "move";
			}
			let dragged = false;
			const minSpan = MIN_RANGE_PX / width * span;
			const move = (e) => {
				if (!dragged && Math.abs(e.clientX - startX) < DRAG_PX) return;
				dragged = true;
				const t = timeAt(e.clientX);
				let next;
				if (mode === "new" || !before) {
					const anchor = timeAt(startX);
					next = {
						start: Math.min(anchor, t),
						end: Math.max(anchor, t)
					};
				} else if (mode === "move") {
					const length = before.end - before.start;
					const shift = Math.min(Math.max(t - timeAt(startX), full.start - before.start), full.end - before.end);
					next = {
						start: before.start + shift,
						end: before.start + shift + length
					};
				} else if (mode === "left") next = {
					start: Math.min(t, before.end - minSpan),
					end: before.end
				};
				else next = {
					start: before.start,
					end: Math.max(t, before.start + minSpan)
				};
				if (next.end - next.start < minSpan) next = {
					start: next.start,
					end: next.start + minSpan
				};
				setRange(next, true);
			};
			const end = () => {
				root.removeEventListener("pointermove", move);
				root.removeEventListener("pointerup", end);
				root.removeEventListener("pointercancel", end);
				if (!dragged && before && mode === "new") setRange(null, true);
			};
			root.addEventListener("pointermove", move);
			root.addEventListener("pointerup", end);
			root.addEventListener("pointercancel", end);
		});
		place();
		return {
			root,
			draw,
			range: () => range,
			setRange: (next) => setRange(next)
		};
	}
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
	/** Where a request sits on this page's clock, for the timeline and the row bars. */
	function spanOf(entry, now) {
		return {
			start: entry.start,
			headers: entry.headersAt,
			end: Math.max(entry.start, entry.endAt ?? now),
			category: categoryOf(entry),
			failed: isFailed(entry)
		};
	}
	/** A copy of a request from an earlier page, with its times moved onto this page's clock. */
	function shiftEntry(entry, id, offset) {
		const move = (t) => t === void 0 ? void 0 : t + offset;
		return {
			...entry,
			id,
			start: entry.start + offset,
			headersAt: move(entry.headersAt),
			endAt: move(entry.endAt)
		};
	}
	/** DOMContentLoaded and load, as markers on the timeline. */
	function pageMarkers(perf) {
		try {
			const nav = perf?.getEntriesByType("navigation")[0];
			if (!nav) return [];
			const out = [];
			if (nav.domContentLoadedEventEnd > 0) out.push({
				time: nav.domContentLoadedEventEnd,
				color: "#3b82f6",
				label: "DOMContentLoaded"
			});
			if (nav.loadEventEnd > 0) out.push({
				time: nav.loadEventEnd,
				color: "#e5484d",
				label: "Load"
			});
			return out;
		} catch {
			return [];
		}
	}
	/** Builds the network UI into container and renders requests as they are logged. */
	function createNetworkView(container, ctx, log, options = {}) {
		const getFetch = options.fetch ?? (() => window.fetch.bind(window));
		const now = options.now ?? (() => performance.now());
		const { ui, settings } = ctx;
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
		let range = null;
		let full = fullRange([]);
		let frame = 0;
		let tickTimer = 0;
		const preservation = options.preservation;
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
		const clear = iconButton(ICON_CLEAR, "Clear requests", {
			className: "net-clear",
			onClick: () => clearAll()
		});
		const preserve = preservation ? iconButton(ICON_PRESERVE, "Preserve log: keep requests when the page reloads or navigates", {
			className: "net-preserve",
			pressed: preservation.enabled(),
			onClick: () => {
				preservation.setEnabled(!preservation.enabled());
				setPressed(preserve, preservation.enabled());
			}
		}) : null;
		let showTimeline = settings.get("timeline", true) !== false;
		const timelineToggle = iconButton(ICON_TIMELINE, "Show the timeline", {
			className: "net-timeline-toggle",
			pressed: showTimeline,
			onClick: () => {
				showTimeline = !showTimeline;
				settings.set("timeline", showTimeline);
				setPressed(timelineToggle, showTimeline);
				timeline.root.hidden = !showTimeline;
				if (!showTimeline) setRange(null);
				scheduleTimeline();
			}
		});
		const toolbar = h("div", { class: "net-toolbar" }, [
			clear,
			preserve,
			timelineToggle,
			h("span", { class: "otg-sep" }),
			filterInput,
			...chips
		]);
		const timeline = createTimeline({ onRange: (next) => setRange(next) });
		timeline.root.hidden = !showTimeline;
		const summaryText = span("net-summary-text", "");
		const rangeText = span("net-range-text", "");
		const clearRange = iconButton(ICON_CLEAR, "Show all times", {
			className: "net-range-clear",
			onClick: () => setRange(null)
		});
		clearRange.hidden = true;
		const summary = h("div", {
			class: "net-summary",
			role: "status"
		}, [
			summaryText,
			rangeText,
			clearRange
		]);
		const empty = h("div", { class: "net-empty" }, "No requests yet. Requests and the files the page loads show up here.");
		const list = h("div", { class: "net-list" }, [empty]);
		const listView = h("div", {
			class: "net",
			"data-view": "list"
		}, [
			toolbar,
			timeline.root,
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
			if (range && !overlaps(spanOf(entry, now()), range)) return false;
			return !text || entry.url.toLowerCase().includes(text);
		}
		function setRange(next) {
			range = next;
			if (timeline.range() !== next) timeline.setRange(next);
			applyFilters();
			scheduleTimeline();
		}
		/** Positions a row's waterfall bar on the shared axis (set on the list as --t0 and --span). */
		function setRowTiming(row, entry) {
			const item = spanOf(entry, now());
			const headers = Math.min(Math.max(item.headers ?? item.start, item.start), item.end);
			row.style.setProperty("--s", String(item.start));
			row.style.setProperty("--e", String(item.end));
			row.style.setProperty("--w", (item.end > item.start ? (headers - item.start) / (item.end - item.start) * 100 : 0) + "%");
		}
		function scheduleTimeline() {
			if (frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				drawTimeline();
			});
		}
		function drawTimeline() {
			const time = now();
			const all = Array.from(entries.values());
			full = fullRange(all.map((entry) => spanOf(entry, time)));
			const shown = range ?? full;
			list.style.setProperty("--t0", String(shown.start));
			list.style.setProperty("--span", String(Math.max(1, shown.end - shown.start)));
			let live = false;
			for (const entry of all) {
				if (entry.endAt !== void 0) continue;
				live = true;
				const row = rows.get(entry.id);
				if (row) setRowTiming(row, entry);
			}
			if (showTimeline && !timeline.root.hidden) timeline.draw(all.filter(matchesIgnoringRange).map((entry) => spanOf(entry, time)), full, pageMarkers(performance));
			rangeText.textContent = range ? " · " + formatDuration(range.start) + " – " + formatDuration(range.end) : "";
			clearRange.hidden = !range;
			if (live && !tickTimer) tickTimer = window.setInterval(() => {
				if (Array.from(entries.values()).some((entry) => entry.endAt === void 0)) scheduleTimeline();
				else {
					window.clearInterval(tickTimer);
					tickTimer = 0;
				}
			}, 500);
		}
		function matchesIgnoringRange(entry) {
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
				class: "net-row " + (isFailed(entry) ? "failed" : entry.state === "pending" ? "pending" : "done") + " cat-" + categoryOf(entry) + (entry.id < 0 ? " preserved" : ""),
				"data-id": String(entry.id),
				role: "button",
				tabindex: "0"
			}, [
				span("net-status", statusLabel(entry)),
				span("net-method", entry.method),
				span("net-name", name),
				span("net-time", formatDuration(durationOf(entry))),
				span("net-loc", location),
				span("net-size", sizeLabel(entry) + typeLabel(entry)),
				h("div", {
					class: "net-wf",
					"aria-hidden": "true"
				}, [h("div", { class: "net-wf-bar" })])
			]);
			row.title = entry.url;
			setRowTiming(row, entry);
			row.classList.toggle("filtered", !matches(entry));
			return row;
		}
		/** Resource loads are reported when they finish, so new rows go in order of when they started. */
		function insertRow(row, entry) {
			let before = null;
			for (let other = list.lastElementChild; other?.classList.contains("net-row"); other = other.previousElementSibling) {
				if (other.dataset.id?.startsWith("-") && entry.id > 0) break;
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
			scheduleTimeline();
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
			summaryText.textContent = (shown.length === all.length ? `${all.length}` : `${shown.length} of ${all.length}`) + ` request${all.length === 1 ? "" : "s"} · ${formatBytes(bytes)}` + (pending ? ` · ${pending} pending` : "");
		}
		function clearAll() {
			const all = requests.entries();
			clearedThrough = all.length ? all[all.length - 1].id : clearedThrough;
			preservation?.clear(clearedThrough);
			for (const row of rows.values()) row.remove();
			for (const line of Array.from(list.querySelectorAll(".net-nav"))) line.remove();
			rows.clear();
			entries.clear();
			list.appendChild(empty);
			setRange(null);
			updateSummary();
		}
		/** A "Navigated to" line between pages when Preserve log is on. */
		function navigationLine(url, time) {
			return h("div", { class: "net-nav" }, [
				span("net-nav-icon", "↻"),
				span("net-nav-text", "Navigated to " + url),
				span("net-nav-time", new Date(time).toLocaleTimeString())
			]);
		}
		/** Requests kept from earlier pages go first, each page after its own line. */
		function renderPreserved() {
			const items = preservation?.previous() ?? [];
			if (!items.length) return;
			const origin = options.timeOrigin ?? performance.timeOrigin;
			let offset = 0;
			let id = 0;
			for (const item of items) {
				if (item.kind === "page") {
					offset = item.timeOrigin - origin;
					list.appendChild(navigationLine(item.url, item.time));
					continue;
				}
				const entry = shiftEntry(item.entry, --id, offset);
				const row = buildRow(entry);
				list.appendChild(row);
				rows.set(entry.id, row);
				entries.set(entry.id, entry);
			}
			list.appendChild(navigationLine(window.location.href, Math.round(origin)));
			empty.remove();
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
			const again = iconButton(ICON_REPLAY, "Replay the request", {
				className: "net-replay otg-ib-primary",
				text: "Replay",
				onClick: () => replay(requestOf(entry))
			});
			again.disabled = !!problem;
			return h("div", { class: "net-actions" }, [
				again,
				iconButton(ICON_EDIT, "Edit and resend", {
					className: "net-edit-btn",
					text: "Edit and resend",
					onClick: () => {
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
				}),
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
			const back = iconButton(ICON_BACK, "Back to the requests", {
				className: "net-back",
				onClick: () => showList()
			});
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
		renderPreserved();
		for (const entry of requests.entries()) render(entry);
		updateSummary();
		scheduleTimeline();
		const unsubscribe = requests.subscribe(render);
		return {
			open,
			back: showList,
			destroy() {
				unsubscribe();
				window.clearTimeout(socketTimer);
				window.clearInterval(tickTimer);
				cancelAnimationFrame(frame);
			}
		};
	}
	// src/tools/network/index.ts
	/*!
	* OnTheGo tool: Network. Lists fetch and XMLHttpRequest requests, the files
	* the page loads, and WebSocket and EventSource connections, including those
	* from before this file loaded, on a timeline. With "Preserve log" on, the
	* requests carry over reloads and navigations.
	*/
	var otg = window.OnTheGo;
	if (!otg || !otg.__bootstrapped) console.warn("[OnTheGo] tools/network.js needs bootstrap.js to run first.");
	else {
		const log = otg.network;
		let preservation;
		otg.register({
			id: "network",
			title: "Network",
			install(ctx) {
				if (!log) return;
				const keeper = createNetworkPreservation({
					storage: () => window.sessionStorage,
					settings: ctx.settings,
					url: location.href,
					timeOrigin: performance.timeOrigin
				});
				preservation = keeper;
				window.addEventListener("pagehide", () => keeper.save(log.entries()));
				window.addEventListener("pageshow", (event) => {
					if (event.persisted) keeper.discardSaved();
				});
			},
			mount(container, ctx) {
				createNetworkView(container, ctx, log, { preservation });
			}
		});
	}
})();
