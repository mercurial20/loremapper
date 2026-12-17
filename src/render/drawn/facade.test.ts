import { describe, expect, it } from 'vitest';
import { STOREY_M } from '../../model/buildings';
import { facade } from './facade';
import { courses } from './masonry';
import { DRAWN_STYLES } from './styles';

const style = DRAWN_STYLES.chronicle;

/** Record the marks in wall coordinates, before the view's projection. */
function pen() {
  const lines: number[][] = [];
  const fills: number[][] = [];
  const skip = () => {};
  const point = (x: number, y: number) => lines.push([x, y]);
  const ctx = {
    save: skip, restore: skip, transform: skip, beginPath: skip, stroke: skip, fill: skip,
    moveTo: point, lineTo: point, strokeRect: skip, arc: skip,
    fillRect: (...rect: number[]) => fills.push(rect),
  } as unknown as OffscreenCanvasRenderingContext2D;
  return { ctx, lines, fills };
}

describe('a drawn facade', () => {
  it('keeps the shoring of a stilt house clear of windows, doors and timbers', () => {
    const { ctx, fills, lines } = pen();
    const view = { ppm: 20, u: 1, style, x0: 0, y0: 0, rise: 0.75 };
    facade(ctx, view, { a: [180, 0], c: [0, 0], light: 1, side: 2 }, {
      kind: 'house-stilts', main: true, cover: 'thatch', color: style.walls.light,
      height: STOREY_M * 2, storeys: 2, stilt: true, stone: false, round: false, passage: false, defended: false,
    });
    expect(fills.length).toBeGreaterThan(0);
    for (const [, z] of [...fills, ...lines]) expect(z).toBeGreaterThanOrEqual(STOREY_M);
  });

  it.each([true, false])('keeps joints in place at different scales and omits them from afar (brick %s)', (brick) => {
    const marks = (px: number) => {
      const { ctx, fills, lines } = pen();
      courses(ctx, style, 13.3, 6, px, brick);
      return [...fills, ...lines];
    };
    expect(marks(1)).toEqual([]);
    expect(marks(16).length).toBeGreaterThan(0);
    expect(marks(16)).toEqual(marks(47));
    for (const [x, y, w = 0, h = 0] of marks(16)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(13.3);
      expect(y + h).toBeLessThanOrEqual(6);
    }
  });
});
