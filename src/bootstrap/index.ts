/*!
 * OnTheGo bootstrap. The only file a page needs to reference.
 * It does nothing until the page URL has an otg.tools parameter:
 *   ?otg.tools              every tool
 *   ?otg.tools=console,network   only those tools
 */
import { boot } from './boot.ts';

// document.currentScript is only set while this top-level code runs.
boot({ win: window, script: document.currentScript as HTMLScriptElement | null });
