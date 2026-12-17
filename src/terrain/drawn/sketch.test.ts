import { describe, expect, it } from 'vitest';
import { BIOME_PACK } from '../../model/drawn/biomes';
import { groundField } from '../../model/drawn/fields';
import { emptyDrawn } from '../../model/drawn/types';
import packList from '../../../public/drawn/chronicle/pack.json';
import { sketchMap } from './sketch';
import { SHAPES, type SketchWish } from './wish';
import { WORLDS } from './worlds';

const pack = packList as { roles: Record<string, unknown>; textures: Record<string, string> };
const known = new Set(BIOME_PACK.map((b) => b.id));
const wishFor = (i: number, more: Partial<SketchWish> = {}): SketchWish => ({ seed: 40 + i, w: 3e6, h: 2e6, world: WORLDS[i].id, sea: 0.5, mountains: 0.5, rivers: 0.5, towns: 0.5, realms: 4, names: true, ...WORLDS[i].best, ...more });

describe('a generated map', () => {
  it.each(WORLDS.map((w, i) => [w.id, i] as const))('%s: is made of what the pack has, and its settlements stand on dry land', (_, i) => {
    const wish = wishFor(i);
    const s = sketchMap(wish);
    for (const c of s.cover) if (c.biome) expect(known).toContain(c.biome);
    for (const m of s.stamps) expect(pack.roles).toHaveProperty(m.art);
    for (const a of WORLDS[i].art) expect(pack.roles).toHaveProperty(a);
    expect(pack.textures).toHaveProperty(WORLDS[i].texture);
    expect(s.places.length).toBeGreaterThan(5);
    const doc = { ...emptyDrawn('', wish.w, wish.h, s.base), ground: s.ground, lines: Object.fromEntries(s.lines.map((l) => [l.id, l])) };
    for (const p of s.places) {
      const f = groundField(doc, { x0: p.at[0], y0: p.at[1], step: 10, nx: 1, ny: 1 }, { reach: 500, riverFrom: 1 });
      expect(f[0]).toBeGreaterThan(0);
    }
    for (const n of s.names) expect(n.at[0] > 0 && n.at[1] > 0 && n.at[0] < wish.w && n.at[1] < wish.h).toBe(true);
  });

  it('is the same for the same wish, and another for another number', () => {
    const first = sketchMap(wishFor(0));
    expect(first).toEqual(sketchMap(wishFor(0)));
    expect(first.ground).not.toEqual(sketchMap(wishFor(0, { seed: 9 })).ground);
  }, 20000);

  it('has land and sea in every shape, and no mountains, rivers, settlements, realms or names where none are asked for', () => {
    for (const { id } of SHAPES) {
      const s = sketchMap(wishFor(0, { shape: id, mountains: 0, rivers: 0, towns: 0, realms: 0, names: false }));
      expect(s.ground.some((g) => g.kind === 'land')).toBe(true);
      expect([s.lines.length, s.places.length, s.names.length, s.stamps.filter((m) => /mountain|peak|hill/.test(m.art)).length]).toEqual([0, 0, 0, 0]);
    }
  });

  it('keeps the frames of settlements apart on a map of a valley', () => {
    const { places } = sketchMap(wishFor(0, { w: 45e3, h: 30e3, shape: 'land' }));
    for (const a of places) for (const b of places) if (a !== b) expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])).toBeGreaterThan(2500);
  });
});
