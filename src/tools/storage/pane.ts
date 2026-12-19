/**
 * Shared parts of the Storage tool's IndexedDB and Files panes: a
 * breadcrumb header with a refresh button, a status line, and a button
 * that needs a second tap.
 */
import { h } from '../../shared/dom.ts';

export const PLAIN_INPUT = { autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' };

/** How long a two-tap button waits for its second tap. */
export const CONFIRM_TIMEOUT = 3000;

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
  const refresh = h('button', { class: 'sto-btn sto-refresh', type: 'button', 'aria-label': 'Refresh', title: 'Refresh', onclick: onRefresh }, '↻');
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
export function confirmButton(label: string, className: string, action: () => void): HTMLButtonElement {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const button = h('button', { class: 'sto-btn ' + className, type: 'button' }, label) as HTMLButtonElement;
  // Only called while waiting for the second tap, so the timer is set.
  const reset = () => {
    clearTimeout(timer as ReturnType<typeof setTimeout>);
    timer = null;
    button.classList.remove('confirm');
    button.textContent = label;
  };
  button.addEventListener('click', () => {
    if (!timer) {
      button.classList.add('confirm');
      button.textContent = 'Tap again to ' + label.toLowerCase();
      timer = setTimeout(reset, CONFIRM_TIMEOUT);
      return;
    }
    reset();
    action();
  });
  return button;
}

/** The message of anything thrown (DOMException isn't an Error everywhere). */
export function errorMessage(err: unknown): string {
  const message = typeof err === 'object' && err !== null ? (err as { message?: unknown }).message : undefined;
  return typeof message === 'string' && message ? message : String(err);
}
