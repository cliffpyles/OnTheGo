/** Styles for the network tool (added to the wrapper's shadow root). */
export const CSS = `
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
