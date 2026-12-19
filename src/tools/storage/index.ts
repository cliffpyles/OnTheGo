/*!
 * OnTheGo tool: Storage. Lists and edits localStorage, sessionStorage, the
 * cookies JavaScript can read, IndexedDB, and the origin private file system.
 */
import { createCookieArea, createWebStorageArea } from './areas.ts';
import { createIndexedDbPane } from './idb-view.ts';
import { createFilesPane, defaultFilesOptions } from './opfs-view.ts';
import { createStorageView, type StorageView } from './view.ts';

/** window.indexedDB, or undefined where reading it throws (some sandboxed frames). */
function indexedDbFactory(): IDBFactory | undefined {
  try {
    return window.indexedDB;
  } catch {
    return undefined;
  }
}

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] tools/storage.js needs bootstrap.js to run first.');
} else {
  let view: StorageView | null = null;
  otg.register({
    id: 'storage',
    title: 'Storage',
    mount(container, ctx) {
      // OnTheGo's own settings live in localStorage too; keep them out of the list.
      const hiddenPrefix = otg.storagePrefix;
      view = createStorageView(container, ctx, [
        createWebStorageArea(window, 'localStorage', { hiddenPrefix }),
        createWebStorageArea(window, 'sessionStorage', { hiddenPrefix }),
        createCookieArea(document, location)
      ], {
        panes: [
          { id: 'indexeddb', label: 'IndexedDB', mount: (host) => createIndexedDbPane(host, ctx.ui, indexedDbFactory()) },
          { id: 'opfs', label: 'Files', mount: (host) => createFilesPane(host, defaultFilesOptions(window)) }
        ]
      });
    },
    show() {
      view?.show();
    },
    hide() {
      view?.hide();
    }
  });
}
