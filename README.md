# OnTheGo

Lightweight developer tools that run inside a web page, for devices where the browser's own DevTools aren't available, such as iPhone, iPad, and Android. It's built to be added to CodePen pens, but it works on any page.

You add one script to a page. That script captures console output and errors from the start, then loads a touch-friendly panel and the tools you ask for.

## Tools

- **Console** shows `console.*` output, uncaught errors, unhandled promise rejections, and failed resource loads, including everything that happened before the panel loaded. It has a JavaScript prompt that runs code in the page.
- **Elements** shows the DOM as a tree. Pick an element by tapping it on the page, then see its matched CSS rules, computed styles, box model, and attributes. You can edit its inline style, attributes, and text.

Planned: **Network** (`fetch` and XHR requests), **Storage** (localStorage, sessionStorage, and cookies), and **Info** (viewport, pixel ratio, user agent, media queries, and feature support).

## Using it

Add the bootstrap script before the page's own scripts:

```html
<script src="https://your-host/path/bootstrap.js?otg.tools=console,elements"></script>
```

In CodePen, add the bootstrap URL under **Settings → JS → Add External Scripts/Pens**. CodePen loads external scripts before the pen's own JavaScript, which is what early capture needs.

### Getting the files

The built files are in `dist/` on each release tag (`v0.1.0`, `v0.2.0`, …). The `main` branch holds only source code, so link to a tag rather than to `main`. Any host that serves the tag's files works. For example, jsDelivr serves files straight from GitHub tags:

```
https://cdn.jsdelivr.net/gh/cliffpyles/OnTheGo@v0.1.0/dist/bootstrap.js?otg.tools=console,elements
```

Each tag contains:

| File | Role |
| --- | --- |
| `dist/bootstrap.js` | The only file a page references. It reads configuration, starts capturing right away, keeps the tool registry, and loads the other files. |
| `dist/wrapper.js` | The shared panel: a floating button and a resizable bottom sheet with one tab per tool, plus helpers that tools use. |
| `dist/tools/<id>.js` | One file per tool. |

Each file is a self-contained classic script with no dependencies.

### Where the other files come from

The bootstrap script loads the wrapper and tools from the same base URL it was loaded from. If it came from `https://example.com/onthego/bootstrap.js`, it loads `https://example.com/onthego/wrapper.js` and `https://example.com/onthego/tools/console.js`. Keep the files in the same layout and nothing else needs configuring. OnTheGo makes no assumptions about how the files are delivered.

Two parameters cover setups where that doesn't fit:

- `otg.base=<url>` loads every other file from a different base.
- `otg.src.<name>=<url>` loads one file from its own URL. `<name>` is `wrapper` or a tool id, for example `otg.src.console=https://…/console.js`. This works for hosts that give each file an unrelated URL.

If the bootstrap code is pasted inline instead of loaded from a URL, there's no base to resolve against, so `otg.base` or `otg.src.*` is required.

## Configuration

Every parameter starts with `otg.`. Other query parameters are ignored, so cache busters and the page's own parameters never change OnTheGo's behavior.

Put parameters on the bootstrap script's URL. The same parameters on the page's own URL override them, which lets you turn something on for one visit.

| Parameter | Example | Effect |
| --- | --- | --- |
| `otg.tools` | `otg.tools=console,elements` | Tools to load, in tab order. Default: `console`. |
| `otg.open` | `otg.open=1`, `otg.open=elements` | Opens the panel at startup, optionally on a given tool. |
| `otg.launcher` | `otg.launcher=hidden` | Hides the floating button. Open the panel with `?otg.open=1` or `OnTheGo.ui.open()`. `0`, `false`, `no`, `off`, and `hide` work too. |
| `otg.base` | `otg.base=https://…/onthego/` | Base URL for the other files. |
| `otg.src.<name>` | `otg.src.console=https://…` | URL for one file. |

A note on CodePen: pens run inside an iframe, and the editor and full-page views don't pass the outer page's query string into it, so page parameters usually only take effect in debug view. Parameters on the script URL work in every view.

## Using the panel

- Tap the floating button to open the panel, and drag the button to move it. A red badge counts errors that arrived while the panel was closed.
- Drag the handle at the top of the panel to resize it. The panel stays above the on-screen keyboard.
- **Console:** filter by level or text, tap objects to expand them, and tap `(…)` to run a getter. Type JavaScript at the bottom and tap **Run**, or press Enter. Enter inserts a newline while brackets are still open. Up and Down arrows on a hardware keyboard step through history. Top-level `await` works. Curly quotes and dashes from iOS smart punctuation are repaired when they cause a syntax error.
- **Elements:** tap **Pick**, then tap something on the page. The panel steps aside while you pick, and you can drag your finger to move the highlight before lifting it. The tap doesn't reach the page's own handlers. In the tree, tap a row to select it and tap the arrow to expand it. The breadcrumb selects ancestors. **Show** scrolls the page so the element sits in the area above the panel, and **$0** logs the element to the console. The selected element is always available as `$0` at the console prompt. Elements logged in the console have a ⌖ button that opens them here.
  - **Styles** lists the rules that match, ordered by specificity and then source order, and strikes through declarations that lose the cascade. The ordering is approximate: shorthand and longhand properties aren't reconciled, `@layer` order isn't applied, and `@container` conditions aren't evaluated. Rules in cross-origin stylesheets served without CORS can't be read, and the panel says how many it skipped.
  - **Computed** shows common properties first. Filter, or tap **Show all** for the rest.
  - **Box** shows margin, border, padding, and content sizes, plus position and layout facts.
  - **Attributes** lets you edit, add, and remove attributes, and edit text when the element only contains text.

The panel's size, launcher position, last tab, console history, and the last Elements view are saved in `localStorage` under keys that start with `onthego:`.

## Writing a tool

At runtime, a tool is a single classic script that calls `OnTheGo.register`. This plain JavaScript works on its own:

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

Serve it as `tools/example.js` next to the other files (or point `otg.src.example` at it) and add `example` to `otg.tools`. The tool renders inside the wrapper's Shadow DOM, so add styles with `ctx.ui.addStyle`. Page CSS can't reach them, and they can't reach the page.

To add a tool to this repository, write it in TypeScript under `src/tools/<id>/`, with `index.ts` as the entry point, and add the entry to `scripts/entries.ts`. The build bundles each entry into one file, so a tool can be split into modules in the source and still ship as a single script. Tools must not depend on each other at runtime; shared helpers come through `ctx`.

`ctx` provides:

| Member | Purpose |
| --- | --- |
| `ctx.capture.all()` | Every record captured so far: `{ id, time, type, level, … }`. Types include `console`, `error`, `rejection`, `resource-error`, `onthego`, and `repl`. |
| `ctx.capture.subscribe(fn)` | Calls `fn(record)` for each new record. Returns an unsubscribe function. |
| `ctx.capture.add(record)` | Adds a record. |
| `ctx.settings.get(key, fallback)` / `.set(key, value)` | Per-tool storage, namespaced under `onthego:tool:<id>:`. |
| `ctx.events.on(name, fn)` / `.emit(name, data)` | An event bus shared by all tools. |
| `ctx.config` | The merged configuration, with the `otg.` prefix removed (`ctx.config.tools`). |
| `ctx.ui.h(tag, attrs, children)` | Small DOM builder. |
| `ctx.ui.inspect(value, { raw, expand })` | Expandable, DevTools-style rendering of any value. |
| `ctx.ui.addStyle(css, key)` | Adds a stylesheet to the shadow root once per key. |
| `ctx.ui.isOwn(node)` | True for OnTheGo's own elements, so inspectors can skip them. |
| `ctx.ui.addLayer()` | A full-viewport layer above the page and below the panel, for overlays. It ignores pointer events; children can opt back in. |
| `ctx.ui.visibleArea()` | `{ top, bottom }` of the viewport area the panel doesn't cover. |
| `ctx.ui.open(id)`, `close()`, `toggle()`, `select(id)`, `isOpen()` | Panel control. |

`ctx.ui` is available from `mount` onward; in `install` the wrapper may not have loaded yet. The same API is on `window.OnTheGo` (`OnTheGo.capture`, `OnTheGo.ui`, `OnTheGo.version`, and so on).

### Events

| Event | Sent by | Meaning |
| --- | --- | --- |
| `ui:open`, `ui:close` | wrapper | The panel opened or closed. Data: `{ tool }`. |
| `elements:select` | any tool | Show the given element in the Elements tool and open it. |

## Development

You need Node.js 22.18 or later, which runs the TypeScript build scripts directly.

```bash
npm ci
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Rebuilds `dist/` on every change and serves the demo page at `/demo/index.html`. |
| `npm run build` | Builds `dist/`: one classic script per entry in `scripts/entries.ts`. |
| `npm run typecheck` | Type-checks source, scripts, and tests. |
| `npm test` | Runs all tests. |
| `npm run coverage` | Runs all tests and enforces coverage thresholds. |
| `npm run lint:commits` | Checks every commit message against Conventional Commits. |

Tests run in two Vitest projects:

- **unit** (`tests/unit/`) runs in jsdom, for logic that doesn't need layout.
- **browser** (`tests/browser/`) runs in headless Chromium through Playwright, at a phone-sized 390 × 844 viewport, for anything that depends on layout, scrolling, real CSS, or pointer and touch events.

The first time, install the browser with `npx playwright install chromium`. To use a Chromium that's already installed, set `OTG_CHROMIUM_PATH` to its executable.

Coverage must reach 90% of statements, lines, and functions and 85% of branches, both overall and in every file, or `npm run coverage` fails.

### Project layout

| Path | Contents |
| --- | --- |
| `src/bootstrap/` | Configuration, early capture, settings, events, the tool registry, and the loader. |
| `src/wrapper/` | The panel shell, its styles, and the value inspector. |
| `src/tools/<id>/` | One folder per tool. |
| `src/shared/` | Small DOM helpers that are bundled into each file that uses them. |
| `src/types.ts` | The runtime contract between files: the shape of `window.OnTheGo`. |
| `scripts/` | The build, dev server, commit linter, and release scripts. |
| `tests/` | Unit and browser tests, plus shared helpers. |
| `demo/index.html` | A page that exercises early capture and the tools. |

### Commits and releases

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope)!: subject`, where `type` is one of `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, or `revert`. CI rejects commits that don't follow it.

Every push to `main` that passes CI (commit linting, type checking, tests with coverage, and the build) is released automatically:

1. The version comes from the commits since the previous release, following semantic versioning: a breaking change (`!` or a `BREAKING CHANGE:` footer) bumps major, a `feat` bumps minor, and anything else bumps patch. Before 1.0.0, a breaking change bumps minor instead, so leaving 0.x is a deliberate decision. The first release is `0.1.0`.
2. CI builds `dist/` with that version, commits it (with the version in `package.json`) on top of the tested commit, and tags that commit `vX.Y.Z`.
3. Only the tag is pushed. The release commit isn't on any branch, so `main` never contains `dist/`.

`node scripts/release.ts --dry-run` shows what the next release would be without changing anything.

## Known limits

- `let` and `const` declarations typed at the prompt don't persist between runs. Use `var` or assign to `window`. This happens because the prompt evaluates each entry separately.
- Wrapping `console` makes the browser's own DevTools, if attached, show OnTheGo's file as the source of console calls.
- Records are kept in a buffer of the most recent 1000.
- The Elements tool can't pick elements inside cross-origin iframes or closed shadow roots.
- Selecting an element sets the global `window.$0`.

## License

[MIT](LICENSE)
