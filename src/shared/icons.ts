/**
 * Icon buttons shared by the tools, in the style of desktop DevTools
 * toolbars. Each icon is the inside of a 24×24 stroked SVG; they are drawn
 * for OnTheGo. Every icon button carries an aria-label and a title, so
 * screen readers and long-press tooltips still say what it does.
 */
import { h } from './dom.ts';

export const ICON_CLEAR = '<circle cx="12" cy="12" r="8.5"/><line x1="6" y1="6" x2="18" y2="18"/>';
export const ICON_PRESERVE = '<path d="M9 3.5h6l-1 5.5 3.5 4h-11L10 9z"/><line x1="12" y1="13" x2="12" y2="20.5"/>';
export const ICON_REFRESH = '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><polyline points="19.5 4 19.5 9 14.5 9"/>';
export const ICON_BACK = '<polyline points="15 5 8 12 15 19"/>';
export const ICON_CLOSE = '<line x1="6.5" y1="6.5" x2="17.5" y2="17.5"/><line x1="17.5" y1="6.5" x2="6.5" y2="17.5"/>';
export const ICON_REPLAY = '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><polyline points="4.5 4 4.5 9 9.5 9"/><polygon points="10.5 9.5 15 12 10.5 14.5" fill="currentColor"/>';
export const ICON_EDIT = '<path d="M4 20h4L19 9l-4-4L4 16z"/><line x1="13" y1="7" x2="17" y2="11"/>';
export const ICON_DELETE = '<line x1="4" y1="7" x2="20" y2="7"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l1 13h9l1-13"/><line x1="10" y1="11" x2="10" y2="16"/><line x1="14" y1="11" x2="14" y2="16"/>';
export const ICON_EYE = '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>';
export const ICON_EYE_OFF = ICON_EYE + '<line x1="4" y1="4" x2="20" y2="20"/>';
export const ICON_UNDO = '<polyline points="9 14 4 9 9 4"/><path d="M4 9h10a5.5 5.5 0 0 1 0 11h-3"/>';
export const ICON_STOP = '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>';
export const ICON_DOWNLOAD = '<line x1="12" y1="4" x2="12" y2="15"/><polyline points="7 10 12 15 17 10"/><line x1="5" y1="20" x2="19" y2="20"/>';
export const ICON_FOLDER_PLUS = '<path d="M3 6h6l2 2h10v11H3z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/>';
export const ICON_FILE_PLUS = '<path d="M6 3h8l4 4v14H6z"/><polyline points="14 3 14 7 18 7"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/>';
export const ICON_PLUS = '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>';
export const ICON_COPY = '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h.5"/>';
export const ICON_LOCATE = '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/>';
export const ICON_CONSOLE = '<rect x="3" y="4.5" width="18" height="15" rx="2"/><polyline points="7 9.5 10 12 7 14.5"/><line x1="12" y1="15" x2="17" y2="15"/>';
export const ICON_RUN = '<polygon points="7.5 4.5 19 12 7.5 19.5" fill="currentColor"/>';
export const ICON_TIMELINE = '<line x1="3.5" y1="6" x2="11" y2="6"/><line x1="7.5" y1="11" x2="16.5" y2="11"/><line x1="12" y1="16" x2="20.5" y2="16"/><line x1="3.5" y1="20.5" x2="20.5" y2="20.5" stroke-width="1.2"/>';
export const ICON_SEND = '<path d="M4 12l16-8-5.5 16-3-6.5z"/><line x1="11.5" y1="13.5" x2="20" y2="4"/>';

/** An <svg> for one of the icons above. */
export function icon(paths: string): SVGSVGElement {
  const holder = document.createElement('span');
  holder.innerHTML = '<svg class="otg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths + '</svg>';
  return holder.firstChild as SVGSVGElement;
}

export interface IconButtonOptions {
  /** Extra classes, e.g. the tool's own hook for tests and styling. */
  className?: string;
  /** Makes it a toggle: sets aria-pressed. */
  pressed?: boolean;
  /** Text shown beside the icon. */
  text?: string;
  onClick?: (event: MouseEvent) => void;
  type?: 'button' | 'submit';
}

/** A DevTools-style icon button. label is its accessible name and tooltip. */
export function iconButton(paths: string, label: string, options: IconButtonOptions = {}): HTMLButtonElement {
  const button = h('button', {
    class: 'otg-ib' + (options.className ? ' ' + options.className : ''),
    type: options.type ?? 'button',
    'aria-label': label,
    title: label,
    'aria-pressed': options.pressed === undefined ? null : String(options.pressed)
  }) as HTMLButtonElement;
  button.appendChild(icon(paths));
  if (options.text) button.appendChild(h('span', { class: 'otg-ib-text' }, options.text));
  if (options.onClick) button.addEventListener('click', options.onClick);
  return button;
}

/** Sets a toggle icon button's pressed state. */
export function setPressed(button: HTMLElement, pressed: boolean): void {
  button.setAttribute('aria-pressed', String(pressed));
}

/** How long a confirm button waits for its second tap, in ms. */
export const CONFIRM_TIMEOUT = 3000;

/**
 * An icon button for something that can't be undone: the first tap shows
 * "Tap again to …" beside the icon, and only a second tap within
 * CONFIRM_TIMEOUT runs action. text, if given, is shown beside the icon
 * until then.
 */
export function confirmButton(paths: string, label: string, className: string, action: () => void, text?: string): HTMLButtonElement {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const button = iconButton(paths, label, { className: 'otg-ib-danger ' + className, text });
  const prompt = 'Tap again to ' + label.charAt(0).toLowerCase() + label.slice(1);
  const setText = (value: string | undefined) => {
    button.querySelector('.otg-ib-text')?.remove();
    if (value) button.appendChild(h('span', { class: 'otg-ib-text' }, value));
  };
  const reset = () => {
    clearTimeout(timer as ReturnType<typeof setTimeout>);
    timer = null;
    button.classList.remove('confirm');
    button.setAttribute('aria-label', label);
    setText(text);
  };
  button.addEventListener('click', () => {
    if (!timer) {
      button.classList.add('confirm');
      button.setAttribute('aria-label', prompt);
      setText(prompt);
      timer = setTimeout(reset, CONFIRM_TIMEOUT);
      return;
    }
    reset();
    action();
  });
  return button;
}
