import { start } from '../../helpers/start.ts';
import { createShell, type Shell } from '../../../src/wrapper/shell.ts';
import { fakeWindow } from '../../helpers/fake-window.ts';

describe('network entry', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    (window.OnTheGo?.ui as Shell | null | undefined)?.destroy();
    delete window.OnTheGo;
  });

  it('warns and does nothing without the bootstrap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('../../../src/tools/network/index.ts');
    expect(warn).toHaveBeenCalledWith('[OnTheGo] tools/network.js needs bootstrap.js to run first.');
  });

  it('registers a Network tab that lists requests captured from the start', async () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=network' });
    Object.assign(win, { fetch: () => new Promise(() => {}), performance });
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    void win.fetch('/early');
    const ui = createShell(otg, window);
    await import('../../../src/tools/network/index.ts');
    expect(otg.tools().map((t) => [t.id, t.title])).toEqual([['network', 'Network']]);
    ui.open();
    expect(ui.root.querySelector('.net-row .net-name')?.textContent).toBe('early');
  });

  it('says capture is off when the bootstrap did not start it', async () => {
    const { win } = fakeWindow();
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    const ui = createShell(otg, window);
    await import('../../../src/tools/network/index.ts');
    ui.open();
    expect(ui.root.querySelector('.net-off')?.textContent).toContain('Network capture is off');
  });

  it('keeps requests through a reload with Preserve log on, and drops them after the back/forward cache', async () => {
    const { win, storage } = fakeWindow({ href: 'https://pen.example/p?otg.tools=network' });
    Object.assign(win, { fetch: () => new Promise(() => {}), performance });
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    otg.settings('tool:network').set('preserve', true);
    void win.fetch('/before-reload');
    await import('../../../src/tools/network/index.ts');
    window.dispatchEvent(new Event('pagehide'));
    const saved = sessionStorage.getItem('onthego:network:preserved') as string;
    expect(saved).toContain('/before-reload');
    expect(JSON.parse(saved)[1].entry.state).toBe('aborted');

    const restored = new Event('pageshow');
    Object.defineProperty(restored, 'persisted', { value: true });
    window.dispatchEvent(restored);
    expect(sessionStorage.getItem('onthego:network:preserved')).toBeNull();
    const fresh = new Event('pageshow');
    Object.defineProperty(fresh, 'persisted', { value: false });
    window.dispatchEvent(fresh);
    window.dispatchEvent(new Event('pagehide'));

    // The next page.
    (window.OnTheGo?.ui as Shell | null | undefined)?.destroy();
    vi.resetModules();
    const nextWin = fakeWindow({ href: 'https://pen.example/p?otg.tools=network', storage }).win;
    Object.assign(nextWin, { fetch: () => new Promise(() => {}), performance });
    const next = start({ win: nextWin, script: null, load: false });
    window.OnTheGo = next;
    const ui = createShell(next, window);
    await import('../../../src/tools/network/index.ts');
    ui.open();
    expect(Array.from(ui.root.querySelectorAll('.net-nav-text')).map((n) => n.textContent)).toEqual([
      'Navigated to ' + location.href,
      'Navigated to ' + location.href
    ]);
    expect(ui.root.querySelector('.net-row.preserved .net-name')?.textContent).toBe('before-reload');
    expect(ui.root.querySelector('.net-preserve')?.getAttribute('aria-pressed')).toBe('true');
    sessionStorage.clear();
    localStorage.clear();
  });
});
