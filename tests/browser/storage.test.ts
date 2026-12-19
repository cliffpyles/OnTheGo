import { createWebStorageArea, type StorageArea, type StorageItem } from '../../src/tools/storage/areas.ts';
import { CONFIRM_TIMEOUT, createStorageView, formatChars, REFRESH_INTERVAL, type StorageView } from '../../src/tools/storage/view.ts';
import { memoryStorage } from '../helpers/fake-window.ts';
import { destroyAllUi, setupUi, type UiHarness } from '../helpers/setup-ui.ts';

interface Harness extends UiHarness {
  view: StorageView;
  local: Storage;
  session: Storage;
  panel: HTMLElement;
  $<T extends Element = HTMLElement>(selector: string): T;
  $$(selector: string): HTMLElement[];
  keys(): string[];
  open(key: string): void;
}

const views: StorageView[] = [];

/** An area whose behavior a test controls. */
function fakeArea(fields: Partial<StorageArea> & { id: StorageArea['id'] }): StorageArea {
  return {
    label: fields.id === 'cookies' ? 'Cookies' : 'Fake', error: () => null, items: () => [], hidden: () => 0,
    set() {}, remove() {}, clear() {}, ...fields
  };
}

function setup(options: { areas?: (local: Storage, session: Storage) => StorageArea[]; interval?: number; search?: string } = {}): Harness {
  const local = memoryStorage();
  const session = memoryStorage();
  const areas = options.areas?.(local, session) ?? [
    createWebStorageArea({ localStorage: local } as unknown as Window, 'localStorage', { hiddenPrefix: 'onthego:' }),
    createWebStorageArea({ sessionStorage: session } as unknown as Window, 'sessionStorage', { hiddenPrefix: 'onthego:' })
  ];
  const harness = setupUi({ search: options.search });
  let view!: StorageView;
  harness.otg.register({
    id: 'storage',
    mount: (container, ctx) => {
      view = createStorageView(container, ctx, areas, { interval: options.interval ?? 0 });
      views.push(view);
    },
    // As in tools/storage/index.ts.
    show: () => view.show(),
    hide: () => view.hide()
  });
  harness.ui.open('storage');
  const panel = harness.ui.root.querySelector('.panel[data-tool="storage"]') as HTMLElement;
  const $ = <T extends Element = HTMLElement>(selector: string) => {
    const found = panel.querySelector<T>(selector);
    if (!found) throw new Error('No element for ' + selector);
    return found;
  };
  const $$ = (selector: string) => Array.from(panel.querySelectorAll<HTMLElement>(selector));
  const keys = () => $$('.sto-row .sto-key').map((n) => n.textContent ?? '');
  return {
    ...harness, view, local, session, panel, $, $$, keys,
    open(key) {
      const row = $$('.sto-row').find((r) => r.querySelector('.sto-key')?.textContent === key);
      if (!row) throw new Error('No row for ' + key);
      row.click();
    }
  };
}

const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

afterEach(() => {
  vi.useRealTimers();
  while (views.length) views.pop()?.destroy();
  destroyAllUi();
});

describe('formatChars', () => {
  it('counts characters with separators', () => {
    expect([formatChars(0), formatChars(1), formatChars(12345)]).toEqual(['0 characters', '1 character', '12,345 characters']);
  });
});

describe('item list', () => {
  it('shows each item’s key, size, and value preview, sorted, without OnTheGo’s settings', () => {
    const h = setup({
      areas: (local) => {
        local.setItem('theme', 'dark');
        local.setItem('onthego:tab', '"storage"');
        local.setItem('cart', '{"items":[1,2]}');
        local.setItem('blank', '');
        local.setItem('', 'nameless');
        local.setItem('long', 'x'.repeat(500));
        return [createWebStorageArea({ localStorage: local } as unknown as Window, 'localStorage', { hiddenPrefix: 'onthego:' })];
      }
    });
    expect(h.keys()).toEqual(['(no name)', 'blank', 'cart', 'long', 'theme']);
    const cart = h.$$('.sto-row')[2] as HTMLElement;
    expect(cart.querySelector('.sto-value')?.textContent).toBe('{"items":[1,2]}');
    expect(cart.querySelector('.sto-size')?.textContent).toBe('19 characters');
    expect(cart.title).toBe('cart');
    expect(h.$$('.sto-row')[1]?.querySelector('.sto-value')?.textContent).toBe('(empty)');
    expect(h.$$('.sto-row')[3]?.querySelector('.sto-value')?.textContent).toBe('x'.repeat(200) + '…');
    expect(h.$('.sto-summary').textContent).toBe('5 items · 545 characters · 1 OnTheGo setting hidden');
    expect(h.$('.sto-notice').hidden).toBe(true);
  });

  it('says when an area is empty, and counts several hidden settings', () => {
    const h = setup({
      areas: (local) => {
        local.setItem('onthego:a', '1');
        local.setItem('onthego:b', '1');
        return [createWebStorageArea({ localStorage: local } as unknown as Window, 'localStorage', { hiddenPrefix: 'onthego:' })];
      }
    });
    expect(h.$('.sto-empty').textContent).toBe('No items in local storage.');
    expect(h.$('.sto-summary').textContent).toBe('0 items · 0 characters · 2 OnTheGo settings hidden');
    expect(h.$<HTMLButtonElement>('.sto-clear').disabled).toBe(true);
  });

  it('switches areas and remembers the choice', () => {
    const h = setup({
      areas: (local, session) => {
        local.setItem('l', '1');
        session.setItem('s', '1');
        return [
          createWebStorageArea({ localStorage: local } as unknown as Window, 'localStorage'),
          createWebStorageArea({ sessionStorage: session } as unknown as Window, 'sessionStorage'),
          fakeArea({ id: 'cookies', items: () => [{ key: 'c', value: '1' }] })
        ];
      }
    });
    expect(h.$$('.sto-chip').map((c) => [c.textContent, c.getAttribute('aria-pressed')]))
      .toEqual([['Local', 'true'], ['Session', 'false'], ['Cookies', 'false']]);
    expect(h.keys()).toEqual(['l']);
    h.$('.sto-chip[data-area="session"]').click();
    expect(h.keys()).toEqual(['s']);
    expect(h.$('.sto-chip[data-area="session"]').getAttribute('aria-pressed')).toBe('true');
    h.$('.sto-chip[data-area="cookies"]').click();
    expect(h.keys()).toEqual(['c']);
    expect(h.$('.sto-notice').hidden).toBe(false);
    expect(h.$('.sto-notice').textContent).toContain('HttpOnly cookies');
    expect(h.otg.settings('tool:storage').get('area', null)).toBe('cookies');
  });

  it('starts on the remembered area, and falls back to the first for an unknown one', () => {
    const remembered = setup();
    remembered.otg.settings('tool:storage').set('area', 'session');
    remembered.session.setItem('s', '1');
    let view!: StorageView;
    remembered.otg.register({
      id: 'again',
      mount: (container, ctx) => {
        ctx.settings.set('area', 'session');
        view = createStorageView(container, ctx, [
          createWebStorageArea({ localStorage: remembered.local } as unknown as Window, 'localStorage'),
          createWebStorageArea({ sessionStorage: remembered.session } as unknown as Window, 'sessionStorage')
        ], { interval: 0 });
        views.push(view);
      }
    });
    remembered.ui.open('again');
    const panel = remembered.ui.root.querySelector('.panel[data-tool="again"]') as HTMLElement;
    expect(panel.querySelector('.sto-chip[aria-pressed="true"]')?.getAttribute('data-area')).toBe('session');

    const unknown = setup();
    unknown.otg.register({
      id: 'third',
      mount: (container, ctx) => {
        ctx.settings.set('area', 'nope');
        views.push(createStorageView(container, ctx, [fakeArea({ id: 'session' })], { interval: 0 }));
      }
    });
    unknown.ui.open('third');
    const third = unknown.ui.root.querySelector('.panel[data-tool="third"]') as HTMLElement;
    expect(third.querySelector('.sto-chip[aria-pressed="true"]')?.getAttribute('data-area')).toBe('session');
  });

  it('filters by key or value, case-insensitively', () => {
    const h = setup({
      areas: (local) => {
        local.setItem('Theme', 'dark');
        local.setItem('token', 'ABC');
        local.setItem('cart', '[]');
        return [createWebStorageArea({ localStorage: local } as unknown as Window, 'localStorage')];
      }
    });
    type(h.$<HTMLInputElement>('.sto-filter'), ' t ');
    expect(h.keys()).toEqual(['Theme', 'cart', 'token']);
    type(h.$<HTMLInputElement>('.sto-filter'), 'abc');
    expect(h.keys()).toEqual(['token']);
    expect(h.$('.sto-summary').textContent).toBe('1 of 3 items · 8 characters');
    type(h.$<HTMLInputElement>('.sto-filter'), 'zzz');
    expect(h.$('.sto-empty').textContent).toBe('No items match the filter.');
  });

  it('explains an area the page cannot use, and disables Add and Clear', () => {
    const h = setup({ areas: () => [fakeArea({ id: 'local', label: 'Local storage', error: () => 'The operation is insecure.' })] });
    expect(h.$('.sto-notice').textContent).toBe('Local storage isn’t available on this page: The operation is insecure.');
    expect(h.$('.sto-notice').classList.contains('sto-error')).toBe(true);
    expect(h.$<HTMLButtonElement>('.sto-add').disabled).toBe(true);
    expect(h.$<HTMLButtonElement>('.sto-clear').disabled).toBe(true);
    expect(h.$$('.sto-row, .sto-empty')).toHaveLength(0);
    expect(h.$('.sto-summary').textContent).toBe('');
  });

  it('picks up changes the page makes, re-rendering only when something changed', () => {
    const h = setup();
    h.local.setItem('a', '1');
    h.view.refresh();
    expect(h.keys()).toEqual(['a']);
    const row = h.$('.sto-row');
    h.view.refresh();
    expect(h.$('.sto-row')).toBe(row);
    h.local.setItem('a', '2');
    h.view.refresh();
    expect(h.$('.sto-row .sto-value').textContent).toBe('2');
  });

  it('re-reads storage on a timer only while shown', () => {
    vi.useFakeTimers();
    const h = setup({ interval: REFRESH_INTERVAL });
    h.local.setItem('a', '1');
    vi.advanceTimersByTime(REFRESH_INTERVAL);
    expect(h.keys()).toEqual(['a']);
    h.ui.close();
    h.local.setItem('b', '1');
    vi.advanceTimersByTime(REFRESH_INTERVAL * 3);
    expect(h.keys()).toEqual(['a']);
    h.ui.open('storage');
    // Showing again reads at once.
    expect(h.keys()).toEqual(['a', 'b']);
    h.view.show();
    h.local.setItem('c', '1');
    vi.advanceTimersByTime(REFRESH_INTERVAL);
    expect(h.keys()).toEqual(['a', 'b', 'c']);
  });

  it('opens an item with Enter or Space on its row', () => {
    const h = setup();
    h.local.setItem('a', '1');
    h.view.refresh();
    h.$('.sto-row').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(h.$('.sto-detail').hidden).toBe(false);
    h.$('.sto-back').click();
    h.$('.sto-row').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(h.$('.sto-detail').hidden).toBe(false);
    h.$('.sto-back').click();
    h.$('.sto-row').dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    expect(h.$('.sto-detail').hidden).toBe(true);
    h.$('.sto-list').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    h.$('.sto-list').click();
    expect(h.$('.sto-detail').hidden).toBe(true);
  });
});

describe('clear', () => {
  it('needs a second tap, which it waits for only briefly', () => {
    vi.useFakeTimers();
    const h = setup();
    h.local.setItem('a', '1');
    h.local.setItem('onthego:x', '1');
    h.view.refresh();
    const clear = h.$('.sto-clear');
    clear.click();
    expect(clear.textContent).toBe('Tap again to clear');
    expect(clear.classList.contains('confirm')).toBe(true);
    vi.advanceTimersByTime(CONFIRM_TIMEOUT);
    expect(clear.getAttribute('aria-label')).toBe('Clear');
    expect(h.keys()).toEqual(['a']);
    clear.click();
    clear.click();
    expect(h.keys()).toEqual([]);
    expect(h.local.getItem('onthego:x')).toBe('1');
    expect(clear.getAttribute('aria-label')).toBe('Clear');
  });

  it('shows what could not be cleared', () => {
    let items: StorageItem[] = [{ key: 'stuck', value: '1' }, { key: 'gone', value: '1' }];
    const h = setup({
      areas: () => [fakeArea({
        id: 'cookies', items: () => items,
        clear: () => {
          items = [{ key: 'stuck', value: '1' }];
          throw new Error('Some cookies couldn’t be removed from JavaScript: stuck.');
        }
      })]
    });
    h.$('.sto-clear').click();
    h.$('.sto-clear').click();
    expect(h.keys()).toEqual(['stuck']);
    expect(h.$('.sto-notice').textContent).toBe('Some cookies couldn’t be removed from JavaScript: stuck.');
    expect(h.$('.sto-notice').classList.contains('sto-error')).toBe(true);
  });

  it('cancels a pending clear when switching areas or opening an item', () => {
    const h = setup();
    h.local.setItem('a', '1');
    h.view.refresh();
    h.$('.sto-clear').click();
    h.$('.sto-chip[data-area="session"]').click();
    expect(h.$('.sto-clear').getAttribute('aria-label')).toBe('Clear');
    h.$('.sto-chip[data-area="local"]').click();
    h.$('.sto-clear').click();
    h.open('a');
    h.$('.sto-back').click();
    expect(h.$('.sto-clear').getAttribute('aria-label')).toBe('Clear');
    expect(h.keys()).toEqual(['a']);
  });
});

describe('item page', () => {
  it('shows JSON as a tree with a Raw view, and other values as text', () => {
    const h = setup();
    h.local.setItem('cart', '{"items":[1,2]}');
    h.local.setItem('name', 'Ada');
    h.local.setItem('empty', '');
    h.view.refresh();
    h.open('cart');
    expect(h.$('.sto-list').closest('[data-view]')?.hasAttribute('hidden')).toBe(true);
    expect(h.$('.sto-detail-title').textContent).toBe('cart');
    expect(h.$('.sto-detail .sto-note').textContent).toBe('19 characters');
    expect(h.$$('.sto-tree')).toHaveLength(1);
    expect(h.$('.sto-raw').textContent).toBe('Raw');
    h.$('.sto-raw').click();
    expect(h.$('.sto-pre').textContent).toBe('{"items":[1,2]}');
    expect(h.$('.sto-raw').textContent).toBe('Parsed');
    expect(h.$('.sto-raw').getAttribute('aria-pressed')).toBe('true');
    h.$('.sto-raw').click();
    expect(h.$$('.sto-tree')).toHaveLength(1);
    h.$('.sto-back').click();
    h.open('name');
    expect(h.$('.sto-pre').textContent).toBe('Ada');
    expect(h.$$('.sto-raw')).toHaveLength(0);
    h.$('.sto-back').click();
    h.open('empty');
    expect(h.$('.sto-pre').textContent).toBe('(empty)');
  });

  it('titles a nameless item', () => {
    const h = setup();
    h.local.setItem('', 'x');
    h.view.refresh();
    h.open('(no name)');
    expect(h.$('.sto-detail-title').textContent).toBe('(no name)');
    // Saving a nameless item keeps it nameless.
    type(h.$<HTMLTextAreaElement>('.sto-edit-value'), 'y');
    h.$('.sto-save').click();
    expect(h.local.getItem('')).toBe('y');
  });

  it('saves an edited value', () => {
    const h = setup();
    h.local.setItem('a', '1');
    h.view.refresh();
    h.open('a');
    expect(h.$<HTMLInputElement>('.sto-edit-key').value).toBe('a');
    expect(h.$<HTMLTextAreaElement>('.sto-edit-value').value).toBe('1');
    type(h.$<HTMLTextAreaElement>('.sto-edit-value'), '{"b":2}');
    h.$('.sto-save').click();
    expect(h.local.getItem('a')).toBe('{"b":2}');
    expect(h.$('.sto-status').textContent).toBe('Saved.');
    expect(h.$$('.sto-tree')).toHaveLength(1);
    h.$('.sto-back').click();
    expect(h.$('.sto-row .sto-value').textContent).toBe('{"b":2}');
  });

  it('renames an item by saving it under a new key', () => {
    const h = setup();
    h.local.setItem('old', '1');
    h.view.refresh();
    h.open('old');
    type(h.$<HTMLInputElement>('.sto-edit-key'), 'new');
    h.$('.sto-save').click();
    expect([h.local.getItem('old'), h.local.getItem('new')]).toEqual([null, '1']);
    expect(h.$('.sto-detail-title').textContent).toBe('new');
    expect(h.$('.sto-status').textContent).toBe('Saved.');
  });

  it('shows why a save failed, and keeps the old item', () => {
    const h = setup({
      areas: () => [fakeArea({ id: 'local', items: () => [{ key: 'a', value: '1' }], set: () => { throw new Error('Storage is full.'); } })]
    });
    h.open('a');
    type(h.$<HTMLTextAreaElement>('.sto-edit-value'), 'big');
    h.$('.sto-save').click();
    expect(h.$('.sto-status').textContent).toBe('Storage is full.');
    expect(h.$('.sto-status').classList.contains('sto-error')).toBe(true);
    type(h.$<HTMLInputElement>('.sto-edit-key'), '');
    h.$('.sto-save').click();
    expect(h.$('.sto-status').textContent).toBe('Enter a key.');
  });

  it('deletes an item and returns to the list, or explains why it could not', () => {
    const h = setup();
    h.local.setItem('a', '1');
    h.local.setItem('b', '1');
    h.view.refresh();
    h.open('a');
    h.$('.sto-delete').click();
    expect(h.$('.sto-detail').hidden).toBe(true);
    expect(h.keys()).toEqual(['b']);

    const stuck = setup({
      areas: () => [fakeArea({ id: 'cookies', items: () => [{ key: 's', value: '1' }], remove: () => { throw new Error('"s" couldn’t be removed.'); } })]
    });
    stuck.open('s');
    stuck.$('.sto-delete').click();
    expect(stuck.$('.sto-status').textContent).toBe('"s" couldn’t be removed.');
    expect(stuck.$('.sto-detail').hidden).toBe(false);
  });

  it('follows changes the page makes, unless the value is being edited', () => {
    const h = setup();
    h.local.setItem('a', '1');
    h.view.refresh();
    h.open('a');
    h.local.setItem('a', '2');
    h.view.refresh();
    expect(h.$('.sto-pre').textContent).toBe('2');
    expect(h.$<HTMLTextAreaElement>('.sto-edit-value').value).toBe('2');
    type(h.$<HTMLTextAreaElement>('.sto-edit-value'), 'mine');
    h.local.setItem('a', '3');
    h.view.refresh();
    expect(h.$('.sto-pre').textContent).toBe('3');
    expect(h.$<HTMLTextAreaElement>('.sto-edit-value').value).toBe('mine');
    h.local.removeItem('a');
    h.view.refresh();
    expect(h.$('.sto-detail .sto-note').textContent).toBe('This item no longer exists. Save to write it again.');
    h.$('.sto-save').click();
    expect(h.local.getItem('a')).toBe('mine');
  });
});

describe('adding', () => {
  it('adds an item, then shows it as a normal item page', () => {
    const h = setup();
    h.$('.sto-add').click();
    expect(h.$('.sto-detail-title').textContent).toBe('New item');
    expect(h.$$('.sto-delete')).toHaveLength(0);
    expect(h.$('.sto-save').textContent).toBe('Add');
    expect(h.ui.root.activeElement).toBe(h.$('.sto-edit-key'));
    h.$('.sto-save').click();
    expect(h.$('.sto-status').textContent).toBe('Enter a key.');
    type(h.$<HTMLInputElement>('.sto-edit-key'), 'fresh');
    type(h.$<HTMLTextAreaElement>('.sto-edit-value'), '[1]');
    h.$('.sto-save').click();
    expect(h.local.getItem('fresh')).toBe('[1]');
    expect(h.$('.sto-detail-title').textContent).toBe('fresh');
    expect(h.$$('.sto-delete')).toHaveLength(1);
    expect(h.$$('.sto-tree')).toHaveLength(1);
    expect(h.$('.sto-status').textContent).toBe('Saved.');
    h.$('.sto-back').click();
    expect(h.keys()).toEqual(['fresh']);
  });

  it('leaves validation of an empty cookie name to the cookie area', () => {
    const set = vi.fn(() => { throw new Error('A cookie needs a name.'); });
    const h = setup({ areas: () => [fakeArea({ id: 'cookies', set })] });
    h.$('.sto-add').click();
    h.$('.sto-save').click();
    expect(set).toHaveBeenCalledWith('', '');
    expect(h.$('.sto-status').textContent).toBe('A cookie needs a name.');
  });
});

describe('lifecycle', () => {
  it('removes its UI on destroy, and hiding twice is harmless', () => {
    const h = setup();
    h.view.hide();
    h.view.hide();
    h.view.destroy();
    expect(h.panel.querySelector('.sto')).toBeNull();
  });
});
