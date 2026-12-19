// The entry file boots OnTheGo against the real window using
// document.currentScript. Run it once and restore the globals afterwards.
const METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml', 'table', 'assert',
  'count', 'countReset', 'time', 'timeLog', 'timeEnd', 'group', 'groupCollapsed', 'groupEnd', 'clear'] as const;

describe('bootstrap entry', () => {
  const saved: Record<string, unknown> = {};

  beforeEach(() => {
    for (const m of METHODS) saved[m] = console[m];
    const script = document.createElement('script');
    script.src = 'https://cdn.example/otg/bootstrap.js?otg.tools=';
    Object.defineProperty(document, 'currentScript', { value: script, configurable: true });
  });

  afterEach(() => {
    for (const m of METHODS) (console as unknown as Record<string, unknown>)[m] = saved[m];
    delete (document as unknown as Record<string, unknown>).currentScript;
    delete window.OnTheGo;
    document.head.querySelectorAll('script[data-onthego]').forEach((s) => s.remove());
  });

  it('boots from its own <script> and loads files next to it', async () => {
    await import('../../../src/bootstrap/index.ts');
    expect(window.OnTheGo?.base).toBe('https://cdn.example/otg/');
    expect(document.head.querySelector<HTMLScriptElement>('script[data-onthego="wrapper"]')?.src).toBe(
      'https://cdn.example/otg/wrapper.js'
    );
  });
});
