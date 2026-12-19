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
	// src/tools/storage/idb.ts
	var done = (request) => new Promise((resolve, reject) => {
		request.onsuccess = request.onerror = () => request.error ? reject(request.error) : resolve(request.result);
	});
	var finished = (tx) => new Promise((resolve, reject) => {
		tx.oncomplete = tx.onerror = tx.onabort = (event) => event.type === "complete" ? resolve() : reject(tx.error ?? /* @__PURE__ */ new Error("The transaction was aborted"));
	});
	/** Every database on this origin, or null when the browser can't list them (indexedDB.databases is missing). */
	async function listDatabases(factory) {
		if (typeof factory.databases !== "function") return null;
		return (await factory.databases()).filter((db) => typeof db.name === "string").map((db) => ({
			name: db.name,
			version: db.version ?? 0
		})).sort((a, b) => a.name.localeCompare(b.name));
	}
	/** Opens an existing database without changing it; rejects when there is no database with that name. */
	function openExisting(factory, name) {
		return new Promise((resolve, reject) => {
			const request = factory.open(name);
			let missing = false;
			request.onupgradeneeded = (event) => {
				if (event.oldVersion === 0) {
					missing = true;
					request.transaction?.abort();
				}
			};
			request.onsuccess = request.onerror = () => {
				if (request.error) {
					reject(missing ? /* @__PURE__ */ new Error("There is no database named \"" + name + "\".") : request.error);
					return;
				}
				const db = request.result;
				db.onversionchange = () => db.close();
				resolve(db);
			};
		});
	}
	async function withDatabase(factory, name, work) {
		const db = await openExisting(factory, name);
		try {
			return await work(db);
		} finally {
			db.close();
		}
	}
	function describeDatabase(factory, name) {
		return withDatabase(factory, name, async (db) => {
			const names = Array.from(db.objectStoreNames).sort();
			if (!names.length) return {
				version: db.version,
				stores: []
			};
			const tx = db.transaction(names, "readonly");
			const stores = await Promise.all(names.map(async (storeName) => {
				const store = tx.objectStore(storeName);
				return {
					name: storeName,
					keyPath: store.keyPath,
					autoIncrement: store.autoIncrement,
					indexes: Array.from(store.indexNames).sort(),
					count: await done(store.count())
				};
			}));
			return {
				version: db.version,
				stores
			};
		});
	}
	/** Up to limit records in key order, starting after the key `after` when given. */
	function readRecords(factory, name, storeName, options) {
		return withDatabase(factory, name, (db) => new Promise((resolve, reject) => {
			const store = db.transaction(storeName, "readonly").objectStore(storeName);
			const range = options.after === void 0 ? null : IDBKeyRange.lowerBound(options.after, true);
			const request = store.openCursor(range);
			const records = [];
			request.onsuccess = request.onerror = () => {
				if (request.error) {
					reject(request.error);
					return;
				}
				const cursor = request.result;
				if (!cursor) resolve({
					records,
					more: false
				});
				else if (records.length === options.limit) resolve({
					records,
					more: true
				});
				else {
					records.push({
						key: cursor.primaryKey,
						value: cursor.value
					});
					cursor.continue();
				}
			};
		}));
	}
	/** One record by its key, or null when there is none. */
	function readRecord(factory, name, storeName, key) {
		return withDatabase(factory, name, async (db) => {
			const store = db.transaction(storeName, "readonly").objectStore(storeName);
			const found = await done(store.getKey(key));
			return found === void 0 ? null : {
				key: found,
				value: await done(store.get(key))
			};
		});
	}
	async function write(factory, name, storeName, work) {
		return withDatabase(factory, name, async (db) => {
			const tx = db.transaction(storeName, "readwrite");
			const result = done(work(tx.objectStore(storeName)));
			await finished(tx);
			return result;
		});
	}
	/** Writes a record. Stores with a key path take the key from the value; others need key (or generate one). */
	async function putRecord(factory, name, storeName, value, key) {
		return await write(factory, name, storeName, (store) => store.keyPath === null && key !== void 0 ? store.put(value, key) : store.put(value));
	}
	async function deleteRecord(factory, name, storeName, key) {
		await write(factory, name, storeName, (store) => store.delete(key));
	}
	async function clearStore(factory, name, storeName) {
		await write(factory, name, storeName, (store) => store.clear());
	}
	/** Deletes a database. Resolves 'blocked' when the page holds it open; the browser deletes it once the page lets go. */
	function deleteDatabase(factory, name) {
		return new Promise((resolve, reject) => {
			const request = factory.deleteDatabase(name);
			let blocked = false;
			request.onblocked = () => {
				blocked = true;
				resolve("blocked");
			};
			request.onsuccess = request.onerror = () => {
				if (request.error) reject(request.error);
				else if (!blocked) resolve("deleted");
			};
		});
	}
	/** A key as it would be typed: strings quoted, dates and binary keys described. */
	function formatKey(key) {
		if (typeof key === "string") return JSON.stringify(key);
		if (typeof key === "number") return String(key);
		if (key instanceof Date) return "Date(" + key.toISOString() + ")";
		if (Array.isArray(key)) return "[" + key.map(formatKey).join(", ") + "]";
		return "binary (" + key.byteLength + " bytes)";
	}
	/** Reads a typed key: JSON when it parses (numbers, quoted strings, arrays), otherwise the text itself. */
	function parseKey(text) {
		try {
			const value = JSON.parse(text);
			if (typeof value === "number" || typeof value === "string" || Array.isArray(value)) return value;
		} catch {}
		return text;
	}
	/** The value as editable JSON, or null when it doesn't survive JSON (dates, maps, binary data, cycles). */
	function valueAsJson(value) {
		try {
			return sameShape(value) ? JSON.stringify(value, null, 2) : null;
		} catch {
			return null;
		}
	}
	/** Whether value is made only of things JSON keeps as they are. */
	function sameShape(value) {
		if (value === null || typeof value === "string" || typeof value === "boolean") return true;
		if (typeof value === "number") return Number.isFinite(value);
		if (Array.isArray(value)) return value.every(sameShape);
		if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) return Object.values(value).every(sameShape);
		return false;
	}
	// src/shared/icons.ts
	/**
	* Icon buttons shared by the tools, in the style of desktop DevTools
	* toolbars. Each icon is the inside of a 24×24 stroked SVG; they are drawn
	* for OnTheGo. Every icon button carries an aria-label and a title, so
	* screen readers and long-press tooltips still say what it does.
	*/
	var ICON_CLEAR = "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"/>";
	var ICON_REFRESH = "<path d=\"M19.5 12a7.5 7.5 0 1 1-2.2-5.3\"/><polyline points=\"19.5 4 19.5 9 14.5 9\"/>";
	var ICON_BACK = "<polyline points=\"15 5 8 12 15 19\"/>";
	var ICON_DELETE = "<line x1=\"4\" y1=\"7\" x2=\"20\" y2=\"7\"/><path d=\"M9 7V4.5h6V7\"/><path d=\"M6.5 7l1 13h9l1-13\"/><line x1=\"10\" y1=\"11\" x2=\"10\" y2=\"16\"/><line x1=\"14\" y1=\"11\" x2=\"14\" y2=\"16\"/>";
	var ICON_DOWNLOAD = "<line x1=\"12\" y1=\"4\" x2=\"12\" y2=\"15\"/><polyline points=\"7 10 12 15 17 10\"/><line x1=\"5\" y1=\"20\" x2=\"19\" y2=\"20\"/>";
	var ICON_FOLDER_PLUS = "<path d=\"M3 6h6l2 2h10v11H3z\"/><line x1=\"12\" y1=\"11\" x2=\"12\" y2=\"17\"/><line x1=\"9\" y1=\"14\" x2=\"15\" y2=\"14\"/>";
	var ICON_FILE_PLUS = "<path d=\"M6 3h8l4 4v14H6z\"/><polyline points=\"14 3 14 7 18 7\"/><line x1=\"12\" y1=\"11\" x2=\"12\" y2=\"17\"/><line x1=\"9\" y1=\"14\" x2=\"15\" y2=\"14\"/>";
	var ICON_PLUS = "<line x1=\"12\" y1=\"5\" x2=\"12\" y2=\"19\"/><line x1=\"5\" y1=\"12\" x2=\"19\" y2=\"12\"/>";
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
	/** How long a confirm button waits for its second tap, in ms. */
	var CONFIRM_TIMEOUT = 3e3;
	/**
	* An icon button for something that can't be undone: the first tap shows
	* "Tap again to …" beside the icon, and only a second tap within
	* CONFIRM_TIMEOUT runs action. text, if given, is shown beside the icon
	* until then.
	*/
	function confirmButton$1(paths, label, className, action, text) {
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
	// src/tools/storage/pane.ts
	/**
	* Shared parts of the Storage tool's IndexedDB and Files panes: a
	* breadcrumb header with a refresh button, a status line, and a button
	* that needs a second tap.
	*/
	var PLAIN_INPUT$1 = {
		autocapitalize: "off",
		autocorrect: "off",
		autocomplete: "off",
		spellcheck: "false"
	};
	function createPaneFrame(onRefresh) {
		const crumbs = h("div", { class: "sto-crumbs" });
		const refresh = iconButton(ICON_REFRESH, "Refresh", {
			className: "sto-refresh",
			onClick: onRefresh
		});
		const status = h("div", {
			class: "sto-status",
			role: "status"
		});
		const body = h("div", { class: "sto-pane-body" });
		return {
			root: h("div", { class: "sto-pane" }, [
				h("div", { class: "sto-pane-head" }, [crumbs, refresh]),
				status,
				body
			]),
			body,
			setCrumbs(list) {
				crumbs.replaceChildren(...list.flatMap((crumb, i) => {
					const part = crumb.onClick ? h("button", {
						class: "sto-crumb",
						type: "button",
						onclick: crumb.onClick
					}, crumb.label) : h("span", { class: "sto-crumb current" }, crumb.label);
					return i ? [h("span", { class: "sto-crumb-sep" }, "›"), part] : [part];
				}));
				crumbs.scrollLeft = crumbs.scrollWidth;
			},
			setStatus(text, error = false) {
				status.textContent = text;
				status.classList.toggle("sto-error", error);
			}
		};
	}
	/** A button that asks for a second tap before running action. */
	function confirmButton(paths, label, className, action, text) {
		return confirmButton$1(paths, label, className, action, text ?? label);
	}
	/** The message of anything thrown (DOMException isn't an Error everywhere). */
	function errorMessage(err) {
		const message = typeof err === "object" && err !== null ? err.message : void 0;
		return typeof message === "string" && message ? message : String(err);
	}
	function previewValue(value) {
		let text;
		try {
			text = JSON.stringify(value) ?? String(value);
		} catch {
			text = String(value);
		}
		return truncate(text, 160);
	}
	function describeKeyPath(store) {
		return (store.keyPath === null ? "out-of-line keys" : "key path " + (Array.isArray(store.keyPath) ? store.keyPath.join(", ") : store.keyPath)) + (store.autoIncrement ? ", auto-increment" : "");
	}
	function createIndexedDbPane(host, ui, factory) {
		let place = { level: "databases" };
		let records = [];
		let more = false;
		let storeInfo = null;
		/** Ignores results that arrive after the user has moved on. */
		let generation = 0;
		const frame = createPaneFrame(() => render());
		host.appendChild(frame.root);
		const report = (err) => frame.setStatus(errorMessage(err), true);
		const go = (next) => {
			place = next;
			frame.setStatus("");
			render();
		};
		function crumbs() {
			const list = [{
				label: "Databases",
				onClick: () => go({ level: "databases" })
			}];
			if (place.level !== "databases") list.push({
				label: place.db,
				onClick: () => go({
					level: "database",
					db: place.db
				})
			});
			if (place.level === "store" || place.level === "record" || place.level === "new") {
				const { db, store } = place;
				list.push({
					label: store,
					onClick: () => go({
						level: "store",
						db,
						store
					})
				});
			}
			if (place.level === "record") list.push({ label: formatKey(place.key) });
			if (place.level === "new") list.push({ label: "New record" });
			delete list[list.length - 1].onClick;
			frame.setCrumbs(list);
		}
		const note = (text) => h("div", { class: "sto-note" }, text);
		const row = (key, size, value, onClick) => {
			const el = h("div", {
				class: "sto-row",
				role: "button",
				tabindex: "0"
			}, [
				span("sto-key", key),
				span("sto-size", size),
				span("sto-value", value)
			]);
			el.addEventListener("click", onClick);
			el.addEventListener("keydown", (event) => {
				if (event.key === "Enter") onClick();
			});
			return el;
		};
		async function render() {
			const mine = ++generation;
			crumbs();
			const show = (...nodes) => {
				if (mine === generation) frame.body.replaceChildren(...nodes.filter((n) => n !== null));
			};
			if (!factory) {
				show(note("IndexedDB isn’t available on this page."));
				return;
			}
			try {
				if (place.level === "databases") show(...await databasesView());
				else if (place.level === "database") show(...await databaseView(place.db));
				else if (place.level === "store") show(...await storeView(place.db, place.store, false));
				else if (place.level === "record") show(...await recordView(place.db, place.store, place.key));
				else show(...await newRecordView(place.db, place.store));
			} catch (err) {
				if (mine !== generation) return;
				frame.setStatus(errorMessage(err), true);
				show();
			}
		}
		async function databasesView() {
			const dbs = await listDatabases(factory);
			const nameInput = h("input", {
				class: "sto-input",
				type: "text",
				placeholder: "Database name",
				"aria-label": "Database name",
				...PLAIN_INPUT$1
			});
			const open = h("form", { class: "sto-open-db" }, [nameInput, h("button", {
				class: "sto-btn",
				type: "submit"
			}, "Open")]);
			open.addEventListener("submit", (event) => {
				event.preventDefault();
				const name = nameInput.value.trim();
				if (!name) return;
				openExisting(factory, name).then((db) => {
					db.close();
					go({
						level: "database",
						db: name
					});
				}, report);
			});
			if (dbs === null) return [note("This browser can’t list databases. Type the name of one to open it."), open];
			if (!dbs.length) return [note("No databases on this page."), open];
			return [h("div", { class: "sto-summary" }, dbs.length + (dbs.length === 1 ? " database" : " databases")), ...dbs.map((db) => row(db.name, "version " + db.version, "", () => go({
				level: "database",
				db: db.name
			})))];
		}
		async function databaseView(db) {
			const info = await describeDatabase(factory, db);
			const remove = confirmButton(ICON_DELETE, "Delete database", "sto-delete-db", () => {
				deleteDatabase(factory, db).then((result) => {
					go({ level: "databases" });
					if (result === "blocked") frame.setStatus("The page has this database open; it will be deleted when the page closes it.", true);
					else frame.setStatus("Deleted " + db + ".");
				}, report);
			});
			const rows = info.stores.map((store) => row(store.name, store.count + (store.count === 1 ? " record" : " records"), describeKeyPath(store) + (store.indexes.length ? "; indexes: " + store.indexes.join(", ") : ""), () => go({
				level: "store",
				db,
				store: store.name
			})));
			return [
				h("div", { class: "sto-summary" }, "Version " + info.version + " · " + info.stores.length + (info.stores.length === 1 ? " object store" : " object stores")),
				...rows.length ? rows : [note("No object stores.")],
				h("div", { class: "sto-actions" }, [remove])
			];
		}
		async function findStore(db, store) {
			const found = (await describeDatabase(factory, db)).stores.find((s) => s.name === store);
			if (!found) throw new Error("There is no object store named \"" + store + "\".");
			return found;
		}
		async function storeView(db, store, append) {
			storeInfo = await findStore(db, store);
			const page = await readRecords(factory, db, store, {
				after: append && records.length ? records[records.length - 1].key : void 0,
				limit: 50
			});
			records = append ? records.concat(page.records) : page.records;
			more = page.more;
			const add = iconButton(ICON_PLUS, "Add a record", {
				className: "sto-add-record",
				onClick: () => go({
					level: "new",
					db,
					store
				})
			});
			const clear = confirmButton(ICON_CLEAR, "Clear", "sto-clear-store", () => {
				clearStore(factory, db, store).then(() => {
					frame.setStatus("Cleared " + store + ".");
					render();
				}, report);
			});
			clear.disabled = !storeInfo.count;
			const loadMore = more ? h("button", {
				class: "sto-btn sto-more",
				type: "button",
				onclick: () => {
					const mine = ++generation;
					storeView(db, store, true).then((nodes) => {
						if (mine === generation) frame.body.replaceChildren(...nodes);
					}, report);
				}
			}, "Load more") : null;
			const rows = records.map((record) => row(formatKey(record.key), "", previewValue(record.value), () => go({
				level: "record",
				db,
				store,
				key: record.key
			})));
			return [
				h("div", { class: "sto-row-actions sto-pad" }, [add, clear]),
				h("div", { class: "sto-summary" }, `Showing ${records.length} of ${storeInfo.count} · ${describeKeyPath(storeInfo)}`),
				...rows.length ? rows : [note("No records.")],
				...loadMore ? [h("div", { class: "sto-actions" }, [loadMore])] : []
			];
		}
		function editor(initial, onSave, label) {
			const textarea = h("textarea", {
				class: "sto-input sto-edit-value",
				rows: "8",
				"aria-label": "Value as JSON",
				...PLAIN_INPUT$1
			});
			textarea.value = initial;
			const save = h("button", {
				class: "sto-btn sto-primary sto-save",
				type: "button",
				onclick: () => {
					let value;
					try {
						value = JSON.parse(textarea.value);
					} catch (err) {
						frame.setStatus("Not valid JSON: " + errorMessage(err), true);
						return;
					}
					onSave(value);
				}
			}, label);
			return [h("label", { class: "sto-label" }, ["Value (JSON)", textarea]), h("div", { class: "sto-actions" }, [save])];
		}
		async function recordView(db, store, key) {
			const record = await readRecord(factory, db, store, key);
			if (!record) return [note("This record no longer exists.")];
			const json = valueAsJson(record.value);
			const remove = confirmButton(ICON_DELETE, "Delete", "sto-delete-record", () => {
				deleteRecord(factory, db, store, key).then(() => {
					go({
						level: "store",
						db,
						store
					});
					frame.setStatus("Deleted " + formatKey(key) + ".");
				}, report);
			});
			const save = (value) => {
				putRecord(factory, db, store, value, key).then(async (written) => {
					if (factory.cmp(written, key) === 0) {
						frame.setStatus("Saved.");
						render();
						return;
					}
					await deleteRecord(factory, db, store, key);
					go({
						level: "record",
						db,
						store,
						key: written
					});
					frame.setStatus("Saved as " + formatKey(written) + ".");
				}, report);
			};
			return [
				h("div", { class: "sto-section" }, [h("div", { class: "sto-section-title" }, [span("", "Key")]), h("pre", { class: "sto-pre" }, formatKey(key))]),
				h("div", { class: "sto-section" }, [h("div", { class: "sto-section-title" }, [span("", "Value")]), h("div", { class: "sto-tree" }, [ui.inspect(record.value, { expand: true })])]),
				h("div", { class: "sto-section sto-pad" }, json === null ? [note("This value holds things JSON can’t show (such as dates, maps, or binary data), so it can’t be edited here."), h("div", { class: "sto-actions" }, [remove])] : [...editor(json, save, "Save"), h("div", { class: "sto-actions" }, [remove])])
			];
		}
		async function newRecordView(db, store) {
			const info = await findStore(db, store);
			const needsKey = info.keyPath === null;
			const keyInput = h("input", {
				class: "sto-input sto-new-key",
				type: "text",
				"aria-label": "Key",
				placeholder: info.autoIncrement ? "Leave empty to generate one" : "\"id\" or 42",
				...PLAIN_INPUT$1
			});
			const add = (value) => {
				const keyText = keyInput.value.trim();
				if (needsKey && !keyText && !info.autoIncrement) {
					frame.setStatus("Enter a key.", true);
					return;
				}
				putRecord(factory, db, store, value, needsKey && keyText ? parseKey(keyText) : void 0).then((key) => {
					go({
						level: "record",
						db,
						store,
						key
					});
					frame.setStatus("Added.");
				}, report);
			};
			return [h("div", { class: "sto-section sto-pad" }, [needsKey ? h("label", { class: "sto-label" }, ["Key", keyInput]) : note("The key comes from the value’s " + describeKeyPath(info) + "."), ...editor(info.keyPath === null ? "\"\"" : "{}", add, "Add")])];
		}
		return {
			show: () => void render(),
			destroy() {
				generation++;
				frame.root.remove();
			}
		};
	}
	// src/shared/format.ts
	/** Sizes in the units desktop DevTools use (1 kB = 1000 bytes). */
	function formatBytes(bytes) {
		if (bytes == null) return "–";
		if (bytes < 1e3) return bytes + " B";
		if (bytes < 1e6) return (bytes / 1e3).toFixed(1) + " kB";
		return (bytes / 1e3 / 1e3).toFixed(1) + " MB";
	}
	/** The root folder, or null when the browser has no origin private file system. */
	async function rootDirectory(storage) {
		if (!storage || typeof storage.getDirectory !== "function") return null;
		return storage.getDirectory();
	}
	/** The folder at path (a list of folder names) under root. */
	async function resolvePath(root, path) {
		let dir = root;
		for (const name of path) dir = await dir.getDirectoryHandle(name);
		return dir;
	}
	async function handles(dir) {
		const it = dir;
		const out = [];
		if (typeof it.values === "function") for await (const handle of it.values()) out.push(handle);
		else if (typeof it.entries === "function") for await (const [, handle] of it.entries()) out.push(handle);
		else throw new Error("This browser can’t list the files in a folder.");
		return out;
	}
	/** The folder's contents: folders first, then files, each by name. */
	async function listEntries(dir) {
		return (await Promise.all((await handles(dir)).map(async (handle) => {
			if (handle.kind === "directory") return {
				name: handle.name,
				kind: "directory"
			};
			const file = await handle.getFile();
			return {
				name: handle.name,
				kind: "file",
				size: file.size,
				type: file.type,
				lastModified: file.lastModified
			};
		}))).sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1);
	}
	async function readFile(dir, name) {
		return (await dir.getFileHandle(name)).getFile();
	}
	/** Whether files can be written from the page (createWritable; Safari only allows writing from workers). */
	function canWrite(win) {
		return !!win.FileSystemFileHandle && typeof win.FileSystemFileHandle.prototype.createWritable === "function";
	}
	/** Replaces a file's contents with text, creating the file if needed. */
	async function writeFile(dir, name, text) {
		const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
		await writable.write(text);
		await writable.close();
	}
	async function makeDirectory(dir, name) {
		await dir.getDirectoryHandle(name, { create: true });
	}
	async function makeFile(dir, name) {
		await dir.getFileHandle(name, { create: true });
	}
	/** Deletes a file, or a folder with everything in it. */
	async function removeEntry(dir, name) {
		await dir.removeEntry(name, { recursive: true });
	}
	/** The file's text, or null when it is too big or doesn't look like text. */
	async function textOf(file) {
		if (file.size > 1048576) return null;
		if (file.type && !/^text\/|json|xml|javascript|csv|yaml|svg/.test(file.type)) return null;
		const text = await file.text();
		return text.includes("\0") ? null : text;
	}
	/** Folder and file names can't be empty, contain slashes, or be "." or "..". */
	function nameProblem(name) {
		if (!name) return "Enter a name.";
		if (name.includes("/") || name.includes("\\")) return "Names can’t contain slashes.";
		if (name === "." || name === "..") return "That name isn’t allowed.";
		return null;
	}
	// src/tools/storage/opfs-view.ts
	/** The Files pane: browse the origin private file system, view and edit files, and add or delete them. */
	function defaultFilesOptions(win) {
		let storage;
		try {
			storage = win.navigator.storage;
		} catch {
			storage = void 0;
		}
		return {
			storage,
			writable: canWrite(win)
		};
	}
	function createFilesPane(host, options) {
		const createUrl = options.createObjectURL ?? ((blob) => URL.createObjectURL(blob));
		const revokeUrl = options.revokeObjectURL ?? ((url) => URL.revokeObjectURL(url));
		let path = [];
		let file = null;
		let urls = [];
		let generation = 0;
		const frame = createPaneFrame(() => render());
		host.appendChild(frame.root);
		const report = (err) => frame.setStatus(errorMessage(err), true);
		const note = (text) => h("div", { class: "sto-note" }, text);
		const go = (nextPath, nextFile = null) => {
			path = nextPath;
			file = nextFile;
			frame.setStatus("");
			render();
		};
		function crumbs() {
			const list = [{
				label: "Files",
				onClick: () => go([])
			}, ...path.map((name, i) => ({
				label: name,
				onClick: () => go(path.slice(0, i + 1))
			}))];
			if (file) list.push({ label: file });
			delete list[list.length - 1].onClick;
			frame.setCrumbs(list);
		}
		function releaseUrls() {
			urls.forEach(revokeUrl);
			urls = [];
		}
		async function render() {
			const mine = ++generation;
			crumbs();
			releaseUrls();
			const show = (nodes) => {
				if (mine === generation) frame.body.replaceChildren(...nodes);
			};
			try {
				const root = await rootDirectory(options.storage);
				if (!root) {
					show([note("This browser doesn’t support the origin private file system.")]);
					return;
				}
				const dir = await resolvePath(root, path);
				show(file === null ? await folderView(dir, root) : await fileView(dir, file));
			} catch (err) {
				if (mine !== generation) return;
				report(err);
				show([]);
			}
		}
		function nameForm(label, create) {
			const input = h("input", {
				class: "sto-input",
				type: "text",
				placeholder: label + " name",
				"aria-label": label + " name",
				...PLAIN_INPUT$1
			});
			const form = h("form", { class: "sto-open-db sto-name-form" }, [input, h("button", {
				class: "sto-btn sto-primary",
				type: "submit"
			}, "Create")]);
			form.addEventListener("submit", (event) => {
				event.preventDefault();
				const name = input.value.trim();
				const problem = nameProblem(name);
				if (problem) {
					frame.setStatus(problem, true);
					return;
				}
				create(name).then(() => render(), report);
			});
			return form;
		}
		async function folderView(dir, root) {
			const entries = await listEntries(dir);
			const forms = h("div", {});
			const showForm = (label, create) => {
				forms.replaceChildren(nameForm(label, create));
				forms.querySelector("input").focus();
			};
			const actions = [iconButton(ICON_FOLDER_PLUS, "New folder", {
				className: "sto-new-folder",
				onClick: () => showForm("Folder", (name) => makeDirectory(dir, name))
			}), iconButton(ICON_FILE_PLUS, "New file", {
				className: "sto-new-file",
				onClick: () => showForm("File", (name) => makeFile(dir, name))
			})];
			if (path.length) actions.push(confirmButton(ICON_DELETE, "Delete folder", "sto-delete-folder", () => {
				const parent = path.slice(0, -1);
				resolvePath(root, parent).then((up) => removeEntry(up, path[path.length - 1])).then(() => {
					const gone = path[path.length - 1];
					go(parent);
					frame.setStatus("Deleted " + gone + ".");
				}, report);
			}));
			const files = entries.filter((e) => e.kind === "file");
			const folders = entries.length - files.length;
			const bytes = files.reduce((sum, e) => sum + e.size, 0);
			const rows = entries.map((entry) => entryRow(entry));
			return [
				h("div", { class: "sto-row-actions sto-pad" }, actions),
				forms,
				h("div", { class: "sto-summary" }, `${folders} ${folders === 1 ? "folder" : "folders"} · ${files.length} ${files.length === 1 ? "file" : "files"} · ${formatBytes(bytes)}`),
				...rows.length ? rows : [note("This folder is empty.")]
			];
		}
		function entryRow(entry) {
			const isDir = entry.kind === "directory";
			const row = h("div", {
				class: "sto-row",
				role: "button",
				tabindex: "0",
				"data-kind": entry.kind
			}, [
				span("sto-key", (isDir ? "📁 " : "") + entry.name),
				span("sto-size", isDir ? "" : formatBytes(entry.size)),
				span("sto-value", isDir ? "Folder" : [entry.type || "unknown type", new Date(entry.lastModified).toLocaleString()].join(" · "))
			]);
			const open = () => isDir ? go([...path, entry.name]) : go(path, entry.name);
			row.addEventListener("click", open);
			row.addEventListener("keydown", (event) => {
				if (event.key === "Enter") open();
			});
			return row;
		}
		async function fileView(dir, name) {
			const data = await readFile(dir, name);
			const url = createUrl(data);
			urls.push(url);
			const text = data.type.startsWith("image/") ? null : await textOf(data);
			const info = h("div", { class: "sto-section" }, [h("div", { class: "sto-section-title" }, [span("", "File")]), h("pre", { class: "sto-pre" }, [
				"Size: " + formatBytes(data.size),
				"Type: " + (data.type || "unknown"),
				"Modified: " + new Date(data.lastModified).toLocaleString()
			].join("\n"))]);
			const actions = h("div", { class: "sto-actions" }, [h("a", {
				class: "otg-ib sto-download",
				href: url,
				download: name,
				"aria-label": "Download " + name,
				title: "Download " + name
			}, [icon(ICON_DOWNLOAD), h("span", { class: "otg-ib-text" }, "Download")]), confirmButton(ICON_DELETE, "Delete", "sto-delete-file", () => {
				removeEntry(dir, name).then(() => {
					go(path);
					frame.setStatus("Deleted " + name + ".");
				}, report);
			})]);
			let preview;
			if (data.type.startsWith("image/")) preview = h("img", {
				class: "sto-preview-img",
				src: url,
				alt: name
			});
			else if (text === null) preview = note(data.size > 0 ? "This file isn’t text, or is too big to show here." : "This file is empty.");
			else if (options.writable) {
				const editor = h("textarea", {
					class: "sto-input sto-edit-value",
					rows: "10",
					"aria-label": "File contents",
					...PLAIN_INPUT$1
				});
				editor.value = text;
				const save = h("button", {
					class: "sto-btn sto-primary sto-save",
					type: "button",
					onclick: () => writeFile(dir, name, editor.value).then(() => {
						frame.setStatus("Saved.");
						render();
					}, report)
				}, "Save");
				actions.prepend(save);
				preview = h("div", { class: "sto-pad" }, [editor]);
			} else preview = h("pre", { class: "sto-pre" }, text);
			const nodes = [
				info,
				h("div", { class: "sto-section" }, [h("div", { class: "sto-section-title" }, [span("", "Contents")]), preview]),
				actions
			];
			if (text !== null && !options.writable) nodes.push(note("This browser only lets pages write these files from a worker, so they can’t be edited here."));
			return nodes;
		}
		return {
			show: () => void render(),
			destroy() {
				generation++;
				releaseUrls();
				frame.root.remove();
			}
		};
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
  .sto[hidden], .sto-detail[hidden], .sto-toolbar[hidden], .sto-pane-host[hidden] { display: none; }
  .sto-toolbar { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 6px 8px; border-bottom: 1px solid var(--border); }
  .sto-row-areas, .sto-row-actions { display: flex; gap: 6px; align-items: center; min-width: 0; }
  .sto-row-areas { overflow-x: auto; scrollbar-width: none; }
  .sto-row-areas::-webkit-scrollbar { display: none; }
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

  .sto-pane-host { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .sto-pane { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .sto-pane-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-bottom: 1px solid var(--border); }
  .sto-crumbs {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 2px; overflow-x: auto; scrollbar-width: none;
    font-family: var(--mono); font-size: 12px;
  }
  .sto-crumbs::-webkit-scrollbar { display: none; }
  .sto-crumb {
    flex: none; max-width: 60vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 6px 6px;
    border: 0; border-radius: 6px; background: none; color: var(--accent); font: inherit; cursor: pointer;
  }
  .sto-crumb.current { color: var(--fg); font-weight: 600; cursor: default; }
  .sto-crumb-sep { flex: none; color: var(--muted); }
  .sto-refresh { width: 32px; padding: 0; }
  .sto-pane-body {
    flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
    font-family: var(--mono); font-size: 12px;
  }
  .sto-pane-body .sto-note { padding: 10px; font-size: 12px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  .sto-pad { padding: 6px 10px; }
  .sto-open-db { display: flex; gap: 6px; padding: 6px 10px; }
  .sto-open-db .sto-input { flex: 1; min-width: 0; padding: 6px 10px; }
  .sto-btn.confirm { background: var(--err-bg); border-color: var(--err-border); color: var(--err-fg); }
  .sto-preview-img { display: block; max-width: calc(100% - 20px); max-height: 50vh; margin: 4px 10px; border-radius: 6px; background: var(--bg2); }
`;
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
		const panes = options.panes ?? [];
		const { ui, settings } = ctx;
		ui.addStyle(CSS, "tool:storage");
		const interval = options.interval ?? 1e3;
		const saved = settings.get("area", areas[0]?.id ?? "local");
		let area = areas.find((a) => a.id === saved) ?? areas[0];
		/** The IndexedDB or Files pane, when one of those chips is chosen. */
		let pane = null;
		const paneHost = h("div", {
			class: "sto-pane-host",
			hidden: true
		});
		let items = [];
		let lastSignature = "";
		let text = "";
		let detail = null;
		let raw = false;
		let timer = null;
		let confirmTimer = null;
		const chips = [...areas.map((entry) => h("button", {
			class: "sto-chip",
			type: "button",
			"data-area": entry.id,
			"aria-pressed": String(entry === area),
			onclick: () => selectArea(entry.id)
		}, entry.id === "local" ? "Local" : entry.id === "session" ? "Session" : "Cookies")), ...panes.map((entry) => h("button", {
			class: "sto-chip",
			type: "button",
			"data-area": entry.id,
			"aria-pressed": "false",
			onclick: () => selectPane(entry)
		}, entry.label))];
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
		const addButton = iconButton(ICON_PLUS, "Add an item", {
			className: "sto-add",
			onClick: () => openDetail({ mode: "new" })
		});
		const clearButton = iconButton(ICON_CLEAR, "Clear", {
			className: "sto-clear otg-ib-danger",
			onClick: () => clearClicked()
		});
		const areasRow = h("div", { class: "sto-toolbar sto-areas" }, [h("div", { class: "sto-row-areas" }, chips)]);
		const toolbar = h("div", { class: "sto-toolbar" }, [h("div", { class: "sto-row-actions" }, [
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
		const root = h("div", { class: "sto" }, [
			areasRow,
			listView,
			detailView,
			paneHost
		]);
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
			if (pane) return;
			const before = lastSignature;
			read();
			if (lastSignature === before) return;
			renderList();
			if (detail) renderDetail();
		}
		function pressChip(id) {
			for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset.area === id));
		}
		function closePane() {
			pane?.view.destroy();
			pane = null;
			paneHost.hidden = true;
		}
		function selectPane(entry) {
			settings.set("area", entry.id);
			pressChip(entry.id);
			resetConfirm();
			detail = null;
			closePane();
			listView.hidden = true;
			detailView.hidden = true;
			paneHost.hidden = false;
			pane = {
				id: entry.id,
				view: entry.mount(paneHost)
			};
			pane.view.show();
		}
		function selectArea(id) {
			closePane();
			area = areas.find((a) => a.id === id);
			settings.set("area", id);
			pressChip(id);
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
			clearButton.setAttribute("aria-label", "Clear");
			clearButton.querySelector(".otg-ib-text")?.remove();
		}
		function clearClicked() {
			if (!confirmTimer) {
				clearButton.classList.add("confirm");
				clearButton.setAttribute("aria-label", "Tap again to clear");
				clearButton.appendChild(h("span", { class: "otg-ib-text" }, "Tap again to clear"));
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
			areasRow.hidden = false;
		}
		function openDetail(next) {
			resetConfirm();
			detail = next;
			raw = false;
			listView.hidden = true;
			areasRow.hidden = true;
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
			const head = h("div", { class: "sto-detail-head" }, [iconButton(ICON_BACK, "Back to the list", {
				className: "sto-back",
				onClick: back
			}), span("sto-detail-title", title)]);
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
			if (pane) {
				pane.view.show();
				return;
			}
			refresh();
			if (!timer && interval > 0) timer = setInterval(refresh, interval);
		}
		function hide() {
			if (timer) clearInterval(timer);
			timer = null;
		}
		read();
		renderList();
		const savedPane = panes.find((p) => p.id === saved);
		if (savedPane) selectPane(savedPane);
		return {
			refresh,
			show,
			hide,
			destroy() {
				hide();
				closePane();
				resetConfirm();
				root.remove();
			}
		};
	}
	// src/tools/storage/index.ts
	/*!
	* OnTheGo tool: Storage. Lists and edits localStorage, sessionStorage, the
	* cookies JavaScript can read, IndexedDB, and the origin private file system.
	*/
	/** window.indexedDB, or undefined where reading it throws (some sandboxed frames). */
	function indexedDbFactory() {
		try {
			return window.indexedDB;
		} catch {
			return;
		}
	}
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
				], { panes: [{
					id: "indexeddb",
					label: "IndexedDB",
					mount: (host) => createIndexedDbPane(host, ctx.ui, indexedDbFactory())
				}, {
					id: "opfs",
					label: "Files",
					mount: (host) => createFilesPane(host, defaultFilesOptions(window))
				}] });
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
