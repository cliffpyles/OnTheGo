import { fullRange, MIN_SPAN, niceStep, overlaps, packLanes, tickLabel, tickTimes } from '../../../src/tools/network/timeline.ts';

describe('timeline helpers', () => {
  it('picks round tick steps', () => {
    expect(niceStep(1000, 5)).toBe(200);
    expect(niceStep(1000, 4)).toBe(500);
    expect(niceStep(7000, 3)).toBe(5000);
    expect(niceStep(950, 1)).toBe(1000);
    expect(niceStep(90, 10)).toBe(10);
  });

  it('lists ticks across a range and labels them', () => {
    expect(tickTimes({ start: 0, end: 1000 }, 360)).toEqual({ step: 200, times: [0, 200, 400, 600, 800, 1000] });
    expect(tickTimes({ start: -2500, end: 2500 }, 300).times).toEqual([-2000, 0, 2000]);
    expect(tickTimes({ start: 0, end: 0 }, 300)).toEqual({ step: 0, times: [] });
    expect(tickTimes({ start: 0, end: 10 }, 0).times).toEqual([]);
    expect(tickLabel(200, 200)).toBe('200 ms');
    expect(tickLabel(1500, 500)).toBe('1500 ms');
    expect(tickLabel(2500, 1000)).toBe('2.5 s');
    expect(tickLabel(2000, 1000)).toBe('2 s');
    expect(tickLabel(-3000, 1000)).toBe('−3 s');
  });

  it('packs bars into lanes so they do not overlap', () => {
    expect(packLanes([{ start: 0, end: 10 }, { start: 5, end: 8 }, { start: 10, end: 12 }, { start: 6, end: 20 }], 3)).toEqual([0, 1, 0, 2]);
    // With no free lane, the one that frees up first.
    expect(packLanes([{ start: 0, end: 10 }, { start: 1, end: 5 }, { start: 2, end: 3 }], 2)).toEqual([0, 1, 1]);
    expect(packLanes([], 3)).toEqual([]);
  });

  it('spans the page from its start to just past the last request', () => {
    expect(fullRange([])).toEqual({ start: 0, end: MIN_SPAN * 1.03 });
    expect(fullRange([{ start: 100, end: 4000 }])).toEqual({ start: 0, end: 4120 });
    expect(fullRange([{ start: -1000, end: 500 }]).start).toBe(-1000);
    expect(overlaps({ start: 0, end: 10 }, { start: 10, end: 20 })).toBe(true);
    expect(overlaps({ start: 0, end: 10 }, { start: 11, end: 20 })).toBe(false);
  });
});
