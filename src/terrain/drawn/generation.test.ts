import { describe, expect, it } from 'vitest';
import { bridgesOf } from '../../model/drawn/bridges';
import { nearestOn } from '../../model/drawn/lines';
import { emptyDrawn, PLAIN_WISH, type DrawnLine, type DrawnPlace } from '../../model/drawn/types';
import { redraw } from './layers';
import { languageOf } from './names';
import { network } from './network';
import { Channels, distance, passage, type Cut } from './passages';
import { realmsOf } from './people';
import type { Site } from './livelihood';
import { signed } from './signature';
import { sketchMap } from './sketch';
import { ERAS, profile, society, type SettlementInfo } from './society';
import type { SketchWish } from './wish';

const wish: SketchWish = { w: 120000, h: 80000, seed: 40, world: 'earth', shape: 'coast', climate: 'mild', sea: 0.5,
  rivers: 0.5, mountains: 0.5, realms: 2, towns: 0.5, names: true, detail: 'near' };
const brook: DrawnLine = { id: 'river', kind: 'river', pts: [[0, 500], [1000, 500]], width: 4, wind: 0 };
const cut: Cut = { river: brook, width: 1000, at: [500, 500], normal: [0, 1], angle: 1 };
const home: SettlementInfo = { seed: 9, role: 'market', resource: 'grain', people: 1200, showAt: 500 };

describe('journeys and settlements', () => {
  it('costs broad water, shallow fords, steep banks and technical limits before choosing a route', () => {
    for (const era of ERAS) {
      const s = society({ era });
      expect(passage(s, cut, 0, true)?.kind).toBe('ferry');
      expect(passage(s, { ...cut, width: 2 }, 0, false)?.kind).toBe(era === 'modern' ? 'timber' : 'ford');
      expect(passage(s, { ...cut, width: 12, angle: 0.1 }, 0, true)).toBeUndefined();
      expect(passage(s, cut, 0.9, true)).toBeUndefined();
    }
    expect(passage(society({ bridges: 0, ferries: 0 }), cut, 0, true)).toBeUndefined();
    expect(passage(profile('medieval'), { ...cut, width: 8 }, 0, true)?.kind).toBe('timber');
    expect(society({ era: 'maritime', roads: 0 }).roads).toBe(0);
  });

  it('takes the cheaper detour and leaves an unreachable island disconnected', () => {
    const paths: number[][] = [];
    network({ nx: 7, ny: 3, step: 100 }, [7, 11, 13], (_, k, d) => k % 7 === 5 ? Infinity : k === 9 ? 5000 : d,
      0, 42, (path) => paths.push(path));
    expect(paths).toHaveLength(1);
    expect(paths[0]).not.toContain(9);
    expect(paths[0]).not.toContain(13);
    expect(paths[0]).toContain(11);
  });

  it('cannot claim an island by crossing a diagonal gap without a sea lane', () => {
    const g = { nx: 6, ny: 4, step: 1000 };
    const level = new Float32Array(24).fill(-1);
    level[7] = level[14] = 1;
    const empty = new Float32Array(24);
    const seat: Site = { at: [1000, 1000], k: 7, weight: 1, degree: 1, wish: { what: 'town', size: 'city' }, shore: true, info: { ...home } };
    const land = { level, height: empty, ridge: empty, inland: empty, off: empty };
    const water = { lake: new Uint8Array(24), stream: empty };
    const travel = { road: new Uint8Array(24), lines: [], shipping: new Map<number, number[]>() };
    expect(realmsOf(g, wish, [seat], land, water, travel).of[14]).toBe(-1);
    travel.shipping.set(7, [14]);
    expect(realmsOf(g, wish, [seat], land, water, travel).of[14]).toBe(0);
  });

  it('only uses geographical endings with evidence, including when ordinary names run out', () => {
    const word = languageOf();
    const names = Array.from({ length: 600 }, (_, i) => word('west', { ...home, seed: i }));
    expect(new Set(names).size).toBe(names.length);
    expect(names.some((n) => /bridge|ford|haven|brook|cross/.test(n))).toBe(false);
    expect(languageOf('Алма | кент')('nomad', home)).toMatch(/^Алма.*кент$/);
  });

  it('connects populated valleys by roads with separate water crossings, and names only built bridges', () => {
    const s = sketchMap(wish);
    const doc = { ...emptyDrawn('', wish.w, wish.h, s.base), ground: s.ground, lines: Object.fromEntries(s.lines.map((l) => [l.id, l])) };
    const channels = new Channels(s.lines, wish.w, wish.h, wish.w / 360);
    const roads = s.lines.filter((l) => l.kind === 'road');
    const bridges = roads.filter((l) => l.crossing).flatMap((l) => bridgesOf(doc, l, { x0: 0, y0: 0, x1: doc.w, y1: doc.h }));
    expect(bridges.length).toBeGreaterThan(0);
    expect(bridges.every((b) => distance(b.deck[0], b.deck[b.deck.length - 1]) < 100)).toBe(true);
    for (const l of roads) if (!l.crossing) {
      for (let i = 1; i < l.pts.length; i++) expect(channels.cuts(l.pts[i - 1], l.pts[i], true)).toHaveLength(0);
    }
    for (const l of s.lines) if (l.into) {
      const at = l.pts[l.pts.length - 1];
      expect(nearestOn(doc.lines[l.into], ...at, 1, 10)?.d).toBeLessThan(1);
      expect(doc.lines[l.into].showAt).toBeGreaterThanOrEqual(l.showAt!);
    }
    const villages = s.places.filter((p) => p.wish.what === 'village');
    expect(villages.length).toBeGreaterThan(s.places.length / 3);
    const capitals = s.places.filter((p) => p.info.role === 'capital').map((p) => p.info.polity);
    expect(new Set(capitals).size).toBe(2);
    for (const p of s.places) {
      if (p.info.polity) expect(capitals).toContain(p.info.polity);
      if (p.info.feature === 'bridge') expect(bridges.some((b) => distance(p.at, b.deck[0]) < 1800)).toBe(true);
    }
  }, 15000);

  it('protects hand edits and locks when regenerating one layer', () => {
    const doc = emptyDrawn('', wish.w, wish.h, 'land');
    const town: DrawnPlace = { ...PLAIN_WISH, name: 'Amended', id: 'a', x: 5000, y: 5000, w: 2600, h: 2600, buildings: [], plots: [], settled: [], settlement: { ...home, original: 'First' } };
    doc.places = { a: town, b: { ...town, id: 'b', x: 80000, name: 'First' } };
    const road = signed({ ...brook, id: 'w0', generated: 'journey', kind: 'road' });
    doc.lines = { w0: road, b: { ...road, id: 'b', width: 9 }, c: { ...road, id: 'c', locked: true }, d: { ...road, id: 'd', generated: undefined } };
    const named = redraw(doc, 'names', { ...wish, naming: 7 });
    expect(named.places.a.name).toBe('Amended');
    expect(named.places.b.name).not.toBe('First');
    expect(named.lines).toEqual(doc.lines);
    const routes = redraw(doc, 'journey', { ...wish, roads: 0 });
    expect(Object.keys(routes.lines)).toEqual(['b', 'c', 'd']);
    const political = redraw(doc, 'realm', wish);
    expect(political.places.a.settlement?.polity).not.toBe(political.places.b.settlement?.polity);
    expect(political.lines.w0).toBe(road);
    expect(doc.places.a.settlement?.polity).toBeUndefined();
  });
});
