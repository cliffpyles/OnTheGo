/*!
 * OnTheGo tool: Network. Lists fetch and XMLHttpRequest requests, the files
 * the page loads, and WebSocket and EventSource connections, including those
 * from before this file loaded, on a timeline. With "Preserve log" on, the
 * requests carry over reloads and navigations.
 */
import { createNetworkPreservation, type NetworkPreservation } from './preserve.ts';
import { createNetworkView } from './view.ts';

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] tools/network.js needs bootstrap.js to run first.');
} else {
  const log = otg.network;
  let preservation: NetworkPreservation | undefined;
  otg.register({
    id: 'network',
    title: 'Network',
    install(ctx) {
      if (!log) return;
      const keeper = createNetworkPreservation({
        storage: () => window.sessionStorage,
        settings: ctx.settings,
        url: location.href,
        timeOrigin: performance.timeOrigin
      });
      preservation = keeper;
      window.addEventListener('pagehide', () => keeper.save(log.entries()));
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) keeper.discardSaved();
      });
    },
    mount(container, ctx) {
      createNetworkView(container, ctx, log, { preservation });
    }
  });
}
