/** Styles for the workers tool (added to the wrapper's shadow root). */
export const CSS = `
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
    display: grid; grid-template-columns: auto 1fr auto; gap: 2px 8px; align-items: baseline; padding: 6px 10px;
    border-top: 1px solid var(--bg3); cursor: pointer; min-height: 44px; box-sizing: border-box; font-family: var(--mono); font-size: 12px;
  }
  .wk-row.ended { opacity: .6; }
  .wk-row.failed .wk-name { color: var(--err-fg); }
  .wk-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--c-key); }
  .wk-meta { color: var(--muted); font-size: 11px; white-space: nowrap; }
  .wk-sub { grid-column: 2 / 4; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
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
  .wk-toolbar { padding: 4px 6px; gap: 4px; }
  .wk-head .otg-ib { margin: -4px 0; }
  .wk-dot { width: 8px; height: 8px; border-radius: 4px; background: var(--muted); align-self: center; }
  .wk-row.ok .wk-dot { background: #22a06b; }
  .wk-row.warn .wk-dot { background: #e8912d; }
  .wk-row.error .wk-dot { background: var(--err-fg); }
  .wk-badge {
    flex: none; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; white-space: nowrap;
    background: var(--bg3); color: var(--muted);
  }
  .wk-badge.ok { background: color-mix(in srgb, #22a06b 18%, transparent); color: #15803d; }
  .wk-badge.warn { background: var(--warn-bg); color: var(--warn-fg); }
  .wk-badge.error { background: var(--err-bg); color: var(--err-fg); }
  @media (prefers-color-scheme: dark) { .wk-badge.ok { color: #6ee7a8; } }
  .wk-live { margin: 8px 10px 2px; padding: 8px 10px; border-radius: 8px; font-size: 13px; background: var(--bg2); color: var(--muted); }
  .wk-live.ok { background: color-mix(in srgb, #22a06b 12%, transparent); color: inherit; }
  .wk-live.warn { background: var(--warn-bg); color: var(--warn-fg); }
  .wk-log { display: flex; gap: 6px; padding: 4px 10px; border-top: 1px solid var(--bg3); font-family: var(--mono); font-size: 12px; }
  .wk-log.warn { background: var(--warn-bg); color: var(--warn-fg); }
  .wk-log.error { background: var(--err-bg); color: var(--err-fg); }
  .wk-log.info, .wk-log.debug { color: var(--info-fg); }
  .wk-log-text { white-space: pre-wrap; }
  .wk-source {
    margin: 0 10px 10px; padding: 6px 0; max-height: 50vh; overflow: auto; border-radius: 6px; background: var(--bg2);
    font: 12px/1.45 var(--mono); white-space: pre; tab-size: 2;
  }
  .wk-line { display: block; padding-right: 10px; }
  .wk-ln { display: inline-block; padding: 0 8px; margin-right: 6px; color: var(--muted); border-right: 1px solid var(--border); user-select: none; -webkit-user-select: none; }
`;
