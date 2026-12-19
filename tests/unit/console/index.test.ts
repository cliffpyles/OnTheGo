import { boot } from '../../../src/bootstrap/boot.ts';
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
    const otg = boot({ win, script: null, load: false });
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
});
