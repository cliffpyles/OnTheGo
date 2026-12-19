/**
 * Renders the README screenshot: three phone screens showing Console,
 * Elements, and Network on the CodePen demo, using the local build.
 *   npm run screenshot            (builds first)
 *   node scripts/screenshot.ts [--out docs/screenshot.png] [--scenes dir]
 * --scenes also saves each phone screen on its own. Needs Playwright's
 * Chromium (npx playwright install chromium).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type Browser, type Page } from 'playwright';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: 'docs/screenshot.png' },
    scenes: { type: 'string' }
  }
});

const ORIGIN = 'https://demo.onthego.test';
const PHONE = { width: 390, height: 844 };
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };

/** A page on a fake origin that serves codepen/ and loads OnTheGo from dist/ instead of jsDelivr. */
async function demoPage(browser: Browser, settings: Record<string, unknown>): Promise<Page> {
  const context = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 3, colorScheme: 'light', reducedMotion: 'reduce' });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    let file: string | null = null;
    if (url.hostname === 'cdn.jsdelivr.net') file = url.pathname.replace(/^.*\/dist\//, 'dist/');
    else if (url.origin === ORIGIN) file = join('codepen', url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file) return route.abort();
    try {
      return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  // OnTheGo's own settings: panel height, tabs, and views, as if chosen earlier.
  await context.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem('onthego:' + key, JSON.stringify(value));
  }, settings);
  const page = await context.newPage();
  await page.goto(ORIGIN + '/?otg.tools');
  await page.waitForFunction(() => window.OnTheGo?.ui && window.OnTheGo.tools().length === 5);
  await page.waitForTimeout(400);
  return page;
}

const run = async (page: Page, ...actions: string[]) => {
  for (const action of actions) {
    await page.click(`[data-run="${action}"] >> nth=0`);
    await page.waitForTimeout(150);
  }
  // Let toasts from the actions fade, so they don't cover the panel.
  await page.evaluate(() => { (document.querySelector('.toast') as HTMLElement).hidden = true; });
};

async function consoleScene(browser: Browser): Promise<Buffer> {
  const page = await demoPage(browser, { 'wrapper:height': 0.66 });
  // Objects last, so the expanded one sits at the bottom of the list.
  await run(page, 'log-table', 'log-levels', 'log-group', 'log-objects');
  await page.evaluate(() => window.OnTheGo!.ui!.open('console'));
  await page.waitForTimeout(300);
  // Expand the logged order, so the object tree shows.
  await page.evaluate(() => {
    const root = window.OnTheGo!.ui!.root;
    const row = Array.from(root.querySelectorAll('.con-row')).find((r) => r.textContent?.includes('An order:'));
    (row?.querySelector('.i-head') as HTMLElement | null)?.click();
    root.querySelector('.con-list')?.scrollTo(0, 1e6);
  });
  await page.waitForTimeout(200);
  return page.screenshot();
}

async function elementsScene(browser: Browser): Promise<Buffer> {
  const page = await demoPage(browser, { 'wrapper:height': 0.56, 'tool:elements:view': 'styles' });
  await page.evaluate(() => {
    const card = document.getElementById('product') as HTMLElement;
    window.scrollTo(0, card.getBoundingClientRect().top + window.scrollY - 24);
    window.OnTheGo!.ui!.open('elements');
    window.OnTheGo!.events.emit('elements:select', card);
  });
  await page.waitForTimeout(400);
  return page.screenshot();
}

async function networkScene(browser: Browser): Promise<Buffer> {
  const page = await demoPage(browser, { 'wrapper:height': 0.62 });
  await run(page, 'get-json', 'get-xhr', 'post-json', 'not-found', 'offline', 'slow');
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    document.getElementById('network')?.scrollIntoView();
    window.OnTheGo!.ui!.open('network');
  });
  await page.waitForTimeout(300);
  return page.screenshot();
}

/** Lays the phone screens out side by side on a soft background. */
async function compose(browser: Browser, shots: Array<{ label: string; png: Buffer }>): Promise<Buffer> {
  const width = 1760;
  const phone = 470;
  const page = await browser.newPage({ viewport: { width, height: 1240 }, deviceScaleFactor: 1 });
  const frames = shots.map(({ label, png }) => `
    <figure>
      <div class="phone"><img src="data:image/png;base64,${png.toString('base64')}" alt=""></div>
      <figcaption>${label}</figcaption>
    </figure>`).join('');
  await page.setContent(`<!DOCTYPE html><html><head><style>
    html, body { margin: 0; }
    body {
      width: ${width}px; height: 1240px; display: flex; align-items: center; justify-content: center; gap: 72px;
      background: radial-gradient(90% 70% at 0% 0%, #dbe3ff, transparent 60%), radial-gradient(80% 70% at 100% 100%, #ffe2d6, transparent 60%), #f7f5f2;
      font: 600 30px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1d1f23;
    }
    figure { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 30px; }
    .phone {
      width: ${phone}px; padding: 14px; border-radius: 68px; background: #16181c;
      box-shadow: 0 2px 0 1px #3a3e45 inset, 0 40px 80px rgba(20, 22, 26, .22), 0 12px 24px rgba(20, 22, 26, .14);
    }
    .phone img { display: block; width: 100%; border-radius: 54px; }
  </style></head><body>${frames}</body></html>`);
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
  return page.screenshot();
}

const browser = await chromium.launch(process.env.OTG_CHROMIUM_PATH ? { executablePath: process.env.OTG_CHROMIUM_PATH } : {});
try {
  const shots = [
    { label: 'Console', png: await consoleScene(browser) },
    { label: 'Elements', png: await elementsScene(browser) },
    { label: 'Network', png: await networkScene(browser) }
  ];
  if (values.scenes) {
    mkdirSync(values.scenes, { recursive: true });
    for (const shot of shots) writeFileSync(join(values.scenes, shot.label.toLowerCase() + '.png'), shot.png);
  }
  const out = values.out as string;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await compose(browser, shots));
  console.log(`Wrote ${out}.`);
} finally {
  await browser.close();
}
