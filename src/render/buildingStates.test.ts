import { describe, expect, it } from 'vitest';
import { kindOf, type Building } from '../model/buildings';
import { buildingMeshes, massMeshes } from './buildingGeometry';

/*
 * A building that is not whole is drawn as what stands of it: no roof, so nothing of it bears a
 * roofing's pattern; a lower shadow; and from afar its own tone.
 */

const s = { mx: 1, my: 1 };
const house = (over: Partial<Building> = {}): Building => ({ id: 'h', x: 0, y: 0, w: 12, d: 8, rot: 0.3, storeys: 2, roof: 'gable', cover: 'tile', ...over });
const box = (pos: number[]) => {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < pos.length; i += 2) {
    x0 = Math.min(x0, pos[i]);
    x1 = Math.max(x1, pos[i]);
    y0 = Math.min(y0, pos[i + 1]);
    y1 = Math.max(y1, pos[i + 1]);
  }
  return { w: x1 - x0, h: y1 - y0 };
};

describe('a building that is not whole', () => {
  it('being built: its walls and bare timbers, no roofing; a scaffold beside it; the shadow of its walls', () => {
    const whole = buildingMeshes([house()], () => s);
    const site = buildingMeshes([house({ state: 'site' })], () => s);
    // (a whole roof bears its tiles' pattern; one in building bears none)
    expect(whole.roofs.pat!.some((v, i) => i % 3 === 2 && v > 0)).toBe(true);
    expect(site.roofs.pat!.every((v) => v === 0)).toBe(true);
    expect(site.roofs.idx.length).toBeGreaterThan(60);
    // (the scaffold stands out past the plan on one side: what is drawn is broader than the whole house with its eaves)
    expect(box(buildingMeshes([house({ rot: 0, state: 'site' })], () => s).roofs.pos).h).toBeGreaterThan(box(buildingMeshes([house({ rot: 0 })], () => s).roofs.pos).h);
    // (its shadow is shorter than the whole house's: the walls' and no roof's)
    expect(box(site.shadows.pos).w).toBeLessThan(box(whole.shadows.pos).w);
    // (every corner of every mesh a number)
    for (const mesh of [site.roofs, site.shadows]) for (const v of [...mesh.pos, ...mesh.col]) expect(Number.isFinite(v)).toBe(true);
  });

  it('a ruin: lengths of its walls and what lies within, no roofing, a low shadow; each ruin broken in its own way; a kind of several parts and a round one too', () => {
    const whole = buildingMeshes([house()], () => s);
    const ruin = buildingMeshes([house({ state: 'ruin' })], () => s);
    expect(ruin.roofs.pat!.every((v) => v === 0)).toBe(true);
    expect(box(ruin.shadows.pos).w).toBeLessThan(box(whole.shadows.pos).w - 2);
    const other = buildingMeshes([house({ id: 'another', state: 'ruin' })], () => s);
    expect(other.roofs.pos).not.toEqual(ruin.roofs.pos);
    // (the same ruin is drawn the same every time)
    expect(buildingMeshes([house({ state: 'ruin' })], () => s).roofs.pos).toEqual(ruin.roofs.pos);
    for (const b of [house({ ...kindOf('house-wing')!.shape, kind: 'house-wing', state: 'ruin' }), house({ w: 7, d: 7, figure: 'round', roof: 'hip', state: 'ruin' }), house({ w: 7, d: 7, figure: 'round', roof: 'hip', state: 'site' })]) {
      const got = buildingMeshes([b], () => s);
      expect(got.roofs.idx.length).toBeGreaterThan(12);
      for (const v of [...got.roofs.pos, ...got.roofs.col, ...got.shadows.pos]) expect(Number.isFinite(v)).toBe(true);
    }
    // (from afar: a ruin grey, one in building the colour of new timber, neither the colour of its roofing)
    const afar = (b: Building) => massMeshes([b], () => s).col.slice(0, 3);
    expect(afar(house({ state: 'ruin' }))).not.toEqual(afar(house()));
    expect(afar(house({ state: 'site' }))).not.toEqual(afar(house()));
    expect(afar(house({ state: 'site' }))).not.toEqual(afar(house({ state: 'ruin' })));
  });
});
