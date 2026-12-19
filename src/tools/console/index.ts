/*!
 * OnTheGo tool: Console. Shows captured console output, errors, and failed
 * loads (including those from before this file loaded), and runs JavaScript.
 * With "Preserve log" on, the log carries over reloads and navigations.
 */
import { createPreservation, type Preservation } from './preserve.ts';
import { createConsoleView, type ConsoleView } from './view.ts';

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] tools/console.js needs bootstrap.js to run first.');
} else {
  let view: ConsoleView | null = null;
  let preservation: Preservation | undefined;
  otg.register({
    id: 'console',
    title: 'Console',
    install(ctx) {
      const keeper = createPreservation({
        storage: () => window.sessionStorage,
        settings: ctx.settings,
        url: location.href,
        startedAt: Date.now()
      });
      preservation = keeper;
      window.addEventListener('pagehide', () => keeper.save(ctx.capture.all()));
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) keeper.discardSaved();
      });
    },
    mount(container, ctx) {
      view = createConsoleView(container, ctx, preservation);
    },
    show() {
      view?.show();
    }
  });
}
