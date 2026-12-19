/**
 * The origin private file system (navigator.storage.getDirectory()): the
 * files a page keeps for itself, which the user can't otherwise see.
 */

export interface FsEntry {
  name: string;
  kind: 'file' | 'directory';
  /** Files only. */
  size?: number;
  type?: string;
  lastModified?: number;
}

/** Text files up to this size are shown and editable. */
export const TEXT_LIMIT = 1024 * 1024;

type Iterable = FileSystemDirectoryHandle & {
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
  values?: () => AsyncIterableIterator<FileSystemHandle>;
};

/** The root folder, or null when the browser has no origin private file system. */
export async function rootDirectory(storage: StorageManager | undefined): Promise<FileSystemDirectoryHandle | null> {
  if (!storage || typeof storage.getDirectory !== 'function') return null;
  return storage.getDirectory();
}

/** The folder at path (a list of folder names) under root. */
export async function resolvePath(root: FileSystemDirectoryHandle, path: string[]): Promise<FileSystemDirectoryHandle> {
  let dir = root;
  for (const name of path) dir = await dir.getDirectoryHandle(name);
  return dir;
}

async function handles(dir: FileSystemDirectoryHandle): Promise<FileSystemHandle[]> {
  const it = dir as Iterable;
  const out: FileSystemHandle[] = [];
  if (typeof it.values === 'function') {
    for await (const handle of it.values()) out.push(handle);
  } else if (typeof it.entries === 'function') {
    for await (const [, handle] of it.entries()) out.push(handle);
  } else {
    throw new Error('This browser can’t list the files in a folder.');
  }
  return out;
}

/** The folder's contents: folders first, then files, each by name. */
export async function listEntries(dir: FileSystemDirectoryHandle): Promise<FsEntry[]> {
  const entries = await Promise.all((await handles(dir)).map(async (handle): Promise<FsEntry> => {
    if (handle.kind === 'directory') return { name: handle.name, kind: 'directory' };
    const file = await (handle as FileSystemFileHandle).getFile();
    return { name: handle.name, kind: 'file', size: file.size, type: file.type, lastModified: file.lastModified };
  }));
  return entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1));
}

export async function readFile(dir: FileSystemDirectoryHandle, name: string): Promise<File> {
  return (await dir.getFileHandle(name)).getFile();
}

/** Whether files can be written from the page (createWritable; Safari only allows writing from workers). */
export function canWrite(win: { FileSystemFileHandle?: { prototype: object } }): boolean {
  return !!win.FileSystemFileHandle && typeof (win.FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable === 'function';
}

/** Replaces a file's contents with text, creating the file if needed. */
export async function writeFile(dir: FileSystemDirectoryHandle, name: string, text: string): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await (handle as FileSystemFileHandle & { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
  await writable.write(text);
  await writable.close();
}

export async function makeDirectory(dir: FileSystemDirectoryHandle, name: string): Promise<void> {
  await dir.getDirectoryHandle(name, { create: true });
}

export async function makeFile(dir: FileSystemDirectoryHandle, name: string): Promise<void> {
  await dir.getFileHandle(name, { create: true });
}

/** Deletes a file, or a folder with everything in it. */
export async function removeEntry(dir: FileSystemDirectoryHandle, name: string): Promise<void> {
  await dir.removeEntry(name, { recursive: true });
}

/** The file's text, or null when it is too big or doesn't look like text. */
export async function textOf(file: File): Promise<string | null> {
  if (file.size > TEXT_LIMIT) return null;
  if (file.type && !/^text\/|json|xml|javascript|csv|yaml|svg/.test(file.type)) return null;
  const text = await file.text();
  // NUL characters mean binary data.
  return text.includes('\u0000') ? null : text;
}

/** Folder and file names can't be empty, contain slashes, or be "." or "..". */
export function nameProblem(name: string): string | null {
  if (!name) return 'Enter a name.';
  if (name.includes('/') || name.includes('\\')) return 'Names can’t contain slashes.';
  if (name === '.' || name === '..') return 'That name isn’t allowed.';
  return null;
}
