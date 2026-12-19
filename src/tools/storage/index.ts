/*!
 * OnTheGo tool: Storage. Lists and edits localStorage, sessionStorage, and
 * the cookies JavaScript can read.
 */
import { createCookieArea, createWebStorageArea } from './areas.ts';
import { createStorageView, type StorageView } from './view.ts';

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
      ]);
    },
    show() {
      view?.show();
    },
    hide() {
      view?.hide();
    }
  });
}
