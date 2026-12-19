import { createTimeline, MIN_SPAN, TIMELINE_HEIGHT, type Range, type Span } from '../../src/tools/network/timeline.ts';
import { pointer } from '../helpers/setup-ui.ts';

const added: HTMLElement[] = [];
afterEach(() => {
  while (added.length) added.pop()?.remove();
});

function mount() {
  const onRange = vi.fn<(range: Range | null) => void>();
  const timeline = createTimeline({ onRange });
  const host = document.createElement('div');
  host.style.cssText = 'position: absolute; left: 0; top: 0; width: 400px; --border: rgb(1, 2, 3);';
  timeline.root.style.cssText = `position: relative; height: ${TIMELINE_HEIGHT}px;`;
  host.appendChild(timeline.root);
  document.body.appendChild(host);
  added.push(host);
  const box = () => timeline.root.getBoundingClientRect();
  // x for a time on a 0–1000 ms axis
  const at = (t: number) => box().left + (t / 1000) * box().width;
  const drag = (from: number, to: number, end = 'pointerup') => {
    pointer(timeline.root, 'pointerdown', at(from), 30);
    pointer(timeline.root, 'pointermove', at(from) + 1, 30);
    pointer(timeline.root, 'pointermove', at(to), 30);
    pointer(timeline.root, end, at(to), 30);
  };
  const spans: Span[] = [
    { start: 0, headers: 50, end: 100, category: 'doc', failed: false },
    { start: 200, end: 300, category: 'js', failed: false },
    { start: 250, headers: 260, end: 700, category: 'fetch', failed: true }
  ];
  timeline.draw(spans, { start: 0, end: 1000 }, [{ time: 400, color: '#00f', label: 'DOMContentLoaded' }]);
  return { timeline, onRange, at, drag, sel: timeline.root.querySelector('.net-tl-sel') as HTMLElement };
}

describe('timeline', () => {
  it('draws bars on a labelled axis', () => {
    const { timeline } = mount();
    const canvas = timeline.root.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.width).toBe(Math.round(400 * devicePixelRatio));
    const labels = Array.from(timeline.root.querySelectorAll('.net-tl-label')).map((l) => l.textContent);
    expect(labels[0]).toBe('0 ms');
    expect(labels).toContain('1000 ms');
    // A bar was painted in the first lane, under the labels.
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const pixel = ctx.getImageData(Math.round(20 * devicePixelRatio), Math.round(17 * devicePixelRatio), 1, 1).data;
    expect(pixel[3]).toBeGreaterThan(0);
    expect((timeline.root.querySelector('.net-tl-sel') as HTMLElement).hidden).toBe(true);
    expect(MIN_SPAN).toBe(1000);
  });

  it('chooses a range by dragging, moves and resizes it, and clears it with a tap outside', () => {
    const { timeline, onRange, at, drag, sel } = mount();
    drag(600, 200);
    const chosen = timeline.range() as Range;
    expect(chosen.start).toBeCloseTo(200, -1);
    expect(chosen.end).toBeCloseTo(600, -1);
    expect(onRange).toHaveBeenLastCalledWith(chosen);
    expect(sel.hidden).toBe(false);
    expect(parseFloat(sel.style.left)).toBeCloseTo(20, 0);
    expect(parseFloat(sel.style.width)).toBeCloseTo(40, 0);

    // Move: drag from inside the range.
    drag(400, 500);
    expect((timeline.range() as Range).start).toBeCloseTo(300, -1);
    expect((timeline.range() as Range).end).toBeCloseTo(700, -1);
    // It can't move past the end of the axis.
    drag(500, 990);
    expect((timeline.range() as Range).end).toBeCloseTo(1000, 0);
    drag(800, 100);
    expect((timeline.range() as Range).start).toBeCloseTo(0, 0);

    // Resize from either edge.
    timeline.setRange({ start: 300, end: 700 });
    drag(300, 100, 'pointercancel');
    expect((timeline.range() as Range).start).toBeCloseTo(100, -1);
    drag(700, 900);
    expect((timeline.range() as Range).end).toBeCloseTo(900, -1);
    // An edge can't cross the other one.
    drag(900, 0);
    expect((timeline.range() as Range).end - (timeline.range() as Range).start).toBeGreaterThan(0);

    // A tap inside keeps it; a tap outside clears it.
    timeline.setRange({ start: 300, end: 700 });
    pointer(timeline.root, 'pointerdown', at(500), 30);
    pointer(timeline.root, 'pointerup', at(500), 30);
    expect(timeline.range()).not.toBeNull();
    pointer(timeline.root, 'pointerdown', at(950), 30);
    pointer(timeline.root, 'pointerup', at(950), 30);
    expect(timeline.range()).toBeNull();
    expect(onRange).toHaveBeenLastCalledWith(null);
    expect(sel.hidden).toBe(true);
    // Other buttons do nothing; a tiny drag is a tap.
    pointer(timeline.root, 'pointerdown', at(100), 30, { button: 2 });
    drag(100, 100);
    expect(timeline.range()).toBeNull();
  });

  it('keeps a range at least a few pixels wide', () => {
    const { timeline, at } = mount();
    pointer(timeline.root, 'pointerdown', at(500), 30);
    pointer(timeline.root, 'pointermove', at(500) + 5, 30);
    pointer(timeline.root, 'pointermove', at(500) + 0.5, 30);
    pointer(timeline.root, 'pointerup', at(500), 30);
    const range = timeline.range() as Range;
    expect(range.end - range.start).toBeCloseTo(20, 0);
  });
});
