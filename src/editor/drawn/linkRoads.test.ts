import { describe, expect, it } from 'vitest';
import { emptyDrawn, PLAIN_WISH, type DrawnDoc, type DrawnLine, type DrawnPlace, type Plan, type Settled } from '../../model/drawn/types';
import { withLinks } from './linkRoads';

const house = (id: string, x: number, y: number) => ({ id, x, y, w: 8, d: 6, rot: 0, storeys: 1, roof: 'gable' }) as unknown as DrawnPlace['buildings'][number];
const place = (id: string, x: number, more: Partial<DrawnPlace> = {}): DrawnPlace => ({ ...PLAIN_WISH, id, x: x - 300, y: 4700, w: 600, h: 600, name: id, buildings: [], plots: [], settled: [], ...more });
const village = (id: string, at?: [number, number]): Settled => ({ ...PLAIN_WISH, what: 'village', id, seed: 1, ...(at ? { at } : {}) });
const street = (id: string, x: number): DrawnLine => ({ id, kind: 'road', pts: [[x - 120, 5000], [x + 120, 5000]], width: 5, wind: 0, main: true, place: 'here' });
const planAt = (one: Settled, x: number): Plan => ({
  place: { ...place('here', x), settled: [one], buildings: [0, 1, 2, 3].map((k) => house(`${one.id}.h${k}`, x - 60 + 40 * k, 5020)) },
  one,
  streets: [street('s', x)],
});
const map = (places: DrawnPlace[], lines: DrawnLine[] = []): DrawnDoc => ({
  ...emptyDrawn('map', 30000, 10000, 'land'),
  places: Object.fromEntries(places.map((p) => [p.id, p])),
  lines: Object.fromEntries(lines.map((l) => [l.id, l])),
});
const pending = { pending: true, seed: 3, role: 'farming', resource: 'grain', people: 300, showAt: 300 } as DrawnPlace['settlement'];

describe('a drawn settlement joined by road to its neighbours', () => {
  it('leads a road to a settlement the map was generated with, not yet built', () => {
    const doc = map([place('far', 7000, { what: 'village', settlement: pending })]);
    const linked = withLinks(doc, planAt(village('v', [4000, 5000]), 4000));
    expect(linked.roads?.some((l) => l.link)).toBe(true);
  });

  it('joins a settlement whose ground was drawn by hand, and leads roads to one', () => {
    const built = place('far', 7000, { settled: [village('w')], buildings: [0, 1, 2].map((k) => house(`w.h${k}`, 6960 + 40 * k, 5020)) });
    const linked = withLinks(map([built]), planAt(village('v'), 4000));
    expect(linked.roads?.some((l) => l.link)).toBe(true);
  });

  it('keeps to a straight road the map has between its far points, not beside it', () => {
    const highway: DrawnLine = { id: 'old', kind: 'road', pts: [[0, 5000], [30000, 5000]], width: 7, wind: 0, sharp: true, rank: 'road' };
    const doc = map([place('far', 7000, { what: 'village', settlement: pending })], [highway]);
    const linked = withLinks(doc, planAt(village('v', [4000, 5000]), 4000));
    const made = (linked.roads ?? []).filter((l) => l.link && l.id !== 'old');
    // (the way is all along the road: no new road beside it)
    expect(made.flatMap((l) => l.pts).filter(([, y]) => Math.abs(y - 5000) < 60 && Math.abs(y - 5000) > 0.5)).toEqual([]);
  });

  it('leads a road from a settlement to a road that passes some way off, not taking it as joined', () => {
    const passing: DrawnLine = { id: 'old', kind: 'road', pts: [[0, 5150], [30000, 5150]], width: 5, wind: 0, sharp: true, rank: 'road' };
    const doc = map([place('far', 7000, { what: 'village', settlement: pending, y: 4850 })], [passing]);
    const linked = withLinks(doc, planAt(village('v', [4000, 5000]), 4000));
    const made = (linked.roads ?? []).filter((l) => l.link && l.id !== 'old');
    expect(made.some((l) => l.pts.some(([, y]) => y < 5060) && l.pts.some(([, y]) => y > 5120))).toBe(true);
  });
});
