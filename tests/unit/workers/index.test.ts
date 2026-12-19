import { createShell, type Shell } from '../../../src/wrapper/shell.ts';
import { fakeWindow } from '../../helpers/fake-window.ts';
import { start } from '../../helpers/start.ts';

describe('workers entry', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    (window.OnTheGo?.ui as Shell | null | undefined)?.destroy();
    delete window.OnTheGo;
    localStorage.clear();
  });

  it('warns and does nothing without the bootstrap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('../../../src/tools/workers/index.ts');
    expect(warn).toHaveBeenCalledWith('[OnTheGo] tools/workers.js needs bootstrap.js to run first.');
  });

  it('registers a Workers tab over the bootstrap’s worker log', async () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=workers' });
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    const ui = createShell(otg, window);
    await import('../../../src/tools/workers/index.ts');
    expect(otg.tools().map((t) => [t.id, t.title])).toEqual([['workers', 'Workers']]);
    otg.tools()[0]?.definition.show?.(document.createElement('div'), otg.tools()[0]?.ctx as never);
    ui.open();
    expect(ui.root.querySelector('.wk-body')?.textContent).toContain('No workers yet.');
    // Switching away hides it (stopping its live updates).
    otg.register({ id: 'other', title: 'Other' });
    expect(() => ui.select('other')).not.toThrow();
    // jsdom has no service workers.
    expect(ui.root.querySelector('.wk-body')?.textContent).toContain('Service workers aren’t available');
  });

  it('copes when reading navigator.serviceWorker throws', async () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=workers' });
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    const ui = createShell(otg, window);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      get: () => {
        throw new Error('SecurityError');
      }
    });
    try {
      await import('../../../src/tools/workers/index.ts');
      ui.open();
      expect(ui.root.querySelector('.wk-body')?.textContent).toContain('Service workers aren’t available');
    } finally {
      delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    }
  });
});
