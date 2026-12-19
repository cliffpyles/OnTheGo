/** Styles for the wrapper shell and the shared value inspector (inside the shadow root). */
export const CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .otg {
      --bg: #ffffff; --bg2: #f4f5f7; --bg3: #e9ebef; --fg: #1f2328; --muted: #6b7280;
      --border: #d5d9e0; --accent: #2563eb; --accent-fg: #ffffff;
      --err-bg: #fdf0f0; --err-fg: #b42318; --err-border: #f5c2c0;
      --warn-bg: #fffaeb; --warn-fg: #8a5a00; --warn-border: #f3dc9b;
      --info-fg: #1d4ed8;
      --c-str: #0b7a3e; --c-num: #1c49c4; --c-kw: #8e44ad; --c-key: #881280;
      --c-fn: #9a3412; --c-tag: #8e2a83; --c-attr: #a0522d; --c-type: #4b5563;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
      font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: var(--fg);
      -webkit-text-size-adjust: 100%;
      text-size-adjust: 100%;
      -webkit-tap-highlight-color: transparent;
    }
    @media (prefers-color-scheme: dark) {
      .otg {
        --bg: #1d1f23; --bg2: #26292e; --bg3: #31353b; --fg: #e4e6ea; --muted: #9aa1ab;
        --border: #3a3f46; --accent: #7aa2f7; --accent-fg: #10131a;
        --err-bg: #3a1f1f; --err-fg: #ff9b93; --err-border: #5c2b2b;
        --warn-bg: #36301a; --warn-fg: #f2cc60; --warn-border: #5a4b1f;
        --info-fg: #8fb4ff;
        --c-str: #8fd19e; --c-num: #9ab8ff; --c-kw: #d19ae8; --c-key: #e7a6e0;
        --c-fn: #f0a875; --c-tag: #e7a6e0; --c-attr: #e8bf8a; --c-type: #aab1bb;
      }
    }
    button { font: inherit; color: inherit; }

    /* Icon buttons (src/shared/icons.ts), shared by every tool */
    .otg-ib {
      flex: none; height: 36px; min-width: 36px; padding: 0 8px; border: 0; border-radius: 8px;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      background: transparent; color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 12px;
    }
    .otg-ib .otg-icon { flex: none; width: 20px; height: 20px; }
    .otg-ib:active { background: var(--bg3); }
    @media (hover: hover) { .otg-ib:hover { background: var(--bg3); color: var(--fg); } }
    .otg-ib:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .otg-ib[aria-pressed="true"] { color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
    .otg-ib:disabled { opacity: .4; cursor: default; background: transparent; }
    .otg-ib-danger { color: var(--err-fg); }
    .otg-ib.confirm { background: var(--err-bg); color: var(--err-fg); box-shadow: inset 0 0 0 1px var(--err-border); }
    .otg-ib-primary { color: var(--accent); }
    .otg-sep { flex: none; width: 1px; align-self: stretch; margin: 6px 2px; background: var(--border); }

    .launcher {
      position: fixed; width: 48px; height: 48px; border-radius: 24px;
      border: 1px solid var(--border); background: var(--bg); color: var(--fg);
      box-shadow: 0 4px 14px rgba(0,0,0,.25); display: flex; align-items: center; justify-content: center;
      padding: 0; cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none;
    }
    .launcher svg { width: 24px; height: 24px; }
    .launcher .badge {
      position: absolute; top: -4px; right: -4px; min-width: 20px; height: 20px; padding: 0 5px;
      border-radius: 10px; background: #d92d20; color: #fff; font-size: 11px; font-weight: 600;
      line-height: 20px; text-align: center;
    }

    .sheet {
      position: fixed; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column;
      background: var(--bg); border-top: 1px solid var(--border); border-radius: 12px 12px 0 0;
      box-shadow: 0 -6px 24px rgba(0,0,0,.18);
      padding-left: env(safe-area-inset-left); padding-right: env(safe-area-inset-right);
      padding-bottom: env(safe-area-inset-bottom);
      overscroll-behavior: contain;
    }
    /* A tall, full-width handle; ::before reaches above the sheet's edge so a
       thumb landing just over the sheet still grabs it (about 44px in all). */
    .grabber {
      flex: none; position: relative; height: 26px; display: flex; align-items: center; justify-content: center;
      cursor: ns-resize; touch-action: none; user-select: none; -webkit-user-select: none;
    }
    .grabber::before { content: ""; position: absolute; left: 0; right: 0; top: -18px; bottom: 0; }
    .grabber span { width: 44px; height: 5px; border-radius: 3px; background: var(--border); transition: background .1s, width .1s; }
    .grabber.dragging span, .grabber:active span { background: var(--accent); width: 56px; }
    .bar { flex: none; display: flex; align-items: stretch; border-bottom: 1px solid var(--border); }
    .tabs {
      flex: 1; display: flex; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch;
    }
    .tabs::-webkit-scrollbar { display: none; }
    .tab {
      flex: none; min-height: 40px; padding: 0 14px; border: 0; background: none; cursor: pointer;
      color: var(--muted); border-bottom: 2px solid transparent; font-weight: 500;
    }
    .tab[aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent); }
    .close { margin: 2px 4px 2px 0; }
    .panels { flex: 1; position: relative; min-height: 0; }
    .panel { position: absolute; inset: 0; display: none; flex-direction: column; min-height: 0; overscroll-behavior: contain; }
    .panel * { overscroll-behavior: contain; }
    .panel.active { display: flex; }
    .panel-error { padding: 12px; color: var(--err-fg); font-family: var(--mono); white-space: pre-wrap; }
    .empty { padding: 16px; color: var(--muted); }
    .layer { position: fixed; inset: 0; pointer-events: none; }

    /* Value inspector */
    .i-value, .i-tree { font-family: var(--mono); font-size: 12px; }
    .i-tree { display: inline-block; vertical-align: top; max-width: 100%; }
    .i-head { cursor: pointer; white-space: pre-wrap; word-break: break-word; }
    .i-line { white-space: pre-wrap; word-break: break-word; }
    .i-body { padding-left: 14px; }
    .i-body > .i-tree { display: block; }
    .i-caret { display: inline-block; width: 12px; color: var(--muted); }
    .i-caret::before { content: "▸"; display: inline-block; transition: transform .1s; }
    .i-open > .i-head > .i-caret::before { transform: rotate(90deg); }
    .i-caret-none::before { content: ""; }
    .i-dim { opacity: .65; }
    .i-stack { margin: 2px 0 4px; white-space: pre-wrap; word-break: break-word; color: var(--muted); font: inherit; }
    .i-more, .i-getter {
      border: 1px solid var(--border); background: var(--bg2); border-radius: 4px;
      padding: 2px 8px; margin: 2px 0; font-family: var(--mono); font-size: 12px; cursor: pointer;
    }
    .i-getter { padding: 0 6px; margin: 0; }
    .i-reveal {
      margin-left: 6px; padding: 0 6px; border: 1px solid var(--border); border-radius: 4px;
      background: var(--bg2); color: var(--accent); cursor: pointer; font-size: 12px; line-height: 18px;
    }
    .v-str { color: var(--c-str); }
    .v-text { white-space: pre-wrap; }
    .v-num { color: var(--c-num); }
    .v-kw { color: var(--c-kw); }
    .v-sym { color: var(--c-kw); }
    .v-key { color: var(--c-key); }
    .v-fn { color: var(--c-fn); font-style: italic; }
    .v-tag { color: var(--c-tag); }
    .v-attr { color: var(--c-attr); }
    .v-type { color: var(--c-type); }
    .v-date, .v-re { color: var(--c-num); }
    .v-err { color: var(--err-fg); }
    .v-muted { color: var(--muted); }
  `;

export const LAUNCHER_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polyline points="8 7 3 12 8 17"></polyline><polyline points="16 7 21 12 16 17"></polyline>' +
  '<line x1="13.5" y1="5" x2="10.5" y2="19"></line></svg>';
