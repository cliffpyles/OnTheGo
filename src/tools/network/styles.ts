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
  .net-summary { flex: none; padding: 4px 10px; font-size: 11px; color: var(--muted); border-bottom: 1px solid var(--bg3); }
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
