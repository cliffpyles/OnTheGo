import type { InfoSection } from '../../src/tools/info/collect.ts';
import { copyText, createInfoView, REFRESH_INTERVAL, type InfoSource, type InfoView } from '../../src/tools/info/view.ts';
import { destroyAllUi, setupUi, type UiHarness } from '../helpers/setup-ui.ts';

const views: InfoView[] = [];

const section = (id: string, values: Record<string, string>): InfoSection => ({
  id, title: id.toUpperCase(), rows: Object.entries(values).map(([label, value]) => ({ label, value }))
});

interface Harness extends UiHarness {
  view: InfoView;
  panel: HTMLElement;
  $<T extends Element = HTMLElement>(selector: string): T;
  $$(selector: string): HTMLElement[];
  values(): string[];
}

function setup(source: InfoSource, options: { interval?: number; win?: Window } = {}): Harness {
  const harness = setupUi();
  let view!: InfoView;
  harness.otg.register({
    id: 'info',
    mount: (container, ctx) => {
      view = createInfoView(container, ctx, source, { interval: options.interval ?? 0, win: options.win });
      views.push(view);
    },
    // As in tools/info/index.ts.
    show: () => view.show(),
    hide: () => view.hide()
  });
  harness.ui.open('info');
  const panel = harness.ui.root.querySelector('.panel[data-tool="info"]') as HTMLElement;
  const $ = <T extends Element = HTMLElement>(selector: string) => {
    const found = panel.querySelector<T>(selector);
    if (!found) throw new Error('No element for ' + selector);
    return found;
  };
  const $$ = (selector: string) => Array.from(panel.querySelectorAll<HTMLElement>(selector));
  const values = () => $$('.info-row').map((r) => `${r.querySelector('.info-label')?.textContent}=${r.querySelector('.info-value')?.textContent}`);
  return { ...harness, view, panel, $, $$, values };
}

/** A window whose events and clipboard a test controls, sharing the real document. */
function fakeWin(clipboard: Partial<Clipboard> | undefined, execCommand?: () => boolean) {
  const events = new EventTarget();
  const viewport = new EventTarget();
  const doc = Object.create(document, {
    execCommand: { value: execCommand ?? (() => false) },
    createElement: { value: (tag: string) => document.createElement(tag) }
  }) as Document;
  const win = {
    navigator: { clipboard },
    document: doc,
    visualViewport: viewport,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events)
  } as unknown as Window;
  return { win, viewport };
}

afterEach(() => {
  vi.useRealTimers();
  while (views.length) views.pop()?.destroy();
  destroyAllUi();
});

describe('info view', () => {
  it('shows each section with its rows, leaving out empty sections', () => {
    const h = setup({ sync: () => [section('page', { URL: 'https://x/', Title: 'X' }), section('empty', {})], text: () => '' });
    expect(h.$$('.info-section').map((s) => s.dataset.section)).toEqual(['page']);
    expect(h.$('.info-title').textContent).toBe('PAGE');
    expect(h.values()).toEqual(['URL=https://x/', 'Title=X']);
  });

  it('re-renders only when a value changes', () => {
    let width = '390';
    const h = setup({ sync: () => [section('viewport', { Window: width })], text: () => '' });
    const row = h.$('.info-row');
    h.view.refresh();
    expect(h.$('.info-row')).toBe(row);
    width = '844';
    h.view.refresh();
    expect(h.values()).toEqual(['Window=844']);
  });

  it('adds async sections after the sync ones, ignoring a superseded read', async () => {
    const pending: Array<(sections: Array<InfoSection | null>) => void> = [];
    const h = setup({
      sync: () => [section('page', { URL: 'u' })],
      async: () => new Promise((resolve) => pending.push(resolve)),
      text: () => ''
    });
    // Opening the panel showed the tab once.
    expect(pending).toHaveLength(1);
    h.view.show();
    expect(pending).toHaveLength(2);
    pending[1]?.([section('storage', { Used: 'new' }), null]);
    await Promise.resolve();
    pending[0]?.([section('storage', { Used: 'old' })]);
    await Promise.resolve();
    expect(h.values()).toEqual(['URL=u', 'Used=new']);
  });

  it('updates on resize, rotation, connectivity, and zoom, and on a timer, only while shown', () => {
    vi.useFakeTimers();
    let count = 0;
    const { win, viewport } = fakeWin(undefined);
    const h = setup({ sync: () => [section('n', { Reads: String(++count) })], text: () => '' }, { win, interval: REFRESH_INTERVAL });
    const reads = () => Number(h.values()[0]?.split('=')[1]);
    const before = reads();
    for (const name of ['resize', 'orientationchange', 'online', 'offline']) win.dispatchEvent(new Event(name));
    viewport.dispatchEvent(new Event('resize'));
    expect(reads()).toBe(before + 5);
    vi.advanceTimersByTime(REFRESH_INTERVAL);
    expect(reads()).toBe(before + 6);
    h.ui.close();
    win.dispatchEvent(new Event('resize'));
    viewport.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(REFRESH_INTERVAL * 3);
    expect(reads()).toBe(before + 6);
    h.ui.open('info');
    expect(reads()).toBe(before + 7);
  });

  it('copies everything as text', async () => {
    const writeText = vi.fn(async () => {});
    const { win } = fakeWin({ writeText });
    const sections = [section('page', { URL: 'u' })];
    const text = vi.fn(() => 'REPORT');
    const h = setup({ sync: () => sections, text }, { win });
    h.$('.info-copy').click();
    await vi.waitFor(() => expect(h.$('.info-status').textContent).toBe('Copied.'));
    expect(text).toHaveBeenCalledWith(sections);
    expect(writeText).toHaveBeenCalledWith('REPORT');
    expect(h.$<HTMLTextAreaElement>('.info-manual').hidden).toBe(true);
  });

  it('shows the text to copy by hand when copying fails', async () => {
    const { win } = fakeWin(undefined, () => false);
    const h = setup({ sync: () => [], text: () => 'REPORT' }, { win });
    h.$('.info-copy').click();
    await vi.waitFor(() => expect(h.$('.info-status').textContent).toContain('Couldn’t copy automatically.'));
    const manual = h.$<HTMLTextAreaElement>('.info-manual');
    expect(manual.hidden).toBe(false);
    expect(manual.value).toBe('REPORT');
    expect(h.ui.root.activeElement).toBe(manual);
  });

  it('removes its UI on destroy', () => {
    const h = setup({ sync: () => [], text: () => '' });
    h.view.destroy();
    expect(h.panel.querySelector('.info')).toBeNull();
  });
});

describe('copyText', () => {
  it('falls back to execCommand, and reports whether it worked', async () => {
    const scratch = document.createElement('div');
    document.body.appendChild(scratch);
    const denied = { writeText: async () => { throw new Error('denied'); } };
    let seen = '';
    const works = fakeWin(denied, () => {
      seen = (scratch.querySelector('textarea') as HTMLTextAreaElement).value;
      return true;
    });
    expect(await copyText('hello', works.win, scratch)).toBe(true);
    expect(seen).toBe('hello');
    expect(scratch.querySelector('textarea')).toBeNull();
    const throws = fakeWin(denied, () => { throw new Error('nope'); });
    expect(await copyText('x', throws.win, scratch)).toBe(false);
    scratch.remove();
  });
});
