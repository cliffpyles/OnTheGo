/*!
 * OnTheGo tool: Console. Shows captured console output, errors, and failed
 * loads (including those from before this file loaded), and runs JavaScript.
 */
import { createConsoleView, type ConsoleView } from './view.ts';

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] tools/console.js needs bootstrap.js to run first.');
} else {
  let view: ConsoleView | null = null;
  otg.register({
    id: 'console',
    title: 'Console',
    mount(container, ctx) {
      view = createConsoleView(container, ctx);
    },
    show() {
      view?.show();
    }
  });
}
