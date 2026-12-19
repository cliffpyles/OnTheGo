import { createShell, type Shell } from '../../../src/wrapper/shell.ts';
import { fakeWindow } from '../../helpers/fake-window.ts';
import { start } from '../../helpers/start.ts';

describe('info entry', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    (window.OnTheGo?.ui as Shell | null | undefined)?.destroy();
    delete window.OnTheGo;
  });

  it('warns and does nothing without the bootstrap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('../../../src/tools/info/index.ts');
    expect(warn).toHaveBeenCalledWith('[OnTheGo] tools/info.js needs bootstrap.js to run first.');
  });

  it('registers an Info tab with every section the page supports', async () => {
    const { win } = fakeWindow({ href: 'https://pen.example/p?otg.tools=info' });
    const otg = start({ win, script: null, load: false });
    window.OnTheGo = otg;
    const ui = createShell(otg, window);
    await import('../../../src/tools/info/index.ts');
    expect(otg.tools().map((t) => [t.id, t.title])).toEqual([['info', 'Info']]);
    const tool = otg.tools()[0];
    // Hooks before the first mount do nothing.
    tool?.definition.show?.(document.createElement('div'), tool.ctx as never);
    tool?.definition.hide?.(document.createElement('div'), tool.ctx as never);

    ui.open();
    const sections = Array.from(ui.root.querySelectorAll<HTMLElement>('.info-section')).map((s) => s.dataset.section);
    expect(sections).toEqual(expect.arrayContaining(['page', 'viewport', 'browser', 'onthego']));
    const value = (label: string) => Array.from(ui.root.querySelectorAll('.info-row'))
      .find((r) => r.querySelector('.info-label')?.textContent === label)?.querySelector('.info-value')?.textContent;
    expect(value('Tools')).toBe('info');
    expect(value('Safe-area insets')).toBeDefined();
    ui.close();
  });
});
