(function() {
	// src/tools/storage/areas.ts
	var field = (err, name) => typeof err === "object" && err !== null && typeof err[name] === "string" ? err[name] : null;
	var message = (err) => (field(err, "message") ?? String(err)) || "Unknown error";
	var byKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
	function createWebStorageArea(win, which, options = {}) {
		const prefix = options.hiddenPrefix ?? "";
		const isHidden = (key) => prefix !== "" && key.startsWith(prefix);
		const store = () => win[which];
		function allKeys() {
			const s = store();
			const keys = [];
			for (let i = 0; i < s.length; i++) {
				const key = s.key(i);
				if (key !== null) keys.push(key);
			}
			return keys;
		}
		return {
			id: which === "localStorage" ? "local" : "session",
			label: which === "localStorage" ? "Local storage" : "Session storage",
			error() {
				try {
					store().length;
					return null;
				} catch (err) {
					return message(err);
				}
			},
			items() {
				const s = store();
				return allKeys().filter((key) => !isHidden(key)).map((key) => ({
					key,
					value: s.getItem(key) ?? ""
				})).sort(byKey);
			},
			hidden() {
				return allKeys().filter(isHidden).length;
			},
			set(key, value) {
				try {
					store().setItem(key, value);
				} catch (err) {
					throw new Error(field(err, "name") === "QuotaExceededError" ? "Storage is full: the browser refused to store this value." : message(err));
				}
			},
			remove(key) {
				store().removeItem(key);
			},
			clear() {
				const s = store();
				for (const key of allKeys()) if (!isHidden(key)) s.removeItem(key);
			}
		};
	}
	/** Splits document.cookie into name/value pairs, in the browser's order. */
	function parseCookies(text) {
		const items = [];
		for (const part of text.split(";")) {
			const trimmed = part.trim();
			if (!trimmed) continue;
			const at = trimmed.indexOf("=");
			items.push(at < 0 ? {
				key: "",
				value: trimmed
			} : {
				key: trimmed.slice(0, at).trim(),
				value: trimmed.slice(at + 1).trim()
			});
		}
		return items;
	}
	/** Why a cookie name or value cannot be written, or null when it can. */
	function cookieProblem(key, value) {
		const control = /[\u0000-\u001f\u007f]/;
		if (!key) return "A cookie needs a name.";
		if (/[\s=;,"]/.test(key) || control.test(key)) return "Cookie names can’t contain spaces, \"=\", \";\", \",\" or quotes.";
		if (/;/.test(value) || control.test(value)) return "Cookie values can’t contain \";\" or control characters. Encode the value, for example with encodeURIComponent.";
		return null;
	}
	/** The paths a cookie visible on this page may have been set with, most specific first. */
	function cookiePaths(pathname) {
		const paths = ["/"];
		let current = "";
		for (const segment of pathname.split("/").filter(Boolean)) {
			current += "/" + segment;
			paths.push(current, current + "/");
		}
		return paths.reverse();
	}
	/** The domains a cookie visible on this host may have been set with: none (host-only), the host, then parents. */
	function cookieDomains(hostname) {
		const domains = [null];
		if (!hostname || /^[\d.]+$/.test(hostname) || hostname.includes(":") || !hostname.includes(".")) return domains;
		const labels = hostname.split(".");
		for (let i = 0; i < labels.length - 1; i++) domains.push(labels.slice(i).join("."));
		return domains;
	}
	function createCookieArea(doc, location) {
		const read = () => parseCookies(doc.cookie);
		const present = (key) => read().some((item) => item.key === key);
		function expire(key) {
			for (const domain of cookieDomains(location.hostname)) for (const path of cookiePaths(location.pathname)) doc.cookie = `${key}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=${path}` + (domain ? `; domain=${domain}` : "");
		}
		return {
			id: "cookies",
			label: "Cookies",
			error() {
				try {
					doc.cookie;
					return null;
				} catch (err) {
					return message(err);
				}
			},
			items: read,
			hidden: () => 0,
			set(key, value) {
				const problem = cookieProblem(key, value);
				if (problem) throw new Error(problem);
				doc.cookie = `${key}=${value}; path=/`;
				if (!read().some((item) => item.key === key && item.value === value)) throw new Error("The browser didn’t keep this cookie. It may block cookies here, or the value may be too large.");
			},
			remove(key) {
				expire(key);
				if (present(key)) throw new Error(`"${key}" couldn’t be removed from JavaScript. It may be set for a path or domain this page can’t name.`);
			},
			clear() {
				const left = /* @__PURE__ */ new Set();
				for (const { key } of read()) {
					expire(key);
					if (present(key)) left.add(key);
				}
				if (left.size) throw new Error(`Some cookies couldn’t be removed from JavaScript: ${Array.from(left).join(", ")}.`);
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
	function truncate(text, max) {
		return text.length > max ? text.slice(0, max) + "…" : text;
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
	// src/tools/storage/styles.ts
	/** Styles for the storage tool (added to the wrapper's shadow root). */
	var CSS = `
  .sto { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .sto[hidden], .sto-detail[hidden] { display: none; }
  .sto-toolbar { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 6px 8px; border-bottom: 1px solid var(--border); }
  .sto-row-areas, .sto-row-actions { display: flex; gap: 6px; align-items: center; min-width: 0; }
  .sto-filter {
    flex: 1 0 120px; min-width: 0; height: 32px; padding: 0 10px; border-radius: 16px;
    border: 1px solid var(--border); background: var(--bg2); color: var(--fg);
    font: 16px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .sto-chip, .sto-btn {
    flex: none; height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--border);
    background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px;
  }
  .sto-btn:disabled { opacity: .5; cursor: default; }
  .sto-chip[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  .sto-clear.confirm, .sto-danger { background: var(--err-bg); border-color: var(--err-border); color: var(--err-fg); }
  .sto-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  .sto-summary { flex: none; padding: 4px 10px; font-size: 11px; color: var(--muted); border-bottom: 1px solid var(--bg3); }
  .sto-summary:empty { display: none; }
  .sto-notice {
    flex: none; padding: 8px 10px; font-size: 12px; color: var(--muted); border-bottom: 1px solid var(--bg3);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .sto-notice[hidden] { display: none; }
  .sto-error { color: var(--err-fg); background: var(--err-bg); }
  .sto-list {
    flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
    font-family: var(--mono); font-size: 12px;
  }
  .sto-empty { padding: 16px; color: var(--muted); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 13px; }
  .sto-row {
    display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: baseline;
    padding: 6px 10px; border-bottom: 1px solid var(--bg3); cursor: pointer; min-height: 44px; box-sizing: border-box;
  }
  .sto-key { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--c-key); font-weight: 600; }
  .sto-size { color: var(--muted); font-size: 11px; white-space: nowrap; }
  .sto-value {
    grid-column: 1 / 3; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg);
  }

  .sto-detail { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .sto-detail-head {
    position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 6px 8px;
    background: var(--bg); border-bottom: 1px solid var(--border);
  }
  .sto-detail-title { flex: 1; min-width: 0; font-family: var(--mono); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sto-section { border-bottom: 1px solid var(--border); padding-bottom: 8px; }
  .sto-section-title {
    display: flex; justify-content: space-between; align-items: center;
    padding: 8px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: .03em; text-transform: uppercase; color: var(--muted);
  }
  .sto-section-title .sto-btn { height: 26px; padding: 0 10px; text-transform: none; letter-spacing: 0; font-weight: 400; }
  .sto-note { padding: 2px 10px 4px; font-size: 11px; color: var(--muted); }
  .sto-pre {
    margin: 0; padding: 4px 10px; font-family: var(--mono); font-size: 12px; white-space: pre-wrap; word-break: break-all;
  }
  .sto-tree { padding: 2px 6px; font-family: var(--mono); font-size: 12px; }
  .sto-label { display: flex; flex-direction: column; gap: 4px; padding: 4px 10px; font-size: 12px; color: var(--muted); }
  .sto-input {
    box-sizing: border-box; width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--bg2); color: var(--fg); font: 16px/1.4 var(--mono); resize: vertical;
  }
  .sto-actions { display: flex; gap: 8px; padding: 6px 10px 2px; }
  .sto-status { padding: 4px 10px; font-size: 12px; color: var(--muted); }
  .sto-status:empty { display: none; }
`;
	/** How long the Clear button waits for its second tap. */
	var CONFIRM_TIMEOUT = 3e3;
	var PREVIEW_LENGTH = 200;
	var PLAIN_INPUT = {
		autocapitalize: "off",
		autocorrect: "off",
		autocomplete: "off",
		spellcheck: "false"
	};
	function formatChars(count) {
		return count.toLocaleString("en-US") + (count === 1 ? " character" : " characters");
	}
	var sizeOf = (item) => item.key.length + item.value.length;
	var signature = (items) => JSON.stringify(items.map((item) => [item.key, item.value]));
	/** Builds the storage UI into container. */
	function createStorageView(container, ctx, areas, options = {}) {
		const { ui, settings } = ctx;
		ui.addStyle(CSS, "tool:storage");
		const interval = options.interval ?? 1e3;
		const saved = settings.get("area", areas[0]?.id ?? "local");
		let area = areas.find((a) => a.id === saved) ?? areas[0];
		let items = [];
		let lastSignature = "";
		let text = "";
		let detail = null;
		let raw = false;
		let timer = null;
		let confirmTimer = null;
		const chips = areas.map((entry) => h("button", {
			class: "sto-chip",
			type: "button",
			"data-area": entry.id,
			"aria-pressed": String(entry === area),
			onclick: () => selectArea(entry.id)
		}, entry.id === "local" ? "Local" : entry.id === "session" ? "Session" : "Cookies"));
		const filterInput = h("input", {
			class: "sto-filter",
			type: "search",
			placeholder: "Filter keys and values",
			"aria-label": "Filter items",
			...PLAIN_INPUT
		});
		filterInput.addEventListener("input", () => {
			text = filterInput.value.trim().toLowerCase();
			renderList();
		});
		const addButton = h("button", {
			class: "sto-btn sto-add",
			type: "button",
			onclick: () => openDetail({ mode: "new" })
		}, "Add");
		const clearButton = h("button", {
			class: "sto-btn sto-clear",
			type: "button",
			onclick: () => clearClicked()
		}, "Clear");
		const toolbar = h("div", { class: "sto-toolbar" }, [h("div", { class: "sto-row-areas" }, chips), h("div", { class: "sto-row-actions" }, [
			filterInput,
			addButton,
			clearButton
		])]);
		const summary = h("div", {
			class: "sto-summary",
			role: "status"
		});
		const notice = h("div", {
			class: "sto-notice",
			hidden: true
		});
		const list = h("div", { class: "sto-list" });
		const listView = h("div", {
			class: "sto",
			"data-view": "list"
		}, [
			toolbar,
			summary,
			notice,
			list
		]);
		const detailView = h("div", {
			class: "sto-detail",
			"data-view": "detail",
			hidden: true
		});
		const root = h("div", { class: "sto" }, [listView, detailView]);
		container.appendChild(root);
		list.addEventListener("click", (event) => {
			const row = event.target.closest(".sto-row");
			if (row) openDetail({
				mode: "item",
				key: items[Number(row.dataset.index)]?.key
			});
		});
		list.addEventListener("keydown", (event) => {
			const row = event.target.closest(".sto-row");
			if (row && (event.key === "Enter" || event.key === " ")) {
				event.preventDefault();
				row.click();
			}
		});
		function read() {
			const problem = area.error();
			items = problem ? [] : area.items();
			lastSignature = (problem ?? "") + signature(items);
		}
		function refresh() {
			const before = lastSignature;
			read();
			if (lastSignature === before) return;
			renderList();
			if (detail) renderDetail();
		}
		function selectArea(id) {
			area = areas.find((a) => a.id === id);
			settings.set("area", id);
			for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset.area === id));
			resetConfirm();
			detail = null;
			showList();
			read();
			renderList();
		}
		const matches = (item) => !text || item.key.toLowerCase().includes(text) || item.value.toLowerCase().includes(text);
		function renderList() {
			const problem = area.error();
			const usable = problem === null;
			addButton.toggleAttribute("disabled", !usable);
			clearButton.toggleAttribute("disabled", !usable || items.length === 0);
			notice.hidden = usable && area.id !== "cookies";
			notice.className = "sto-notice" + (usable ? "" : " sto-error");
			notice.textContent = usable ? "Only cookies that JavaScript can read are listed. HttpOnly cookies, and every cookie’s path, domain, expiry, and flags, are hidden from pages." : `${area.label} isn’t available on this page: ${problem}`;
			const rows = [];
			items.forEach((item, index) => {
				if (!matches(item)) return;
				const row = h("div", {
					class: "sto-row",
					"data-index": String(index),
					role: "button",
					tabindex: "0"
				}, [
					span("sto-key", item.key === "" ? "(no name)" : item.key),
					span("sto-size", formatChars(sizeOf(item))),
					span("sto-value", item.value === "" ? "(empty)" : truncate(item.value, PREVIEW_LENGTH))
				]);
				row.title = item.key;
				rows.push(row);
			});
			if (!rows.length && usable) rows.push(h("div", { class: "sto-empty" }, items.length ? "No items match the filter." : `No items in ${area.label.toLowerCase()}.`));
			list.replaceChildren(...rows);
			const shown = items.filter(matches);
			const total = shown.reduce((sum, item) => sum + sizeOf(item), 0);
			const count = shown.length === items.length ? `${items.length}` : `${shown.length} of ${items.length}`;
			const hidden = usable ? area.hidden() : 0;
			summary.textContent = usable ? `${count} ${items.length === 1 ? "item" : "items"} · ${formatChars(total)}` + (hidden ? ` · ${hidden} OnTheGo ${hidden === 1 ? "setting" : "settings"} hidden` : "") : "";
		}
		function resetConfirm() {
			if (confirmTimer) clearTimeout(confirmTimer);
			confirmTimer = null;
			clearButton.classList.remove("confirm");
			clearButton.textContent = "Clear";
		}
		function clearClicked() {
			if (!confirmTimer) {
				clearButton.classList.add("confirm");
				clearButton.textContent = "Tap again to clear";
				confirmTimer = setTimeout(resetConfirm, CONFIRM_TIMEOUT);
				return;
			}
			resetConfirm();
			let failure = null;
			try {
				area.clear();
			} catch (err) {
				failure = err.message;
			}
			refresh();
			if (failure) {
				notice.hidden = false;
				notice.className = "sto-notice sto-error";
				notice.textContent = failure;
			}
		}
		function showList() {
			detailView.hidden = true;
			listView.hidden = false;
		}
		function openDetail(next) {
			resetConfirm();
			detail = next;
			raw = false;
			listView.hidden = true;
			detailView.hidden = false;
			renderDetail(true);
		}
		function back() {
			detail = null;
			showList();
			read();
			renderList();
		}
		let keyInput = null;
		let valueInput = null;
		let loadedValue = "";
		let valueSection = null;
		let status = null;
		function section(title, children, action) {
			return h("div", { class: "sto-section" }, [h("div", { class: "sto-section-title" }, [span("", title), action ?? null]), ...children]);
		}
		function currentItem() {
			return detail?.mode === "item" ? items.find((item) => item.key === detail.key) : void 0;
		}
		function buildValueSection(item) {
			if (!item) return section("Value", [h("div", { class: "sto-note" }, "This item no longer exists. Save to write it again.")]);
			const json = parseJson(item.value);
			const toggle = json.ok ? h("button", {
				class: "sto-btn sto-raw",
				type: "button",
				"aria-pressed": String(raw),
				onclick: () => {
					raw = !raw;
					renderDetail();
				}
			}, raw ? "Parsed" : "Raw") : void 0;
			const body = json.ok && !raw ? h("div", { class: "sto-tree" }, [ui.inspect(json.value, { expand: true })]) : h("pre", { class: "sto-pre" }, item.value === "" ? "(empty)" : item.value);
			return section("Value", [h("div", { class: "sto-note" }, formatChars(sizeOf(item))), body], toggle);
		}
		/** Builds the page on first open; later calls update the value without touching what is being typed. */
		function renderDetail(first = false) {
			const isNew = detail?.mode === "new";
			const item = currentItem();
			if (!first && valueSection) {
				if (!isNew) {
					const next = buildValueSection(item);
					valueSection.replaceWith(next);
					valueSection = next;
				}
				if (item && valueInput && valueInput.value === loadedValue) {
					valueInput.value = item.value;
					loadedValue = item.value;
				}
				return;
			}
			const title = isNew ? "New item" : detail.key || "(no name)";
			const head = h("div", { class: "sto-detail-head" }, [h("button", {
				class: "sto-btn sto-back",
				type: "button",
				"aria-label": "Back to the list",
				onclick: back
			}, "‹ Back"), span("sto-detail-title", title)]);
			keyInput = h("input", {
				class: "sto-input sto-edit-key",
				type: "text",
				"aria-label": "Key",
				...PLAIN_INPUT
			});
			keyInput.value = isNew ? "" : detail.key;
			valueInput = h("textarea", {
				class: "sto-input sto-edit-value",
				rows: "6",
				"aria-label": "Value",
				...PLAIN_INPUT
			});
			loadedValue = item?.value ?? "";
			valueInput.value = loadedValue;
			status = h("div", {
				class: "sto-status",
				role: "status"
			});
			const actions = h("div", { class: "sto-actions" }, [h("button", {
				class: "sto-btn sto-primary sto-save",
				type: "button",
				onclick: save
			}, isNew ? "Add" : "Save"), isNew ? null : h("button", {
				class: "sto-btn sto-danger sto-delete",
				type: "button",
				onclick: remove
			}, "Delete")]);
			const editor = section(isNew ? "New item" : "Edit", [
				h("label", { class: "sto-label" }, ["Key", keyInput]),
				h("label", { class: "sto-label" }, ["Value", valueInput]),
				actions,
				status
			]);
			valueSection = isNew ? h("div", { hidden: true }) : buildValueSection(item);
			detailView.replaceChildren(head, valueSection, editor);
			if (isNew) keyInput.focus();
		}
		function setStatus(text, error) {
			if (!status) return;
			status.textContent = text;
			status.classList.toggle("sto-error", error);
		}
		function save() {
			const key = keyInput.value;
			const value = valueInput.value;
			const previous = detail?.mode === "item" ? detail.key : null;
			if (area.id !== "cookies" && key === "" && previous !== "") {
				setStatus("Enter a key.", true);
				return;
			}
			try {
				area.set(key, value);
				if (previous !== null && previous !== key) area.remove(previous);
			} catch (err) {
				setStatus(err.message, true);
				return;
			}
			const wasNew = detail?.mode === "new";
			detail = {
				mode: "item",
				key
			};
			read();
			renderList();
			if (wasNew || previous !== key) renderDetail(true);
			else {
				loadedValue = value;
				renderDetail();
			}
			setStatus("Saved.", false);
		}
		function remove() {
			try {
				area.remove(detail.key);
			} catch (err) {
				setStatus(err.message, true);
				return;
			}
			back();
		}
		function show() {
			refresh();
			if (!timer && interval > 0) timer = setInterval(refresh, interval);
		}
		function hide() {
			if (timer) clearInterval(timer);
			timer = null;
		}
		read();
		renderList();
		return {
			refresh,
			show,
			hide,
			destroy() {
				hide();
				resetConfirm();
				root.remove();
			}
		};
	}
	// src/tools/storage/index.ts
	/*!
	* OnTheGo tool: Storage. Lists and edits localStorage, sessionStorage, and
	* the cookies JavaScript can read.
	*/
	var otg = window.OnTheGo;
	if (!otg || !otg.__bootstrapped) console.warn("[OnTheGo] tools/storage.js needs bootstrap.js to run first.");
	else {
		let view = null;
		otg.register({
			id: "storage",
			title: "Storage",
			mount(container, ctx) {
				const hiddenPrefix = otg.storagePrefix;
				view = createStorageView(container, ctx, [
					createWebStorageArea(window, "localStorage", { hiddenPrefix }),
					createWebStorageArea(window, "sessionStorage", { hiddenPrefix }),
					createCookieArea(document, location)
				]);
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
