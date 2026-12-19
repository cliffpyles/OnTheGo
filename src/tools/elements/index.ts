/*!
 * OnTheGo tool: Elements. Browse the DOM as a tree, pick an element by tapping
 * it on the page, and see its matched CSS rules, computed styles, box model,
 * and attributes. The selected element is highlighted on the page and is
 * available as $0 in the console.
 */
import { createElementsView, type ElementsView } from './view.ts';

const otg = window.OnTheGo;
if (!otg || !otg.__bootstrapped) {
  console.warn('[OnTheGo] tools/elements.js needs bootstrap.js to run first.');
} else {
  let view: ElementsView | null = null;
  otg.register({
    id: 'elements',
    title: 'Elements',
    install(ctx) {
      // Other tools (the console's element links) ask to show an element here.
      // Opening the tab mounts the tool first if needed.
      ctx.events.on('elements:select', (el) => {
        if (!el || (el as Node).nodeType !== 1 || !ctx.ui) return;
        ctx.ui.open('elements');
        view?.select(el as Element);
      });
    },
    mount(container, ctx) {
      view = createElementsView(container, ctx);
    },
    show() {
      view?.show();
    },
    hide() {
      view?.hide();
    }
  });
}
