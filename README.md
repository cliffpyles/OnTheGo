# OnTheGo

Lightweight developer tools that run inside a web page, for devices where the browser's own DevTools aren't available, such as iPhone, iPad, and Android. It's built to be added to CodePen pens, but it works on any page.

OnTheGo has no dependencies and needs no build step. Each file is a plain script.

## Files

| File | Role |
| --- | --- |
| `bootstrap.js` | The only file a page references. It reads configuration, starts capturing console output and errors right away, keeps the tool registry, and loads the other files. |
| `wrapper.js` | The shared UI: a floating launcher button and a resizable bottom sheet with one tab per tool. It also provides helpers that tools use. |
| `tools/<id>.js` | One tool per file. Each one registers itself with `OnTheGo.register(...)`. |
| `demo/index.html` | A page for trying OnTheGo out locally. |

Tools available now:

- **console** shows captured `console.*` output, uncaught errors, unhandled promise rejections, and failed resource loads. That includes everything that happened before the tool files loaded. It also has a JavaScript prompt that runs code in the page.
- **elements** shows the DOM as a tree. You can pick an element by tapping it on the page, then see its matched CSS rules, computed styles, box model, and attributes. You can edit its inline style, attributes, and text.

## Using it

Add one script tag, and load it before the page's own scripts:

```html
<script src="https://your-host/path/bootstrap.js?tools=console"></script>
```

In CodePen, add the bootstrap URL under **Settings → JS → Add External Scripts/Pens**. CodePen loads external scripts before the pen's own JavaScript, which is what early capture needs.

### Where the other files come from

The bootstrapper loads the wrapper and tools from the same base URL it was loaded from. If it came from `https://example.com/onthego/bootstrap.js`, it loads `https://example.com/onthego/wrapper.js` and `https://example.com/onthego/tools/console.js`. Keep the files in the same layout as this repository and nothing else needs configuring. OnTheGo makes no assumptions about how the files are delivered.

Two parameters cover setups where that doesn't fit:

- `base=<url>` loads every other file from a different base.
- `src.<name>=<url>` loads one file from its own URL. `<name>` is `wrapper` or a tool id, for example `src.console=https://…/console.js`. This works for hosts that give each file an unrelated URL.

If the bootstrapper's code is pasted inline instead of loaded from a URL, there is no base to resolve against. In that case `base` or `src.*` is required.

## Configuration

Put parameters on the bootstrap script's URL. To override one from the page's own URL, add the prefix `otg.` to its name, for example `?otg.open=1`. Values on the page URL win.

| Parameter | Example | Effect |
| --- | --- | --- |
| `tools` | `tools=console,elements` | Tools to load, in tab order. Default: `console`. |
| `open` | `open=1`, `open=console` | Opens the panel at startup, optionally on a given tool. |
| `launcher` | `launcher=hidden` | Hides the floating button. Open the panel with `OnTheGo.ui.open()` or `?otg.open=1`. |
| `base` | `base=https://…/onthego/` | Base URL for the other files. |
| `src.<name>` | `src.console=https://…` | URL for one file. |

A note on CodePen: pens run inside an iframe, and the editor and full-page views don't pass the outer page's query string into it, so `otg.*` page parameters usually only take effect in debug view. Parameters on the script URL work in every view.

## Using the panel

- Tap the floating button to open the panel, and drag the button to move it. A red badge counts errors that arrived while the panel was closed.
- Drag the handle at the top of the panel to resize it. The panel stays above the on-screen keyboard.
- Console: filter by level or text, tap objects to expand them, and tap `(…)` to run a getter. Type JavaScript at the bottom and tap **Run**, or press Enter. Enter inserts a newline while brackets are still open. Up and Down arrows on a hardware keyboard step through history. Top-level `await` works. Curly quotes and dashes from iOS smart punctuation are repaired when they cause a syntax error.

- Elements: tap **Pick**, then tap something on the page. The panel steps aside while you pick, and you can drag your finger to move the highlight before lifting it. The tap doesn't reach the page's own handlers. In the tree, tap a row to select it and tap the arrow to expand it. The breadcrumb selects ancestors. **Show** scrolls the page so the element sits in the area above the panel, and **$0** logs the element to the console. The selected element is always available as `$0` at the console prompt. Elements logged in the console have a ⌖ button that opens them here.
  - **Styles** lists the rules that match, ordered by specificity and then source order, and strikes through declarations that lose the cascade. The ordering is approximate: shorthand and longhand properties aren't reconciled, `@layer` order isn't applied, and `@container` conditions aren't evaluated. Rules in cross-origin stylesheets that are served without CORS can't be read, and the panel says how many it skipped.
  - **Computed** shows common properties first. Filter or tap **Show all** for the rest.
  - **Box** shows margin, border, padding, and content sizes, plus position and layout facts.
  - **Attributes** lets you edit, add, and remove attributes, and edit text when the element only contains text.

The panel's size, launcher position, last tab, and console history are saved in `localStorage` under keys that start with `onthego:`.

## Writing a tool

A tool is a single classic script that calls `OnTheGo.register`:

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
    show(container, ctx) {},  // optional: tab became visible
    hide(container, ctx) {}   // optional: tab was hidden
  });
})();
```

Save it as `tools/example.js` and add it to the `tools` parameter. The tool renders inside the wrapper's Shadow DOM, so add styles with `ctx.ui.addStyle`. Page CSS can't reach them, and they can't reach the page.

`ctx` provides:

| Member | Purpose |
| --- | --- |
| `ctx.capture.all()` | Every record captured so far: `{ id, time, type, level, … }`. Types include `console`, `error`, `rejection`, `resource-error`, `onthego`, and `repl`. |
| `ctx.capture.subscribe(fn)` | Calls `fn(record)` for each new record. Returns an unsubscribe function. |
| `ctx.capture.add(record)` | Adds a record. |
| `ctx.settings.get(key, fallback)` / `.set(key, value)` | Per-tool storage, namespaced under `onthego:tool:<id>:`. |
| `ctx.events.on(name, fn)` / `.emit(name, data)` | A simple event bus shared by all tools. The wrapper emits `ui:open` and `ui:close`. |
| `ctx.config` | The merged configuration parameters. |
| `ctx.ui.h(tag, attrs, children)` | Small DOM builder. |
| `ctx.ui.inspect(value, { raw, expand })` | Expandable, DevTools-style rendering of any value. |
| `ctx.ui.addStyle(css, key)` | Adds a stylesheet to the shadow root once per key. |
| `ctx.ui.isOwn(node)` | True for OnTheGo's own elements, so inspectors can skip them. |
| `ctx.ui.addLayer()` | A full-viewport layer above the page and below the panel, for overlays. It ignores pointer events; children can opt back in. |
| `ctx.ui.visibleArea()` | `{ top, bottom }` of the viewport area the panel doesn't cover. |
| `ctx.ui.open(id)`, `close()`, `toggle()`, `select(id)`, `isOpen()` | Panel control. |

The same API is available on `window.OnTheGo` (`OnTheGo.capture`, `OnTheGo.ui`, and so on).

## Trying it locally

Serve the repository root with any static server, then open `demo/index.html`:

```bash
python3 -m http.server 8000
```

## Known limits

- `let` and `const` declarations typed at the prompt don't persist between runs. Use `var` or assign to `window`. This happens because the prompt evaluates each entry separately.
- Wrapping `console` makes the browser's own DevTools, if attached, show OnTheGo's file as the source of console calls.
- Records are kept in a buffer of the most recent 1000.
- The elements tool can't pick elements inside cross-origin iframes or closed shadow roots.
- Selecting an element sets the global `window.$0`.

## Events tools use

| Event | Sent by | Meaning |
| --- | --- | --- |
| `ui:open`, `ui:close` | wrapper | The panel opened or closed. Data: `{ tool }`. |
| `elements:select` | any tool | Show the given element in the Elements tool and open it. |
