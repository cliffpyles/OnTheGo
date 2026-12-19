/** Styles for the elements panel and its page overlay. */
export const CSS = `
  .el { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .el-toolbar {
    flex: none; display: flex; align-items: center; gap: 6px; padding: 6px 8px;
    border-bottom: 1px solid var(--border);
  }
  .el-btn {
    flex: none; height: 32px; min-width: 32px; padding: 0 10px; border-radius: 16px;
    border: 1px solid var(--border); background: var(--bg); color: var(--fg); cursor: pointer;
    font-size: 13px; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  }
  .el-btn[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  .el-btn:disabled { opacity: .45; cursor: default; }
  .el-btn svg { width: 16px; height: 16px; }
  .el-crumbs {
    flex: 1; min-width: 0; display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none;
    font-family: var(--mono); font-size: 12px;
  }
  .el-crumbs::-webkit-scrollbar { display: none; }
  .el-crumb {
    flex: none; border: 0; background: none; padding: 6px; border-radius: 4px; cursor: pointer;
    color: var(--c-tag); white-space: nowrap; font: inherit;
  }
  .el-crumb.current { background: var(--bg3); }
  .el-crumbs .el-none { color: var(--muted); padding: 6px; font-family: inherit; }
  .el-views { flex: none; display: flex; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid var(--border); }
  .el-views::-webkit-scrollbar { display: none; }
  .el-view {
    flex: none; height: 34px; padding: 0 12px; border: 0; background: none; cursor: pointer;
    color: var(--muted); border-bottom: 2px solid transparent; font-size: 13px;
  }
  .el-view[aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent); }
  .el-body {
    flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  }
  .el-empty { padding: 16px; color: var(--muted); }
  .el-note { padding: 6px 10px; color: var(--muted); font-size: 12px; }

  .el-tree { font-family: var(--mono); font-size: 12px; padding: 2px 0 8px; }
  .el-row {
    display: flex; align-items: flex-start; min-height: 30px; padding: 6px 8px 6px 0;
    cursor: pointer; word-break: break-word;
  }
  .el-row.selected { background: var(--bg3); }
  .el-caret {
    flex: none; width: 26px; margin: -6px 0; align-self: stretch; display: flex;
    align-items: center; justify-content: center; color: var(--muted);
  }
  .el-caret.open { transform: rotate(90deg); }
  .el-label { flex: 1; min-width: 0; white-space: pre-wrap; }
  .el-sel-marker { color: var(--muted); }
  .el-more { color: var(--accent); }

  .el-section { border-bottom: 1px solid var(--border); }
  .el-section-title {
    padding: 8px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: .03em;
    text-transform: uppercase; color: var(--muted);
  }
  .el-rule { padding: 6px 10px 8px; border-top: 1px solid var(--bg3); font-family: var(--mono); font-size: 12px; }
  .el-rule-head { display: flex; justify-content: space-between; gap: 8px; }
  .el-selector { color: var(--c-tag); word-break: break-word; }
  .el-selector .dim { color: var(--muted); }
  .el-source { flex: none; color: var(--muted); font-size: 11px; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .el-cond { color: var(--muted); font-size: 11px; }
  .el-rule-head { align-items: flex-start; }
  .el-rule-add {
    flex: none; width: 28px; height: 24px; margin: -2px -4px 0 0; border-radius: 6px; border: 1px solid var(--border);
    background: var(--bg); color: var(--muted); font-size: 15px; line-height: 1; cursor: pointer;
  }
  .el-decl { display: flex; align-items: flex-start; gap: 6px; padding-left: 2px; word-break: break-word; min-height: 26px; }
  .el-decl-toggle { flex: none; width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--accent); }
  .el-decl-text { flex: 1; min-width: 0; cursor: text; padding: 1px 0; }
  .el-decl.overridden .el-decl-text { text-decoration: line-through; opacity: .55; }
  .el-decl.disabled .el-decl-text { text-decoration: line-through; opacity: .45; }
  .el-decl.editing { padding: 2px 0; }
  .el-decl-input { flex: 1; font-family: var(--mono); font-size: 16px; height: 32px; }
  .el-rule-error { margin-top: 4px; }
  .el-prop { color: var(--c-key); }
  .el-decl { flex-wrap: wrap; }
  .el-resolved { flex-basis: 100%; color: var(--muted); font-size: 11px; padding-left: 32px; margin-top: -4px; word-break: break-word; }
  .el-decl.overridden .el-resolved, .el-decl.disabled .el-resolved { opacity: .55; }
  .el-inherited .el-section-title { text-transform: none; letter-spacing: 0; font-family: var(--mono); font-weight: 500; }
  .el-origin { display: block; color: var(--muted); font-size: 11px; font-family: var(--mono); word-break: break-word; }
  .el-origin.default { font-style: italic; }
  .el-important { color: var(--c-kw); }
  .el-textarea, .el-input {
    width: 100%; border: 1px solid var(--border); border-radius: 6px; background: var(--bg2);
    color: var(--fg); padding: 6px 8px; font: 16px/1.35 var(--mono);
  }
  .el-textarea { min-height: 60px; resize: vertical; }
  .el-pad { padding: 4px 10px 10px; }
  .el-filter {
    width: 100%; height: 34px; padding: 0 10px; border-radius: 17px; border: 1px solid var(--border);
    background: var(--bg2); color: var(--fg); font: 16px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .el-kv {
    display: flex; gap: 8px; padding: 4px 10px; font-family: var(--mono); font-size: 12px;
    border-top: 1px solid var(--bg3); word-break: break-word; align-items: baseline;
  }
  .el-kv .k { flex: none; width: 42%; color: var(--c-key); }
  .el-kv .v { flex: 1; min-width: 0; }
  .el-swatch {
    display: inline-block; width: 11px; height: 11px; margin-right: 5px; border-radius: 2px;
    border: 1px solid var(--border); vertical-align: -1px;
  }
  .el-showall { margin: 8px 10px; }

  .el-box { padding: 12px 10px; display: flex; justify-content: center; font-family: var(--mono); font-size: 11px; }
  .el-layer {
    display: grid; grid-template-columns: auto 1fr auto; grid-template-rows: auto 1fr auto;
    border: 1px dashed rgba(0,0,0,.35); text-align: center; align-items: center; min-width: 0;
  }
  .el-layer > .t, .el-layer > .b { grid-column: 1 / 4; padding: 2px 4px; }
  .el-layer > .l, .el-layer > .r { padding: 0 6px; }
  .el-layer > .name {
    grid-column: 1 / 4; grid-row: 1; justify-self: start; padding: 2px 4px; font-size: 10px; opacity: .8;
  }
  .el-layer.margin { background: rgba(246,178,107,.45); width: 100%; max-width: 360px; }
  .el-layer.border { background: rgba(255,229,153,.7); }
  .el-layer.padding { background: rgba(147,196,125,.55); }
  .el-content { background: rgba(111,168,220,.6); padding: 8px 6px; border: 1px solid rgba(0,0,0,.35); white-space: nowrap; }
  .el-layer, .el-content { color: #1f2328; }

  .el-attr { display: flex; gap: 6px; padding: 6px 10px; border-top: 1px solid var(--bg3); align-items: center; }
  .el-attr .name { flex: none; max-width: 38%; font-family: var(--mono); font-size: 12px; color: var(--c-attr); word-break: break-all; }
  .el-attr .el-input { flex: 1; min-width: 0; }
  .el-attr-add { display: flex; gap: 6px; padding: 8px 10px; border-top: 1px solid var(--border); }
  .el-attr-add .el-input { flex: 1; min-width: 0; }
  .el-error { padding: 4px 10px; color: var(--err-fg); font-size: 12px; }
  .el-actions { display: flex; gap: 6px; padding: 8px 10px; flex-wrap: wrap; }
  .el-deleted {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 10px 8px; padding: 6px 6px 6px 10px;
    border-radius: 8px; background: var(--bg2); font-size: 12px; font-family: var(--mono); word-break: break-all;
  }
  .el-html { min-height: 160px; font-size: 13px; line-height: 1.4; white-space: pre; overflow-wrap: normal; overflow-x: auto; }
  @media (pointer: coarse) { .el-html { font-size: 16px; } }

  /* Page overlay (lives in the wrapper's layer) */
  .el-ov { position: fixed; display: none; box-sizing: border-box; border-style: solid; }
  .el-ov.margin { border-color: rgba(246,178,107,.55); }
  .el-ov.border { border-color: rgba(255,229,153,.65); }
  .el-ov.padding { border-color: rgba(147,196,125,.55); }
  .el-ov.content { background: rgba(111,168,220,.55); border: 0; }
  .el-ov-label {
    position: fixed; display: none; max-width: calc(100vw - 16px); padding: 3px 7px; border-radius: 4px;
    background: #1f2328; color: #fff; font: 11px/1.4 var(--mono); white-space: nowrap; overflow: hidden;
    text-overflow: ellipsis; box-shadow: 0 2px 6px rgba(0,0,0,.3);
  }
  .el-ov-label .dim { color: #9aa1ab; }
  .el-ov.flash { animation: el-flash .9s ease-out 1; }
  @keyframes el-flash { 0%, 40% { background: rgba(37,99,235,.55); } 100% { background: rgba(111,168,220,.55); } }
  .el-banner {
    position: fixed; left: 50%; transform: translateX(-50%); top: calc(10px + env(safe-area-inset-top));
    display: none; align-items: center; gap: 10px; padding: 6px 6px 6px 14px; border-radius: 22px;
    background: #1f2328; color: #fff; font-size: 14px; pointer-events: auto;
    box-shadow: 0 4px 14px rgba(0,0,0,.3); white-space: nowrap;
  }
  .el-banner button {
    height: 32px; padding: 0 14px; border-radius: 16px; border: 0; background: #fff; color: #1f2328;
    font-weight: 600; cursor: pointer;
  }
`;

export const ICON_PICK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
  'stroke-linejoin="round" aria-hidden="true"><path d="M4 4l7 17 2.5-7.5L21 11z"></path></svg>';
