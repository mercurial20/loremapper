import { describe, expect, it } from 'vitest';
import { BUILDING_PACK, type Building } from '../../model/buildings';
import { dressable } from '../../model/holidayDress';
import { buildingMeshes } from '../buildingGeometry';
import { buildBuildings3DList, STRUCT_STRIDE, type BuildingMesh } from './buildings3d';
import { BODY_STRIDE, gnomeBody } from './gnomes3d';
import { LAMP_STRIDE } from './holidayDress3d';
import type { Place3DData } from './sceneData';

const SCALE = { mx: 1, my: 1 };
const scene = { scale: SCALE, worldTo3D: (x: number, y: number) => [x, y], heightAt: () => 0, buildings: [] } as unknown as Place3DData;
const stood = BUILDING_PACK.filter((k) => dressable({ kind: k.id })).map((k): Building => ({ id: k.id, x: 0, y: 0, ...k.shape, kind: k.id }));
const mesh = (b: Building): BuildingMesh => buildBuildings3DList(scene, [b]);

/** The share of triangles whose way round agrees with the way their corners face. */
function agreeing(verts: Float32Array, idx: Uint32Array, stride: number, at: (i: number) => [number, number, number], normal: number): number {
  let good = 0;
  let all = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]].map(at);
    const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    if (Math.hypot(...n) < 1e-7) continue;
    let dot = 0;
    for (const i of [idx[k], idx[k + 1], idx[k + 2]]) for (let j = 0; j < 3; j++) dot += n[j] * verts[i * stride + normal + j];
    all++;
    if (dot > 0) good++;
  }
  return good / all;
}

describe('the holiday dress in the 3D view', () => {
  it('is stood on every wall, tower and gate, its lamps told besides', () => {
    for (const b of stood) {
      const bare = mesh(b);
      const dressed = mesh({ ...b, dress: 'front' });
      expect(bare.lamps.length, b.kind).toBe(0);
      expect(dressed.lamps.length % LAMP_STRIDE, b.kind).toBe(0);
      expect(dressed.lamps.length / LAMP_STRIDE, b.kind).toBeGreaterThan(5);
      expect(dressed.vertices.length, b.kind).toBeGreaterThan(bare.vertices.length);
      expect(dressed.vertices.every(Number.isFinite), b.kind).toBe(true);
      expect(dressed.lamps.every(Number.isFinite), b.kind).toBe(true);
      const corners = dressed.vertices.length / STRUCT_STRIDE;
      expect(dressed.indices.every((i) => i < corners), b.kind).toBe(true);
    }
  });

  it('leaves alone what is not whole', () => {
    const b = stood.find((o) => o.kind === 'wall')!;
    expect(mesh({ ...b, dress: 'front', state: 'ruin' }).vertices).toEqual(mesh({ ...b, state: 'ruin' }).vertices);
  });

  it('has gnomes whose skins face outwards, light enough for a town of them', () => {
    for (const kind of ['guard', 'lantern', 'sleeper'] as const)
      for (const hand of [1, -1] as const) {
        const g = gnomeBody(kind, hand);
        expect(g.verts.every(Number.isFinite), kind).toBe(true);
        expect(g.verts.length / BODY_STRIDE, kind).toBeLessThan(2000);
        expect(agreeing(g.verts, g.idx, BODY_STRIDE, (i) => [g.verts[i * BODY_STRIDE], g.verts[i * BODY_STRIDE + 1], g.verts[i * BODY_STRIDE + 2]], 3), kind).toBeGreaterThan(0.97);
        expect(!!g.light, kind).toBe(kind !== 'guard');
      }
  });

  it('is drawn on the plan from above too', () => {
    for (const b of stood) {
      const bare = buildingMeshes([b], () => SCALE).roofs;
      const dressed = buildingMeshes([{ ...b, dress: 'back' }], () => SCALE).roofs;
      expect(dressed.pos.length, b.kind).toBeGreaterThan(bare.pos.length);
      expect(dressed.pos.every(Number.isFinite), b.kind).toBe(true);
    }
  });
});
