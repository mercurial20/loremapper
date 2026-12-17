import { describe, expect, it } from 'vitest';
import { BUILDING_PACK, kindOf, type Building } from '../model/buildings';
import { buildingMeshes, PAVING } from './buildingGeometry';
import { smallLayout } from './drawn/scene/Drawings';
import pack from '../../public/drawn/chronicle/pack.json';

describe('the building palette', () => {
  it('makes a complete mesh in plan, including the parts of the roof and the fittings', () => {
    for (const { id, shape } of BUILDING_PACK) {
      const b = { ...shape, id, kind: id, x: 30, y: 25, rot: 0.83 };
      const { roofs, shadows } = buildingMeshes([b], () => ({ mx: 170, my: 310 }));
      for (const mesh of [roofs, shadows]) {
        expect(mesh.idx.length, id).toBeGreaterThan(0);
        expect(mesh.idx.length % 3, id).toBe(0);
        expect(mesh.pos.every(Number.isFinite), id).toBe(true);
        expect(mesh.col.every(Number.isFinite), id).toBe(true);
        expect(mesh.col.length, id).toBe(mesh.pos.length * 2);
        expect(Math.max(...mesh.idx), id).toBeLessThan(mesh.pos.length / 2);
      }
      expect(roofs.pat!.length, id).toBe(roofs.pos.length * 1.5);
      expect(roofs.pat!.every(Number.isFinite), id).toBe(true);
    }
  });
});

describe('paving in plan', () => {
  const surface = (kind: string, patch: Partial<Building> = {}) => {
    const b = { ...kindOf(kind)!.shape, id: kind, kind, x: 12, y: 15, ...patch };
    const { roofs } = buildingMeshes([b], () => ({ mx: 170, my: 310 }));
    return roofs.pat!.filter((_, i) => roofs.pat![i - i % 3 + 2] < 0);
  };

  it('keeps the same metre coordinates on the walk and its rim when the wall turns', () => {
    for (const kind of ['wall', 'wall-brick', 'wall-buttress']) {
      const pat = surface(kind);
      expect(pat).toHaveLength(8 * 3);
      expect(pat).toEqual(surface(kind, { rot: 1.2, x: 100 }));
      expect(pat.filter((_, i) => i % 3 === 2)).toEqual(Array(8).fill(kind === 'wall-brick' ? PAVING.brick : PAVING.stone));
    }
  });

  it('paves the open platforms on towers and gates', () => {
    for (const kind of ['gatehouse', 'gate-twin', 'bastion']) expect(surface(kind), kind).toContain(PAVING.stone);
    expect(surface('roundtower', { roof: 'flat' })).toContain(PAVING.stone);
  });

  it('leaves wood, earth, pitched roofs and incomplete walls alone', () => {
    for (const kind of ['gate-timber', 'wall-timber', 'wall-adobe', 'wall-earth', 'roundtower', 'octagon']) expect(surface(kind), kind).toEqual([]);
    expect(surface('wall', { state: 'ruin' })).toEqual([]);
    expect(surface('wall-brick', { state: 'site' })).toEqual([]);
  });
});

describe('the small drawings on the card', () => {
  const files = Object.values(pack.roles).flatMap((r) => r.files);
  it.each([256, 512, 2048])('fits the pack and further drawings in %i layers', (limit) => {
    for (const count of [files.length, files.length + 100, 2048]) {
      const { columns, layers, room } = smallLayout(count, limit);
      expect(layers).toBeLessThanOrEqual(limit);
      expect(columns * layers).toBe(room);
      expect(room).toBeGreaterThanOrEqual(count);
    }
  });
});
