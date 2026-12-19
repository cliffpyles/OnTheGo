/** The IndexedDB pane: databases, then object stores, then records, each editable. */
import { h, span, truncate } from '../../shared/dom.ts';
import type { UiApi } from '../../types.ts';
import {
  clearStore, deleteDatabase, deleteRecord, describeDatabase, formatKey, listDatabases, openExisting, parseKey, putRecord,
  readRecord, readRecords, valueAsJson, type RecordEntry, type StoreInfo
} from './idb.ts';
import { ICON_CLEAR, ICON_DELETE, ICON_PLUS, iconButton } from '../../shared/icons.ts';
import { confirmButton, createPaneFrame, errorMessage, PLAIN_INPUT, type PaneView } from './pane.ts';

/** Records read at a time. */
export const PAGE_SIZE = 50;

type Place =
  | { level: 'databases' }
  | { level: 'database'; db: string }
  | { level: 'store'; db: string; store: string }
  | { level: 'record'; db: string; store: string; key: IDBValidKey }
  | { level: 'new'; db: string; store: string };

export function previewValue(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(value) ?? String(value);
  } catch {
    text = String(value);
  }
  return truncate(text, 160);
}

function describeKeyPath(store: StoreInfo): string {
  const path = store.keyPath === null ? 'out-of-line keys' : 'key path ' + (Array.isArray(store.keyPath) ? store.keyPath.join(', ') : store.keyPath);
  return path + (store.autoIncrement ? ', auto-increment' : '');
}

export function createIndexedDbPane(host: HTMLElement, ui: UiApi, factory: IDBFactory | undefined): PaneView {
  let place: Place = { level: 'databases' };
  let records: RecordEntry[] = [];
  let more = false;
  let storeInfo: StoreInfo | null = null;
  /** Ignores results that arrive after the user has moved on. */
  let generation = 0;
  const frame = createPaneFrame(() => render());
  host.appendChild(frame.root);
  const report = (err: unknown) => frame.setStatus(errorMessage(err), true);

  const go = (next: Place) => {
    place = next;
    frame.setStatus('');
    render();
  };

  function crumbs(): void {
    const list: Array<{ label: string; onClick?: () => void }> = [{ label: 'Databases', onClick: () => go({ level: 'databases' }) }];
    if (place.level !== 'databases') list.push({ label: place.db, onClick: () => go({ level: 'database', db: (place as { db: string }).db }) });
    if (place.level === 'store' || place.level === 'record' || place.level === 'new') {
      const { db, store } = place;
      list.push({ label: store, onClick: () => go({ level: 'store', db, store }) });
    }
    if (place.level === 'record') list.push({ label: formatKey(place.key) });
    if (place.level === 'new') list.push({ label: 'New record' });
    delete list[list.length - 1]!.onClick;
    frame.setCrumbs(list);
  }

  const note = (text: string) => h('div', { class: 'sto-note' }, text);
  const row = (key: string, size: string, value: string, onClick: () => void) => {
    const el = h('div', { class: 'sto-row', role: 'button', tabindex: '0' }, [span('sto-key', key), span('sto-size', size), span('sto-value', value)]);
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') onClick();
    });
    return el;
  };

  async function render(): Promise<void> {
    const mine = ++generation;
    crumbs();
    const show = (...nodes: Array<Node | null>) => {
      if (mine === generation) frame.body.replaceChildren(...nodes.filter((n): n is Node => n !== null));
    };
    if (!factory) {
      show(note('IndexedDB isn’t available on this page.'));
      return;
    }
    try {
      if (place.level === 'databases') show(...(await databasesView()));
      else if (place.level === 'database') show(...(await databaseView(place.db)));
      else if (place.level === 'store') show(...(await storeView(place.db, place.store, false)));
      else if (place.level === 'record') show(...(await recordView(place.db, place.store, place.key)));
      else show(...(await newRecordView(place.db, place.store)));
    } catch (err) {
      if (mine !== generation) return;
      frame.setStatus(errorMessage(err), true);
      show();
    }
  }

  // --- Databases ---------------------------------------------------------------

  async function databasesView(): Promise<Node[]> {
    const dbs = await listDatabases(factory as IDBFactory);
    const nameInput = h('input', { class: 'sto-input', type: 'text', placeholder: 'Database name', 'aria-label': 'Database name', ...PLAIN_INPUT }) as HTMLInputElement;
    const open = h('form', { class: 'sto-open-db' }, [nameInput, h('button', { class: 'sto-btn', type: 'submit' }, 'Open')]);
    open.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = nameInput.value.trim();
      if (!name) return;
      openExisting(factory as IDBFactory, name).then(
        (db) => {
          db.close();
          go({ level: 'database', db: name });
        },
        report
      );
    });
    if (dbs === null) {
      return [note('This browser can’t list databases. Type the name of one to open it.'), open];
    }
    if (!dbs.length) return [note('No databases on this page.'), open];
    return [
      h('div', { class: 'sto-summary' }, dbs.length + (dbs.length === 1 ? ' database' : ' databases')),
      ...dbs.map((db) => row(db.name, 'version ' + db.version, '', () => go({ level: 'database', db: db.name })))
    ];
  }

  // --- One database ----------------------------------------------------------

  async function databaseView(db: string): Promise<Node[]> {
    const info = await describeDatabase(factory as IDBFactory, db);
    const remove = confirmButton(ICON_DELETE, 'Delete database', 'sto-delete-db', () => {
      deleteDatabase(factory as IDBFactory, db).then(
        (result) => {
          go({ level: 'databases' });
          if (result === 'blocked') frame.setStatus('The page has this database open; it will be deleted when the page closes it.', true);
          else frame.setStatus('Deleted ' + db + '.');
        },
        report
      );
    });
    const rows = info.stores.map((store) =>
      row(store.name, store.count + (store.count === 1 ? ' record' : ' records'),
        describeKeyPath(store) + (store.indexes.length ? '; indexes: ' + store.indexes.join(', ') : ''),
        () => go({ level: 'store', db, store: store.name })));
    return [
      h('div', { class: 'sto-summary' }, 'Version ' + info.version + ' · ' + info.stores.length + (info.stores.length === 1 ? ' object store' : ' object stores')),
      ...(rows.length ? rows : [note('No object stores.')]),
      h('div', { class: 'sto-actions' }, [remove])
    ];
  }

  // --- One store ---------------------------------------------------------------

  async function findStore(db: string, store: string): Promise<StoreInfo> {
    const found = (await describeDatabase(factory as IDBFactory, db)).stores.find((s) => s.name === store);
    if (!found) throw new Error('There is no object store named "' + store + '".');
    return found;
  }

  async function storeView(db: string, store: string, append: boolean): Promise<Node[]> {
    storeInfo = await findStore(db, store);
    const page = await readRecords(factory as IDBFactory, db, store, {
      after: append && records.length ? (records[records.length - 1] as RecordEntry).key : undefined,
      limit: PAGE_SIZE
    });
    records = append ? records.concat(page.records) : page.records;
    more = page.more;
    const add = iconButton(ICON_PLUS, 'Add a record', { className: 'sto-add-record', onClick: () => go({ level: 'new', db, store }) });
    const clear = confirmButton(ICON_CLEAR, 'Clear', 'sto-clear-store', () => {
      clearStore(factory as IDBFactory, db, store).then(
        () => {
          frame.setStatus('Cleared ' + store + '.');
          render();
        },
        report
      );
    });
    clear.disabled = !storeInfo.count;
    const loadMore = more
      ? h('button', {
          class: 'sto-btn sto-more', type: 'button',
          onclick: () => {
            const mine = ++generation;
            storeView(db, store, true).then(
              (nodes) => {
                if (mine === generation) frame.body.replaceChildren(...nodes);
              },
              report
            );
          }
        }, 'Load more')
      : null;
    const rows = records.map((record) => row(formatKey(record.key), '', previewValue(record.value), () => go({ level: 'record', db, store, key: record.key })));
    return [
      h('div', { class: 'sto-row-actions sto-pad' }, [add, clear]),
      h('div', { class: 'sto-summary' }, `Showing ${records.length} of ${storeInfo.count} · ${describeKeyPath(storeInfo)}`),
      ...(rows.length ? rows : [note('No records.')]),
      ...(loadMore ? [h('div', { class: 'sto-actions' }, [loadMore])] : [])
    ];
  }

  // --- One record ----------------------------------------------------------------

  function editor(initial: string, onSave: (value: unknown) => void, label: string): HTMLElement[] {
    const textarea = h('textarea', { class: 'sto-input sto-edit-value', rows: '8', 'aria-label': 'Value as JSON', ...PLAIN_INPUT }) as HTMLTextAreaElement;
    textarea.value = initial;
    const save = h('button', {
      class: 'sto-btn sto-primary sto-save', type: 'button',
      onclick: () => {
        let value: unknown;
        try {
          value = JSON.parse(textarea.value);
        } catch (err) {
          frame.setStatus('Not valid JSON: ' + errorMessage(err), true);
          return;
        }
        onSave(value);
      }
    }, label);
    return [h('label', { class: 'sto-label' }, ['Value (JSON)', textarea]), h('div', { class: 'sto-actions' }, [save])];
  }

  async function recordView(db: string, store: string, key: IDBValidKey): Promise<Node[]> {
    const record = await readRecord(factory as IDBFactory, db, store, key);
    if (!record) return [note('This record no longer exists.')];
    const json = valueAsJson(record.value);
    const remove = confirmButton(ICON_DELETE, 'Delete', 'sto-delete-record', () => {
      deleteRecord(factory as IDBFactory, db, store, key).then(
        () => {
          go({ level: 'store', db, store });
          frame.setStatus('Deleted ' + formatKey(key) + '.');
        },
        report
      );
    });
    const save = (value: unknown) => {
      putRecord(factory as IDBFactory, db, store, value, key).then(
        async (written) => {
          if ((factory as IDBFactory).cmp(written, key) === 0) {
            frame.setStatus('Saved.');
            render();
            return;
          }
          // The key in the value changed: the record moves, as when renaming a storage item.
          await deleteRecord(factory as IDBFactory, db, store, key);
          go({ level: 'record', db, store, key: written });
          frame.setStatus('Saved as ' + formatKey(written) + '.');
        },
        report
      );
    };
    return [
      h('div', { class: 'sto-section' }, [
        h('div', { class: 'sto-section-title' }, [span('', 'Key')]),
        h('pre', { class: 'sto-pre' }, formatKey(key))
      ]),
      h('div', { class: 'sto-section' }, [
        h('div', { class: 'sto-section-title' }, [span('', 'Value')]),
        h('div', { class: 'sto-tree' }, [ui.inspect(record.value, { expand: true })])
      ]),
      h('div', { class: 'sto-section sto-pad' }, json === null
        ? [note('This value holds things JSON can’t show (such as dates, maps, or binary data), so it can’t be edited here.'), h('div', { class: 'sto-actions' }, [remove])]
        : [...editor(json, save, 'Save'), h('div', { class: 'sto-actions' }, [remove])])
    ];
  }

  async function newRecordView(db: string, store: string): Promise<Node[]> {
    const info = await findStore(db, store);
    const needsKey = info.keyPath === null;
    const keyInput = h('input', {
      class: 'sto-input sto-new-key', type: 'text', 'aria-label': 'Key',
      placeholder: info.autoIncrement ? 'Leave empty to generate one' : '"id" or 42', ...PLAIN_INPUT
    }) as HTMLInputElement;
    const add = (value: unknown) => {
      const keyText = keyInput.value.trim();
      if (needsKey && !keyText && !info.autoIncrement) {
        frame.setStatus('Enter a key.', true);
        return;
      }
      putRecord(factory as IDBFactory, db, store, value, needsKey && keyText ? parseKey(keyText) : undefined).then(
        (key) => {
          go({ level: 'record', db, store, key });
          frame.setStatus('Added.');
        },
        report
      );
    };
    return [
      h('div', { class: 'sto-section sto-pad' }, [
        needsKey ? h('label', { class: 'sto-label' }, ['Key', keyInput]) : note('The key comes from the value’s ' + describeKeyPath(info) + '.'),
        ...editor(info.keyPath === null ? '""' : '{}', add, 'Add')
      ])
    ];
  }

  return {
    show: () => void render(),
    destroy() {
      generation++;
      frame.root.remove();
    }
  };
}
