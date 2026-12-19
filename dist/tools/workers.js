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
    display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: baseline; padding: 6px 10px;
    border-top: 1px solid var(--bg3); cursor: pointer; min-height: 44px; box-sizing: border-box; font-family: var(--mono); font-size: 12px;
  }
  .wk-row.ended { opacity: .6; }
  .wk-row.failed .wk-name { color: var(--err-fg); }
  .wk-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--c-key); }
  .wk-meta { color: var(--muted); font-size: 11px; white-space: nowrap; }
  .wk-sub { grid-column: 1 / 3; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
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
`;
	/** How long a two-tap button waits for its second tap. */
	var CONFIRM_TIMEOUT = 3e3;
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
	function createWorkersView(container, ctx, log, serviceWorkers) {
		const { ui, settings } = ctx;
		ui.addStyle(CSS, "tool:workers");
		let place = { page: "list" };
		let registrations = [];
		let swError = "";
		/** The outcome of the last Update or Unregister, kept across redraws of the service worker's page. */
		let serviceStatus = "";
		let redrawTimer = 0;
		let generation = 0;
		const forward = h("button", {
			class: "wk-btn wk-forward",
			type: "button",
			"aria-pressed": String(settings.get("console", false) === true),
			title: "Show console output from workers in the Console tool"
		}, "Forward worker console");
		forward.addEventListener("click", () => {
			const on = forward.getAttribute("aria-pressed") !== "true";
			settings.set("console", on);
			forward.setAttribute("aria-pressed", String(on));
			render();
		});
		const toolbar = h("div", { class: "wk-toolbar" }, [forward]);
		const body = h("div", { class: "wk-body" });
		const root = h("div", { class: "wk" }, [toolbar, body]);
		container.appendChild(root);
		const note = (text, cls = "") => h("div", { class: "wk-note" + (cls ? " " + cls : "") }, text);
		const kv = (key, value, cls = "") => h("div", { class: "wk-kv" + (cls ? " " + cls : "") }, [span("k", key), span("v", value)]);
		const title = (text, action) => h("div", { class: "wk-section-title" }, [span("", text), action ?? null]);
		function confirmButton(label, className, action) {
			let timer = null;
			const button = h("button", {
				class: "wk-btn " + className,
				type: "button"
			}, label);
			button.addEventListener("click", () => {
				if (!timer) {
					button.classList.add("confirm");
					button.textContent = "Tap again to " + label.toLowerCase();
					timer = setTimeout(() => {
						timer = null;
						button.classList.remove("confirm");
						button.textContent = label;
					}, CONFIRM_TIMEOUT);
					return;
				}
				clearTimeout(timer);
				timer = null;
				action();
			});
			return button;
		}
		function workerRow(entry) {
			const failed = entry.errors.length > 0;
			const row = h("div", {
				class: "wk-row" + (entry.state === "terminated" ? " ended" : "") + (failed ? " failed" : ""),
				role: "button",
				tabindex: "0",
				"data-id": String(entry.id)
			}, [
				span("wk-name", entry.name || fileName(entry.url)),
				span("wk-meta", [
					entry.kind === "shared" ? "shared" : entry.type === "module" ? "module" : "dedicated",
					entry.state,
					entry.total + (entry.total === 1 ? " message" : " messages"),
					failed ? entry.errors.length + (entry.errors.length === 1 ? " error" : " errors") : ""
				].filter(Boolean).join(" · ")),
				span("wk-sub", entry.url)
			]);
			const open = () => go({
				page: "worker",
				id: entry.id
			});
			row.addEventListener("click", open);
			row.addEventListener("keydown", (event) => {
				if (event.key === "Enter") open();
			});
			return row;
		}
		function serviceRow(registration) {
			const worker = registration.active ?? registration.waiting ?? registration.installing;
			const controlling = !!serviceWorkers?.controller && serviceWorkers.controller.scriptURL === registration.active?.scriptURL;
			const row = h("div", {
				class: "wk-row",
				role: "button",
				tabindex: "0"
			}, [
				span("wk-name", registration.scope),
				span("wk-meta", [worker?.state ?? "no worker", controlling ? "controls this page" : ""].filter(Boolean).join(" · ")),
				span("wk-sub", worker?.scriptURL ?? "")
			]);
			const open = () => go({
				page: "service",
				scope: registration.scope
			});
			row.addEventListener("click", open);
			row.addEventListener("keydown", (event) => {
				if (event.key === "Enter") open();
			});
			return row;
		}
		function listPage() {
			const nodes = [title("Workers")];
			if (!log) nodes.push(note("Worker capture is off. Add \"workers\" to the otg.tools parameter in the page URL."));
			else {
				const entries = log.entries();
				if (entries.length) nodes.push(...entries.map(workerRow));
				else nodes.push(note("No workers yet. Workers the page creates with new Worker() or new SharedWorker() show up here."));
			}
			nodes.push(note(forward.getAttribute("aria-pressed") === "true" ? "Console output from dedicated workers created from now on goes to the Console tool. Those workers start from a small wrapper script, so inside them self.location is a blob: URL." : "Turn on Forward worker console to see console output from dedicated workers created from now on in the Console tool. Uncaught worker errors always go there."));
			const refresh = h("button", {
				class: "wk-btn wk-refresh",
				type: "button",
				onclick: () => void loadServiceWorkers()
			}, "Refresh");
			nodes.push(title("Service workers", serviceWorkers ? refresh : void 0));
			if (!serviceWorkers) nodes.push(note("Service workers aren’t available on this page (they need HTTPS)."));
			else if (swError) nodes.push(note(swError, "wk-error"));
			else if (!registrations.length) nodes.push(note("No service workers are registered for this origin."));
			else nodes.push(...registrations.map(serviceRow));
			return nodes;
		}
		let sendInput = null;
		function workerPage(entry) {
			const nodes = [h("div", { class: "wk-head" }, [h("button", {
				class: "wk-btn wk-back",
				type: "button",
				onclick: () => go({ page: "list" })
			}, "‹ Workers"), span("wk-title", entry.name || fileName(entry.url))])];
			nodes.push(title("General"));
			nodes.push(kv("URL", entry.url));
			if (entry.name) nodes.push(kv("Name", entry.name));
			nodes.push(kv("Kind", (entry.kind === "shared" ? "SharedWorker" : "Worker") + " (" + entry.type + ")"));
			nodes.push(kv("State", entry.state === "running" ? "Running" : "Terminated"));
			nodes.push(kv("Created", new Date(entry.time).toLocaleTimeString()));
			nodes.push(kv("Console", entry.consoleForwarded ? "Forwarded to the Console tool" : "Not forwarded"));
			if (entry.errors.length) {
				nodes.push(title("Errors"));
				for (const error of entry.errors) {
					const where = error.filename ? " (" + fileName(error.filename) + (error.lineno ? ":" + error.lineno + (error.colno ? ":" + error.colno : "") : "") + ")" : "";
					nodes.push(kv(clockTime(error.time), error.message + where, "wk-error"));
				}
			}
			const controls = entry.controls;
			if (controls) {
				if (!sendInput) sendInput = h("input", {
					class: "wk-input wk-send-input",
					type: "text",
					placeholder: "Message (JSON or text)",
					"aria-label": "Message to send",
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
						controls.post(parseMessage(input.value));
						input.value = "";
					} catch (err) {
						input.setCustomValidity(errorMessage(err));
						input.reportValidity();
						input.setCustomValidity("");
					}
				});
				const actions = [];
				const terminate = controls.terminate;
				if (terminate) actions.push(confirmButton("Terminate", "wk-danger wk-terminate", () => terminate()));
				nodes.push(title("Send a message"), form, h("div", { class: "wk-actions" }, actions));
			}
			const kept = entry.messages.length;
			nodes.push(title(entry.total === kept ? `Messages (${kept})` : `Messages (the last ${kept} of ${entry.total})`));
			if (!kept) nodes.push(note("No messages yet."));
			for (const message of entry.messages) nodes.push(h("div", { class: "wk-msg " + message.dir }, [
				span("wk-msg-dir", message.dir === "sent" ? "↑" : "↓"),
				span("wk-msg-time", clockTime(message.time)),
				h("div", { class: "wk-msg-data" }, [ui.inspect(message.data)])
			]));
			return nodes;
		}
		function servicePage(registration, scope) {
			const nodes = [h("div", { class: "wk-head" }, [h("button", {
				class: "wk-btn wk-back",
				type: "button",
				onclick: () => go({ page: "list" })
			}, "‹ Workers"), span("wk-title", scope)])];
			if (!registration) return [...nodes, note("This service worker is no longer registered.")];
			nodes.push(title("Registration"), kv("Scope", registration.scope));
			const states = [
				["Active", registration.active],
				["Waiting", registration.waiting],
				["Installing", registration.installing]
			];
			for (const [label, worker] of states) if (worker) nodes.push(kv(label, worker.scriptURL + " (" + worker.state + ")"));
			if (serviceWorkers?.controller) nodes.push(kv("This page", "Controlled by " + serviceWorkers.controller.scriptURL));
			const status = h("div", {
				class: "wk-note wk-status",
				role: "status"
			}, serviceStatus);
			const setStatus = (text) => {
				serviceStatus = text;
				status.textContent = text;
			};
			const update = h("button", {
				class: "wk-btn wk-update",
				type: "button",
				onclick: () => {
					setStatus("Checking for an update…");
					registration.update().then(() => {
						setStatus("Checked for an update.");
						loadServiceWorkers();
					}, (err) => setStatus(errorMessage(err)));
				}
			}, "Update");
			const unregister = confirmButton("Unregister", "wk-danger wk-unregister", () => {
				registration.unregister().then(() => {
					go({ page: "list" });
					loadServiceWorkers();
				}, (err) => setStatus(errorMessage(err)));
			});
			nodes.push(h("div", { class: "wk-actions" }, [update, unregister]), status);
			nodes.push(note("Unregistering takes effect once no page is using the service worker. The cache it filled stays until the page clears it."));
			return nodes;
		}
		function render() {
			const scroll = body.scrollTop;
			let nodes;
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
		}
		function go(next) {
			place = next;
			sendInput = null;
			serviceStatus = "";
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
		const unsubscribe = log ? log.subscribe(scheduleRender) : () => {};
		render();
		return {
			show() {
				render();
				loadServiceWorkers();
			},
			open: (id) => go({
				page: "worker",
				id
			}),
			back: () => go({ page: "list" }),
			destroy() {
				unsubscribe();
				generation++;
				window.clearTimeout(redrawTimer);
				root.remove();
			}
		};
	}
	// src/tools/workers/index.ts
	/*!
	* OnTheGo tool: Workers. Lists the workers the page creates, with their
	* messages and errors, and the service workers registered for the origin.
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
				view = createWorkersView(container, ctx, log, serviceWorkerContainer());
			},
			show() {
				view?.show();
			}
		});
	}
})();
