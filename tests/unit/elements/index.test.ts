import { start as startOnTheGo } from '../../helpers/start.ts';
import { createShell, type Shell } from '../../../src/wrapper/shell.ts';
import { fakeWindow } from '../../helpers/fake-window.ts';

describe('elements entry', () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = '<p id="x">Hi</p>';
  });

  afterEach(() => {
    (window.OnTheGo?.ui as Shell | null | undefined)?.destroy();
    delete window.OnTheGo;
    delete window.$0;
  });

  it('warns and does nothing without the bootstrap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('../../../src/tools/elements/index.ts');
    expect(warn).toHaveBeenCalledWith('[OnTheGo] tools/elements.js needs bootstrap.js to run first.');
  });

  async function start(withUi = true) {
    const { win } = fakeWindow();
    const otg = startOnTheGo({ win, script: null, load: false });
    window.OnTheGo = otg;
    otg.register({ id: 'first', mount: () => {} });
    const ui = withUi ? createShell(otg, window) : null;
    await import('../../../src/tools/elements/index.ts');
    return { otg, ui };
  }

  it('registers an Elements tab', async () => {
    const { otg } = await start();
    expect(otg.tools().map((t) => [t.id, t.title])).toEqual([['first', 'first'], ['elements', 'Elements']]);
  });

  it('opens the tab and selects an element when another tool asks', async () => {
    const { otg, ui } = await start();
    const p = document.getElementById('x') as HTMLElement;
    otg.events.emit('elements:select', p);
    expect(ui?.isOpen()).toBe(true);
    expect(ui?.root.querySelector('.tab[aria-selected="true"]')?.textContent).toBe('Elements');
    expect(window.$0).toBe(p);
    expect(ui?.root.querySelector('.el-crumb.current')?.textContent).toBe('p#x');
    // Hiding and showing again keeps the selection.
    ui?.select('first');
    ui?.select('elements');
    expect(ui?.root.querySelector('.el-row.selected')).not.toBeNull();
  });

  it('ignores requests for non-elements', async () => {
    const { otg, ui } = await start();
    otg.events.emit('elements:select', document.createTextNode('x'));
    otg.events.emit('elements:select', null);
    expect(ui?.isOpen()).toBe(false);
  });

  it('ignores requests before the wrapper has loaded', async () => {
    const { otg } = await start(false);
    expect(() => otg.events.emit('elements:select', document.getElementById('x'))).not.toThrow();
    expect(window.$0).toBeUndefined();
  });
});
