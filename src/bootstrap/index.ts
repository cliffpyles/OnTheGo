/*!
 * OnTheGo bootstrap. The only file a page needs to reference.
 * Configure it with otg.* query parameters on its own URL or the page URL.
 */
import { boot } from './boot.ts';

// document.currentScript is only set while this top-level code runs.
boot({ win: window, script: document.currentScript as HTMLScriptElement | null });
