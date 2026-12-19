/**
 * IndexedDB access for the Storage tool. Every operation opens the database,
 * does its work, and closes it again, so OnTheGo never holds a connection
 * that would block the page from upgrading its own database.
 */

export interface DatabaseInfo {
  name: string;
  version: number;
}

export interface StoreInfo {
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  indexes: string[];
  count: number;
}

export interface RecordEntry {
  key: IDBValidKey;
  value: unknown;
}

export interface RecordPage {
  records: RecordEntry[];
  /** Whether there are more records after these. */
  more: boolean;
}

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = request.onerror = () => (request.error ? reject(request.error) : resolve(request.result));
  });

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = tx.onerror = tx.onabort = (event) =>
      event.type === 'complete' ? resolve() : reject(tx.error ?? new Error('The transaction was aborted'));
  });

/** Every database on this origin, or null when the browser can't list them (indexedDB.databases is missing). */
export async function listDatabases(factory: IDBFactory): Promise<DatabaseInfo[] | null> {
  if (typeof factory.databases !== 'function') return null;
  const all = await factory.databases();
  return all
    .filter((db): db is DatabaseInfo => typeof db.name === 'string')
    .map((db) => ({ name: db.name, version: db.version ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Opens an existing database without changing it; rejects when there is no database with that name. */
export function openExisting(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name);
    let missing = false;
    request.onupgradeneeded = (event) => {
      // Version 0 means it didn't exist: abort, so looking doesn't create it.
      if (event.oldVersion === 0) {
        missing = true;
        request.transaction?.abort();
      }
    };
    request.onsuccess = request.onerror = () => {
      if (request.error) {
        reject(missing ? new Error('There is no database named "' + name + '".') : request.error);
        return;
      }
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

async function withDatabase<T>(factory: IDBFactory, name: string, work: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openExisting(factory, name);
  try {
    return await work(db);
  } finally {
    db.close();
  }
}

export function describeDatabase(factory: IDBFactory, name: string): Promise<{ version: number; stores: StoreInfo[] }> {
  return withDatabase(factory, name, async (db) => {
    const names = Array.from(db.objectStoreNames).sort();
    if (!names.length) return { version: db.version, stores: [] };
    const tx = db.transaction(names, 'readonly');
    const stores = await Promise.all(names.map(async (storeName) => {
      const store = tx.objectStore(storeName);
      return {
        name: storeName,
        keyPath: store.keyPath,
        autoIncrement: store.autoIncrement,
        indexes: Array.from(store.indexNames).sort(),
        count: await done(store.count())
      };
    }));
    return { version: db.version, stores };
  });
}

/** Up to limit records in key order, starting after the key `after` when given. */
export function readRecords(
  factory: IDBFactory,
  name: string,
  storeName: string,
  options: { after?: IDBValidKey; limit: number }
): Promise<RecordPage> {
  return withDatabase(factory, name, (db) => new Promise<RecordPage>((resolve, reject) => {
    const store = db.transaction(storeName, 'readonly').objectStore(storeName);
    const range = options.after === undefined ? null : IDBKeyRange.lowerBound(options.after, true);
    const request = store.openCursor(range);
    const records: RecordEntry[] = [];
    request.onsuccess = request.onerror = () => {
      if (request.error) {
        reject(request.error);
        return;
      }
      const cursor = request.result;
      if (!cursor) {
        resolve({ records, more: false });
      } else if (records.length === options.limit) {
        resolve({ records, more: true });
      } else {
        records.push({ key: cursor.primaryKey, value: cursor.value });
        cursor.continue();
      }
    };
  }));
}

/** One record by its key, or null when there is none. */
export function readRecord(factory: IDBFactory, name: string, storeName: string, key: IDBValidKey): Promise<RecordEntry | null> {
  return withDatabase(factory, name, async (db) => {
    const store = db.transaction(storeName, 'readonly').objectStore(storeName);
    const found = await done(store.getKey(key));
    return found === undefined ? null : { key: found, value: await done(store.get(key)) };
  });
}

async function write(factory: IDBFactory, name: string, storeName: string, work: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
  return withDatabase(factory, name, async (db) => {
    const tx = db.transaction(storeName, 'readwrite');
    const result = done(work(tx.objectStore(storeName)));
    await finished(tx);
    return result;
  });
}

/** Writes a record. Stores with a key path take the key from the value; others need key (or generate one). */
export async function putRecord(factory: IDBFactory, name: string, storeName: string, value: unknown, key?: IDBValidKey): Promise<IDBValidKey> {
  return (await write(factory, name, storeName, (store) => (store.keyPath === null && key !== undefined ? store.put(value, key) : store.put(value)))) as IDBValidKey;
}

export async function deleteRecord(factory: IDBFactory, name: string, storeName: string, key: IDBValidKey): Promise<void> {
  await write(factory, name, storeName, (store) => store.delete(key));
}

export async function clearStore(factory: IDBFactory, name: string, storeName: string): Promise<void> {
  await write(factory, name, storeName, (store) => store.clear());
}

/** Deletes a database. Resolves 'blocked' when the page holds it open; the browser deletes it once the page lets go. */
export function deleteDatabase(factory: IDBFactory, name: string): Promise<'deleted' | 'blocked'> {
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(name);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      resolve('blocked');
    };
    request.onsuccess = request.onerror = () => {
      if (request.error) reject(request.error);
      else if (!blocked) resolve('deleted');
    };
  });
}

/** A key as it would be typed: strings quoted, dates and binary keys described. */
export function formatKey(key: IDBValidKey): string {
  if (typeof key === 'string') return JSON.stringify(key);
  if (typeof key === 'number') return String(key);
  if (key instanceof Date) return 'Date(' + key.toISOString() + ')';
  if (Array.isArray(key)) return '[' + key.map(formatKey).join(', ') + ']';
  return 'binary (' + (key as ArrayBuffer).byteLength + ' bytes)';
}

/** Reads a typed key: JSON when it parses (numbers, quoted strings, arrays), otherwise the text itself. */
export function parseKey(text: string): IDBValidKey {
  try {
    const value = JSON.parse(text) as unknown;
    if (typeof value === 'number' || typeof value === 'string' || Array.isArray(value)) return value as IDBValidKey;
  } catch {
    /* fall through */
  }
  return text;
}

/** The value as editable JSON, or null when it doesn't survive JSON (dates, maps, binary data, cycles). */
export function valueAsJson(value: unknown): string | null {
  try {
    return sameShape(value) ? JSON.stringify(value, null, 2) : null;
  } catch {
    // A cycle runs out of stack.
    return null;
  }
}

/** Whether value is made only of things JSON keeps as they are. */
function sameShape(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(sameShape);
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.values(value as object).every(sameShape);
  }
  return false;
}
