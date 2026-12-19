(function() {
	/** The tools OnTheGo ships, in the order an empty `otg.tools` loads them. */
	var ALL_TOOLS = [
		"console",
		"elements",
		"network",
		"storage",
		"info"
	];
	var ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
	function absorb(target, params) {
		params.forEach((value, key) => {
			if (key.startsWith("otg.")) target[key.slice(4)] = value;
		});
	}
	/**
	* Reads `otg.*` parameters from the bootstrap script's own URL and from the
	* page URL. Values on the page URL win. Parameters without the prefix are
	* ignored, so unrelated query strings (cache busters, the page's own
	* parameters) never change OnTheGo's behavior.
	*/
	function readConfig(scriptSrc, pageSearch) {
		const config = {};
		if (scriptSrc) try {
			absorb(config, new URL(scriptSrc).searchParams);
		} catch {}
		absorb(config, new URLSearchParams(pageSearch));
		return config;
	}
	function withTrailingSlash(url) {
		return url.endsWith("/") ? url : url + "/";
	}
	/**
	* The URL other files are loaded relative to: the `base` parameter when
	* given, otherwise the directory the bootstrap script was loaded from.
	* Returns null when neither is available (bootstrap pasted inline).
	*/
	function resolveBase(config, scriptSrc, pageHref) {
		try {
			if (config.base) return withTrailingSlash(new URL(config.base, pageHref).href);
			if (scriptSrc) return new URL(".", scriptSrc).href;
		} catch {}
		return null;
	}
	/**
	* The URL of one file: `src.<name>` when given (resolved against the base,
	* or the page when there is no base), otherwise defaultPath under the base.
	*/
	function fileUrl(config, base, name, defaultPath, pageHref) {
		const override = config["src." + name];
		try {
			if (override) return new URL(override, base || pageHref).href;
			if (base) return new URL(defaultPath, base).href;
		} catch {}
		return null;
	}
	/**
	* Parses the `tools` parameter: comma-separated, lowercased, de-duplicated.
	* Returns null when the parameter is absent, which means OnTheGo stays off.
	* A parameter that lists no names (`otg.tools` or `otg.tools=`) means every
	* tool OnTheGo ships.
	*/
	function parseTools(value) {
		if (value == null) return null;
		const requested = value.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
		const ids = [];
		const invalid = [];
		for (const id of requested.length ? requested : ALL_TOOLS) if (!ID_PATTERN.test(id)) invalid.push(id);
		else if (!ids.includes(id)) ids.push(id);
		return {
			ids,
			invalid
		};
	}
	/**
	* Removes frames that belong to the given script path from a stack trace,
	* and a leading bare "Error" line left by `new Error().stack` in V8.
	*/
	function cleanStack(stack, selfPath) {
		if (!stack) return "";
		const lines = String(stack).split("\n");
		const kept = selfPath ? lines.filter((line) => !line.includes(selfPath)) : lines;
		if (kept.length && /^Error\s*$/.test(kept[0] ?? "")) kept.shift();
		return kept.join("\n").trim();
	}
	function createCapture(options = {}) {
		const limit = options.limit ?? 1e3;
		const selfPath = options.selfPath ?? "";
		const records = [];
		const listeners = [];
		let nextId = 1;
		let handling = 0;
		function add(input) {
			const record = {
				...input,
				id: nextId++,
				time: Date.now()
			};
			records.push(record);
			if (records.length > limit) records.splice(0, records.length - limit);
			handling++;
			try {
				for (const listener of listeners.slice()) try {
					listener(record);
				} catch (err) {
					options.onListenerError?.(err);
				}
			} finally {
				handling--;
			}
			return record;
		}
		return {
			all: () => records.slice(),
			add,
			subscribe(listener) {
				listeners.push(listener);
				return () => {
					const index = listeners.indexOf(listener);
					if (index >= 0) listeners.splice(index, 1);
				};
			},
			cleanStack: (stack) => cleanStack(stack, selfPath),
			isHandling: () => handling > 0,
			quietly(fn) {
				handling++;
				try {
					return fn();
				} finally {
					handling--;
				}
			}
		};
	}
	var CONSOLE_METHODS = [
		"log",
		"info",
		"warn",
		"error",
		"debug",
		"trace",
		"dir",
		"dirxml",
		"table",
		"assert",
		"count",
		"countReset",
		"time",
		"timeLog",
		"timeEnd",
		"group",
		"groupCollapsed",
		"groupEnd",
		"clear"
	];
	var LEVEL_BY_METHOD = {
		info: "info",
		warn: "warn",
		error: "error",
		debug: "debug",
		assert: "error"
	};
	function labelOf(args) {
		return args.length && args[0] !== void 0 ? String(args[0]) : "default";
	}
	/**
	* Turns a console call into a record, keeping count/time state the way
	* browsers do. Returns null when the call shows nothing (a passing assert,
	* console.time, console.countReset).
	*/
	function consoleRecord(method, args, state, now, stack) {
		const record = {
			type: "console",
			method,
			level: LEVEL_BY_METHOD[method] ?? "log",
			args
		};
		let label;
		switch (method) {
			case "assert":
				if (args[0]) return null;
				record.args = typeof args[1] === "string" ? ["Assertion failed: " + args[1], ...args.slice(2)] : ["Assertion failed", ...args.slice(1)];
				break;
			case "count":
				label = labelOf(args);
				state.counters[label] = (state.counters[label] ?? 0) + 1;
				record.args = [label + ": " + state.counters[label]];
				break;
			case "countReset":
				state.counters[labelOf(args)] = 0;
				return null;
			case "time":
				label = labelOf(args);
				if (label in state.timers) {
					record.level = "warn";
					record.args = ["Timer '" + label + "' already exists"];
					break;
				}
				state.timers[label] = now();
				return null;
			case "timeLog":
			case "timeEnd": {
				label = labelOf(args);
				const start = state.timers[label];
				if (start === void 0) {
					record.level = "warn";
					record.args = ["Timer '" + label + "' does not exist"];
					break;
				}
				const text = label + ": " + (now() - start).toFixed(3) + " ms";
				record.args = method === "timeLog" ? [text, ...args.slice(1)] : [text];
				if (method === "timeEnd") delete state.timers[label];
				break;
			}
			case "trace":
				if (!args.length) record.args = ["console.trace"];
				break;
			case "group":
			case "groupCollapsed": if (!args.length) record.args = ["console.group"];
		}
		if (method === "trace" || record.level === "error" || record.level === "warn") record.stack = stack();
		return record;
	}
	/**
	* Wraps the console methods so every call is recorded, then passed to the
	* original method. Returns the original methods.
	*/
	function installConsoleCapture(target, capture, options = {}) {
		const native = {};
		const state = {
			counters: Object.create(null),
			timers: Object.create(null)
		};
		const now = options.now ?? (() => performance.now());
		const stack = options.stack ?? (() => capture.cleanStack((/* @__PURE__ */ new Error()).stack));
		const methods = target;
		for (const method of CONSOLE_METHODS) {
			const original = methods[method];
			if (typeof original !== "function") continue;
			native[method] = original;
			methods[method] = function(...args) {
				if (!capture.isHandling()) {
					let record = null;
					capture.quietly(() => {
						try {
							record = consoleRecord(method, args, state, now, stack);
						} catch {
							record = null;
						}
					});
					if (record) capture.add(record);
				}
				return original.apply(target, args);
			};
		}
		return native;
	}
	/**
	* Records uncaught errors, unhandled promise rejections, and failed loads
	* of elements such as <img> and <script>. Elements marked data-onthego are
	* skipped: the loader reports its own failures.
	*/
	function installErrorCapture(win, capture) {
		win.addEventListener("error", (event) => {
			const target = event.target;
			if (target && target !== win && target.nodeType === 1) {
				const el = target;
				if (el.hasAttribute("data-onthego")) return;
				capture.add({
					type: "resource-error",
					level: "error",
					tag: el.tagName.toLowerCase(),
					url: el.currentSrc || el.src || el.href || ""
				});
				return;
			}
			const e = event;
			capture.add({
				type: "error",
				level: "error",
				message: e.message,
				filename: e.filename,
				lineno: e.lineno,
				colno: e.colno,
				error: e.error
			});
		}, true);
		win.addEventListener("unhandledrejection", (event) => {
			capture.add({
				type: "rejection",
				level: "error",
				reason: event.reason
			});
		});
	}
	// src/bootstrap/services.ts
	var STORAGE_PREFIX = "onthego:";
	/**
	* JSON settings in localStorage under `onthego:<namespace>:<key>`. Every
	* operation tolerates storage being unavailable (sandboxed frames, private
	* modes), in which case reads return the fallback and writes do nothing.
	*/
	function createSettings(namespace, storage) {
		const prefix = STORAGE_PREFIX + namespace + ":";
		return {
			get(key, fallback) {
				try {
					const raw = storage()?.getItem(prefix + key);
					return raw == null ? fallback : JSON.parse(raw);
				} catch {
					return fallback;
				}
			},
			set(key, value) {
				try {
					storage()?.setItem(prefix + key, JSON.stringify(value));
				} catch {}
			},
			remove(key) {
				try {
					storage()?.removeItem(prefix + key);
				} catch {}
			}
		};
	}
	/** A minimal event bus. A failing handler is reported and doesn't stop the others. */
	function createEvents(onError) {
		const handlers = Object.create(null);
		return {
			on(name, handler) {
				(handlers[name] ?? (handlers[name] = [])).push(handler);
				return () => {
					const list = handlers[name] ?? [];
					const index = list.indexOf(handler);
					if (index >= 0) list.splice(index, 1);
				};
			},
			emit(name, data) {
				for (const handler of (handlers[name] ?? []).slice()) try {
					handler(data);
				} catch (err) {
					onError(name, err);
				}
			}
		};
	}
	// src/bootstrap/registry.ts
	function message(err) {
		return err instanceof Error ? err.message : String(err);
	}
	/**
	* Keeps registered tools in registration order. `install` runs as soon as a
	* tool registers; listeners (the wrapper) hear about every tool, including
	* ones registered before they subscribed.
	*/
	function createRegistry(createContext, report) {
		const tools = [];
		const listeners = [];
		return {
			register(definition) {
				if (!definition || typeof definition.id !== "string" || !ID_PATTERN.test(definition.id)) {
					report("error", "A tool tried to register without a valid id (lowercase letters, digits, dashes).");
					return null;
				}
				if (tools.some((tool) => tool.id === definition.id)) {
					report("warn", "The tool \"" + definition.id + "\" is already registered; the second copy was ignored.");
					return null;
				}
				const tool = {
					id: definition.id,
					title: definition.title || definition.id,
					definition,
					ctx: createContext(definition.id)
				};
				tools.push(tool);
				if (typeof definition.install === "function") try {
					definition.install(tool.ctx);
				} catch (err) {
					report("error", "The tool \"" + tool.id + "\" failed to install: " + message(err));
				}
				for (const listener of listeners.slice()) try {
					listener(tool);
				} catch (err) {
					report("warn", "A registry listener failed: " + message(err));
				}
				return tool;
			},
			onRegister(listener) {
				tools.slice().forEach((tool) => listener(tool));
				listeners.push(listener);
			},
			tools: () => tools.slice()
		};
	}
	// src/bootstrap/loader.ts
	/**
	* Adds a classic <script> for url. Scripts inserted with async=false download
	* in parallel but run in insertion order, so the wrapper runs before the
	* tools, and tabs follow the order of the tools parameter.
	*/
	function loadScript(doc, name, url, onError) {
		const script = doc.createElement("script");
		script.src = url;
		script.async = false;
		script.setAttribute("data-onthego", name);
		script.addEventListener("error", onError);
		(doc.head || doc.documentElement).appendChild(script);
		return script;
	}
	/** Characters of text kept per message. */
	var MESSAGE_TEXT_LIMIT = 32768;
	/** What a message's data looks like in the log, without reading binary data. */
	function describeData(data) {
		if (typeof data === "string") {
			const truncated = data.length > MESSAGE_TEXT_LIMIT;
			return {
				text: truncated ? data.slice(0, MESSAGE_TEXT_LIMIT) : data,
				size: new TextEncoder().encode(data).length,
				truncated
			};
		}
		if (typeof Blob !== "undefined" && data instanceof Blob) return {
			text: null,
			size: data.size,
			truncated: false,
			note: "Blob"
		};
		if (data instanceof ArrayBuffer) return {
			text: null,
			size: data.byteLength,
			truncated: false,
			note: "ArrayBuffer"
		};
		if (ArrayBuffer.isView(data)) return {
			text: null,
			size: data.byteLength,
			truncated: false,
			note: data.constructor.name
		};
		return {
			text: String(data),
			size: null,
			truncated: false
		};
	}
	/** Adds a message to a connection's entry, dropping the oldest beyond the limit. */
	function addMessage(log, entry, message) {
		const info = entry.socket;
		info.messages.push(message);
		info.total++;
		if (info.messages.length > 500) info.messages.splice(0, info.messages.length - 500);
		log.update(entry, {});
	}
	function newSocketEntry(win, kind, url) {
		return {
			kind,
			method: "GET",
			url,
			time: Date.now(),
			start: win.performance.now(),
			requestHeaders: [],
			requestBody: null,
			socket: {
				protocol: "",
				messages: [],
				total: 0
			}
		};
	}
	/** Wraps a callback so a logging failure never reaches the page. */
	function safely(fn) {
		return (...args) => {
			try {
				fn(...args);
			} catch {}
		};
	}
	/** Replaces win.WebSocket with a subclass that logs. Returns a function that undoes it. */
	function installWebSocketCapture(win, log) {
		const Native = win.WebSocket;
		if (typeof Native !== "function") return () => {};
		const entries = /* @__PURE__ */ new WeakMap();
		const perf = () => win.performance.now();
		class WebSocket extends Native {
			constructor(url, protocols) {
				super(url, protocols);
				const entry = log.start(newSocketEntry(win, "websocket", this.url));
				entries.set(this, entry);
				const socket = entry.socket;
				socket.controls = {
					send: (text) => this.send(text),
					close: () => this.close()
				};
				this.addEventListener("open", safely(() => {
					socket.protocol = this.protocol;
					log.update(entry, {
						status: 101,
						statusText: "Switching Protocols",
						headersAt: perf()
					});
				}));
				this.addEventListener("message", safely((event) => {
					addMessage(log, entry, {
						dir: "received",
						time: Date.now(),
						...describeData(event.data)
					});
				}));
				this.addEventListener("error", safely(() => {
					log.update(entry, {
						state: "error",
						error: "The connection failed or was closed with an error"
					});
				}));
				this.addEventListener("close", safely((event) => {
					socket.closed = {
						code: event.code,
						reason: event.reason,
						clean: event.wasClean
					};
					delete socket.controls;
					log.update(entry, {
						state: entry.state === "error" ? "error" : "done",
						endAt: perf()
					});
				}));
			}
			send(data) {
				super.send(data);
				const entry = entries.get(this);
				if (entry) safely(() => addMessage(log, entry, {
					dir: "sent",
					time: Date.now(),
					...describeData(data)
				}))();
			}
		}
		win.WebSocket = WebSocket;
		return () => {
			if (win.WebSocket === WebSocket) win.WebSocket = Native;
		};
	}
	var EVENT_SOURCE_OWN_TYPES = /* @__PURE__ */ new Set(["open", "error"]);
	/** Replaces win.EventSource with a subclass that logs. Returns a function that undoes it. */
	function installEventSourceCapture(win, log) {
		const Native = win.EventSource;
		if (typeof Native !== "function") return () => {};
		const perf = () => win.performance.now();
		const watchers = /* @__PURE__ */ new WeakMap();
		const entries = /* @__PURE__ */ new WeakMap();
		class EventSource extends Native {
			constructor(url, init) {
				super(url, init);
				const entry = log.start(newSocketEntry(win, "eventsource", this.url));
				entries.set(this, entry);
				const socket = entry.socket;
				socket.controls = { close: () => this.close() };
				const watched = /* @__PURE__ */ new Set();
				const watch = (type) => {
					if (watched.has(type) || EVENT_SOURCE_OWN_TYPES.has(type)) return;
					watched.add(type);
					nativeAdd.call(this, type, safely((event) => {
						const message = event;
						addMessage(log, entry, {
							dir: "received",
							time: Date.now(),
							...describeData(message.data),
							event: type === "message" ? void 0 : type,
							lastEventId: message.lastEventId || void 0
						});
					}));
				};
				watchers.set(this, watch);
				watch("message");
				nativeAdd.call(this, "open", safely(() => {
					log.update(entry, {
						status: 200,
						statusText: "OK",
						headersAt: entry.headersAt ?? perf(),
						state: "pending",
						error: void 0
					});
				}));
				nativeAdd.call(this, "error", safely(() => {
					if (this.readyState === Native.CLOSED) {
						socket.closed = {};
						delete socket.controls;
						log.update(entry, {
							state: "error",
							error: "The connection failed",
							endAt: perf()
						});
					} else log.update(entry, { error: "The connection dropped; the browser is reconnecting" });
				}));
			}
			close() {
				const wasOpen = this.readyState !== Native.CLOSED;
				super.close();
				if (!wasOpen) return;
				const entry = entries.get(this);
				safely(() => {
					const socket = entry.socket;
					socket.closed = { reason: "Closed by the page" };
					delete socket.controls;
					log.update(entry, {
						state: "done",
						endAt: perf()
					});
				})();
			}
		}
		const nativeAdd = Native.prototype.addEventListener;
		Object.defineProperty(EventSource.prototype, "addEventListener", {
			configurable: true,
			writable: true,
			value: function addEventListener(type, ...rest) {
				safely(() => watchers.get(this)?.(String(type)))();
				return nativeAdd.call(this, type, ...rest);
			}
		});
		win.EventSource = EventSource;
		return () => {
			if (win.EventSource === EventSource) win.EventSource = Native;
		};
	}
	/** Starts logging WebSocket and EventSource connections. */
	function installSocketCapture(win, log) {
		const undoWs = installWebSocketCapture(win, log);
		const undoEs = installEventSourceCapture(win, log);
		return () => {
			undoWs();
			undoEs();
		};
	}
	/** Characters of body text kept per request and body. */
	var BODY_TEXT_LIMIT = 262144;
	function createNetworkLog(options = {}) {
		const limit = options.limit ?? 500;
		const entries = [];
		const listeners = /* @__PURE__ */ new Set();
		let nextId = 1;
		function notify(entry) {
			for (const listener of Array.from(listeners)) try {
				listener(entry);
			} catch (err) {
				options.onListenerError?.(err);
			}
		}
		return {
			entries: () => entries.slice(),
			subscribe(listener) {
				listeners.add(listener);
				return () => void listeners.delete(listener);
			},
			start(init) {
				const entry = {
					state: "pending",
					...init,
					id: nextId++
				};
				entries.push(entry);
				if (entries.length > limit) entries.splice(0, entries.length - limit);
				notify(entry);
				return entry;
			},
			update(entry, changes) {
				Object.assign(entry, changes);
				notify(entry);
			}
		};
	}
	function resolveUrl(url, base) {
		try {
			return new URL(String(url), base).href;
		} catch {
			return String(url);
		}
	}
	/** Header pairs from a Headers object, an array of pairs, or a plain object. */
	function headerList(headers) {
		if (!headers || typeof headers !== "object") return [];
		try {
			if (typeof headers.forEach === "function" && !Array.isArray(headers)) {
				const out = [];
				headers.forEach((value, name) => out.push([name, value]));
				return out;
			}
			if (Array.isArray(headers)) return headers.map((pair) => [String(pair[0]), String(pair[1])]);
			return Object.entries(headers).map(([name, value]) => [name, String(value)]);
		} catch {
			return [];
		}
	}
	/** Parses XMLHttpRequest.getAllResponseHeaders(). */
	function parseRawHeaders(raw) {
		const out = [];
		for (const line of raw.split(/\r?\n/)) {
			const index = line.indexOf(":");
			if (index > 0) out.push([line.slice(0, index).trim().toLowerCase(), line.slice(index + 1).trim()]);
		}
		return out;
	}
	function headerValue(headers, name) {
		const lower = name.toLowerCase();
		return headers.find(([key]) => key.toLowerCase() === lower)?.[1];
	}
	/** The media type of a Content-Type value, lowercased and without parameters. */
	function mediaType(contentType) {
		return (contentType || "").split(";")[0]?.trim().toLowerCase() ?? "";
	}
	/** Whether a media type is text that is worth showing. */
	function isTextual(type) {
		if (!type || type === "text/event-stream") return false;
		return type.startsWith("text/") || /[/+](json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|csv|yaml)$/.test(type);
	}
	function byteLength(text) {
		return new TextEncoder().encode(text).length;
	}
	function textPreview(text, limit = BODY_TEXT_LIMIT) {
		const truncated = text.length > limit;
		return {
			text: truncated ? text.slice(0, limit) : text,
			size: byteLength(text),
			truncated
		};
	}
	/** Describes a request body without consuming it. */
	function describeBody(body) {
		if (body == null) return null;
		if (typeof body === "string") return textPreview(body);
		if (body instanceof URLSearchParams) return textPreview(body.toString());
		if (typeof FormData !== "undefined" && body instanceof FormData) {
			const lines = [];
			body.forEach((value, name) => {
				lines.push(typeof value === "string" ? `${name}=${value}` : `${name}=(file ${value.name || "blob"}, ${value.size} bytes)`);
			});
			return {
				...textPreview(lines.join("\n")),
				size: null,
				note: "FormData"
			};
		}
		if (typeof Blob !== "undefined" && body instanceof Blob) return {
			text: null,
			size: body.size,
			truncated: false,
			note: "Blob" + (body.type ? ` (${body.type})` : "")
		};
		if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return {
			text: null,
			size: body.byteLength,
			truncated: false,
			note: "Binary data"
		};
		if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) return {
			text: null,
			size: null,
			truncated: false,
			note: "Stream (not captured)"
		};
		if (typeof Document !== "undefined" && body instanceof Document) return {
			...textPreview(body.documentElement?.outerHTML ?? ""),
			note: "Document"
		};
		return textPreview(String(body));
	}
	/** Reads up to limit characters of text from a stream, then cancels it. */
	async function readText(stream, limit = BODY_TEXT_LIMIT) {
		const reader = stream.getReader();
		const decoder = new TextDecoder();
		let text = "";
		let size = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			text += decoder.decode(value, { stream: true });
			if (text.length > limit) {
				reader.cancel().catch(() => {});
				return {
					text: text.slice(0, limit),
					size: null,
					truncated: true
				};
			}
		}
		text += decoder.decode();
		return {
			text,
			size,
			truncated: false
		};
	}
	function errorText(err) {
		if (err instanceof Error) return err.name && err.name !== "Error" ? `${err.name}: ${err.message}` : err.message;
		return String(err);
	}
	function isAbort(err) {
		return !!err && typeof err === "object" && err.name === "AbortError";
	}
	/** What fetch(input, init) will send, worked out without consuming anything. */
	function describeFetch(win, input, init) {
		const request = typeof Request !== "undefined" && input instanceof Request ? input : null;
		return {
			request,
			method: String(init?.method ?? request?.method ?? "GET").toUpperCase(),
			url: resolveUrl(request ? request.url : input instanceof URL ? input.href : input, win.location.href),
			headers: [...request ? headerList(request.headers) : [], ...headerList(init?.headers)]
		};
	}
	async function responseBody(response, type) {
		const length = Number(response.headers.get("content-length"));
		const size = Number.isFinite(length) && response.headers.has("content-length") ? length : null;
		if (response.type === "opaque" || response.type === "opaqueredirect") return {
			text: null,
			size: null,
			truncated: false,
			note: "Opaque response (no-cors): the body is not readable"
		};
		if (!response.body) return {
			text: "",
			size: 0,
			truncated: false
		};
		if (!isTextual(type)) return {
			text: null,
			size,
			truncated: false,
			note: type ? `Not captured (${type})` : "Not captured (no Content-Type)"
		};
		const preview = await readText(response.clone().body);
		return preview.truncated && size !== null ? {
			...preview,
			size
		} : preview;
	}
	/** Wraps win.fetch so every request is logged. Returns a function that undoes it. */
	function installFetchCapture(win, log) {
		const native = win.fetch;
		if (typeof native !== "function") return () => {};
		const perf = () => win.performance.now();
		const wrapped = function fetch(input, init) {
			let entry = null;
			try {
				const { request, method, url, headers } = describeFetch(win, input, init);
				entry = log.start({
					kind: "fetch",
					method,
					url,
					time: Date.now(),
					start: perf(),
					requestHeaders: headers,
					requestBody: init?.body != null ? describeBody(init.body) : null
				});
				if (init?.body == null && request?.body) {
					const target = entry;
					readText(request.clone().body).then((preview) => log.update(target, { requestBody: preview })).catch(() => {});
				}
			} catch {
				entry = null;
			}
			const promise = native.call(this === win || this === void 0 ? win : this, input, init);
			if (!entry) return promise;
			const current = entry;
			promise.then((response) => {
				try {
					const type = mediaType(response.headers.get("content-type"));
					log.update(current, {
						status: response.status,
						statusText: response.statusText,
						responseUrl: response.url && response.url !== current.url ? response.url : void 0,
						responseHeaders: headerList(response.headers),
						contentType: type,
						headersAt: perf()
					});
					responseBody(response, type).then((body) => log.update(current, {
						state: "done",
						responseBody: body,
						endAt: perf()
					}), (err) => log.update(current, {
						state: isAbort(err) ? "aborted" : "done",
						responseBody: {
							text: null,
							size: null,
							truncated: false,
							note: "Reading the body failed: " + errorText(err)
						},
						endAt: perf()
					}));
				} catch {}
			}, (err) => {
				log.update(current, {
					state: isAbort(err) ? "aborted" : "error",
					error: errorText(err),
					endAt: perf()
				});
			});
			return promise;
		};
		win.fetch = wrapped;
		return () => {
			if (win.fetch === wrapped) win.fetch = native;
		};
	}
	function xhrResponseBody(xhr, type) {
		const kind = xhr.responseType;
		if (kind === "" || kind === "text") return isTextual(type) || !type ? textPreview(xhr.responseText) : {
			text: null,
			size: byteLength(xhr.responseText),
			truncated: false,
			note: `Not captured (${type})`
		};
		if (kind === "json") return xhr.response == null ? {
			text: null,
			size: null,
			truncated: false,
			note: "Invalid JSON"
		} : textPreview(JSON.stringify(xhr.response));
		if (kind === "arraybuffer") return {
			text: null,
			size: xhr.response?.byteLength ?? null,
			truncated: false,
			note: "ArrayBuffer"
		};
		if (kind === "blob") return {
			text: null,
			size: xhr.response?.size ?? null,
			truncated: false,
			note: "Blob"
		};
		return {
			text: null,
			size: null,
			truncated: false,
			note: "Document"
		};
	}
	/** Patches XMLHttpRequest so every request is logged. Returns a function that undoes it. */
	function installXhrCapture(win, log) {
		const Xhr = win.XMLHttpRequest;
		if (typeof Xhr !== "function") return () => {};
		const proto = Xhr.prototype;
		const { open, send, setRequestHeader } = proto;
		const meta = /* @__PURE__ */ new WeakMap();
		const perf = () => win.performance.now();
		proto.open = function(method, url, ...rest) {
			meta.set(this, {
				method: String(method).toUpperCase(),
				url: resolveUrl(url, win.location.href),
				headers: []
			});
			return open.call(this, method, url, ...rest);
		};
		proto.setRequestHeader = function(name, value) {
			meta.get(this)?.headers.push([name, String(value)]);
			return setRequestHeader.call(this, name, value);
		};
		proto.send = function(body) {
			const info = meta.get(this);
			if (!info) return send.call(this, body);
			const xhr = this;
			const entry = log.start({
				kind: "xhr",
				method: info.method,
				url: info.url,
				time: Date.now(),
				start: perf(),
				requestHeaders: info.headers.slice(),
				requestBody: describeBody(body)
			});
			let failure = null;
			const headers = () => {
				if (entry.headersAt !== void 0) return;
				const responseHeaders = parseRawHeaders(xhr.getAllResponseHeaders());
				log.update(entry, {
					status: xhr.status,
					statusText: xhr.statusText,
					responseUrl: xhr.responseURL && xhr.responseURL !== entry.url ? xhr.responseURL : void 0,
					responseHeaders,
					contentType: mediaType(headerValue(responseHeaders, "content-type")),
					headersAt: perf()
				});
			};
			const onState = () => {
				if (xhr.readyState >= 2) headers();
			};
			const onError = () => failure = {
				state: "error",
				error: "Network error"
			};
			const onTimeout = () => failure = {
				state: "error",
				error: `Timed out after ${xhr.timeout} ms`
			};
			const onAbort = () => failure = {
				state: "aborted",
				error: "Aborted"
			};
			const onEnd = () => {
				xhr.removeEventListener("readystatechange", onState);
				xhr.removeEventListener("error", onError);
				xhr.removeEventListener("timeout", onTimeout);
				xhr.removeEventListener("abort", onAbort);
				xhr.removeEventListener("loadend", onEnd);
				if (failure) {
					log.update(entry, {
						...failure,
						endAt: perf()
					});
					return;
				}
				headers();
				let responseBody;
				try {
					responseBody = xhrResponseBody(xhr, entry.contentType ?? "");
				} catch (err) {
					responseBody = {
						text: null,
						size: null,
						truncated: false,
						note: "Not readable: " + errorText(err)
					};
				}
				log.update(entry, {
					state: "done",
					responseBody,
					endAt: perf()
				});
			};
			xhr.addEventListener("readystatechange", onState);
			xhr.addEventListener("error", onError);
			xhr.addEventListener("timeout", onTimeout);
			xhr.addEventListener("abort", onAbort);
			xhr.addEventListener("loadend", onEnd);
			try {
				return send.call(this, body);
			} catch (err) {
				failure = {
					state: "error",
					error: errorText(err)
				};
				onEnd();
				throw err;
			}
		};
		return () => {
			proto.open = open;
			proto.send = send;
			proto.setRequestHeader = setRequestHeader;
		};
	}
	/** Starts logging fetch, XMLHttpRequest, WebSocket, and EventSource. */
	function installNetworkCapture(win, log) {
		const undoFetch = installFetchCapture(win, log);
		const undoXhr = installXhrCapture(win, log);
		const undoSockets = installSocketCapture(win, log);
		return () => {
			undoFetch();
			undoXhr();
			undoSockets();
		};
	}
	// src/bootstrap/resources.ts
	/** Initiators that fetch and XMLHttpRequest capture already logs, with more detail. */
	var CAPTURED = /* @__PURE__ */ new Set(["fetch", "xmlhttprequest"]);
	var span = (end, start) => end > 0 && start > 0 && end >= start ? end - start : 0;
	/** The time spent in each phase, or null when the server hides it (cross-origin without Timing-Allow-Origin). */
	function phasesOf(t) {
		if (!t.responseStart || !t.requestStart) return null;
		return {
			redirect: span(t.redirectEnd, t.redirectStart),
			dns: span(t.domainLookupEnd, t.domainLookupStart),
			connect: span(t.connectEnd, t.connectStart) - span(t.connectEnd, t.secureConnectionStart),
			tls: span(t.connectEnd, t.secureConnectionStart),
			waiting: span(t.responseStart, t.requestStart),
			download: span(t.responseEnd, t.responseStart)
		};
	}
	/** A network log entry for a Resource Timing entry. */
	function entryFromTiming(t, timeOrigin) {
		const isDocument = t.entryType === "navigation";
		const status = typeof t.responseStatus === "number" && t.responseStatus > 0 ? t.responseStatus : void 0;
		const encoded = t.encodedBodySize || 0;
		return {
			kind: isDocument ? "document" : "resource",
			method: "GET",
			url: t.name,
			time: Math.round(timeOrigin + t.startTime),
			start: t.startTime,
			requestHeaders: [],
			requestBody: null,
			state: "done",
			status,
			headersAt: t.responseStart || void 0,
			endAt: t.responseEnd || t.startTime + t.duration,
			responseBody: {
				text: null,
				size: encoded || null,
				truncated: false,
				note: "Loaded by the page: the body isn’t visible to scripts"
			},
			timing: {
				initiator: isDocument ? "navigation" : t.initiatorType || "other",
				protocol: t.nextHopProtocol || "",
				transferSize: t.transferSize || 0,
				encodedSize: encoded,
				decodedSize: t.decodedBodySize || 0,
				phases: phasesOf(t)
			}
		};
	}
	/** Logs resource loads, including those from before this ran. Returns a function that stops it. */
	function installResourceCapture(win, log, options = {}) {
		const Observer = win.PerformanceObserver;
		if (typeof Observer !== "function") return () => {};
		const timeOrigin = win.performance.timeOrigin || Date.now() - win.performance.now();
		const add = (list) => {
			for (const t of list.getEntries()) try {
				if (t.entryType === "resource" && CAPTURED.has(t.initiatorType)) continue;
				if (options.ignore?.(t.name)) continue;
				log.start(entryFromTiming(t, timeOrigin));
			} catch {}
		};
		const observers = [];
		for (const type of ["navigation", "resource"]) try {
			const observer = new Observer(add);
			observer.observe({
				type,
				buffered: true
			});
			observers.push(observer);
		} catch {}
		return () => observers.forEach((o) => o.disconnect());
	}
	// src/bootstrap/boot.ts
	var VERSION = "0.13.0";
	/**
	* Starts OnTheGo: reads config, installs capture, creates window.OnTheGo,
	* and loads the wrapper and tools. Returns the existing API when OnTheGo is
	* already running, so loading the bootstrap twice is harmless.
	*
	* Without an `otg.tools` parameter it does nothing and returns null: the
	* page runs exactly as if the bootstrap were not there. Capture is only
	* installed for the tools that use it.
	*/
	function boot(env) {
		const { win } = env;
		const existing = win.OnTheGo;
		if (existing && existing.__bootstrapped) return existing;
		const doc = win.document;
		const scriptSrc = env.script && env.script.src ? env.script.src : "";
		const selfPath = scriptSrc.split(/[?#]/)[0] ?? "";
		const config = readConfig(scriptSrc, win.location.search);
		const tools = parseTools(config.tools);
		if (!tools) return null;
		const { ids, invalid } = tools;
		const base = resolveBase(config, scriptSrc, win.location.href);
		let native = {};
		const internalLog = (level, ...args) => {
			(native[level] ?? native.log)?.call(win.console, "[OnTheGo]", ...args);
		};
		const capture = createCapture({
			selfPath,
			onListenerError: (err) => internalLog("warn", "A capture listener failed:", err)
		});
		if (ids.includes("console")) {
			native = installConsoleCapture(win.console, capture);
			installErrorCapture(win, capture);
		} else {
			const methods = win.console;
			native = {
				log: methods.log,
				warn: methods.warn,
				error: methods.error
			};
		}
		let network = null;
		if (ids.includes("network")) {
			const log = createNetworkLog({ onListenerError: (err) => internalLog("warn", "A network listener failed:", err) });
			installNetworkCapture(win, log);
			installResourceCapture(win, log, { ignore: (url) => !!base && url.startsWith(base) });
			network = log;
		}
		const report = (level, message) => {
			capture.add({
				type: "onthego",
				level,
				message
			});
		};
		const events = createEvents((name, err) => internalLog("warn", "An event handler for \"" + name + "\" failed:", err));
		const storage = () => {
			try {
				return win.localStorage;
			} catch {
				return null;
			}
		};
		const settings = (namespace) => createSettings(namespace, storage);
		const api = {};
		const createContext = (id) => {
			const ctx = {
				id,
				config,
				capture,
				events,
				settings: settings("tool:" + id)
			};
			Object.defineProperty(ctx, "ui", {
				get: () => api.ui,
				enumerable: true
			});
			return ctx;
		};
		const registry = createRegistry(createContext, report);
		Object.assign(api, {
			__bootstrapped: true,
			version: VERSION,
			config,
			base,
			storagePrefix: STORAGE_PREFIX,
			nativeConsole: native,
			capture,
			network,
			events,
			settings,
			register: registry.register,
			onRegister: registry.onRegister,
			tools: registry.tools,
			ui: null
		});
		win.OnTheGo = api;
		for (const id of invalid) report("warn", "Ignored the tool name \"" + id + "\" (use lowercase letters, digits, dashes).");
		if (env.load !== false) {
			const load = (name, path) => {
				const url = fileUrl(config, base, name, path, win.location.href);
				if (!url) {
					report("error", "Could not work out where to load \"" + name + "\" from. Load bootstrap.js from a URL, or set the otg.base or otg.src." + name + " parameter.");
					return;
				}
				loadScript(doc, name, url, () => {
					report("error", "Could not load \"" + name + "\" from " + url);
					internalLog("warn", "Could not load \"" + name + "\" from " + url);
				});
			};
			load("wrapper", "wrapper.js");
			ids.forEach((id) => load(id, "tools/" + id + ".js"));
		}
		return api;
	}
	// src/bootstrap/index.ts
	/*!
	* OnTheGo bootstrap. The only file a page needs to reference.
	* It does nothing until the page URL has an otg.tools parameter:
	*   ?otg.tools              every tool
	*   ?otg.tools=console,network   only those tools
	*/
	boot({
		win: window,
		script: document.currentScript
	});
})();
