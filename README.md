# OnTheGo

[![CI](https://github.com/cliffpyles/OnTheGo/actions/workflows/ci.yml/badge.svg)](https://github.com/cliffpyles/OnTheGo/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/tag/cliffpyles/OnTheGo?sort=semver&label=release)](https://github.com/cliffpyles/OnTheGo/tags)
[![License: MIT](https://img.shields.io/github/license/cliffpyles/OnTheGo)](LICENSE)

Lightweight developer tools that run inside a web page, for phones and tablets where the browser's own DevTools aren't available.

OnTheGo adds a touch-friendly panel to any page with one script tag. It was built for CodePen pens viewed on iPhone, iPad, and Android, but it works on any site.

![OnTheGo on three phone screens. Console shows a log group, an expanded object, collections, and error and warning counts. Elements shows a selected product card highlighted on the page, with its matched CSS rules. Network lists eight requests: successful fetch and XHR calls, two 404s, a failed connection, and an aborted request.](docs/screenshot.png)

## Table of contents

- [Features](#features)
- [Quick start](#quick-start)
- [Installation](#installation)
- [Usage](#usage)
- [Choosing tools](#choosing-tools)
- [Configuration](#configuration)
- [Tools](#tools)
- [Writing a tool](#writing-a-tool)
- [Browser support](#browser-support)
- [Known limitations](#known-limitations)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Console**: `console` output, uncaught errors, unhandled rejections, and failed resource loads, plus a JavaScript prompt that runs code in the page.
- **Elements**: a DOM tree, tap-to-pick, editable CSS rules with inherited styles, computed styles with where each value comes from, the box model, editable attributes, and HTML editing.
- **Network**: `fetch` and `XMLHttpRequest` requests with status, timing, headers, and bodies, WebSocket and EventSource messages, and every file the page loads, on a timeline you can scrub, with Preserve log.
- **Storage**: view, edit, add, and delete local storage, session storage, cookies, IndexedDB records, and files in the origin private file system.
- **Workers**: the workers the page creates, whether each is busy, their console output, messages, errors and source, and the origin's service workers.
- **Info**: the page, viewport, browser, preferences, and performance at a glance, copyable as text for bug reports.
- **Captures from the start**: console output, errors, and requests are recorded before the panel loads, so nothing that happens during page load is missed.
- **Built for touch**: a draggable launcher, and a resizable bottom sheet that stays above the on-screen keyboard. While the sheet is open, the page gets room to scroll its end into view above it, as with DevTools docked at the bottom.
- **Isolated**: the panel renders in a Shadow DOM, so page CSS doesn't affect it and its CSS doesn't affect the page.
- **Small and dependency-free**: each tool is one plain script, loaded only when you ask for it.

## Quick start

Add this tag before your page's own scripts:

```html
<script src="https://cdn.jsdelivr.net/gh/cliffpyles/OnTheGo@v0.19.1/dist/bootstrap.js"></script>
```

Then open the page with `otg.tools` in its URL, and tap the floating button:

```text
https://example.com/my-page?otg.tools
```

Without `otg.tools` in the URL, OnTheGo does nothing, so the tag can stay in the page. See [Choosing tools](#choosing-tools).

## Installation

Each release is a git tag (`v0.19.1` and so on) whose `dist/` folder holds the built files. The `main` branch holds only source code, so always point at a tag. See [all releases](https://github.com/cliffpyles/OnTheGo/tags).

### Option 1: from a CDN

[jsDelivr](https://www.jsdelivr.com/) serves files straight from this repository's tags, so there's nothing to download or host:

```html
<script src="https://cdn.jsdelivr.net/gh/cliffpyles/OnTheGo@v0.19.1/dist/bootstrap.js"></script>
```

Replace `v0.19.1` with the release you want. Pin an exact version, so a pen keeps working the same way until you choose to upgrade.

### Option 2: self-hosted

Download the built files from a release and serve them from your own site.

1. Download the release archive, for example [v0.19.1.zip](https://github.com/cliffpyles/OnTheGo/archive/refs/tags/v0.19.1.zip), or clone the tag:

   ```bash
   git clone --depth 1 --branch v0.19.1 https://github.com/cliffpyles/OnTheGo.git
   ```

2. Copy the `dist/` folder to your server, keeping its layout (`bootstrap.js`, `wrapper.js`, and `tools/`).
3. Reference `bootstrap.js` from your page:

   ```html
   <script src="/onthego/bootstrap.js"></script>
   ```

To build the files yourself instead, see [Contributing](#contributing).

### In CodePen

OnTheGo has to load before the pen's own JavaScript, so it can capture everything the pen does from the start. Where you add it depends on which CodePen editor the pen uses.

#### CodePen 2.0 (new pens)

In the 2.0 editor, a pen is a set of files, and `index.html` is a complete HTML page that you edit directly. There's no external-scripts setting; scripts go straight into `index.html`.

1. Open `index.html` in the pen's file list.
2. Add the script tag as the first element inside `<head>`, above the `<script>` tag that loads the pen's own JavaScript and any other scripts:

   ```html
   <head>
     <script src="https://cdn.jsdelivr.net/gh/cliffpyles/OnTheGo@v0.19.1/dist/bootstrap.js"></script>
     <!-- everything that was already in the head stays below -->
   </head>
   ```

Keep it a plain `<script src>` tag, without `type="module"`, `async`, or `defer`. A plain script at the top of `<head>` runs before anything after it in the page, which is what early capture needs.

If the pen uses the **Classic Block** (an `index.pen.html` file holding only the body, like the old editor), add the URL as the first entry of the `scripts` array in `/.codepen/classic.config.json` instead, keeping the file's other settings and entries:

```json
{
  "scripts": [
    "https://cdn.jsdelivr.net/gh/cliffpyles/OnTheGo@v0.19.1/dist/bootstrap.js"
  ]
}
```

Then add `otg.tools` to the query string of the pen's preview URL; see [Choosing tools](#choosing-tools). Check that the console shows messages the pen logs as it starts. If it doesn't, the pen's own JavaScript is running first; in that case, use a full `index.html` file and add the tag as described above.

#### Classic editor (older pens)

Open **Settings → JS → Add External Scripts/Pens** and paste the URL. The classic editor loads external scripts before the pen's own JavaScript. Then add `otg.tools` to the query string of the pen's preview URL.

### How the other files are found

`bootstrap.js` loads `wrapper.js` and the tools from the same folder it was loaded from, whichever option you use. If it came from `https://example.com/onthego/bootstrap.js`, it loads `https://example.com/onthego/wrapper.js` and `https://example.com/onthego/tools/console.js`. Keep the files together and nothing else needs configuring.

If the files can't sit together, use `otg.base` or `otg.src.<name>`; see [Configuration](#configuration).

## Usage

- Tap the floating button in the bottom-left corner to open the panel, and drag the button to move it. A red badge counts errors that arrived while the panel was closed.
- Drag the handle at the top of the panel to resize it.
- Switch tools with the tabs. The panel remembers its size, the launcher's position, and the last tab.

To open the panel from code, call `OnTheGo.ui.open()`, or `OnTheGo.ui.open('network')` for a specific tool.

## Choosing tools

You choose tools in the URL you open the page with, using the `otg.tools` query parameter. Because every OnTheGo parameter starts with `otg.`, it can sit next to your app's own query parameters without clashing, and one page can be opened with different tools without changing its code.

| Page URL | What happens |
| --- | --- |
| `https://example.com/my-page` | Nothing. OnTheGo loads no files and doesn't patch `console`, `fetch`, `XMLHttpRequest`, or anything else. |
| `https://example.com/my-page?otg.tools` | Every tool loads. `?otg.tools=` (with an empty value) does the same. |
| `https://example.com/my-page?otg.tools=console,network` | Only the listed tools load, in that order as tabs. |
| `https://example.com/my-page?id=42&otg.tools=elements` | Your app sees `id=42` as usual; OnTheGo loads only Elements. |

Each tool's capture is installed only when that tool is listed: `console` output and errors are recorded only with `console`, requests and connections only with `network`, and workers only with `workers`.

## Configuration

Every parameter goes in the page's URL and starts with `otg.`. Parameters without the prefix are ignored, so your app's own parameters never change OnTheGo's behavior. Nothing happens unless `otg.tools` is present.

| Parameter | Example | Effect |
| --- | --- | --- |
| `otg.tools` | `otg.tools`, `otg.tools=console,elements` | Turns OnTheGo on. Empty: every tool. A list: those tools, in tab order. See [Choosing tools](#choosing-tools). |
| `otg.open` | `otg.open=1`, `otg.open=elements` | Opens the panel at startup, optionally on a given tool. |
| `otg.launcher` | `otg.launcher=hidden` | Hides the floating button. `0`, `false`, `no`, `off`, and `hide` also work. |
| `otg.base` | `otg.base=https://example.com/onthego/` | Loads the other files from this folder. |
| `otg.src.<name>` | `otg.src.console=https://…/console.js` | Loads one file from its own URL. `<name>` is `wrapper` or a tool id. |

If the bootstrap code is pasted inline rather than loaded from a URL, there's no folder to load from, so `otg.base` or `otg.src.*` is required.

## Tools

### Console

Shows everything the page logs, including what happened before the panel loaded.

- Filter by level or text. Tap objects to expand them, and tap `(…)` to run a getter.
- Supports `%c` styling, `console.group`, `console.table`, `console.dir`, `console.count`, and `console.assert`.
- Type JavaScript at the bottom and tap **Run** or press Enter. Enter adds a newline while brackets are still open, and top-level `await` works. Up and Down on a hardware keyboard step through history.
- Curly quotes and dashes from iOS smart punctuation are repaired when they cause a syntax error.
- Elements logged to the console have a ⌖ button that opens them in the Elements tool.
- Turn on **Preserve log** (the pin in the toolbar) to keep messages when the page reloads or navigates within the tab. Each page starts with a "Navigated to" line, and `console.clear()` is ignored while it is on. Objects from earlier pages are copies, so they can't be expanded further than a few levels, and functions and elements show as text.

### Elements

Inspect and edit the page's DOM.

- Tap **Pick**, then tap something on the page above the panel. The panel stays open while you pick, and the tree follows the element under your finger. You can drag your finger to move the highlight before lifting it, and the tap doesn't reach the page's own handlers. Tap **Pick** again to stop.
- The box-model highlight shows while you pick, for a moment after you select an element, and while a mouse is over a tree row. It doesn't stay over the selected element, so style edits show as they really look.
- Browse the tree, including open shadow roots. The breadcrumb selects ancestors.
- **Show** scrolls the page so the element sits above the panel. **$0** logs it to the console, and the selected element is always available as `$0` at the prompt.
- **Styles** lists matching rules by specificity and source order and strikes through declarations that lose the cascade. Tap a declaration to edit it, uncheck its box to turn it off, or tap **+** on a rule to add one. The inline style is editable as text. Below the matching rules come rules for the element's `::before`, `::after` and other pseudo-elements, then an **Inherited from …** section for each ancestor that passes values down (inherited properties such as `color` and `font-size`, plus custom properties). Values that use `var()` show what they resolve to. Edits apply to the page's own stylesheets and last until it reloads; rules from cross-origin stylesheets can't be read, so they can't be edited.
- **Computed** shows common properties first; filter or tap **Show all** for the rest. Each value says where it comes from: the rule or style attribute that sets it, the ancestor it's inherited from, or the browser default.
- **Box** shows margin, border, padding, and content sizes, plus layout facts.
- **Attributes** lets you edit, add, and remove attributes, and edit text when the element only contains text.
- **HTML** hides the element (with `visibility: hidden`, so the layout keeps its space), deletes it with an Undo, and edits its markup. `<head>` and `<body>` edit their contents. Scripts in edited markup don't run, and event listeners on replaced elements are lost.

### Network

Lists requests made with `fetch` and `XMLHttpRequest`, WebSocket and EventSource connections, and every file the page loads (the document, scripts, stylesheets, images, fonts, media, and frames), including those from before the panel loaded.

- The **timeline** above the list draws every request as a bar on a shared time axis (lighter while waiting for the server, solid while downloading), with lines for `DOMContentLoaded` and `load`. Drag across it to show only the requests in that time range; drag inside the range to move it, drag its edges to resize it, and tap outside it (or the × in the summary) to show everything again. The timeline button in the toolbar hides it.
- Each row shows status, method, name, time, size, and type, in the order the requests started, with a small bar showing when it ran on the same axis. Failed requests (network errors, aborts, and HTTP 4xx and 5xx) are highlighted, and files served from the browser cache say so.
- Filter by type (**Fetch/XHR**, **Doc**, **JS**, **CSS**, **Img**, **Font**, **Media**, **WS** for WebSocket and EventSource, **Other**), show only **Failed** requests, or filter by URL.
- **Preserve log** (the pin in the toolbar) keeps requests when the page reloads or navigates in the same tab. Requests from earlier pages are listed first, each page after a "Navigated to" line, and they're placed before the current page on the timeline. Up to 300 requests are kept, with bodies cut to 16 KB.
- Tap a request to see its URL, status, timing, request and response headers, and bodies. JSON bodies are shown as an expandable tree, with a **Raw** view.
- **Replay** sends a request again with the same method, headers, and body, and **Edit and resend** lets you change any of them first. Replays go through the page's `fetch`, so they show up in the list like any other request.
- Tap a WebSocket or EventSource connection to see its messages as they arrive, sent (↑) and received (↓), with EventSource event names and ids. Tap a long message to expand it. While a WebSocket is open you can send it a message or close it. The most recent 500 messages per connection, and the first 32 KB of each, are kept; binary messages show their type and size.
- Tap a file the page loaded to see how long each phase took (DNS, connecting, TLS, waiting, downloading), the protocol, and its transferred and decoded size. The browser doesn't let scripts read the headers or bodies of these loads.

Requests are captured only when `network` is one of the tools you choose. That keeps `fetch`, `XMLHttpRequest`, `WebSocket`, and `EventSource` untouched on pages that don't use the tool. The page always gets its own original response; OnTheGo reads bodies from a copy.

### Storage

Lists and edits the page's **Local** storage, **Session** storage, **Cookies**, **IndexedDB** databases, and **Files** in the origin private file system.

- Each row shows the key, its size in characters, and the start of the value. Filter by key or value.
- Tap an item to see its value. JSON values are shown as an expandable tree, with a **Raw** view. Edit the value or the key and tap **Save**, or tap **Delete**.
- **Add** creates an item. **Clear** removes every item in the current area after a second tap.
- The list re-reads storage every second while the tab is open, so it follows changes the page makes.

**IndexedDB** lists the page's databases, then each database's object stores (with their record counts, key paths, and indexes), then a store's records, 50 at a time with **Load more**.

- Tap a record to see its key and value as an expandable tree. Values made of plain JSON can be edited as JSON and saved; changing the key in a value moves the record. **Delete** removes a record after a second tap.
- **Add** creates a record, taking its key from the value's key path or from the key you type (or a generated one, for auto-increment stores). **Clear** empties a store, and **Delete database** removes a whole database, each after a second tap.
- Tap **↻** to re-read, since IndexedDB doesn't announce changes. OnTheGo opens a database only for as long as each read or write takes, so it never blocks the page from upgrading it.
- Browsers that can't list databases (older Firefox) let you open one by name.

**Files** browses the origin private file system (`navigator.storage.getDirectory()`), the files a page keeps for itself.

- Folders are listed first, then files with their size, type, and modification time. The summary totals the folder's contents.
- Tap a file to see its details. Text files up to 1 MB are shown, and images are previewed. **Download** saves a copy, and **Delete** removes it after a second tap.
- Text files can be edited and saved where the browser lets pages write them (`createWritable`). Safari only allows writing from workers, so there they're read-only.
- **New folder** and **New file** create entries, and **Delete folder** removes a folder and everything in it after a second tap.

OnTheGo keeps its own settings in local storage under keys that start with `onthego:`. They're left out of the list and kept when you clear; the summary says how many are hidden.

### Workers

Lists the `Worker` and `SharedWorker` objects the page creates, including ones created before the panel loaded, and the service workers registered for the origin.

- Each row shows the worker's name or script, its kind (dedicated, module, or shared), whether it's running, terminated, or closed itself, and how many messages, console calls, and errors it has had.
- Tap a worker to see:
  - whether it's **responsive or busy**: OnTheGo pings the worker every second and shows how quickly it answered, or how long it has been stuck, for example in a long loop;
  - an overview: script URL, kind, when it started, how long it has run, messages sent and received, and when the last one was;
  - its **console** output and uncaught errors (with file and line) and unhandled rejections;
  - the messages between it and the page (↑ sent, ↓ received) as expandable values;
  - its **source**, read again from its URL (including `blob:` URLs the page hasn't revoked).
- While a worker runs you can send it a message (JSON, or plain text) and terminate a dedicated worker after a second tap.
- Uncaught worker errors always go to the Console tool too, labeled with the worker they came from.
- **Console** in the toolbar (on by default) captures `console` output and unhandled rejections from dedicated workers started while it's on. They show on the worker's page and in the Console tool, labeled with the worker. To do that, OnTheGo starts those workers from a small wrapper script (a `blob:` URL) that patches `console` and then loads the real script; the same wrapper answers the responsiveness pings and reports `self.close()`. Inside them `self.location` reports the wrapper's URL; relative URLs in `importScripts`, `fetch`, and `XMLHttpRequest` are resolved against the real script. Shared workers are never wrapped, since wrapping would stop tabs from sharing them.
- **Service workers** lists each registration's scope, its active, waiting, and installing scripts and their states, and whether one controls the page; the list updates as they install and activate. Tap one to see the messages between the page and it, send it a message, read its source, **Update** to check for a new version, or **Unregister** after a second tap.

Workers are captured only when `workers` is one of the tools you choose, so `Worker`, `SharedWorker`, and `ServiceWorker.prototype.postMessage` are untouched otherwise.

### Info

Facts that are hard to get on a phone without DevTools, in sections:

- **Page**: URL, title, referrer, doctype and rendering mode, character set, language, the viewport `<meta>` tag, secure context, service worker, and whether the page is in a frame.
- **Viewport and screen**: window, layout and visual viewport (with zoom), scroll position, screen, device pixel ratio, orientation, safe-area insets, and color depth.
- **Browser and device**: user agent, client-hint brands and platform, languages, time zone, CPU cores, memory, touch points, online state, connection type, and whether the page runs as an installed app.
- **Preferences**: what the media queries report for color scheme, reduced motion, contrast, forced colors, pointer, hover, color gamut, dynamic range, and display mode.
- **Performance**: navigation type, time to first byte, DOM content loaded, load, first paint, first contentful paint, resource count, and JS heap.
- **Storage quota** and **OnTheGo**: space used and available, and OnTheGo's version, tools, file location, and parameters.

**Copy all** copies everything as plain text. If the browser refuses, the text appears in a box to copy by hand. Values update on resize and rotation, and every two seconds while the tab is open.

## Writing a tool

A tool is a single classic script that registers itself with `OnTheGo.register`:

```js
(function () {
  const OTG = window.OnTheGo;
  if (!OTG) return;

  OTG.register({
    id: 'example',            // lowercase letters, digits, dashes; also the file name
    title: 'Example',         // tab label
    install(ctx) {            // runs as soon as the file loads: start hooks here
    },
    mount(container, ctx) {   // runs the first time the tab is opened: build the UI
      ctx.ui.addStyle('.ex { padding: 8px; }', 'tool:example');
      container.appendChild(ctx.ui.h('div', { class: 'ex' }, 'Hello'));
    },
    show(container, ctx) {},  // optional: the tab became visible
    hide(container, ctx) {}   // optional: the tab was hidden
  });
})();
```

Serve it as `tools/example.js` next to the other files, or point `otg.src.example` at it, and add `example` to `otg.tools`. The tool renders inside the panel's Shadow DOM, so add styles with `ctx.ui.addStyle`.

### The `ctx` object

| Member | Purpose |
| --- | --- |
| `ctx.capture.all()` | Every record captured so far: `{ id, time, type, level, … }`. Types include `console`, `error`, `rejection`, `resource-error`, `onthego`, and `repl`. |
| `ctx.capture.subscribe(fn)` | Calls `fn(record)` for each new record. Returns an unsubscribe function. |
| `ctx.capture.add(record)` | Adds a record. |
| `ctx.settings.get(key, fallback)`, `.set(key, value)` | Per-tool storage in `localStorage`, under `onthego:tool:<id>:`. |
| `ctx.events.on(name, fn)`, `.emit(name, data)` | An event bus shared by all tools. |
| `ctx.config` | The configuration, with the `otg.` prefix removed (`ctx.config.tools`). |
| `ctx.ui.h(tag, attrs, children)` | A small DOM builder. |
| `ctx.ui.inspect(value, { raw, expand })` | Expandable, DevTools-style rendering of any value. |
| `ctx.ui.addStyle(css, key)` | Adds a stylesheet to the panel once per key. |
| `ctx.ui.isOwn(node)` | True for OnTheGo's own elements, so inspectors can skip them. |
| `ctx.ui.addLayer()` | A full-viewport layer above the page and below the panel, for overlays. It ignores pointer events; children can opt back in. |
| `ctx.ui.visibleArea()` | `{ top, bottom }` of the part of the viewport the panel doesn't cover. |
| `ctx.ui.open(id)`, `close()`, `toggle()`, `select(id)`, `isOpen()` | Panel control. |

`ctx.ui` is available from `mount` onward; during `install` the panel may not have loaded yet. The same API is on `window.OnTheGo`, along with `OnTheGo.version` and `OnTheGo.network`, the request log (`entries()` and `subscribe(fn)`), which is `null` unless the Network tool was chosen.

### Events

| Event | Sent by | Meaning |
| --- | --- | --- |
| `ui:open`, `ui:close` | the panel | The panel opened or closed. Data: `{ tool }`. |
| `elements:select` | any tool | Show the given element in the Elements tool and open it. |

## Browser support

OnTheGo targets current mobile browsers: Safari on iOS and iPadOS, and Chrome on Android. It should also work in current desktop browsers. The automated tests run in headless Chromium at a phone-sized viewport; Safari, Firefox, and real devices aren't part of them.

## Known limitations

- **Panel:** a script in the page can't shrink the browser's viewport, so OnTheGo adds bottom padding to the page's `<html>` element while the sheet is open. Things the page fixes to the bottom of the viewport (such as a sticky footer or cookie banner) still sit under the sheet. The padding doesn't help on pages whose `<html>` element has a fixed height and scrolls its content somewhere else, and layouts sized to the full viewport (`100vh`, `100dvh`) keep their full height.
- **Console:** `let` and `const` typed at the prompt don't carry over to the next entry, because each entry is evaluated separately; use `var` or assign to `window`. If the browser's own DevTools are attached, they show OnTheGo's file as the source of console calls. The most recent 1000 records are kept.
- **Elements:** it can't pick elements inside cross-origin iframes or closed shadow roots. The Styles ordering is approximate: shorthand and longhand properties are only partly reconciled, `@layer` order isn't applied, and `@container` conditions aren't evaluated. Rules in cross-origin stylesheets served without CORS can't be read, and the browser's own default styles can't be listed (Computed labels values that come from them). Selecting an element sets the global `window.$0`.
- **Storage:** the Cache API isn't shown. IndexedDB values that JSON can't represent (dates, maps, binary data) can be viewed and deleted but not edited, and IndexedDB doesn't announce changes, so tap ↻ to see the page's. Files can only be written where the browser supports `createWritable` on the page. Cookies are limited to what JavaScript can read: HttpOnly cookies aren't listed, and no cookie's path, domain, expiry, or flags are visible. Cookies you add or edit are written with `path=/` and no expiry. Deleting tries every path and domain the page could have used; a cookie set for another path can't be removed and the tool says so.
- **Info:** rows a browser doesn't support are left out. Client hints, memory, connection type, and the JS heap are only reported by Chromium-based browsers. Safe-area insets are zero unless the page's viewport tag has `viewport-fit=cover`.
- **Workers:** workers created inside other workers aren't listed. Capturing console output, and checking whether a worker is busy, only work for dedicated workers; the page's Content Security Policy can block the `blob:` wrapper, in which case the worker starts normally without forwarding, unless the policy makes the browser refuse it after it starts. Messages sent with `postMessage` are kept as the structured clones the receiving side got; the most recent 200 per worker are kept. Service workers' own console output and network requests aren't shown.
- **Network:** headers and bodies are captured for `fetch` and `XMLHttpRequest` only. Files the page loads itself come from the browser's Resource Timing API, which reports them once they finish, has no headers or bodies, and hides the timing breakdown and sizes of cross-origin files unless the server sends `Timing-Allow-Origin`. Some browsers don't report their status codes. Requests made by service workers aren't listed. Headers the browser adds itself, such as cookies, aren't visible, and cross-origin responses only show the headers the server exposes. The most recent 500 requests and the first 256 KB of each text body are kept; streamed and binary bodies aren't captured.

## Contributing

Contributions are welcome. Development needs Node.js 22.18 or later.

```bash
git clone https://github.com/cliffpyles/OnTheGo.git
cd OnTheGo
npm ci
npx playwright install chromium
npm run dev
```

`npm run dev` rebuilds `dist/` on every change and serves the demo page at `/demo/index.html?otg.tools`.

| Command | What it does |
| --- | --- |
| `npm run build` | Builds `dist/`, one classic script per entry in `scripts/entries.ts`. |
| `npm run typecheck` | Type-checks the source, scripts, and tests. |
| `npm test` | Runs all tests. |
| `npm run coverage` | Runs all tests and enforces the coverage thresholds. |
| `npm run lint:commits` | Checks every commit message against Conventional Commits. |
| `npm run screenshot` | Builds, then renders `docs/screenshot.png` from the CodePen demo in Chromium. |

### Project layout

| Path | Contents |
| --- | --- |
| `src/bootstrap/` | Configuration, early capture of console output, errors, and requests, settings, events, the tool registry, and the loader. |
| `src/wrapper/` | The panel and the value inspector. |
| `src/tools/<id>/` | One folder per tool; `index.ts` is its entry point. |
| `src/shared/` | Small DOM helpers, bundled into each file that uses them. |
| `src/types.ts` | The contract between files: the shape of `window.OnTheGo`. |
| `scripts/` | The build, dev server, commit linter, and release scripts. |
| `tests/unit/`, `tests/browser/` | Tests that run in jsdom, and tests that run in headless Chromium. |
| `demo/` | A development page that exercises every tool against the local build. |
| `codepen/` | The public demo, published to CodePen on every release. |
| `docs/` | Images for this README. |

To add a tool, create `src/tools/<id>/index.ts` and add an entry to `scripts/entries.ts`. A tool can be split into modules in the source and still ship as a single file. Tools must not depend on each other at runtime; shared helpers come through `ctx`.

### Tests

- **Unit tests** (`tests/unit/`) run in jsdom, for logic that doesn't need layout.
- **Browser tests** (`tests/browser/`) run in headless Chromium through Playwright, at a 390 × 844 viewport, for anything that depends on layout, scrolling, real CSS, or touch and pointer events. To use a Chromium that's already installed, set `OTG_CHROMIUM_PATH` to its executable.

Coverage must reach 90% of statements, lines, and functions and 85% of branches, both overall and in every file.

### Commit messages

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope)!: subject`, where `type` is one of `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, or `revert`. CI rejects commits that don't follow it.

### Releases

Every push to `main` that passes CI is released automatically, with a version that follows [semantic versioning](https://semver.org):

1. The version comes from the commits since the previous release: a breaking change (`!` or a `BREAKING CHANGE:` footer) bumps major, a `feat` bumps minor, and anything else bumps patch. Before 1.0.0, a breaking change bumps minor instead.
2. CI writes the new version into this README's links, the CodePen demo's script tag, and `package.json`, commits that to `main` as `chore(release): X.Y.Z`, and pushes it. The tagged code therefore has the README for its own version. If `main` has moved on in the meantime, the run stops without a tag, and the run for the newer commits makes the release.
3. CI builds `dist/`, commits it on top of the release commit, tags that commit `vX.Y.Z`, and pushes the tag. The `dist/` commit is reachable only from the tag, so `main` never contains `dist/`.

4. CI publishes `codepen/` from the new tag to the demo Pen through the [CodePen API](https://blog.codepen.io/docs/api/api-v2/rest-api-v2/), as one version labelled `OnTheGo vX.Y.Z`. The Pen ends up holding exactly the files in `codepen/`, apart from its own `.codepen/` settings and the `prettier.config.json` CodePen adds to every Pen. This needs the repository secrets `CODEPEN_API_KEY` and `CODEPEN_DEMO_PEN_ID`. If publishing fails, the release stands; run the workflow by hand (**Actions → CI → Run workflow**) to publish `main`'s demo for the newest tag.

Release commits don't count toward the next version. If a run fails after pushing the release commit, rerunning it reuses that commit and finishes the tag.

`node scripts/release.ts --dry-run` shows what the next release would be without changing anything, and `node scripts/codepen-deploy.ts --dry-run` lists the files the demo would publish.

The demo in `codepen/` loads OnTheGo from jsDelivr, so a local preview needs network access to it; serve the repository root with any static server and open `/codepen/index.html`.

## License

[MIT](LICENSE) © Cliff Pyles
