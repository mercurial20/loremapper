import { localKind } from '../model/architecture';
import { STOREY_M, type Building } from '../model/buildings';
import type { DetailPen, Material, Point } from './buildingDetails';

/** Fittings distinctive in plan as well as in elevation. A flat roof can carry a
 * stairhead, a parapet, a rail or a garden, independently of the current scale. */
export function regionalDetails(b: Building, pen: DetailPen) {
  const { plan, face, beam } = pen;
  const id = b.kind ?? '';
  const local = localKind.get(id);
  if (!local) return;
  const h = b.storeys * STOREY_M;
  const side = Math.cos(b.rot) < 0 ? -1 : 1;
  const slab = (x: number, y: number, z: number, w: number, d: number, m: Material, k = 1) =>
    face([[x - w / 2, y - d / 2, z], [x + w / 2, y - d / 2, z], [x + w / 2, y + d / 2, z], [x - w / 2, y + d / 2, z]], m, k);
  const post = (x: number, y: number, from: number, to: number, mat: Material) => beam([x, y, from], [x, y, to], 0.19, mat);
  const circle = (x: number, y: number, z: number, r: number, m: Material) => {
    face(Array.from({ length: 12 }, (_, i) => [x + r * Math.cos(i * Math.PI / 6) / b.w, y + r * Math.sin(i * Math.PI / 6) / b.d, z]), m);
  };
  if (id === 'steppe-tower') {
    // Battered faces taper towards the parapet, with arrow slits set into the batter.
    const at = (i: number, t: number, f: number): Point => {
      const r = 0.5 - 0.115 * f;
      const x = (2 * t - 1) * r;
      const y = -r;
      return [i === 0 ? x : i === 1 ? -y : i === 2 ? -x : y, i === 0 ? y : i === 1 ? x : i === 2 ? -y : -x, h * f];
    };
    for (let i = 0; i < 4; i++) {
      const a = b.rot + i * Math.PI / 2;
      if (!plan && Math.cos(a) > 0.07) continue;
      face([at(i, 0, 0), at(i, 1, 0), at(i, 1, 1), at(i, 0, 1)], b.cover, 0.87 - 0.26 * Math.sin(a));
      for (const z of [0.12, 0.83, 0.93]) beam(at(i, 0, z), at(i, 1, z), 0.19, 'shingle');
      if (!plan) for (const t of [0.26, 0.5, 0.74]) beam(at(i, t, 0.61), at(i, t, 0.73), 0.24, 'ink');
    }
    slab(0, 0, h, 0.77, 0.77, b.cover);
    slab(0, 0, h, 0.58, 0.58, b.cover, 0.71);
    for (const t of [-0.32, 0, 0.32]) for (const s of [-1, 1]) {
      slab(t, 0.33 * s, h + 0.65, 0.12, 0.1, b.cover, 1.18);
      if (!t) slab(0.33 * s, t, h + 0.65, 0.1, 0.12, b.cover, 1.18);
    }
  } else if (id === 'gate-clock') {
    const y = plan ? 0 : side * 0.366;
    const z = STOREY_M * 3;
    if (plan) circle(0, 0, z, 1.45, 'light');
    else face(Array.from({ length: 20 }, (_, i) => [Math.cos(i * Math.PI / 10) * 1.45 / b.w, y, z + Math.sin(i * Math.PI / 10) * 1.45]), 'light');
    beam([0, y, z], [-1 / b.w, y + (plan ? -0.08 : 0), z + 0.65], 0.16, 'ink');
    beam([0, y, z], [0.54 / b.w, y + (plan ? -0.14 : 0), z + 0.97], 0.16, 'ink');
  } else if (id === 'steppe-gate') {
    // The open passage turns behind the outer gate.
    if (plan) {
      beam([0, 0.4, 0], [0, 0, 0], 1.65, 'shingle');
      beam([0, 0, 0], [0.13, 0, 0], 1.65, 'shingle');
      beam([0.13, 0, 0], [0.13, -0.4, 0], 1.65, 'shingle');
    }
    for (const x of [-0.35, 0.35]) slab(x, 0, 4 * STOREY_M, 0.19, 0.76, 'clay', 0.72);
  } else if (id === 'coast-villa' || id === 'oasis-palace' || id === 'steppe-palace') {
    slab(0, 0.06, 0.1, 0.21, 0.34, 'stone');
    slab(0, 0.06, 0.14, 0.17, 0.29, 'water');
    for (const x of [-0.18, 0.18]) for (let k = -1; k <= 1; k++) circle(x, 0.06 + k * 0.15, 1.2, 0.8, 'turf');
  } else if (id === 'oasis-water') {
    slab(0, 0.43, 0.62, 0.7, 0.13, 'stone');
    slab(0, 0.43, 0.66, 0.61, 0.08, 'water');
  } else if (id === 'steppe-stalls' || id === 'west-cloth' || id === 'steppe-merchant') {
    const span = id === 'steppe-merchant' ? 0.49 : 0.96;
    const start = id === 'steppe-merchant' ? -0.45 : -span / 2;
    if (plan || side > 0) for (let k = 0; k < 10; k++) {
      slab(start + span * (k + 0.5) / 10, 0.4, STOREY_M + 0.1, span / 10, 0.22, k % 2 ? 'canvas' : 'tile');
    }
  } else if (id === 'coast-terrace' || id === 'slav-walk' || id === 'east-water' || id === 'coast-loggia') {
    if (!plan && side < 0) return;
    const y = 0.48;
    for (let i = -5; i <= 5; i++) post(i * 0.092, y, STOREY_M, STOREY_M + 0.85, 'shingle');
    beam([-0.46, y, 3.85], [0.46, y, 3.85], 0.17, 'shingle');
    if (id === 'coast-terrace') for (const x of [0.17, 0.33]) circle(x, 0.22, 3.7, 0.43, 'turf');
  } else if (id === 'coast-slip' || id === 'north-shed') {
    const across = id === 'coast-slip';
    if (!plan && (across ? side < 0 : Math.sin(b.rot) < 0)) return;
    const rail = (t: number, k: number): Point => across ? [0.17 + t, 0.14 + k * 0.36, 1.04 - k] : [0.23 + k * 0.27, t, 1.04 - k];
    for (let i = 0; i <= 6; i++) beam(rail(-0.19, i / 6), rail(0.19, i / 6), 0.21, 'shingle');
    for (const t of [-0.18, 0.18]) beam(rail(t, 0), rail(t, 1), 0.15, 'ink');
  } else if (id === 'coast-wine' || id === 'ridge-dairy' || id === 'steppe-copper') {
    for (const x of [0.06, 0.21, 0.36]) circle(id === 'ridge-dairy' ? -x : x, 0.34, 0.72, 0.56, id === 'steppe-copper' ? 'tile' : 'shingle');
  } else if (id === 'slav-bath' || id === 'ridge-byre' || id === 'north-stone' || id === 'west-timber') {
    const z = h + b.d * 0.39;
    if (!plan) post(0.26, -0.04, z - 1.22, z, 'ink');
    slab(0.26, -0.04, z, 0.12, 0.13, 'stone');
    slab(0.26, -0.04, z, 0.07, 0.08, 'ink');
  }
}
