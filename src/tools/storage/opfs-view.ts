/** The Files pane: browse the origin private file system, view and edit files, and add or delete them. */
import { h, span } from '../../shared/dom.ts';
import { formatBytes } from '../../shared/format.ts';
import {
  canWrite, listEntries, makeDirectory, makeFile, nameProblem, readFile, removeEntry, resolvePath, rootDirectory, textOf,
  writeFile, type FsEntry
} from './opfs.ts';
import { icon, ICON_DELETE, ICON_DOWNLOAD, ICON_FILE_PLUS, ICON_FOLDER_PLUS, iconButton } from '../../shared/icons.ts';
import { confirmButton, createPaneFrame, errorMessage, PLAIN_INPUT, type Crumb, type PaneView } from './pane.ts';

export interface FilesPaneOptions {
  storage: StorageManager | undefined;
  /** Whether the page can write files (FileSystemFileHandle.prototype.createWritable). */
  writable: boolean;
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
}

export function defaultFilesOptions(win: Window & typeof globalThis): FilesPaneOptions {
  let storage: StorageManager | undefined;
  try {
    storage = win.navigator.storage;
  } catch {
    storage = undefined;
  }
  return { storage, writable: canWrite(win as never) };
}

export function createFilesPane(host: HTMLElement, options: FilesPaneOptions): PaneView {
  const createUrl = options.createObjectURL ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl = options.revokeObjectURL ?? ((url: string) => URL.revokeObjectURL(url));
  let path: string[] = [];
  let file: string | null = null;
  let urls: string[] = [];
  let generation = 0;
  const frame = createPaneFrame(() => render());
  host.appendChild(frame.root);
  const report = (err: unknown) => frame.setStatus(errorMessage(err), true);
  const note = (text: string) => h('div', { class: 'sto-note' }, text);

  const go = (nextPath: string[], nextFile: string | null = null) => {
    path = nextPath;
    file = nextFile;
    frame.setStatus('');
    render();
  };

  function crumbs(): void {
    const list: Crumb[] = [{ label: 'Files', onClick: () => go([]) }, ...path.map((name, i) => ({ label: name, onClick: () => go(path.slice(0, i + 1)) }))];
    if (file) list.push({ label: file });
    delete list[list.length - 1]!.onClick;
    frame.setCrumbs(list);
  }

  function releaseUrls(): void {
    urls.forEach(revokeUrl);
    urls = [];
  }

  async function render(): Promise<void> {
    const mine = ++generation;
    crumbs();
    releaseUrls();
    const show = (nodes: Node[]) => {
      if (mine === generation) frame.body.replaceChildren(...nodes);
    };
    try {
      const root = await rootDirectory(options.storage);
      if (!root) {
        show([note('This browser doesn’t support the origin private file system.')]);
        return;
      }
      const dir = await resolvePath(root, path);
      show(file === null ? await folderView(dir, root) : await fileView(dir, file));
    } catch (err) {
      if (mine !== generation) return;
      report(err);
      show([]);
    }
  }

  // --- A folder ------------------------------------------------------------------

  function nameForm(label: string, create: (name: string) => Promise<void>): HTMLElement {
    const input = h('input', { class: 'sto-input', type: 'text', placeholder: label + ' name', 'aria-label': label + ' name', ...PLAIN_INPUT }) as HTMLInputElement;
    const form = h('form', { class: 'sto-open-db sto-name-form' }, [input, h('button', { class: 'sto-btn sto-primary', type: 'submit' }, 'Create')]);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = input.value.trim();
      const problem = nameProblem(name);
      if (problem) {
        frame.setStatus(problem, true);
        return;
      }
      create(name).then(() => render(), report);
    });
    return form;
  }

  async function folderView(dir: FileSystemDirectoryHandle, root: FileSystemDirectoryHandle): Promise<Node[]> {
    const entries = await listEntries(dir);
    const forms = h('div', {});
    const showForm = (label: string, create: (name: string) => Promise<void>) => {
      forms.replaceChildren(nameForm(label, create));
      (forms.querySelector('input') as HTMLInputElement).focus();
    };
    const newFolder = iconButton(ICON_FOLDER_PLUS, 'New folder', { className: 'sto-new-folder', onClick: () => showForm('Folder', (name) => makeDirectory(dir, name)) });
    const newFile = iconButton(ICON_FILE_PLUS, 'New file', { className: 'sto-new-file', onClick: () => showForm('File', (name) => makeFile(dir, name)) });
    const actions: Node[] = [newFolder, newFile];
    if (path.length) {
      actions.push(confirmButton(ICON_DELETE, 'Delete folder', 'sto-delete-folder', () => {
        const parent = path.slice(0, -1);
        resolvePath(root, parent)
          .then((up) => removeEntry(up, path[path.length - 1] as string))
          .then(() => {
            const gone = path[path.length - 1] as string;
            go(parent);
            frame.setStatus('Deleted ' + gone + '.');
          }, report);
      }));
    }
    const files = entries.filter((e) => e.kind === 'file');
    const folders = entries.length - files.length;
    const bytes = files.reduce((sum, e) => sum + (e.size as number), 0);
    const rows = entries.map((entry) => entryRow(entry));
    return [
      h('div', { class: 'sto-row-actions sto-pad' }, actions),
      forms,
      h('div', { class: 'sto-summary' },
        `${folders} ${folders === 1 ? 'folder' : 'folders'} · ${files.length} ${files.length === 1 ? 'file' : 'files'} · ${formatBytes(bytes)}`),
      ...(rows.length ? rows : [note('This folder is empty.')])
    ];
  }

  function entryRow(entry: FsEntry): HTMLElement {
    const isDir = entry.kind === 'directory';
    const row = h('div', { class: 'sto-row', role: 'button', tabindex: '0', 'data-kind': entry.kind }, [
      span('sto-key', (isDir ? '📁 ' : '') + entry.name),
      span('sto-size', isDir ? '' : formatBytes(entry.size as number)),
      span('sto-value', isDir ? 'Folder' : [entry.type || 'unknown type', new Date(entry.lastModified as number).toLocaleString()].join(' · '))
    ]);
    const open = () => (isDir ? go([...path, entry.name]) : go(path, entry.name));
    row.addEventListener('click', open);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') open();
    });
    return row;
  }

  // --- A file ------------------------------------------------------------------------

  async function fileView(dir: FileSystemDirectoryHandle, name: string): Promise<Node[]> {
    const data = await readFile(dir, name);
    const url = createUrl(data);
    urls.push(url);
    const text = data.type.startsWith('image/') ? null : await textOf(data);
    const info = h('div', { class: 'sto-section' }, [
      h('div', { class: 'sto-section-title' }, [span('', 'File')]),
      h('pre', { class: 'sto-pre' }, [
        'Size: ' + formatBytes(data.size),
        'Type: ' + (data.type || 'unknown'),
        'Modified: ' + new Date(data.lastModified).toLocaleString()
      ].join('\n'))
    ]);
    const download = h('a', { class: 'otg-ib sto-download', href: url, download: name, 'aria-label': 'Download ' + name, title: 'Download ' + name },
      [icon(ICON_DOWNLOAD), h('span', { class: 'otg-ib-text' }, 'Download')]);
    const remove = confirmButton(ICON_DELETE, 'Delete', 'sto-delete-file', () => {
      removeEntry(dir, name).then(() => {
        go(path);
        frame.setStatus('Deleted ' + name + '.');
      }, report);
    });
    const actions = h('div', { class: 'sto-actions' }, [download, remove]);

    let preview: Node;
    if (data.type.startsWith('image/')) {
      preview = h('img', { class: 'sto-preview-img', src: url, alt: name });
    } else if (text === null) {
      preview = note(data.size > 0 ? 'This file isn’t text, or is too big to show here.' : 'This file is empty.');
    } else if (options.writable) {
      const editor = h('textarea', { class: 'sto-input sto-edit-value', rows: '10', 'aria-label': 'File contents', ...PLAIN_INPUT }) as HTMLTextAreaElement;
      editor.value = text;
      const save = h('button', {
        class: 'sto-btn sto-primary sto-save', type: 'button',
        onclick: () => writeFile(dir, name, editor.value).then(() => {
          frame.setStatus('Saved.');
          render();
        }, report)
      }, 'Save');
      actions.prepend(save);
      preview = h('div', { class: 'sto-pad' }, [editor]);
    } else {
      preview = h('pre', { class: 'sto-pre' }, text);
    }
    const nodes: Node[] = [info, h('div', { class: 'sto-section' }, [h('div', { class: 'sto-section-title' }, [span('', 'Contents')]), preview]), actions];
    if (text !== null && !options.writable) nodes.push(note('This browser only lets pages write these files from a worker, so they can’t be edited here.'));
    return nodes;
  }

  return {
    show: () => void render(),
    destroy() {
      generation++;
      releaseUrls();
      frame.root.remove();
    }
  };
}
