/** Styles for the info tool (added to the wrapper's shadow root). */
export const CSS = `
  .info { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .info-toolbar {
    flex: none; display: flex; gap: 8px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--border);
  }
  .info-btn {
    flex: none; height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--border);
    background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px;
  }
  .info-status { flex: 1; min-width: 0; font-size: 12px; color: var(--muted); }
  .info-manual {
    flex: none; margin: 6px 8px; padding: 8px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--bg2); color: var(--fg); font: 12px/1.4 var(--mono); resize: vertical;
  }
  .info-manual[hidden] { display: none; }
  .info-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .info-section { border-bottom: 1px solid var(--border); padding-bottom: 6px; }
  .info-title {
    margin: 0; padding: 8px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: .03em;
    text-transform: uppercase; color: var(--muted);
  }
  .info-row {
    display: flex; gap: 8px; padding: 3px 10px; font-size: 12px; align-items: baseline;
    -webkit-user-select: text; user-select: text;
  }
  .info-label { flex: none; width: 38%; color: var(--muted); }
  .info-value { flex: 1; min-width: 0; font-family: var(--mono); word-break: break-word; }
`;
