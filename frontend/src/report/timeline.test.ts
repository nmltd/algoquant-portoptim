import {describe, expect, it} from 'vitest';
import {moveWindow, PLOT_LEFT, PLOT_WIDTH, pointAt} from './timeline';

describe('moveWindow', () => {
  it('zooms in around the centre of the full series', () => {
    expect(moveWindow({start: 0, size: 90}, 'in', 90)).toEqual({start: 15, size: 60});
  });

  it('never zooms in below ten points, or the whole series if shorter', () => {
    expect(moveWindow({start: 0, size: 12}, 'in', 100).size).toBe(10);
    expect(moveWindow({start: 0, size: 6}, 'in', 6)).toEqual({start: 0, size: 6});
  });

  it('pans by a third of the window and stops at either end', () => {
    expect(moveWindow({start: 30, size: 30}, 'left', 90)).toEqual({start: 20, size: 30});
    expect(moveWindow({start: 5, size: 30}, 'left', 90)).toEqual({start: 0, size: 30});
    expect(moveWindow({start: 55, size: 30}, 'right', 90)).toEqual({start: 60, size: 30});
  });

  it('zooms out no further than the whole series and resets to it', () => {
    expect(moveWindow({start: 40, size: 40}, 'out', 50)).toEqual({start: 0, size: 50});
    expect(moveWindow({start: 20, size: 10}, 'reset', 90)).toEqual({start: 0, size: 90});
  });
});

describe('pointAt', () => {
  it('maps chart x coordinates onto the nearest visible point', () => {
    expect(pointAt(0, 30)).toBe(0);
    expect(pointAt(PLOT_LEFT + PLOT_WIDTH, 30)).toBe(29);
    expect(pointAt(PLOT_LEFT + PLOT_WIDTH / 2, 31)).toBe(15);
    expect(pointAt(9999, 30)).toBe(29);
  });
});
