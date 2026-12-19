/*!
 * OnTheGo wrapper: the shared panel UI for OnTheGo tools.
 */
import { createShell } from './shell.ts';

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] wrapper.js needs bootstrap.js to run first.');
} else if (!otg.ui) {
  createShell(otg, window);
}
