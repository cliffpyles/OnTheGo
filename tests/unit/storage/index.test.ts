import { createShell, type Shell } from '../../../src/wrapper/shell.ts';
import { fakeWindow } from '../../helpers/fake-window.ts';
import { start } from '../../helpers/start.ts';

describe('storage entry', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    (window.OnTheGo?.ui as Shell | null | undefined)?.destroy();
    delete window.OnTheGo;
    localStorage.clear();
  });

  it('warns and does nothing without the bootstrap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('../../../src/tools/storage/index.ts');
    expect(warn).toHaveBeenCalledWith('[OnTheGo] tools/storage.js needs bootstrap.js to run first.');
  });

  it('registers a Storage tab over the page’s storage, hiding OnTheGo’s keys, and refreshes while shown', async () => {
    vi.useFakeTimers();
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=storage' });
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    localStorage.setItem('page', '1');
    localStorage.setItem(otg.storagePrefix + 'mine', '1');
    const ui = createShell(otg, window);
    await import('../../../src/tools/storage/index.ts');
    expect(otg.tools().map((t) => [t.id, t.title])).toEqual([['storage', 'Storage']]);
    // Hooks before the first mount do nothing.
    otg.tools()[0]?.definition.show?.(document.createElement('div'), otg.tools()[0]?.ctx as never);
    otg.tools()[0]?.definition.hide?.(document.createElement('div'), otg.tools()[0]?.ctx as never);

    ui.open();
    const keys = () => Array.from(ui.root.querySelectorAll('.sto-row .sto-key')).map((n) => n.textContent);
    expect(keys()).toEqual(['page']);
    expect(ui.root.querySelectorAll('.sto-chip')).toHaveLength(5);
    localStorage.setItem('later', '1');
    vi.advanceTimersByTime(1000);
    expect(keys()).toEqual(['later', 'page']);
    ui.close();
    localStorage.setItem('closed', '1');
    vi.advanceTimersByTime(3000);
    expect(keys()).toEqual(['later', 'page']);
  });

  it('opens the IndexedDB pane, and copes when IndexedDB can’t be reached', async () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=storage' });
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    const ui = createShell(otg, window);
    const descriptor = Object.getOwnPropertyDescriptor(window, 'indexedDB');
    Object.defineProperty(window, 'indexedDB', { configurable: true, get: () => { throw new Error('SecurityError'); } });
    try {
      await import('../../../src/tools/storage/index.ts');
      ui.open();
      (ui.root.querySelector('.sto-chip[data-area="indexeddb"]') as HTMLElement).click();
      expect(ui.root.querySelector('.sto-pane-body')?.textContent).toBe('IndexedDB isn’t available on this page.');
      (ui.root.querySelector('.sto-chip[data-area="opfs"]') as HTMLElement).click();
      await vi.waitFor(() => expect(ui.root.querySelector('.sto-pane-body')?.textContent).toBe('This browser doesn’t support the origin private file system.'));
    } finally {
      if (descriptor) Object.defineProperty(window, 'indexedDB', descriptor);
      else delete (window as { indexedDB?: unknown }).indexedDB;
    }
  });
});

