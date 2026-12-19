/*!
 * OnTheGo tool: Network. Lists fetch and XMLHttpRequest requests, including
 * those made before this file loaded, with headers, bodies, and timing.
 */
import { createNetworkView } from './view.ts';

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] tools/network.js needs bootstrap.js to run first.');
} else {
  const log = otg.network;
  otg.register({
    id: 'network',
    title: 'Network',
    mount(container, ctx) {
      createNetworkView(container, ctx, log);
    }
  });
}
