/*!
 * OnTheGo tool: Info. Facts about the page, viewport, browser, preferences,
 * and performance, with a button that copies them all as text.
 */
import {
  browserSection,
  onTheGoSection,
  pageSection,
  performanceSection,
  preferencesSection,
  storageSection,
  toText,
  viewportSection
} from './collect.ts';
import { createInfoView, type InfoView } from './view.ts';

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] tools/info.js needs bootstrap.js to run first.');
} else {
  let view: InfoView | null = null;
  otg.register({
    id: 'info',
    title: 'Info',
    mount(container, ctx) {
      // env() only resolves in CSS, so measure an element padded with the safe-area insets.
      const probe = ctx.ui.h('div', { 'aria-hidden': 'true' });
      probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;' +
        'padding:env(safe-area-inset-top,0) env(safe-area-inset-right,0) env(safe-area-inset-bottom,0) env(safe-area-inset-left,0)';
      ctx.ui.root.appendChild(probe);
      const insets = () => {
        const style = getComputedStyle(probe);
        return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].join(' ');
      };
      view = createInfoView(container, ctx, {
        sync: () => [
          pageSection(window),
          viewportSection(window, insets),
          browserSection(window),
          preferencesSection(window),
          performanceSection(window),
          onTheGoSection(otg)
        ],
        async: async () => [await storageSection(window)],
        text: toText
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
