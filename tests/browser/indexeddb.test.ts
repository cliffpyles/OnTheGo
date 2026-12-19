import {
  clearStore, deleteDatabase, deleteRecord, describeDatabase, formatKey, listDatabases, openExisting, parseKey, putRecord,
  readRecord, readRecords, valueAsJson
} from '../../src/tools/storage/idb.ts';
import { createIndexedDbPane, PAGE_SIZE, previewValue } from '../../src/tools/storage/idb-view.ts';
import { CONFIRM_TIMEOUT, errorMessage } from '../../src/tools/storage/pane.ts';
import { createStorageView, type StorageView } from '../../src/tools/storage/view.ts';
import { createWebStorageArea } from '../../src/tools/storage/areas.ts';
import { memoryStorage } from '../helpers/fake-window.ts';
import { destroyAllUi, setupUi } from '../helpers/setup-ui.ts';

let counter = 0;
const names: string[] = [];

/** Creates a database with a keyPath store "items" and an out-of-line store "notes". */
async function makeDb(fill: (db: IDBDatabase) => void = () => {}): Promise<string> {
  const name = 'otg-test-' + Date.now() + '-' + counter++;
  names.push(name);
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(name, 3);
    request.onupgradeneeded = () => {
      const db = request.result;
      const items = db.createObjectStore('items', { keyPath: 'id' });
      items.createIndex('byName', 'name');
      db.createObjectStore('notes', { autoIncrement: true });
      fill(db);
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
  return name;
}

afterEach(async () => {
  destroyAllUi();
  while (names.length) await deleteDatabase(indexedDB, names.pop() as string);
});

describe('idb helpers', () => {
  it('lists databases and describes their stores', async () => {
    const name = await makeDb();
    await putRecord(indexedDB, name, 'items', { id: 1, name: 'one' });
    expect((await listDatabases(indexedDB))?.find((db) => db.name === name)).toEqual({ name, version: 3 });
    expect(await describeDatabase(indexedDB, name)).toEqual({
      version: 3,
      stores: [
        { name: 'items', keyPath: 'id', autoIncrement: false, indexes: ['byName'], count: 1 },
        { name: 'notes', keyPath: null, autoIncrement: true, indexes: [], count: 0 }
      ]
    });
    expect(await listDatabases({} as IDBFactory)).toBeNull();
  });

  it('describes a database without stores', async () => {
    const name = 'otg-test-empty-' + Date.now();
    names.push(name);
    await new Promise<void>((resolve) => {
      const request = indexedDB.open(name, 1);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    expect(await describeDatabase(indexedDB, name)).toEqual({ version: 1, stores: [] });
  });

  it('refuses to create a database just by looking', async () => {
    await expect(openExisting(indexedDB, 'otg-test-missing')).rejects.toThrow('There is no database named "otg-test-missing".');
    expect((await listDatabases(indexedDB))?.some((db) => db.name === 'otg-test-missing')).toBe(false);
  });

  it('pages through records, and reads, writes, deletes, and clears them', async () => {
    const name = await makeDb();
    for (let i = 1; i <= 5; i++) await putRecord(indexedDB, name, 'items', { id: i, name: 'n' + i });
    const first = await readRecords(indexedDB, name, 'items', { limit: 2 });
    expect([first.records.map((r) => r.key), first.more]).toEqual([[1, 2], true]);
    const last = await readRecords(indexedDB, name, 'items', { after: 4, limit: 2 });
    expect([last.records.map((r) => r.key), last.more]).toEqual([[5], false]);
    expect(await readRecord(indexedDB, name, 'items', 3)).toEqual({ key: 3, value: { id: 3, name: 'n3' } });
    expect(await readRecord(indexedDB, name, 'items', 99)).toBeNull();
    expect(await putRecord(indexedDB, name, 'notes', 'hello')).toBe(1);
    expect(await putRecord(indexedDB, name, 'notes', 'named', 'k')).toBe('k');
    await deleteRecord(indexedDB, name, 'items', 1);
    expect((await describeDatabase(indexedDB, name)).stores[0]?.count).toBe(4);
    await clearStore(indexedDB, name, 'items');
    expect((await describeDatabase(indexedDB, name)).stores[0]?.count).toBe(0);
    await expect(putRecord(indexedDB, name, 'items', { noId: true })).rejects.toThrow();
  });

  it('reports a delete the page is blocking, which finishes once the page lets go', async () => {
    const name = await makeDb();
    const held = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
    });
    expect(await deleteDatabase(indexedDB, name)).toBe('blocked');
    held.close();
  });

  it('formats and parses keys, and checks whether values are plain JSON', () => {
    expect([formatKey('a'), formatKey(4), formatKey(new Date(0)), formatKey(['a', 1]), formatKey(new ArrayBuffer(3))])
      .toEqual(['"a"', '4', 'Date(1970-01-01T00:00:00.000Z)', '["a", 1]', 'binary (3 bytes)']);
    expect([parseKey('42'), parseKey('"42"'), parseKey('[1,"a"]'), parseKey('plain'), parseKey('true'), parseKey('{')]).toEqual([42, '42', [1, 'a'], 'plain', 'true', '{']);
    expect(valueAsJson({ a: [1, 'x', null, true] })).toBe('{\n  "a": [\n    1,\n    "x",\n    null,\n    true\n  ]\n}');
    expect([valueAsJson(new Date()), valueAsJson({ n: NaN }), valueAsJson(new Map()), valueAsJson(undefined)]).toEqual([null, null, null, null]);
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(valueAsJson(loop)).toBeNull();
  });

  it('previews values for the record list', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect([previewValue({ a: 1 }), previewValue(undefined), previewValue(loop)]).toEqual(['{"a":1}', 'undefined', '[object Object]']);
    expect(previewValue('x'.repeat(500)).length).toBeLessThan(200);
  });
});

describe('the IndexedDB pane', () => {
  const views: StorageView[] = [];
  afterEach(() => {
    while (views.length) views.pop()?.destroy();
  });

  function setup(factory: IDBFactory | undefined = indexedDB) {
    const harness = setupUi();
    harness.otg.register({
      id: 'storage',
      mount: (container, ctx) => {
        views.push(createStorageView(container, ctx, [
          createWebStorageArea({ localStorage: memoryStorage() } as unknown as Window, 'localStorage')
        ], { interval: 0, panes: [{ id: 'indexeddb', label: 'IndexedDB', mount: (host) => createIndexedDbPane(host, ctx.ui, factory) }] }));
      },
      show: () => views[views.length - 1]?.show()
    });
    harness.ui.open('storage');
    const panel = harness.ui.root.querySelector('.panel[data-tool="storage"]') as HTMLElement;
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector(selector) as T;
    const $$ = (selector: string) => Array.from(panel.querySelectorAll<HTMLElement>(selector));
    const body = () => $('.sto-pane-body');
    const until = async (check: () => boolean) => {
      for (let i = 0; i < 300 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
      expect(check()).toBe(true);
    };
    const row = (key: string) => $$('.sto-pane-body .sto-row').find((r) => r.querySelector('.sto-key')?.textContent === key) as HTMLElement;
    const crumbs = () => $$('.sto-crumb').map((c) => c.textContent);
    const status = () => $('.sto-pane .sto-status').textContent;
    return { ...harness, panel, $, $$, body, until, row, crumbs, status };
  }

  it('browses databases, stores, and records', async () => {
    const name = await makeDb();
    await putRecord(indexedDB, name, 'items', { id: 1, name: 'apple', when: new Date(0) });
    await putRecord(indexedDB, name, 'items', { id: 2, name: 'pear' });
    const h = setup();
    h.$('.sto-chip[data-area="indexeddb"]').click();
    expect(h.$('.sto-chip[data-area="indexeddb"]').getAttribute('aria-pressed')).toBe('true');
    await h.until(() => !!h.row(name));
    expect(h.crumbs()).toEqual(['Databases']);
    h.row(name).click();
    await h.until(() => !!h.row('items'));
    expect(h.row('items').textContent).toContain('2 records');
    expect(h.row('items').textContent).toContain('key path id; indexes: byName');
    expect(h.row('notes').textContent).toContain('out-of-line keys, auto-increment');
    expect(h.body().textContent).toContain('Version 3 · 2 object stores');
    h.row('items').click();
    await h.until(() => !!h.row('1'));
    expect(h.crumbs()).toEqual(['Databases', name, 'items']);
    expect(h.row('2').querySelector('.sto-value')?.textContent).toBe('{"id":2,"name":"pear"}');
    expect(h.body().textContent).toContain('Showing 2 of 2 · key path id');
    h.row('1').click();
    await h.until(() => !!h.$('.sto-tree'));
    expect(h.body().textContent).toContain('can’t be edited here');
    // The breadcrumb goes back up.
    h.$$('.sto-crumb')[1]?.click();
    await h.until(() => !!h.row('items'));
    h.$$('.sto-crumb')[0]?.click();
    await h.until(() => !!h.row(name));
  });

  it('edits, moves, adds, and deletes records', async () => {
    const name = await makeDb();
    await putRecord(indexedDB, name, 'items', { id: 1, name: 'apple' });
    const h = setup();
    h.$('.sto-chip[data-area="indexeddb"]').click();
    await h.until(() => !!h.row(name));
    h.row(name).click();
    await h.until(() => !!h.row('items'));
    h.row('items').click();
    await h.until(() => !!h.row('1'));
    h.row('1').click();
    await h.until(() => !!h.$('.sto-edit-value'));
    const editor = h.$<HTMLTextAreaElement>('.sto-edit-value');
    editor.value = '{ broken';
    h.$('.sto-save').click();
    expect(h.status()).toContain('Not valid JSON');
    h.$<HTMLTextAreaElement>('.sto-edit-value').value = '{"id":1,"name":"green apple"}';
    h.$('.sto-save').click();
    await h.until(() => h.status() === 'Saved.');
    expect(await readRecord(indexedDB, name, 'items', 1)).toEqual({ key: 1, value: { id: 1, name: 'green apple' } });

    h.$<HTMLTextAreaElement>('.sto-edit-value').value = '{"id":7,"name":"moved"}';
    h.$('.sto-save').click();
    await h.until(() => h.status() === 'Saved as 7.');
    expect([await readRecord(indexedDB, name, 'items', 1), (await readRecord(indexedDB, name, 'items', 7))?.value]).toEqual([null, { id: 7, name: 'moved' }]);
    await h.until(() => h.crumbs().join() === ['Databases', name, 'items', '7'].join());

    h.$<HTMLTextAreaElement>('.sto-edit-value').value = '{"name":"no id"}';
    h.$('.sto-save').click();
    await h.until(() => h.$('.sto-pane .sto-status').classList.contains('sto-error'));

    h.$('.sto-delete-record').click();
    h.$('.sto-delete-record').click();
    await h.until(() => h.status() === 'Deleted 7.');
    await h.until(() => !!h.body().textContent?.includes('No records.'));

    h.$('.sto-add-record').click();
    await h.until(() => !!h.$('.sto-edit-value'));
    expect(h.body().textContent).toContain('The key comes from the value’s key path id.');
    h.$<HTMLTextAreaElement>('.sto-edit-value').value = '{"id":3,"name":"new"}';
    h.$('.sto-save').click();
    await h.until(() => h.status() === 'Added.');
    await h.until(() => h.crumbs().join() === ['Databases', name, 'items', '3'].join());
  });

  it('adds records to out-of-line stores, with or without a key', async () => {
    const name = await makeDb();
    const h = setup();
    h.$('.sto-chip[data-area="indexeddb"]').click();
    await h.until(() => !!h.row(name));
    h.row(name).click();
    await h.until(() => !!h.row('notes'));
    h.row('notes').click();
    await h.until(() => !!h.$('.sto-add-record'));
    h.$('.sto-add-record').click();
    await h.until(() => !!h.$('.sto-new-key'));
    expect(h.$<HTMLTextAreaElement>('.sto-edit-value').value).toBe('""');
    h.$<HTMLTextAreaElement>('.sto-edit-value').value = '"generated"';
    h.$('.sto-save').click();
    await h.until(() => h.status() === 'Added.');
    await h.until(() => h.crumbs()[3] === '1');
    h.$$('.sto-crumb')[2]?.click();
    await h.until(() => !!h.$('.sto-add-record'));
    h.$('.sto-add-record').click();
    await h.until(() => !!h.$('.sto-new-key'));
    h.$<HTMLInputElement>('.sto-new-key').value = '"chosen"';
    h.$<HTMLTextAreaElement>('.sto-edit-value').value = '{"x":1}';
    h.$('.sto-save').click();
    await h.until(() => h.status() === 'Added.');
    expect(await readRecord(indexedDB, name, 'notes', 'chosen')).toEqual({ key: 'chosen', value: { x: 1 } });
  });

  it('needs a key for stores without a key path or generator', async () => {
    const name = await makeDb((db) => db.createObjectStore('plain'));
    const h = setup();
    h.$('.sto-chip[data-area="indexeddb"]').click();
    await h.until(() => !!h.row(name));
    h.row(name).click();
    await h.until(() => !!h.row('plain'));
    h.row('plain').click();
    await h.until(() => !!h.$('.sto-add-record'));
    h.$('.sto-add-record').click();
    await h.until(() => !!h.$('.sto-new-key'));
    h.$('.sto-save').click();
    expect(h.status()).toBe('Enter a key.');
  });

  it('loads more records, and clears a store after a second tap', async () => {
    const name = await makeDb();
    for (let i = 1; i <= PAGE_SIZE + 5; i++) await putRecord(indexedDB, name, 'items', { id: i });
    const h = setup();
    h.$('.sto-chip[data-area="indexeddb"]').click();
    await h.until(() => !!h.row(name));
    h.row(name).click();
    await h.until(() => !!h.row('items'));
    h.row('items').click();
    await h.until(() => !!h.$('.sto-more'));
    expect(h.$$('.sto-pane-body .sto-row')).toHaveLength(PAGE_SIZE);
    h.$('.sto-more').click();
    await h.until(() => h.$$('.sto-pane-body .sto-row').length === PAGE_SIZE + 5);
    expect(h.$('.sto-more')).toBeNull();
    h.$('.sto-clear-store').click();
    expect(h.$('.sto-clear-store').textContent).toBe('Tap again to clear');
    h.$('.sto-clear-store').click();
    await h.until(() => h.status() === 'Cleared items.');
    await h.until(() => h.body().textContent?.includes('No records.') ?? false);
  });

  it('deletes a database after a second tap, and resets an unconfirmed tap', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const name = await makeDb();
    const h = setup();
    try {
      h.$('.sto-chip[data-area="indexeddb"]').click();
      await vi.waitFor(() => expect(h.row(name)).toBeTruthy());
      h.row(name).click();
      await vi.waitFor(() => expect(h.$('.sto-delete-db')).toBeTruthy());
      h.$('.sto-delete-db').click();
      vi.advanceTimersByTime(CONFIRM_TIMEOUT);
      expect(h.$('.sto-delete-db').textContent).toBe('Delete database');
    } finally {
      vi.useRealTimers();
    }
    h.$('.sto-delete-db').click();
    h.$('.sto-delete-db').click();
    await h.until(() => h.status() === 'Deleted ' + name + '.');
    names.splice(names.indexOf(name), 1);
  });

  it('opens a database by name, and explains missing ones', async () => {
    const name = await makeDb();
    const h = setup({ open: indexedDB.open.bind(indexedDB), cmp: indexedDB.cmp.bind(indexedDB), deleteDatabase: indexedDB.deleteDatabase.bind(indexedDB) } as IDBFactory);
    h.$('.sto-chip[data-area="indexeddb"]').click();
    await h.until(() => !!h.$('.sto-open-db'));
    expect(h.body().textContent).toContain('This browser can’t list databases.');
    const input = h.$<HTMLInputElement>('.sto-open-db input');
    h.$('.sto-open-db button').click();
    input.value = 'otg-test-nope';
    h.$('.sto-open-db button').click();
    await h.until(() => h.status() === 'There is no database named "otg-test-nope".');
    input.value = name;
    h.$('.sto-open-db button').click();
    await h.until(() => !!h.row('items'));
  });

  it('says when there are no databases, or none at all', async () => {
    const h = setup({ databases: () => Promise.resolve([{ name: undefined, version: 1 }]) } as unknown as IDBFactory);
    h.$('.sto-chip[data-area="indexeddb"]').click();
    await h.until(() => h.body().textContent?.includes('No databases on this page.') ?? false);
  });

  it('shows errors, such as a store that is gone', async () => {
    const name = await makeDb();
    const h = setup();
    h.$('.sto-chip[data-area="indexeddb"]').click();
    await h.until(() => !!h.row(name));
    h.row(name).click();
    await h.until(() => !!h.row('items'));
    h.row('items').click();
    await h.until(() => !!h.$('.sto-add-record'));
    await deleteDatabase(indexedDB, name);
    h.$('.sto-refresh').click();
    await h.until(() => h.$('.sto-pane .sto-status').classList.contains('sto-error'));
    expect(h.status()).toBe('There is no database named "' + name + '".');
  });

  it('remembers that it was open, and reopens it', async () => {
    const h = setup();
    h.$('.sto-chip[data-area="indexeddb"]').click();
    destroyAllUi();
    const again = setupUi({ before: (otg) => otg.settings('tool:storage').set('area', 'indexeddb') });
    let view!: StorageView;
    again.otg.register({
      id: 'storage',
      mount: (container, ctx) => {
        view = createStorageView(container, ctx, [
          createWebStorageArea({ localStorage: memoryStorage() } as unknown as Window, 'localStorage')
        ], { interval: 0, panes: [{ id: 'indexeddb', label: 'IndexedDB', mount: (host) => createIndexedDbPane(host, ctx.ui, undefined) }] });
        views.push(view);
      },
      show: () => view.show()
    });
    again.ui.open('storage');
    const panel = again.ui.root.querySelector('.panel[data-tool="storage"]') as HTMLElement;
    expect(panel.querySelector('.sto-pane-body')?.textContent).toBe('IndexedDB isn’t available on this page.');
    again.ui.close();
    again.ui.open('storage');
    expect(panel.querySelectorAll('.sto-pane')).toHaveLength(1);
  });
});

describe('more IndexedDB pane cases', () => {
  const views: StorageView[] = [];
  afterEach(() => {
    while (views.length) views.pop()?.destroy();
  });

  function open(factory: IDBFactory = indexedDB) {
    const harness = setupUi();
    harness.otg.register({
      id: 'storage',
      mount: (container, ctx) => {
        views.push(createStorageView(container, ctx, [
          createWebStorageArea({ localStorage: memoryStorage() } as unknown as Window, 'localStorage')
        ], { interval: 0, panes: [{ id: 'indexeddb', label: 'IndexedDB', mount: (host) => createIndexedDbPane(host, ctx.ui, factory) }] }));
      }
    });
    harness.ui.open('storage');
    const panel = harness.ui.root.querySelector('.panel[data-tool="storage"]') as HTMLElement;
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector(selector) as T;
    const row = (key: string) => Array.from(panel.querySelectorAll<HTMLElement>('.sto-pane-body .sto-row')).find((r) => r.querySelector('.sto-key')?.textContent === key) as HTMLElement;
    const until = async (check: () => boolean) => {
      for (let i = 0; i < 300 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
      expect(check()).toBe(true);
    };
    const status = () => $('.sto-pane .sto-status').textContent;
    $('.sto-chip[data-area="indexeddb"]').click();
    const crumb = (index: number) => panel.querySelectorAll<HTMLElement>('.sto-crumb')[index] as HTMLElement;
    return { $, row, until, status, crumb, text: () => $('.sto-pane-body').textContent ?? '' };
  }

  async function single(): Promise<string> {
    const name = 'otg-test-one-' + Date.now() + '-' + counter++;
    names.push(name);
    await new Promise<void>((resolve) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('pairs', { keyPath: ['a', 'b'] });
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    return name;
  }

  it('uses singular words, shows compound key paths, and opens rows from the keyboard', async () => {
    const name = await single();
    await putRecord(indexedDB, name, 'pairs', { a: 1, b: 'x' });
    const h = open({ databases: () => Promise.resolve([{ name, version: 1 }]), open: indexedDB.open.bind(indexedDB) } as unknown as IDBFactory);
    await h.until(() => h.text().includes('1 database'));
    h.row(name).dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    h.row(name).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await h.until(() => !!h.row('pairs'));
    expect(h.text()).toContain('1 object store');
    expect(h.row('pairs').textContent).toContain('1 recordkey path a, b');
  });

  it('says when a record or store is gone, and when the page blocks deleting a database', async () => {
    const name = await makeDb();
    await putRecord(indexedDB, name, 'items', { id: 1 });
    const h = open();
    await h.until(() => !!h.row(name));
    h.row(name).click();
    await h.until(() => !!h.row('items'));
    h.row('items').click();
    await h.until(() => !!h.row('1'));
    h.row('1').click();
    await h.until(() => !!h.$('.sto-delete-record'));
    await deleteRecord(indexedDB, name, 'items', 1);
    h.$('.sto-refresh').click();
    await h.until(() => h.text() === 'This record no longer exists.');

    await new Promise<void>((resolve) => {
      const request = indexedDB.open(name, 4);
      request.onupgradeneeded = () => request.result.deleteObjectStore('items');
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    h.crumb(2).click();
    await h.until(() => h.status() !== '');
    expect(h.status()).toContain('There is no object store named "items".');

    const held = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
    });
    h.crumb(0).click();
    await h.until(() => !!h.row(name));
    h.row(name).click();
    await h.until(() => !!h.$('.sto-delete-db'));
    h.$('.sto-delete-db').click();
    h.$('.sto-delete-db').click();
    await h.until(() => h.status().includes('will be deleted when the page closes it'));
    held.close();
  });

  it('reports failures to write and delete', async () => {
    const name = await makeDb();
    await putRecord(indexedDB, name, 'notes', 'n', 'k');
    const h = open();
    await h.until(() => !!h.row(name));
    h.row(name).click();
    await h.until(() => !!h.row('notes'));
    h.row('notes').click();
    await h.until(() => !!h.row('"k"'));
    h.row('"k"').click();
    await h.until(() => !!h.$('.sto-delete-record'));
    // Deleting the database under the pane makes every later write fail.
    await deleteDatabase(indexedDB, name);
    h.$('.sto-save').click();
    await h.until(() => h.status().includes('There is no database'));
    h.$('.sto-delete-record').click();
    h.$('.sto-delete-record').click();
    await h.until(() => h.status().includes('There is no database'));
  });
});

describe('errorMessage', () => {
  it('reads messages from anything thrown', () => {
    expect([errorMessage(new Error('m')), errorMessage({ message: '' }), errorMessage('text'), errorMessage(null)]).toEqual(['m', '[object Object]', 'text', 'null']);
  });
});
