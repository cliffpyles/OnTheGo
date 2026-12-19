import { destroyAllUi, pointer, q, setupUi } from '../helpers/setup-ui.ts';
import type { ToolDefinition } from '../../src/types.ts';

afterEach(() => {
  destroyAllUi();
  localStorage.clear();
  document.querySelectorAll('style[data-test]').forEach((s) => s.remove());
});

function tap(el: Element) {
  const r = el.getBoundingClientRect();
  pointer(el, 'pointerdown', r.x + 5, r.y + 5);
  pointer(el, 'pointerup', r.x + 5, r.y + 5);
}

function tool(id: string, extra: Partial<ToolDefinition> = {}): ToolDefinition {
  return { id, title: id.toUpperCase(), mount: vi.fn(), show: vi.fn(), hide: vi.fn(), ...extra };
}

describe('shell rendering', () => {
  it('renders inside a shadow root that page styles cannot reach', () => {
    const style = document.createElement('style');
    style.setAttribute('data-test', '');
    style.textContent = 'button { background: rgb(255, 0, 0) !important; } div { display: none !important; }';
    document.head.appendChild(style);
    const { ui } = setupUi();
    expect(ui.host.tagName).toBe('ONTHEGO-ROOT');
    expect(ui.host.parentNode).toBe(document.documentElement);
    const launcher = q(ui, '.launcher');
    expect(getComputedStyle(launcher).backgroundColor).not.toBe('rgb(255, 0, 0)');
    expect(launcher.getBoundingClientRect().width).toBe(48);
  });

  it('puts the launcher near the bottom-left corner and keeps it on screen after a resize', () => {
    const { ui } = setupUi();
    const r = q(ui, '.launcher').getBoundingClientRect();
    expect(Math.round(r.left)).toBe(16);
    expect(Math.round(window.innerHeight - r.bottom)).toBe(16);
    expect(q(ui, '.launcher').style.right).toBe('');
    window.dispatchEvent(new Event('resize'));
    expect(q(ui, '.launcher').style.left).toContain('16px');
  });

  it('keeps a launcher that was dragged before it moved to the left where it was', () => {
    const { ui } = setupUi({
      before: (otg) => otg.settings('wrapper').set('launcher', { right: 116, bottom: 216 })
    });
    const r = q(ui, '.launcher').getBoundingClientRect();
    expect(Math.round(window.innerWidth - r.right)).toBe(116);
    expect(Math.round(window.innerHeight - r.bottom)).toBe(216);
  });

  it('shows a placeholder until a tool registers', () => {
    const { ui, otg } = setupUi();
    expect(q(ui, '.empty').textContent).toBe('No tools loaded yet.');
    otg.register(tool('a'));
    expect(ui.root.querySelector('.empty')).toBeNull();
  });

  it('re-attaches itself when the page removes it', async () => {
    const { ui } = setupUi();
    ui.host.remove();
    await new Promise((r) => setTimeout(r, 0));
    expect(ui.host.isConnected).toBe(true);
  });

  it('removes itself and clears otg.ui on destroy', () => {
    const { ui, otg } = setupUi();
    expect(otg.ui).toBe(ui);
    ui.destroy();
    expect(ui.host.isConnected).toBe(false);
    expect(otg.ui).toBeNull();
  });
});

describe('opening and closing', () => {
  it('opens on tap: hides the launcher, mounts and shows the active tool, and announces it', () => {
    const { ui, otg } = setupUi();
    const a = tool('a');
    otg.register(a);
    const opened = vi.fn();
    otg.events.on('ui:open', opened);
    expect(a.mount).not.toHaveBeenCalled();
    tap(q(ui, '.launcher'));
    expect(ui.isOpen()).toBe(true);
    expect(q(ui, '.sheet').hidden).toBe(false);
    expect(q(ui, '.launcher').hidden).toBe(true);
    expect(a.mount).toHaveBeenCalledOnce();
    expect(a.show).toHaveBeenCalledOnce();
    expect(opened).toHaveBeenCalledWith({ tool: 'a' });
  });

  it('closes with the close button, hides the tool, and brings the launcher back', () => {
    const { ui, otg } = setupUi();
    const a = tool('a');
    otg.register(a);
    const closed = vi.fn();
    otg.events.on('ui:close', closed);
    ui.open();
    q(ui, '.close').click();
    expect(ui.isOpen()).toBe(false);
    expect(q(ui, '.launcher').hidden).toBe(false);
    expect(a.hide).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledWith({ tool: 'a' });
    ui.close();
    expect(a.hide).toHaveBeenCalledOnce();
  });

  it('toggles, opens with the keyboard, and opens without any tools', () => {
    const { ui } = setupUi();
    ui.toggle();
    expect(ui.isOpen()).toBe(true);
    ui.toggle();
    expect(ui.isOpen()).toBe(false);
    q(ui, '.launcher').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(ui.isOpen()).toBe(true);
    ui.close();
    q(ui, '.launcher').dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    expect(ui.isOpen()).toBe(false);
    q(ui, '.launcher').dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(ui.isOpen()).toBe(true);
  });

  it('ignores secondary-button presses on the launcher', () => {
    const { ui } = setupUi();
    const launcher = q(ui, '.launcher');
    pointer(launcher, 'pointerdown', 0, 0, { button: 2 });
    pointer(launcher, 'pointerup');
    expect(ui.isOpen()).toBe(false);
  });

  it('does not open when a press is cancelled', () => {
    const { ui } = setupUi();
    const launcher = q(ui, '.launcher');
    pointer(launcher, 'pointerdown', 10, 10);
    pointer(launcher, 'pointercancel', 10, 10);
    expect(ui.isOpen()).toBe(false);
  });

  it('honours otg.launcher=hidden', () => {
    const { ui } = setupUi({ search: '?otg.launcher=hidden' });
    expect(q(ui, '.launcher').hidden).toBe(true);
    ui.open();
    ui.close();
    expect(q(ui, '.launcher').hidden).toBe(true);
  });
});

describe('otg.open', () => {
  it('opens on the active tool when set to 1', () => {
    const { ui, otg } = setupUi({ search: '?otg.open=1' });
    otg.register(tool('a'));
    expect(ui.isOpen()).toBe(true);
  });

  it('waits for the named tool and opens on it', () => {
    const { ui, otg } = setupUi({ search: '?otg.open=b' });
    otg.register(tool('a'));
    expect(ui.isOpen()).toBe(false);
    otg.register(tool('b'));
    expect(ui.isOpen()).toBe(true);
    expect(q(ui, '.tab[aria-selected="true"]').textContent).toBe('B');
  });

  it('stays closed when set to an off value', () => {
    const { ui, otg } = setupUi({ search: '?otg.open=0' });
    otg.register(tool('a'));
    expect(ui.isOpen()).toBe(false);
  });

  it('opens tools that registered before the wrapper loaded', () => {
    const a = tool('a');
    const { ui } = setupUi({ search: '?otg.open=1', before: (otg) => otg.register(a) });
    expect(ui.isOpen()).toBe(true);
    expect(a.mount).toHaveBeenCalledOnce();
  });
});

describe('tabs', () => {
  it('adds a tab per tool in order and selects the first', () => {
    const { ui, otg } = setupUi();
    otg.register(tool('a'));
    otg.register(tool('b'));
    otg.register(tool('a'));
    const tabs = Array.from(ui.root.querySelectorAll('.tab')).map((t) => [t.textContent, t.getAttribute('aria-selected')]);
    expect(tabs).toEqual([['A', 'true'], ['B', 'false']]);
  });

  it('mounts each tool once, on first view, and moves show/hide with the selection', () => {
    const { ui, otg } = setupUi();
    const a = tool('a');
    const b = tool('b');
    otg.register(a);
    otg.register(b);
    ui.open();
    q(ui, '.tab[data-tool="b"]').click();
    expect(a.hide).toHaveBeenCalledOnce();
    expect(b.mount).toHaveBeenCalledOnce();
    expect(b.show).toHaveBeenCalledOnce();
    expect(q(ui, '.panel[data-tool="b"]').classList.contains('active')).toBe(true);
    ui.select('a');
    ui.select('b');
    expect(b.mount).toHaveBeenCalledOnce();
    ui.select('b');
    expect(b.show).toHaveBeenCalledTimes(2);
    ui.select('missing');
    expect(q(ui, '.tab[aria-selected="true"]').textContent).toBe('B');
  });

  it('selects without mounting while closed, and open(id) switches tools', () => {
    const { ui, otg } = setupUi();
    const a = tool('a');
    const b = tool('b');
    otg.register(a);
    otg.register(b);
    ui.select('b');
    expect(b.mount).not.toHaveBeenCalled();
    ui.open('a');
    expect(a.mount).toHaveBeenCalledOnce();
    expect(b.mount).not.toHaveBeenCalled();
  });

  it('remembers the last tab across reloads', () => {
    const first = setupUi();
    first.otg.register(tool('a'));
    first.otg.register(tool('b'));
    first.ui.select('b');
    const saved = first.fake.storage.getItem('onthego:wrapper:active');
    expect(saved).toBe('"b"');
    const second = setupUi({ before: (otg) => otg.settings('wrapper').set('active', 'b') });
    second.otg.register(tool('a'));
    second.otg.register(tool('b'));
    expect(q(second.ui, '.tab[aria-selected="true"]').textContent).toBe('B');
  });

  it('works with tools that define no hooks at all', () => {
    const { ui, otg } = setupUi();
    otg.register({ id: 'bare' });
    expect(() => {
      ui.open();
      ui.close();
    }).not.toThrow();
  });

  it('shows an error panel when mount throws, and logs show/hide failures natively', () => {
    const { ui, otg, fake } = setupUi();
    otg.register(
      tool('a', {
        mount() {
          throw new Error('mount broke');
        },
        show() {
          throw new Error('show broke');
        }
      })
    );
    otg.register(tool('b', { mount: () => { throw 'plain failure'; } }));
    ui.open();
    expect(q(ui, '.panel[data-tool="a"] .panel-error').textContent).toContain('mount broke');
    expect(fake.console.error).toHaveBeenCalledWith('[OnTheGo]', 'a', 'show', expect.any(Error));
    ui.select('b');
    expect(q(ui, '.panel[data-tool="b"] .panel-error').textContent).toContain('plain failure');
  });
});

describe('error badge', () => {
  it('counts errors captured before the UI existed and while closed, and clears on open', () => {
    const { ui, otg } = setupUi({
      before: (o) => o.capture.add({ type: 'onthego', level: 'error', message: 'early' })
    });
    const badge = q(ui, '.badge');
    expect(badge.textContent).toBe('1');
    otg.capture.add({ type: 'onthego', level: 'warn', message: 'not an error' });
    otg.capture.add({ type: 'onthego', level: 'error', message: 'later' });
    expect(badge.textContent).toBe('2');
    expect(q(ui, '.launcher').getAttribute('aria-label')).toContain('(2 new errors)');
    ui.open();
    expect(badge.hidden).toBe(true);
    otg.capture.add({ type: 'onthego', level: 'error', message: 'while open' });
    expect(badge.hidden).toBe(true);
  });

  it('caps the count at 99+', () => {
    const { ui, otg } = setupUi();
    for (let i = 0; i < 120; i++) otg.capture.add({ type: 'onthego', level: 'error', message: String(i) });
    expect(q(ui, '.badge').textContent).toBe('99+');
  });
});

describe('dragging', () => {
  it('moves the launcher when dragged past the threshold, saves the spot, and does not open', () => {
    const { ui, fake } = setupUi();
    const launcher = q(ui, '.launcher');
    pointer(launcher, 'pointerdown', 300, 700);
    pointer(launcher, 'pointermove', 302, 701);
    expect(launcher.style.left).toContain('16px');
    pointer(launcher, 'pointermove', 400, 500);
    pointer(launcher, 'pointerup', 400, 500);
    expect(ui.isOpen()).toBe(false);
    expect(JSON.parse(fake.storage.getItem('onthego:wrapper:launcher') as string)).toEqual({ left: 116, bottom: 216 });
  });

  it('keeps a dragged launcher on screen', () => {
    const { ui } = setupUi();
    const launcher = q(ui, '.launcher');
    pointer(launcher, 'pointerdown', 300, 700);
    pointer(launcher, 'pointermove', 5000, 5000);
    pointer(launcher, 'pointerup', 5000, 5000);
    const r = launcher.getBoundingClientRect();
    expect(r.right).toBeLessThanOrEqual(window.innerWidth);
    expect(r.bottom).toBeLessThanOrEqual(window.innerHeight);
  });

  it('resizes the sheet from the grabber and remembers the size', () => {
    const { ui, fake } = setupUi();
    ui.open();
    const sheet = q(ui, '.sheet');
    const start = sheet.getBoundingClientRect().height;
    expect(Math.round(start)).toBe(Math.round(window.innerHeight * 0.5));
    const grabber = q(ui, '.grabber');
    pointer(grabber, 'pointerdown', 100, 400);
    pointer(grabber, 'pointermove', 100, 300);
    pointer(grabber, 'pointerup', 100, 300);
    expect(sheet.getBoundingClientRect().height).toBeCloseTo(start + 100, 0);
    expect(Number(fake.storage.getItem('onthego:wrapper:height'))).toBeCloseTo((start + 100) / window.innerHeight, 2);
    pointer(grabber, 'pointerdown', 100, 300);
    pointer(grabber, 'pointermove', 100, 5000);
    pointer(grabber, 'pointercancel', 100, 5000);
    expect(sheet.getBoundingClientRect().height).toBeCloseTo(160, 0);
  });

  it('restores a saved height', () => {
    const { ui } = setupUi({ before: (otg) => otg.settings('wrapper').set('height', 0.25) });
    ui.open();
    expect(q(ui, '.sheet').getBoundingClientRect().height).toBeCloseTo(window.innerHeight * 0.25, 0);
  });
});

describe('on-screen keyboard', () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).visualViewport;
  });

  it('lifts the sheet above the keyboard only while one of its own fields has focus', () => {
    const vv = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    const { ui, otg } = setupUi();
    otg.register(tool('a', { mount: (el: HTMLElement) => { el.appendChild(document.createElement('input')); } }));
    ui.open();
    const sheet = q(ui, '.sheet');
    expect(sheet.style.bottom).toBe('');
    // Without focus in the sheet, a smaller visual viewport (page zoom, the
    // page's own keyboard, toolbars) leaves the sheet where CSS put it.
    vv.height = window.innerHeight - 300;
    vv.dispatchEvent(new Event('resize'));
    expect(sheet.style.bottom).toBe('');
    const input = q(ui, '.panel input') as HTMLInputElement;
    input.focus();
    expect(sheet.style.bottom).toBe('300px');
    expect(parseFloat(sheet.style.height)).toBeLessThanOrEqual(vv.height - 8);
    vv.offsetTop = 50;
    vv.dispatchEvent(new Event('scroll'));
    expect(sheet.style.bottom).toBe('250px');
    input.blur();
    expect(sheet.style.bottom).toBe('');
    expect(sheet.style.height).toContain('dvh');
  });
});

describe('pinning', () => {
  it('sizes the sheet with CSS so it follows the viewport without script', () => {
    const { ui } = setupUi();
    ui.open();
    const sheet = q(ui, '.sheet');
    expect(sheet.style.height).toContain('50dvh');
    expect(sheet.style.bottom).toBe('');
    expect(Math.round(sheet.getBoundingClientRect().bottom)).toBe(window.innerHeight);
  });

  it('gives the resize handle a tall touch target that reaches above the sheet', () => {
    const { ui } = setupUi();
    ui.open();
    const grabber = q(ui, '.grabber');
    const before = getComputedStyle(grabber, '::before');
    expect(grabber.getBoundingClientRect().height).toBeGreaterThanOrEqual(26);
    expect(parseFloat(before.top)).toBeLessThanOrEqual(-18);
    expect(grabber.getBoundingClientRect().width).toBe(q(ui, '.sheet').getBoundingClientRect().width);
    pointer(grabber, 'pointerdown', 100, 400);
    expect(grabber.classList.contains('dragging')).toBe(true);
    pointer(grabber, 'pointerup', 100, 400);
    expect(grabber.classList.contains('dragging')).toBe(false);
  });
});

describe('room for the page', () => {
  const pad = () => parseFloat(getComputedStyle(document.documentElement).paddingBottom);
  const own = () => document.querySelector('style[data-onthego="page-space"]') as HTMLStyleElement | null;

  afterEach(() => {
    document.documentElement.style.paddingBottom = '';
    document.getElementById('tall-page')?.remove();
    window.scrollTo(0, 0);
  });

  it('lets the page scroll its end into view above the open sheet, like docked DevTools', () => {
    const tall = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'tall-page' }));
    tall.style.height = '3000px';
    const { ui } = setupUi();
    expect(own()).toBeNull(); // nothing is added to the page until the sheet first opens
    ui.open();
    const sheet = q(ui, '.sheet');
    const height = sheet.getBoundingClientRect().height;
    expect(pad()).toBeCloseTo(height, 0);
    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(tall.getBoundingClientRect().bottom).toBeLessThanOrEqual(sheet.getBoundingClientRect().top + 1);

    // It follows the sheet's height while dragging.
    const grabber = q(ui, '.grabber');
    pointer(grabber, 'pointerdown', 100, 400);
    pointer(grabber, 'pointermove', 100, 300);
    expect(pad()).toBeCloseTo(height + 100, 0);
    pointer(grabber, 'pointerup', 100, 300);

    ui.close();
    expect(pad()).toBe(0);
    expect(own()?.getAttribute('data-onthego')).toBe('page-space');
    ui.destroy();
    expect(own()).toBeNull();
  });

  it("adds to the page's own bottom padding, and comes back if the page removes it", () => {
    document.documentElement.style.paddingBottom = '20px';
    const { ui } = setupUi();
    ui.open();
    const height = q(ui, '.sheet').getBoundingClientRect().height;
    expect(pad()).toBeCloseTo(height + 20, 0);
    own()?.remove();
    expect(pad()).toBe(20);
    window.dispatchEvent(new Event('resize'));
    expect(pad()).toBeCloseTo(height + 20, 0);
    ui.close();
    expect(pad()).toBe(20);
  });

  it("is OnTheGo's own node, so the page's DOM views leave it out", () => {
    const { ui } = setupUi();
    ui.open();
    expect(ui.isOwn(own())).toBe(true);
  });
});

describe('helpers for tools', () => {
  it('adds each stylesheet once', () => {
    const { ui } = setupUi();
    const count = () => ui.root.querySelectorAll('style').length;
    const before = count();
    ui.addStyle('.x { color: red }', 'tool:x');
    ui.addStyle('.x { color: blue }', 'tool:x');
    ui.addStyle('.y { color: red }');
    ui.addStyle('.y { color: red }');
    expect(count()).toBe(before + 2);
  });

  it('adds layers beneath the launcher and panel', () => {
    const { ui } = setupUi();
    const layer = ui.addLayer();
    expect(layer.nextElementSibling).toBe(q(ui, '.launcher'));
    expect(getComputedStyle(layer).pointerEvents).toBe('none');
  });

  it('reports the area the panel leaves visible', () => {
    const { ui } = setupUi();
    expect(ui.visibleArea()).toEqual({ top: 0, bottom: window.innerHeight });
    ui.open();
    expect(ui.visibleArea().bottom).toBeCloseTo(q(ui, '.sheet').getBoundingClientRect().top, 0);
  });

  it("recognises OnTheGo's own nodes", () => {
    const { ui } = setupUi();
    const marked = document.createElement('script');
    marked.setAttribute('data-onthego', 'x');
    expect(ui.isOwn(ui.host)).toBe(true);
    expect(ui.isOwn(q(ui, '.launcher'))).toBe(true);
    expect(ui.isOwn(ui.addLayer())).toBe(true);
    expect(ui.isOwn(marked)).toBe(true);
    expect(ui.isOwn(document.body)).toBe(false);
    expect(ui.isOwn(document.createTextNode('x'))).toBe(false);
    expect(ui.isOwn(null)).toBe(false);
    expect(ui.isOwn('string')).toBe(false);
  });

  it('wires inspected elements to the elements tool once it is registered', () => {
    const { ui, otg } = setupUi();
    const el = document.body.appendChild(document.createElement('section'));
    expect(ui.inspect(el).querySelector('.i-reveal')).toBeNull();
    otg.register({ id: 'elements' });
    const selected = vi.fn();
    otg.events.on('elements:select', selected);
    (ui.inspect(el).querySelector('.i-reveal') as HTMLElement).click();
    expect(selected).toHaveBeenCalledWith(el);
    el.remove();
  });

  it('exposes the DOM builder', () => {
    const { ui } = setupUi();
    expect(ui.h('b', null, 'x').outerHTML).toBe('<b>x</b>');
  });
});
