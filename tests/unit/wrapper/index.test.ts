import { boot } from '../../../src/bootstrap/boot.ts';
import { fakeWindow } from '../../helpers/fake-window.ts';

describe('wrapper entry', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    window.OnTheGo?.ui && (window.OnTheGo.ui as unknown as { destroy(): void }).destroy();
    delete window.OnTheGo;
  });

  it('warns and does nothing without the bootstrap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('../../../src/wrapper/index.ts');
    expect(warn).toHaveBeenCalledWith('[OnTheGo] wrapper.js needs bootstrap.js to run first.');
    expect(document.querySelector('onthego-root')).toBeNull();
  });

  it('builds the UI once when the bootstrap is running', async () => {
    const { win } = fakeWindow();
    window.OnTheGo = boot({ win, script: null, load: false });
    await import('../../../src/wrapper/index.ts');
    const ui = window.OnTheGo.ui;
    expect(ui).not.toBeNull();
    expect(document.querySelectorAll('onthego-root')).toHaveLength(1);
    vi.resetModules();
    await import('../../../src/wrapper/index.ts');
    expect(window.OnTheGo.ui).toBe(ui);
    expect(document.querySelectorAll('onthego-root')).toHaveLength(1);
  });
});
