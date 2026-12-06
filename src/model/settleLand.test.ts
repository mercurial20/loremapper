import { describe, expect, it } from 'vitest';
import { settleLand, type LandEnv, type Settled } from './settleLand';

/*
 * A land is settled as lands were: a village to some 10 km² of good land, a town to two dozen
 * villages and no two towns within a morning's walk, the town at the river, a castle on a
 * height, a monastery apart, lone farms where the land is poor.
 */

const s = { mx: 250, my: 250 };
/** A land of so many km a side, its corner at 100, 100. */
function env(km: number, over: Partial<LandEnv> = {}): LandEnv {
  return { frame: { x: 100, y: 100, w: (km * 1000) / s.mx, h: (km * 1000) / s.my }, scale: s, heightAt: () => 100, waterAt: () => 'dry', biomeAt: () => 'grass', rivers: [], there: [], kept: [], marks: [], seed: 'a', ...over };
}
/** Kilometres east and south of the land's corner. */
const at = (p: { x: number; y: number }): [number, number] => [((p.x - 100) * s.mx) / 1000, ((p.y - 100) * s.my) / 1000];
const apart = (a: Settled, b: Settled) => Math.hypot(at(a)[0] - at(b)[0], at(a)[1] - at(b)[1]);
const of = (all: Settled[], kind: Settled['kind']) => all.filter((o) => o.kind === kind);
/** A river from west to east across the middle of a land of `km`. */
const river = (km: number) => ({ id: 'r', halfM: 12, pts: Array.from({ length: 400 }, (_, i): [number, number] => [100 + (i / 399) * km * 4, 100 + km * 2]) });

describe('a land settled', () => {
  it('is given a village to some 10 km² of good land, a town to two dozen villages, a castle and a monastery', () => {
    for (const seed of ['a', 'b', 'c']) {
      const plan = settleLand(env(30, { seed, rivers: [river(30)] }));
      const all = plan.settled;
      expect(plan.landKm2).toBeGreaterThan(880);
      // (900 km² of grass, some of it by the river: 70 to 110 villages)
      expect(of(all, 'village').length).toBeGreaterThan(60);
      expect(of(all, 'village').length).toBeLessThan(115);
      expect(of(all, 'town').length).toBeGreaterThanOrEqual(3);
      expect(of(all, 'town').length).toBeLessThanOrEqual(5);
      expect(of(all, 'castle').length).toBeGreaterThanOrEqual(4);
      expect(of(all, 'monastery').length).toBeGreaterThanOrEqual(2);
      // (good land throughout: village country, no lone farms)
      expect(of(all, 'farm').length).toBe(0);
      // (the chief town is a city, and one only)
      expect(all.filter((o) => o.great).length).toBe(1);
      expect(all[0]).toMatchObject({ kind: 'town', great: true });
      // (towns a morning's walk apart; and by the river)
      const towns = of(all, 'town');
      for (const a of towns) for (const b of towns) if (a !== b) expect(apart(a, b)).toBeGreaterThan(10.9);
      expect(towns.filter((t) => Math.abs(at(t)[1] - 15) < 1.2).length).toBeGreaterThanOrEqual(2);
      expect(Math.abs(at(all[0])[1] - 15)).toBeLessThan(1.2);
      // (a monastery hours from a town)
      for (const m of of(all, 'monastery')) for (const t of towns) expect(apart(m, t)).toBeGreaterThan(3.9);
    }
  });

  it('gives each a place of its own: no two overlap, none leaves the land', () => {
    const all = settleLand(env(24, { rivers: [river(24)] }), 'dense').settled;
    expect(all.length).toBeGreaterThan(60);
    for (const a of all) {
      const [x, y] = at(a);
      expect(Math.min(x, y, 24 - x, 24 - y)).toBeGreaterThan(a.placeKm / 2);
      for (const b of all) if (a !== b) expect(Math.max(Math.abs(at(a)[0] - at(b)[0]), Math.abs(at(a)[1] - at(b)[1]))).toBeGreaterThan((a.placeKm + b.placeKm) / 2 + 0.3);
    }
  });

  it('is settled thinly or thickly as asked', () => {
    const count = (d: 'sparse' | 'usual' | 'dense') => of(settleLand(env(20), d).settled, 'village').length;
    expect(count('sparse')).toBeLessThan(count('usual') * 0.7);
    expect(count('dense')).toBeGreaterThan(count('usual') * 1.25);
  });

  it('keeps off water and steep ground, and leaves poor land to lone farms', () => {
    // (the west a sea, the east a forest, a steep ridge between the two halves of the middle)
    const e = env(30, {
      waterAt: (x) => (x < 100 + 8 * 4 ? 'still' : 'dry'),
      biomeAt: (x) => (x > 100 + 20 * 4 ? 'forest' : 'grass'),
      heightAt: (x) => 100 + Math.max(0, 600 - Math.abs((x - 100) / 4 - 14.5) * 1500),
    });
    const all = settleLand(e).settled;
    for (const o of all) {
      expect(at(o)[0]).toBeGreaterThan(8);
      // (not on the ridge's sides)
      expect(Math.abs(at(o)[0] - 14.5)).toBeGreaterThan(0.3);
    }
    const farms = of(all, 'farm');
    expect(farms.length).toBeGreaterThan(8);
    expect(farms.filter((o) => at(o)[0] > 20).length).toBeGreaterThan(farms.length * 0.7);
    // (villages are thinner in the forest than on the grass: by the square kilometre)
    const grass = of(all, 'village').filter((o) => at(o)[0] < 14).length / (6 * 30);
    const forest = of(all, 'village').filter((o) => at(o)[0] > 20).length / (10 * 30);
    expect(forest).toBeLessThan(grass * 0.75);
    // (a town by the sea)
    expect(of(all, 'town').some((t) => at(t)[0] < 11.5)).toBe(true);
  });

  it('sets a castle on a height', () => {
    // (a hill of 60 m some 6 km from the middle)
    const hill = (x: number, y: number) => 100 + 60 * Math.exp(-((((x - 100) / 4 - 16) ** 2 + ((y - 100) / 4 - 9) ** 2) / 1.2));
    const all = settleLand(env(22, { heightAt: hill, rivers: [river(22)] })).settled;
    expect(of(all, 'castle').some((c) => Math.hypot(at(c)[0] - 16, at(c)[1] - 9) < 1.2)).toBe(true);
  });

  it('builds what the map marks where it is marked, and counts what stands already', () => {
    const marks = [{ id: 'm1', x: 100 + 6 * 4, y: 100 + 6 * 4, kind: 'town' as const, name: 'Oakham', great: true }];
    const all = settleLand(env(30, { marks, rivers: [river(30)] })).settled;
    expect(all[0]).toMatchObject({ kind: 'town', name: 'Oakham', mark: 'm1', great: true, placeKm: 5 });
    expect(at(all[0])).toEqual([6, 6]);
    // (a mark set on the water is left a mark)
    const wet = settleLand(env(30, { marks, waterAt: (x, y) => (Math.hypot(x - marks[0].x, y - marks[0].y) < 6 ? 'still' : 'dry') })).settled;
    expect(wet.some((o) => o.mark)).toBe(false);
    // (a town that stands: none beside it, and its villages are not made twice)
    const there = [{ x: 100 + 15 * 4, y: 100 + 15 * 4, kind: 'town' as const, placeKm: 3 }, ...Array.from({ length: 30 }, (_, i) => ({ x: 100 + (3 + (i % 6) * 4.6) * 4, y: 100 + (3 + Math.floor(i / 6) * 5.5) * 4, kind: 'village' as const, placeKm: 2 })), ...[5, 12, 19, 26, 9, 22].map((k, i) => ({ x: 100 + k * 4, y: 100 + (i < 4 ? 27 : 1.5) * 4, kind: 'castle' as const, placeKm: 2 }))];
    const more = settleLand(env(30, { there })).settled;
    for (const t of of(more, 'town')) expect(Math.hypot(at(t)[0] - 15, at(t)[1] - 15)).toBeGreaterThan(10.9);
    expect(of(more, 'village').length).toBeLessThan(of(settleLand(env(30)).settled, 'village').length - 20);
    // (and it has its castles)
    expect(of(more, 'castle').length).toBe(0);
    // (and nothing is set into a place kept already)
    const kept = [{ x: 100, y: 100, w: 15 * 4, h: 30 * 4 }];
    for (const o of settleLand(env(30, { kept })).settled) expect(at(o)[0]).toBeGreaterThan(15);
  });

  it('gives a small land a village or two and no town, and water or ice nothing', () => {
    const small = settleLand(env(5)).settled;
    expect(small.length).toBeGreaterThan(0);
    expect(of(small, 'town').length).toBe(0);
    expect(settleLand(env(20, { waterAt: () => 'still' })).settled).toEqual([]);
    expect(settleLand(env(20, { biomeAt: () => 'snow' })).settled).toEqual([]);
  });
});
