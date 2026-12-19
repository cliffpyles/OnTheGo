/*!
 * OnTheGo tool: Workers. Lists the workers the page creates, with their
 * state, console output, messages, errors and source, and the service
 * workers registered for the origin.
 */
import { createWorkersView, type WorkersView } from './view.ts';

/** navigator.serviceWorker, or undefined where it is missing or reading it throws. */
function serviceWorkerContainer(): ServiceWorkerContainer | undefined {
  try {
    return navigator.serviceWorker;
  } catch {
    return undefined;
  }
}

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] tools/workers.js needs bootstrap.js to run first.');
} else {
  let view: WorkersView | null = null;
  const log = otg.workers;
  otg.register({
    id: 'workers',
    title: 'Workers',
    mount(container, ctx) {
      view = createWorkersView(container, ctx, log, serviceWorkerContainer(), { fetch: otg.nativeFetch });
    },
    show() {
      view?.show();
    },
    hide() {
      view?.hide();
    }
  });
}
