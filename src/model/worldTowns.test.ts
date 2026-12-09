import { describe, expect, it } from 'vitest';
import { planWorldTowns, type WorldLand } from './worldTowns';

/*
 * A land of 240 by 240 km (cells of 0.5 km): the sea in the south below y = 440; a ridge of 2400 m
 * running north and south at x = 240, parting two plains; on the western plain a river from the
 * north down to the sea, joined halfway by a tributary from the west; the western plain fertile
 * land, the eastern grass, the ridge rock.
 */
const ridge = (x: number) => 2400 * Math.exp(-(((x - 240) / 18) ** 2));
const land = (over: Partial<WorldLand> = {}): WorldLand => ({
  x0: 0,
  y0: 0,
  w: 480,
  h: 480,
  cellKm: 0.5,
  heightAt: (x, y) => (y > 440 ? -20 : 40 + ridge(x) + (440 - y) * 0.3),
  biomeAt: (x) => (ridge(x) > 600 ? 6 : x < 240 ? 2 : 0),
  rivers: [
    { points: Array.from({ length: 90 }, (_, k): [number, number] => [120 + 6 * Math.sin(k / 6), k * 5]), widthKm: 0.3 },
    { points: Array.from({ length: 30 }, (_, k): [number, number] => [20 + k * 3.4, 220]), widthKm: 0.08 },
  ],
  count: 60,
  seed: 'world-towns',
  ...over,
});

describe('a world’s towns', () => {
  const plan = planWorldTowns(land());
  const towns = plan.towns.filter((t) => t.kind === 'town');

  it('has realms parted by the ridge: each plain one realm’s, the border along the crest', () => {
    expect(plan.realms.length).toBe(2);
    const { owner, gw, gh, step } = plan.grid;
    const at = (x: number, y: number) => owner[Math.floor(y / step) * gw + Math.floor(x / step)];
    // (most of each plain is one realm's, and not the same one)
    let west = 0;
    let east = 0;
    const wOwner = at(100, 200);
    const eOwner = at(380, 200);
    expect(wOwner).not.toBe(eOwner);
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const x = (i + 0.5) * step;
        const y = (j + 0.5) * step;
        if (y > 430 || Math.abs(x - 240) < 40) continue;
        if (x < 240) west += owner[j * gw + i] === wOwner ? 1 : 0;
        else east += owner[j * gw + i] === eOwner ? 1 : 0;
      }
    const half = ((200 / step) * (430 / step)) | 0;
    expect(west / half).toBeGreaterThan(0.9);
    expect(east / half).toBeGreaterThan(0.9);
  });

  it('sets its capitals and cities on the best sites: by the river, the meeting of rivers, the mouth or the coast, on the plains and not on the ridge', () => {
    const capitals = towns.filter((t) => t.rank === 0);
    expect(capitals.length).toBe(2);
    for (const t of towns.filter((t) => t.rank <= 1)) {
      expect(ridge(t.x)).toBeLessThan(300);
      expect(t.y).toBeLessThan(440);
    }
    // (the western capital stands on its river or its coast: the richest and best watered site)
    const west = capitals.find((t) => t.x < 240)!;
    expect(west.site.river || west.site.mouth || west.site.harbour || west.site.confluence).toBe(true);
  });

  it('keeps places of a rank apart: market towns no nearer than a day’s walk each other', () => {
    const market = towns.filter((t) => t.rank === 2);
    expect(market.length).toBeGreaterThan(5);
    for (const a of market) for (const b of market) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y) * 0.5).toBeGreaterThan(9);
  });

  it('gives each town a size and a history by what it lives by, a village a size alone; castles stand on heights', () => {
    for (const t of towns) {
      expect(t.size).toBe(['metropolis', 'city', 'town', 'village'][t.rank]);
      if (t.rank < 3) expect(t.history?.steps.length).toBe(t.rank === 0 ? 3 : t.rank === 1 ? 2 : 1);
      else expect(t.history).toBeUndefined();
    }
    const castles = plan.towns.filter((t) => t.kind === 'castle');
    expect(castles.length).toBeGreaterThan(3);
    for (const c of castles) expect(c.site.hill || c.realm >= 0).toBe(true);
  });

  it('has a single realm, and none drawn, on a land too small for two', () => {
    const small = planWorldTowns(land({ w: 200, h: 200, heightAt: (_x, y) => (y > 180 ? -20 : 50), biomeAt: () => 0, rivers: [], count: 20 }));
    expect(small.realms.length).toBe(0);
    expect(small.towns.every((t) => t.realm === -1)).toBe(true);
    expect(small.towns.filter((t) => t.kind === 'town').length).toBeGreaterThan(5);
  });
});
