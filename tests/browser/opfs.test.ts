import { createWebStorageArea } from '../../src/tools/storage/areas.ts';
import {
  canWrite, listEntries, makeDirectory, makeFile, nameProblem, readFile, removeEntry, resolvePath, rootDirectory, textOf, TEXT_LIMIT, writeFile
} from '../../src/tools/storage/opfs.ts';
import { createFilesPane, defaultFilesOptions, type FilesPaneOptions } from '../../src/tools/storage/opfs-view.ts';
import { createStorageView, type StorageView } from '../../src/tools/storage/view.ts';
import { memoryStorage } from '../helpers/fake-window.ts';
import { destroyAllUi, setupUi } from '../helpers/setup-ui.ts';

async function clearRoot(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  for (const entry of await listEntries(root)) await root.removeEntry(entry.name, { recursive: true });
  return root;
}

afterEach(async () => {
  destroyAllUi();
  await clearRoot();
});

describe('opfs helpers', () => {
  it('lists folders first, then files, with their sizes', async () => {
    const root = await clearRoot();
    await writeFile(root, 'b.txt', 'hello');
    await makeFile(root, 'a.json');
    await makeDirectory(root, 'z-folder');
    const entries = await listEntries(root);
    expect(entries.map((e) => [e.kind, e.name, e.size])).toEqual([['directory', 'z-folder', undefined], ['file', 'a.json', 0], ['file', 'b.txt', 5]]);
    expect(await (await readFile(root, 'b.txt')).text()).toBe('hello');
    const nested = await resolvePath(root, ['z-folder']);
    await writeFile(nested, 'in.txt', 'x');
    await removeEntry(root, 'z-folder');
    expect((await listEntries(root)).map((e) => e.name)).toEqual(['a.json', 'b.txt']);
  });

  it('lists folders with entries() or explains when it can’t', async () => {
    const handle = { name: 'f', kind: 'directory' } as FileSystemHandle;
    const viaEntries = { entries: async function* () { yield ['f', handle]; } } as unknown as FileSystemDirectoryHandle;
    expect(await listEntries(viaEntries)).toEqual([{ name: 'f', kind: 'directory' }]);
    await expect(listEntries({} as FileSystemDirectoryHandle)).rejects.toThrow('This browser can’t list the files in a folder.');
  });

  it('finds the root, or says there is none', async () => {
    expect(await rootDirectory(navigator.storage)).toBeTruthy();
    expect(await rootDirectory(undefined)).toBeNull();
    expect(await rootDirectory({} as StorageManager)).toBeNull();
  });

  it('reads text, but not binary or large files', async () => {
    expect(await textOf(new File(['{"a":1}'], 'a.json', { type: 'application/json' }))).toBe('{"a":1}');
    expect(await textOf(new File(['plain'], 'a'))).toBe('plain');
    expect(await textOf(new File(['a\u0000b'], 'a'))).toBeNull();
    expect(await textOf(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull();
    expect(await textOf(new File([new Uint8Array(TEXT_LIMIT + 1)], 'big.txt', { type: 'text/plain' }))).toBeNull();
  });

  it('checks names and whether files can be written', () => {
    expect(['', 'a/b', 'a\\b', '.', '..', 'ok.txt'].map(nameProblem)).toEqual([
      'Enter a name.', 'Names can’t contain slashes.', 'Names can’t contain slashes.', 'That name isn’t allowed.', 'That name isn’t allowed.', null
    ]);
    expect(canWrite(window as never)).toBe(true);
    expect(canWrite({})).toBe(false);
    expect(canWrite({ FileSystemFileHandle: { prototype: {} } })).toBe(false);
  });
});

describe('the Files pane', () => {
  const views: StorageView[] = [];
  afterEach(() => {
    while (views.length) views.pop()?.destroy();
  });

  function open(options: Partial<FilesPaneOptions> = {}) {
    const harness = setupUi();
    harness.otg.register({
      id: 'storage',
      mount: (container, ctx) => {
        views.push(createStorageView(container, ctx, [
          createWebStorageArea({ localStorage: memoryStorage() } as unknown as Window, 'localStorage')
        ], { interval: 0, panes: [{ id: 'opfs', label: 'Files', mount: (host) => createFilesPane(host, { ...defaultFilesOptions(window), ...options }) }] }));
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
    const crumbs = () => Array.from(panel.querySelectorAll('.sto-crumb')).map((c) => c.textContent);
    const crumb = (index: number) => panel.querySelectorAll<HTMLElement>('.sto-crumb')[index] as HTMLElement;
    const text = () => $('.sto-pane-body').textContent ?? '';
    $('.sto-chip[data-area="opfs"]').click();
    return { $, row, until, status, crumbs, crumb, text };
  }

  it('browses folders and files', async () => {
    const root = await clearRoot();
    await makeDirectory(root, 'logs');
    await writeFile(await resolvePath(root, ['logs']), 'today.txt', 'line one');
    await writeFile(root, 'notes.txt', 'hi');
    const h = open();
    await h.until(() => !!h.row('📁 logs'));
    expect(h.text()).toContain('1 folder · 1 file · 2 B');
    expect(h.row('notes.txt').querySelector('.sto-size')?.textContent).toBe('2 B');
    h.row('📁 logs').click();
    await h.until(() => !!h.row('today.txt'));
    expect(h.crumbs()).toEqual(['Files', 'logs']);
    h.row('today.txt').dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    h.row('today.txt').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await h.until(() => !!h.$('.sto-edit-value'));
    expect(h.crumbs()).toEqual(['Files', 'logs', 'today.txt']);
    expect(h.$<HTMLTextAreaElement>('.sto-edit-value').value).toBe('line one');
    expect(h.$<HTMLAnchorElement>('.sto-download').download).toBe('today.txt');
    expect(h.text()).toContain('Size: 8 B');
    h.crumb(0).click();
    await h.until(() => !!h.row('notes.txt'));
  });

  it('edits, creates, and deletes files and folders', async () => {
    const root = await clearRoot();
    await writeFile(root, 'a.txt', 'old');
    const h = open();
    await h.until(() => !!h.row('a.txt'));
    h.row('a.txt').click();
    await h.until(() => !!h.$('.sto-edit-value'));
    h.$<HTMLTextAreaElement>('.sto-edit-value').value = 'new text';
    h.$('.sto-save').click();
    await h.until(() => h.status() === 'Saved.');
    expect(await (await readFile(root, 'a.txt')).text()).toBe('new text');
    h.$('.sto-delete-file').click();
    h.$('.sto-delete-file').click();
    // The status is set before the folder's listing has been read again.
    await h.until(() => h.status() === 'Deleted a.txt.' && h.text().includes('This folder is empty.'));

    h.$('.sto-new-folder').click();
    const nameInput = () => h.$<HTMLInputElement>('.sto-name-form input');
    nameInput().value = 'bad/name';
    h.$('.sto-name-form button').click();
    expect(h.status()).toBe('Names can’t contain slashes.');
    nameInput().value = 'docs';
    h.$('.sto-name-form button').click();
    await h.until(() => !!h.row('📁 docs'));
    h.row('📁 docs').click();
    await h.until(() => h.text().includes('This folder is empty.'));
    h.$('.sto-new-file').click();
    nameInput().value = 'empty.txt';
    h.$('.sto-name-form button').click();
    await h.until(() => !!h.row('empty.txt'));
    h.row('empty.txt').click();
    await h.until(() => !!h.$('.sto-edit-value'));
    expect(h.$<HTMLTextAreaElement>('.sto-edit-value').value).toBe('');
    h.crumb(1).click();
    await h.until(() => !!h.$('.sto-delete-folder'));
    h.$('.sto-delete-folder').click();
    h.$('.sto-delete-folder').click();
    await h.until(() => h.status() === 'Deleted docs.');
    await h.until(() => h.crumbs().join() === 'Files');
    expect(await listEntries(root)).toEqual([]);
  });

  it('shows images, binary files, and read-only text', async () => {
    const root = await clearRoot();
    const png = await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')).blob();
    const pngHandle = await root.getFileHandle('dot.png', { create: true });
    const w = await pngHandle.createWritable();
    await w.write(png);
    await w.close();
    await writeFile(root, 'data.bin', 'a\u0000b');
    await writeFile(root, 'read.txt', 'only reading');
    await makeFile(root, 'zero.bin');
    const created: string[] = [];
    const revoked: string[] = [];
    const h = open({
      writable: false,
      createObjectURL: (blob) => {
        const url = URL.createObjectURL(blob);
        created.push(url);
        return url;
      },
      revokeObjectURL: (url) => revoked.push(url)
    });
    await h.until(() => !!h.row('dot.png'));
    h.row('dot.png').click();
    await h.until(() => !!h.$('.sto-preview-img'));
    expect(h.text()).toContain('Type: image/png');
    h.crumb(0).click();
    await h.until(() => !!h.row('data.bin'));
    expect(revoked).toEqual(created.slice(0, 1));
    h.row('data.bin').click();
    await h.until(() => h.text().includes('This file isn’t text'));
    h.crumb(0).click();
    await h.until(() => !!h.row('zero.bin'));
    h.row('zero.bin').click();
    await h.until(() => h.text().includes('This file is empty.'));
    h.crumb(0).click();
    await h.until(() => !!h.row('read.txt'));
    h.row('read.txt').click();
    await h.until(() => h.text().includes('only reading'));
    expect(h.$('.sto-save')).toBeNull();
    expect(h.text()).toContain('only lets pages write these files from a worker');
  });

  it('explains missing support, and reports errors', async () => {
    let h = open({ storage: undefined });
    await h.until(() => h.text() === 'This browser doesn’t support the origin private file system.');
    destroyAllUi();
    const root = await clearRoot();
    await writeFile(root, 'gone.txt', 'x');
    h = open();
    await h.until(() => !!h.row('gone.txt'));
    h.row('gone.txt').click();
    await h.until(() => !!h.$('.sto-save'));
    await root.removeEntry('gone.txt');
    h.$('.sto-refresh').click();
    await h.until(() => h.$('.sto-pane .sto-status').classList.contains('sto-error'));
  });

  it('reports failed writes', async () => {
    const root = await clearRoot();
    await makeDirectory(root, 'dir');
    await writeFile(root, 'file.txt', 'x');
    const h = open();
    await h.until(() => !!h.row('file.txt'));
    // A file can't be created where a folder has the same name.
    h.$('.sto-new-file').click();
    h.$<HTMLInputElement>('.sto-name-form input').value = 'dir';
    h.$('.sto-name-form button').click();
    await h.until(() => h.$('.sto-pane .sto-status').classList.contains('sto-error'));
    h.row('file.txt').click();
    await h.until(() => !!h.$('.sto-save'));
    await root.removeEntry('file.txt');
    await makeDirectory(root, 'file.txt');
    h.$('.sto-save').click();
    await h.until(() => h.$('.sto-pane .sto-status').classList.contains('sto-error'));
    h.$('.sto-delete-file').click();
    h.$('.sto-delete-file').click();
    await h.until(() => h.status() === 'Deleted file.txt.');
  });

  it('reports a folder that can’t be deleted', async () => {
    const root = await clearRoot();
    await makeDirectory(root, 'keep');
    const h = open();
    await h.until(() => !!h.row('📁 keep'));
    h.row('📁 keep').click();
    await h.until(() => !!h.$('.sto-delete-folder'));
    await root.removeEntry('keep');
    h.$('.sto-delete-folder').click();
    h.$('.sto-delete-folder').click();
    await h.until(() => h.$('.sto-pane .sto-status').classList.contains('sto-error'));
  });
});

describe('defaultFilesOptions', () => {
  it('reads navigator.storage, and copes when reading it throws', () => {
    expect(defaultFilesOptions(window as Window & typeof globalThis).storage).toBe(navigator.storage);
    const hostile = { get navigator(): Navigator { throw new Error('no'); } } as unknown as Window & typeof globalThis;
    expect(defaultFilesOptions(hostile)).toEqual({ storage: undefined, writable: false });
  });
});
