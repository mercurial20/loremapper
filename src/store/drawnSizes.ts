import type { DrawnDoc } from '../model/drawn/types';

/*
 * How large the hand draws. A brush, a mountain, a name are so many metres of the map, and stay
 * so however near one comes: what was drawn once can be drawn on at another scale. Only what the
 * view cannot hold gives way: a brush broader than the screen would repaint all that is seen at
 * a touch, and one smaller than a pixel would be lost. Then the hand takes the nearest size the
 * view shows whole, and comes back to the size asked for as soon as there is room for it.
 */

/** The sizes of the hand, metres: the brush's radius, the height of mountains, drawings and letters, the breadth of a slope. */
export interface HandSizes {
  brushM: number;
  mountainM: number;
  stampM: number;
  labelM: number;
  slopeM: number;
}
export type HandSize = keyof HandSizes;

/** The least of each on the screen, css pixels, and the greatest, as a share of the view's shorter side. */
const HELD: Record<HandSize, [leastPx: number, most: number]> = {
  brushM: [2, 0.2],
  mountainM: [8, 0.4],
  stampM: [6, 0.6],
  labelM: [8, 0.2],
  slopeM: [5, 0.3],
};

/** What the sizes are told by: the hand, metres to a css pixel, the view's shorter side. */
interface Seen {
  hand: HandSizes;
  mpp: number;
  viewPx: number;
}

/** The least and the greatest the view allows now, metres. */
export function sizeLimits(s: Pick<Seen, 'mpp' | 'viewPx'>, key: HandSize): [least: number, most: number] {
  const [leastPx, most] = HELD[key];
  return [leastPx * s.mpp, Math.max(leastPx * 2, s.viewPx * most) * s.mpp];
}

/** A size of the hand as it is in this view, metres. */
export function sizeNow(s: Seen, key: HandSize): number {
  const [least, most] = sizeLimits(s, key);
  return Math.min(most, Math.max(least, s.hand[key]));
}

/** A river's breadth at its mouth where none is asked for: told by the map's own breadth, so a continent has great rivers and a valley a brook. Whatever the view. */
export const riverDefault = (d: DrawnDoc) => Math.min(1500, Math.max(3, Math.max(d.w, d.h) / 1500));

/** The sizes a map is begun with, told by its breadth. */
export function sizesFor(d: DrawnDoc): HandSizes {
  const w = Math.max(d.w, d.h);
  return { brushM: w / 32, mountainM: w / 22, stampM: w / 24, labelM: w / 46, slopeM: w / 110 };
}
