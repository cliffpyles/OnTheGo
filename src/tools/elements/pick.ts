/**
 * Pick mode: while active, taps and clicks on the page choose an element
 * instead of reaching the page. OnTheGo's own UI keeps working.
 */

/** The page element at a point, looking inside open shadow roots and skipping OnTheGo's UI. */
export function elementAt(doc: Document, x: number, y: number, isOwn: (node: unknown) => boolean): Element | null {
  let el = doc.elementFromPoint(x, y);
  if (!el || isOwn(el)) return null;
  while (el.shadowRoot) {
    const inner: Element | null = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  return el;
}

export interface Picker {
  start(): void;
  stop(): void;
  readonly active: boolean;
  /** The element under the finger or mouse while picking. */
  readonly hover: Element | null;
}

export interface PickerOptions {
  win?: Window;
  isOwn(node: unknown): boolean;
  /** Called with the chosen element (or null for empty space) after pick mode ends. */
  onPick(el: Element | null): void;
  /** Called whenever pick mode starts or stops. */
  onChange?(active: boolean): void;
  /** Called when the element under the finger or mouse changes while picking. */
  onHover?(el: Element | null): void;
}

const LISTEN = { capture: true, passive: false } as const;

export function createPicker({ win = window, isOwn, onPick, onChange, onHover }: PickerOptions): Picker {
  let active = false;
  let hover: Element | null = null;
  const at = (x: number, y: number) => elementAt(win.document, x, y, isOwn);

  function block(event: Event): void {
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  function setHover(el: Element | null): void {
    if (el === hover) return;
    hover = el;
    onHover?.(el);
  }

  function track(event: Event): void {
    const t = (event as TouchEvent).touches[0];
    if (t) setHover(at(t.clientX, t.clientY));
  }

  function finish(el: Element | null): void {
    stop();
    onPick(el);
  }

  const handlers: Record<string, (event: Event) => void> = {
    touchstart: track,
    touchmove: track,
    touchend: () => finish(hover),
    touchcancel: () => {},
    mousemove: (event) => {
      const e = event as MouseEvent;
      setHover(at(e.clientX, e.clientY));
    },
    click: (event) => {
      const e = event as MouseEvent;
      finish(at(e.clientX, e.clientY));
    },
    pointerdown: () => {},
    pointerup: () => {},
    mousedown: () => {},
    mouseup: () => {}
  };
  // Everything but mouse movement is kept from the page.
  const passThrough = new Set(['mousemove']);

  function listener(event: Event): void {
    if (event.type === 'keydown') {
      if ((event as KeyboardEvent).key === 'Escape') stop();
      return;
    }
    if (isOwn(event.target)) return;
    if (!passThrough.has(event.type)) block(event);
    handlers[event.type]?.(event);
  }
  const types = [...Object.keys(handlers), 'keydown'];

  function start(): void {
    if (active) return;
    active = true;
    hover = null;
    for (const type of types) win.addEventListener(type, listener, LISTEN);
    onChange?.(true);
  }

  function stop(): void {
    if (!active) return;
    active = false;
    hover = null;
    for (const type of types) win.removeEventListener(type, listener, LISTEN);
    onChange?.(false);
  }

  return {
    start,
    stop,
    get active() {
      return active;
    },
    get hover() {
      return hover;
    }
  };
}
