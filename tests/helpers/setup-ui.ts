import { boot } from '../../src/bootstrap/boot.ts';
import { createShell, type Shell } from '../../src/wrapper/shell.ts';
import type { OnTheGoApi } from '../../src/types.ts';
import { fakeWindow, type FakeWindow } from './fake-window.ts';

export interface UiHarness {
  otg: OnTheGoApi;
  ui: Shell;
  fake: FakeWindow;
}

const live: Shell[] = [];

/**
 * Boots OnTheGo against a fake window (so the real console stays untouched)
 * and builds the wrapper UI in the real document and viewport.
 */
export function setupUi(options: { search?: string; before?: (otg: OnTheGoApi) => void } = {}): UiHarness {
  const url = new URL('https://pen.example/page' + (options.search ?? ''));
  if (!url.searchParams.has('otg.tools')) url.searchParams.set('otg.tools', 'console');
  const fake = fakeWindow({ href: url.href });
  const otg = boot({ win: fake.win, script: null, load: false });
  if (!otg) throw new Error('OnTheGo did not start');
  options.before?.(otg);
  const ui = createShell(otg, window);
  live.push(ui);
  return { otg, ui, fake };
}

export function destroyAllUi(): void {
  while (live.length) live.pop()?.destroy();
}

/** Dispatches a pointer event (pointerId 1, primary button). */
export function pointer(target: Element, type: string, x = 0, y = 0, init: PointerEventInit = {}): void {
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, button: 0, clientX: x, clientY: y, ...init })
  );
}

export function q<T extends Element = HTMLElement>(ui: Shell, selector: string): T {
  const el = ui.root.querySelector<T>(selector);
  if (!el) throw new Error('No element for ' + selector);
  return el;
}
