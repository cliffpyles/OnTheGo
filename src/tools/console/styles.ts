/** Styles for the console tool (added to the wrapper's shadow root). */
export const CSS = `
    .con { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .con-toolbar {
      flex: none; display: flex; gap: 6px; align-items: center; padding: 6px 8px;
      border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none;
    }
    .con-toolbar { gap: 4px; padding: 4px 6px; }
    .con-toolbar .con-chip, .con-toolbar .con-filter { margin-left: 2px; }
    .con-toolbar::-webkit-scrollbar { display: none; }
    .con-filter {
      flex: 1 0 120px; min-width: 0; height: 32px; padding: 0 10px; border-radius: 16px;
      border: 1px solid var(--border); background: var(--bg2); color: var(--fg);
      font: 16px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .con-chip {
      flex: none; height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--border);
      background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px;
    }
    .con-chip[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
    .con-chip .n { opacity: .8; margin-left: 4px; font-variant-numeric: tabular-nums; }
    .con-list {
      flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch; font-family: var(--mono); font-size: 12px;
    }
    .con-row {
      display: flex; gap: 6px; padding: 4px 8px; border-bottom: 1px solid var(--bg3);
      align-items: flex-start; min-height: 24px;
    }
    .con-row.filtered, .con-group.filtered { display: none; }
    .con-icon { flex: none; width: 14px; text-align: center; color: var(--muted); user-select: none; }
    .con-msg { flex: 1; min-width: 0; white-space: pre-wrap; word-break: break-word; }
    .con-msg > * + * { margin-left: 6px; }
    .con-src { display: block; margin: 2px 0 0; color: var(--muted); font-size: 11px; margin-left: 0 !important; }
    .con-row.lvl-error { background: var(--err-bg); color: var(--err-fg); border-bottom-color: var(--err-border); }
    .con-row.lvl-warn { background: var(--warn-bg); color: var(--warn-fg); border-bottom-color: var(--warn-border); }
    .con-row.lvl-info .con-icon { color: var(--info-fg); }
    .con-row.lvl-debug { color: var(--muted); }
    .con-row.lvl-error .con-icon, .con-row.lvl-warn .con-icon { color: inherit; }
    .con-row.kind-input .con-icon, .con-row.kind-result .con-icon { color: var(--accent); }
    .con-row.kind-input .con-msg { color: var(--fg); }
    .con-row.kind-internal { color: var(--muted); font-style: italic; }
    .con-row.kind-cleared { color: var(--muted); font-style: italic; }
    .con-row.kind-navigation { color: var(--info-fg); background: var(--bg2); font-weight: 600; }
    .con-row.kind-navigation .con-icon { color: inherit; }
    .con-stack { margin: 2px 0 0; display: block; margin-left: 0 !important; }
    .con-stack summary { cursor: pointer; color: var(--muted); font-size: 11px; list-style-position: inside; }
    .con-stack pre { margin: 2px 0 0; white-space: pre-wrap; word-break: break-word; font: inherit; font-size: 11px; color: var(--muted); }
    .con-group > summary {
      list-style: none; cursor: pointer; padding: 4px 8px; border-bottom: 1px solid var(--bg3);
      font-weight: 600; display: flex; gap: 6px;
    }
    .con-group > summary::-webkit-details-marker { display: none; }
    .con-group > summary::before { content: "▸"; width: 14px; text-align: center; color: var(--muted); }
    .con-group[open] > summary::before { content: "▾"; }
    .con-group-body { border-left: 2px solid var(--bg3); margin-left: 14px; }
    .con-table-wrap { overflow-x: auto; margin-top: 4px; margin-left: 0 !important; display: block; }
    .con-table { border-collapse: collapse; font-size: 11px; }
    .con-table th, .con-table td {
      border: 1px solid var(--border); padding: 2px 6px; text-align: left; vertical-align: top;
      white-space: nowrap; max-width: 240px; overflow: hidden; text-overflow: ellipsis;
    }
    .con-table th { background: var(--bg2); font-weight: 600; }
    .con-repl {
      flex: none; display: flex; gap: 6px; align-items: flex-end; padding: 6px 8px;
      border-top: 1px solid var(--border); background: var(--bg);
    }
    .con-prompt { flex: none; color: var(--accent); font-family: var(--mono); line-height: 36px; }
    .con-input {
      flex: 1; min-width: 0; min-height: 36px; max-height: 40vh; resize: none; padding: 7px 10px;
      border-radius: 8px; border: 1px solid var(--border); background: var(--bg2); color: var(--fg);
      font: 16px/1.35 var(--mono);
    }
    .con-run { background: var(--accent); color: var(--accent-fg); }
    .con-run:active { background: var(--accent); opacity: .85; }
    @media (hover: hover) { .con-run:hover { background: var(--accent); color: var(--accent-fg); opacity: .9; } }
`;

