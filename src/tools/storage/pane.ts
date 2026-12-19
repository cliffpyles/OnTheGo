/**
 * Shared parts of the Storage tool's IndexedDB and Files panes: a
 * breadcrumb header with a refresh button, a status line, and a button
 * that needs a second tap.
 */
import { h } from '../../shared/dom.ts';
import { confirmButton as sharedConfirm, ICON_REFRESH, iconButton } from '../../shared/icons.ts';

export const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

/** How long a two-tap button waits for its second tap. */
export { CONFIRM_TIMEOUT } from '../../shared/icons.ts';

export interface PaneView {
  /** Re-reads what is shown (when the tab or chip is opened). */
  show(): void;
  destroy(): void;
}

export interface Pane {
  id: 'indexeddb' | 'opfs';
  label: string;
  mount(host: HTMLElement): PaneView;
}

export interface Crumb {
  label: string;
  onClick?: () => void;
}

export interface PaneFrame {
  root: HTMLElement;
  body: HTMLElement;
  setCrumbs(crumbs: Crumb[]): void;
  setStatus(text: string, error?: boolean): void;
}

export function createPaneFrame(onRefresh: () => void): PaneFrame {
  const crumbs = h('div', { class: 'sto-crumbs' });
  const refresh = iconButton(ICON_REFRESH, 'Refresh', { className: 'sto-refresh', onClick: onRefresh });
  const status = h('div', { class: 'sto-status', role: 'status' });
  const body = h('div', { class: 'sto-pane-body' });
  const root = h('div', { class: 'sto-pane' }, [h('div', { class: 'sto-pane-head' }, [crumbs, refresh]), status, body]);
  return {
    root,
    body,
    setCrumbs(list) {
      crumbs.replaceChildren(...list.flatMap((crumb, i) => {
        const part = crumb.onClick
          ? h('button', { class: 'sto-crumb', type: 'button', onclick: crumb.onClick }, crumb.label)
          : h('span', { class: 'sto-crumb current' }, crumb.label);
        return i ? [h('span', { class: 'sto-crumb-sep' }, '›'), part] : [part];
      }));
      crumbs.scrollLeft = crumbs.scrollWidth;
    },
    setStatus(text, error = false) {
      status.textContent = text;
      status.classList.toggle('sto-error', error);
    }
  };
}

/** A button that asks for a second tap before running action. */
export function confirmButton(paths: string, label: string, className: string, action: () => void, text?: string): HTMLButtonElement {
  return sharedConfirm(paths, label, className, action, text ?? label);
}

/** The message of anything thrown (DOMException isn't an Error everywhere). */
export function errorMessage(err: unknown): string {
  const message = typeof err === 'object' && err !== null ? (err as { message?: unknown }).message : undefined;
  return typeof message === 'string' && message ? message : String(err);
}
