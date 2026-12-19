(function() {
	var DEFAULT_TOOLS = ["console"];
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
	/** Parses the `tools` parameter: comma-separated, lowercased, de-duplicated. */
	function parseTools(value) {
		const requested = value == null ? DEFAULT_TOOLS : value.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
		const ids = [];
		const invalid = [];
		for (const id of requested) if (!ID_PATTERN.test(id)) invalid.push(id);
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
	// src/bootstrap/boot.ts
	var VERSION = "0.1.1";
	/**
	* Starts OnTheGo: reads config, installs capture, creates window.OnTheGo,
	* and loads the wrapper and tools. Returns the existing API when OnTheGo is
	* already running, so loading the bootstrap twice is harmless.
	*/
	function boot(env) {
		const { win } = env;
		const existing = win.OnTheGo;
		if (existing && existing.__bootstrapped) return existing;
		const doc = win.document;
		const scriptSrc = env.script && env.script.src ? env.script.src : "";
		const selfPath = scriptSrc.split(/[?#]/)[0] ?? "";
		const config = readConfig(scriptSrc, win.location.search);
		const base = resolveBase(config, scriptSrc, win.location.href);
		let native = {};
		const internalLog = (level, ...args) => {
			(native[level] ?? native.log)?.call(win.console, "[OnTheGo]", ...args);
		};
		const capture = createCapture({
			selfPath,
			onListenerError: (err) => internalLog("warn", "A capture listener failed:", err)
		});
		native = installConsoleCapture(win.console, capture);
		installErrorCapture(win, capture);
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
			events,
			settings,
			register: registry.register,
			onRegister: registry.onRegister,
			tools: registry.tools,
			ui: null
		});
		win.OnTheGo = api;
		const { ids, invalid } = parseTools(config.tools);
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
	* Configure it with otg.* query parameters on its own URL or the page URL.
	*/
	boot({
		win: window,
		script: document.currentScript
	});
})();
