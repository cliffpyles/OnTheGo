/** Styles for the storage tool (added to the wrapper's shadow root). */
export const CSS = `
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
