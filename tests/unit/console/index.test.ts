import { start } from '../../helpers/start.ts';
import { createShell, type Shell } from '../../../src/wrapper/shell.ts';
import { fakeWindow } from '../../helpers/fake-window.ts';

describe('console entry', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    (window.OnTheGo?.ui as Shell | null | undefined)?.destroy();
    delete window.OnTheGo;
  });

  it('warns and does nothing without the bootstrap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('../../../src/tools/console/index.ts');
    expect(warn).toHaveBeenCalledWith('[OnTheGo] tools/console.js needs bootstrap.js to run first.');
  });

  it('registers a Console tab that shows captured output', async () => {
    const { win } = fakeWindow();
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    otg.capture.add({ type: 'console', method: 'log', level: 'log', args: ['hello'] });
    const ui = createShell(otg, window);
    await import('../../../src/tools/console/index.ts');
    expect(otg.tools().map((t) => [t.id, t.title])).toEqual([['console', 'Console']]);
    ui.open();
    const panel = ui.root.querySelector('.panel[data-tool="console"]') as HTMLElement;
    expect(panel.querySelector('.con-msg')?.textContent).toBe('hello');
    ui.select('console');
  });

  it('saves the log when the page is left with Preserve log on, and shows it on the next page', async () => {
    const { win, storage: firstStorage } = fakeWindow();
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    otg.settings('tool:console').set('preserve', true);
    await import('../../../src/tools/console/index.ts');
    otg.capture.add({ type: 'console', method: 'log', level: 'log', args: ['before reload'] });
    window.dispatchEvent(new Event('pagehide'));
    expect(sessionStorage.getItem('onthego:console:preserved')).toContain('before reload');

    const back = new Event('pageshow') as Event & { persisted: boolean };
    Object.defineProperty(back, 'persisted', { value: false });
    window.dispatchEvent(back);
    expect(sessionStorage.getItem('onthego:console:preserved')).not.toBeNull();

    // The next page.
    (window.OnTheGo?.ui as Shell | null | undefined)?.destroy();
    vi.resetModules();
    const next = start({ win: fakeWindow({ storage: firstStorage }).win, script: null, load: false });
    window.OnTheGo = next;
    const ui = createShell(next, window);
    await import('../../../src/tools/console/index.ts');
    ui.open();
    const texts = Array.from(ui.root.querySelectorAll('.con-msg')).map((m) => m.textContent);
    expect(texts).toEqual([`Navigated to ${location.href}`, 'before reload', `Navigated to ${location.href}`]);
    ui.destroy();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('forgets the saved log when the page comes back from the back/forward cache', async () => {
    const { win } = fakeWindow();
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    otg.settings('tool:console').set('preserve', true);
    await import('../../../src/tools/console/index.ts');
    window.dispatchEvent(new Event('pagehide'));
    expect(sessionStorage.getItem('onthego:console:preserved')).not.toBeNull();
    const restored = new Event('pageshow');
    Object.defineProperty(restored, 'persisted', { value: true });
    window.dispatchEvent(restored);
    expect(sessionStorage.getItem('onthego:console:preserved')).toBeNull();
    localStorage.clear();
  });
});
