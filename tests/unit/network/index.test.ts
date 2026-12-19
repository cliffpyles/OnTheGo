import { boot } from '../../../src/bootstrap/boot.ts';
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
    const otg = boot({ win, script: null, load: false });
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
    const otg = boot({ win, script: null, load: false });
    window.OnTheGo = otg;
    const ui = createShell(otg, window);
    await import('../../../src/tools/network/index.ts');
    ui.open();
    expect(ui.root.querySelector('.net-off')?.textContent).toContain('Network capture is off');
  });
});
