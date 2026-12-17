import { regionalDetails } from './regionalDetails';
import { campDetails, CAMP_PLANS } from './campDetails';
import { isGatehouse, isWall, STOREY_M, type Building, type RoofCover } from '../model/buildings';

/*
 * Fittings shared by the two views. Positions along and across are fractions of the
 * plan, heights and line widths are metres. The same timber is a beam in the plan
 * and a raised timber on the drawn sheet. A few buildings have no ordinary roof.
 */
/** Typical length and depth of a block in metres, in both views. */
export const BLOCK_M = { stone: [1.38, 0.6], brick: [0.76, 0.34] } as const;

export type Point = [number, number, number];
export type Material = RoofCover | 'ink' | 'stone' | 'water' | 'light';
export interface DetailPen {
  plan: boolean;
  face: (points: Point[], material: Material, light?: number, finish?: 'courses' | 'paving' | 'wash') => void;
  beam: (a: Point, b: Point, width: number, material: Material) => void;
}

const SPECIAL = new Set(['well', 'crane', 'fountain', 'lookout', 'octagon', 'bastion', 'wall-earth', 'steppe-tower', ...CAMP_PLANS]);
export const specialBuilding = (b: Building) => !b.state && !!b.kind && SPECIAL.has(b.kind);

const TAU = Math.PI * 2;
const ring = (x: number, y: number, z: number, r: number, count = 16): Point[] =>
  Array.from({ length: count }, (_, i) => [x + r * Math.cos(i * TAU / count), y + r * Math.sin(i * TAU / count), z]);

export function details(b: Building, pen: DetailPen) {
  if (b.state) return;
  if (b.kind && CAMP_PLANS.has(b.kind)) return campDetails(b, pen);
  regionalDetails(b, pen);
  const { face, beam, plan } = pen;
  const h = b.storeys * STOREY_M;
  const kind = b.kind ?? 'house';
  const front = Math.cos(b.rot) >= 0 ? 1 : -1;
  const rect = (x: number, y: number, z: number, w: number, d: number, mat: Material, light = 1) =>
    face([[x - w / 2, y - d / 2, z], [x + w / 2, y - d / 2, z], [x + w / 2, y + d / 2, z], [x - w / 2, y + d / 2, z]], mat, light);
  const timber = (p: Point, q: Point, w = 0.22) => {
    beam(p, q, w + 0.14, 'ink');
    beam(p, q, w, 'shingle');
  };
  const poles = (x: number, y: number, height: number) => {
    for (const u of [-x, x]) for (const v of [-y, y]) {
      timber([u, v, 0], [u, v, height], 0.33);
      timber([u, v, 0.5], [-u, v, height - 0.5], 0.14);
    }
  };
  const flag = (x: number, y: number, z: number) => {
    const end = z + 3;
    beam([x, y, z], [x, y, end], 0.16, 'ink');
    const dx = 2.5 / b.w;
    face([[x, y, end], [x + dx, y + 0.04, end - 0.4], [x, y + (plan ? 1.3 / b.d : 0), end - 1.4]], 'tile');
  };
  // Only sides facing the viewer, below the coping or cap.
  const drum = (base: Point[], top: Point[], material: Material) => {
    if (plan) return;
    const east = Math.cos(b.rot);
    const south = Math.sin(b.rot);
    const facing = base.map(([x, y], i) => {
      const next = base[(i + 1) % base.length];
      return (next[0] - x) * b.w * east < (next[1] - y) * b.d * south;
    });
    base.forEach(([x, y], i) => {
      const j = (i + 1) % base.length;
      const dx = (base[j][0] - x) * b.w;
      const dy = (base[j][1] - y) * b.d;
      if (!facing[i]) return;
      const light = 0.9 - 0.32 * (dx * south + dy * east) / Math.hypot(dx, dy);
      const defended = kind === 'octagon' || kind === 'bastion';
      face([base[i], base[j], top[j], top[i]], material, light, defended ? 'courses' : undefined);
      if (defended) {
        const mid = (z: number): Point => [(base[i][0] + base[j][0]) / 2, (base[i][1] + base[j][1]) / 2, z];
        beam(top[i], top[j], 0.19, 'ink');
        beam(base[i], base[j], 0.09, 'ink');
        if (!facing[(i + base.length - 1) % base.length]) beam(base[i], top[i], 0.09, 'ink');
        if (!facing[j]) beam(base[j], top[j], 0.09, 'ink');
        if (kind === 'octagon' || i % 2 === 0) {
          for (let z = STOREY_M; z < h - 1; z += STOREY_M) beam(mid(z), mid(z + 1.15), 0.23, 'ink');
        }
      }
    });
  };
  const basin = (x: number, y: number, r: number, z: number, material: Material = 'water') => {
    const top = ring(x, y, z, r);
    drum(ring(x, y, 0, r), top, 'stone');
    face(top, 'stone');
    face(ring(x, y, z, r * 0.76), material, 0.86);
  };

  if (isWall(b)) {
    wallDetails(b, pen);
    return;
  }
  switch (kind) {
    case 'well':
      basin(0, 0, 0.47, 0.9, 'ink');
      for (const x of [-0.38, 0.38]) timber([x, 0, 0.7], [x, 0, h]);
      beam([0, 0, 0.7], [0, 0, 2], 0.09, 'ink');
      timber([-0.45, 0, 2], [0.45, 0, 2]);
      for (const s of [-1, 1]) face([[-0.51, 0, h + 0.6], [0.51, 0, h + 0.6], [0.51, 0.25 * s, h], [-0.51, 0.25 * s, h]], b.cover, 1 - s * 0.2);
      break;
    case 'fountain':
      basin(0, 0, 0.5, 0.7);
      basin(0, 0, 0.22, 1.6);
      face(ring(0, 0, 2, 0.08), 'light');
      for (let i = 0; i < 6; i++) {
        const x = Math.cos(i * TAU / 6);
        const y = Math.sin(i * TAU / 6);
        beam([x * 0.06, y * 0.06, 2], [x * 0.2, y * 0.2, 2.3], 0.09, 'light');
        beam([x * 0.2, y * 0.2, 2.3], [x * 0.32, y * 0.32, 0.8], 0.1, 'light');
      }
      break;
    case 'crane': {
      rect(-0.14, 0, 0, 0.62, 0.8, 'shingle');
      const tip: Point = [0.66, -0.1, h * 0.91];
      const head: Point = [-0.16, 0, h];
      for (const v of [-0.33, 0.33]) {
        timber([-0.4, v, 0], [-0.16, 0, h * 0.62], 0.28);
        timber([0.12, v, 0], [-0.16, 0, h * 0.62], 0.28);
      }
      timber([-0.16, 0, 0], head, 0.52);
      timber([-0.16, 0, h * 0.45], tip, 0.36);
      timber([-0.43, 0.1, h * 0.78], tip, 0.32);
      beam(head, tip, 0.11, 'ink');
      beam(tip, [0.66, -0.1, 2.2], 0.1, 'ink');
      for (const x of [0.52, 0.8]) beam([0.66, -0.1, 2.2], [x, 0, 1.4], 0.09, 'ink');
      face([[0.52, 0, 0.3], [0.8, 0, 0.3], [0.8, 0, 1.4], [0.52, 0, 1.4]], 'shingle');
      rect(0.66, -0.1, 1.4, 0.28, 0.2, 'shingle', 1.3);
      break;
    }
    case 'windmill': {
      // The cap turns into the wind. Cant the sails a little so they read from above too.
      const a = b.rot;
      const hub: Point = [0.5 * Math.sin(a), 0.5 * Math.cos(a), h * 0.86];
      for (let i = 0; i < 4; i++) {
        const r = (i + 0.36) * Math.PI / 2;
        const blade = (length: number, side: number): Point => {
          const x = length * Math.cos(r) - side * Math.sin(r);
          const z = length * Math.sin(r) + side * Math.cos(r);
          const y = -z * (plan ? 0.46 : 0.18);
          return [hub[0] + x * Math.cos(a) + y * Math.sin(a), hub[1] - x * Math.sin(a) + y * Math.cos(a), hub[2] + z * b.w];
        };
        face([blade(0.22, 0), blade(0.25, 0.12), blade(0.96, 0.2), blade(1, 0)], 'canvas');
        timber(hub, blade(1, 0), 0.16);
        for (let j = 3; j <= 9; j++) beam(blade(j / 10, 0), blade(j / 10, 0.1 + j / 100), 0.065, 'shingle');
      }
      face(ring(...hub, 0.075, 8), 'shingle');
      break;
    }
    case 'mill': {
      const wheel = (a: number, edge: number): Point => [edge, 0.06 + Math.cos(a) * 0.36, 3.5 + Math.sin(a) * 3.2];
      for (let i = 0; i < 16; i++) {
        const a = i * TAU / 16;
        const next = (i + 1) * TAU / 16;
        for (const edge of [0.31, 0.47]) {
          if (i % 2 === 0) beam([edge, 0.06, 3.5], wheel(a, edge), 0.18, 'shingle');
          timber(wheel(a, edge), wheel(next, edge));
        }
        timber(wheel(a, 0.3), wheel(a, 0.48), 0.3);
      }
      break;
    }
    case 'lookout': {
      poles(0.39, 0.39, h);
      rect(0, 0, h - 2.4, 0.94, 0.94, 'shingle');
      for (const z of [h - 2.4, h - 1.4]) timber([-0.45, front * 0.42, z], [0.45, front * 0.42, z]);
      const base: Point[] = [[-0.5, -0.5, h], [0.5, -0.5, h], [0.5, 0.5, h], [-0.5, 0.5, h]];
      base.forEach((p, i) => face([p, base[(i + 1) % 4], [0, 0, h + 2.5]], b.cover, [1.2, 0.82, 0.72, 1][i]));
      break;
    }
    case 'octagon':
    case 'bastion': {
      const octagon = kind === 'octagon';
      const levels = (z: number): Point[] => octagon ? ring(0, 0, z, 0.5, 8) : [
        [-0.5, -0.5, z], [0.5, -0.5, z],
        ...Array.from({ length: 13 }, (_, i): Point => [0.5 * Math.cos(i * Math.PI / 12), 0.5 * Math.sin(i * Math.PI / 12), z]),
      ];
      const top = levels(h);
      drum(levels(0), top, 'stone');
      face(top, 'stone', 0.78, octagon ? undefined : 'paving');
      if (octagon) top.forEach((p, i) => face([p, top[(i + 1) % 8], [0, 0, h + 4]], b.cover, 0.93 - 0.28 * Math.cos((i - 0.5) * TAU / 8)));
      else for (const [x, y] of top) rect(x * 0.9, y * 0.9, h + 0.6, 0.09, 0.09, 'stone');
      break;
    }
    case 'belfry-clock':
      if (plan) {
        face(ring(0, 0, h, 0.28), 'stone');
        beam([0, 0, h], [-0.16, -0.08, h], 0.16, 'ink');
        beam([0, 0, h], [0.14, -0.17, h], 0.14, 'ink');
      }
      break;
    case 'house-stairs':
    case 'house-cellar':
      if (!plan && Math.sin(b.rot) < -0.35) break;
      for (let i = 0; i < 12; i++) rect(0.4, 0.47 - i * 0.06, (i + 1) * 0.25, 0.2, 0.06, 'stone', 0.8 + 0.2 * (i % 2));
      break;
    case 'house-stilts':
    case 'house-gallery':
      if (!plan && front < 0) break;
      for (let i = -3; i <= 3; i++) timber([i * 0.15, 0.47, 3], [i * 0.15, 0.47, 4], 0.11);
      timber([-0.46, 0.47, 4], [0.46, 0.47, 4], 0.14);
      break;
    case 'townhouse-shop':
    case 'inn': {
      const shop = kind === 'townhouse-shop';
      const y = shop ? -0.3 : 0;
      const edge = shop ? (plan ? -0.54 : -0.41) : 0.23;
      if (!plan && y * front < 0) break;
      if (shop && !plan) {
        for (const x of [-0.43, 0.08]) timber([x, edge, 0], [x, edge, 2.65], 0.13);
        rect(-0.175, edge + 0.04, 0.84, 0.52, 0.08, 'shingle', 1.15);
      }
      for (let i = 0; i < 8; i++) {
        const x = (shop ? -0.44 : -0.06) + i * 0.066;
        face([[x, y, 3.6], [x + 0.066, y, 3.6], [x + 0.066, edge, 2.65], [x, edge, 2.65]], i % 2 ? 'canvas' : 'tile');
      }
      break;
    }
    case 'dyehouse':
    case 'saltworks':
      for (let i = 0; i < 3; i++) basin((i - 0.55) * 0.21, 0.31, 0.093, 1.2, kind === 'saltworks' ? 'light' : (['tile', 'glaze', 'turf'] as const)[i]);
      break;
    case 'net-rack':
    case 'sawmill':
      for (let j = 0; j < 2; j++) {
        const y = j ? 0.27 : -0.27;
        if (kind === 'sawmill') {
          timber([-0.35, 0.37 + j * 0.08, 0.55], [0.2, 0.37 + j * 0.08, 0.55], 0.46);
          continue;
        }
        for (const x of [-0.17, 0.46]) timber([x, y, 0], [x, y, h]);
        timber([-0.17, y, h], [0.46, y, h]);
        for (let i = 0; i < 12; i++) {
          const x = -0.16 + i * 0.05;
          beam([x, y, h], [x + 0.05, y + 0.12, 0.7], 0.06, 'ink');
          beam([x + 0.05, y, h], [x, y + 0.12, 0.7], 0.06, 'ink');
        }
      }
      break;
    case 'smithy':
    case 'pottery':
    case 'field-kitchen': {
      const x = kind === 'smithy' ? -0.29 : 0.34;
      const y = kind === 'smithy' ? 0.34 : kind === 'pottery' ? 0.16 : -0.14;
      const top = ring(x, y, 4.2, 0.065, 10);
      drum(ring(x, y, 0, 0.15, 10), top, 'tile');
      face(top, 'ink');
      break;
    }
    case 'watchtower':
    case 'castle':
      flag(kind === 'castle' ? -0.22 : 0, kind === 'castle' ? 0.16 : 0, kind === 'castle' ? 22 : h + 4);
      break;
    case 'roundtower':
    case 'lighthouse':
    case 'dovecote': {
      const light = kind === 'lighthouse';
      const z = light ? h + Math.min(b.w, b.d) * 0.38 : h;
      if (light) {
        drum(ring(0, 0, z, 0.28), ring(0, 0, z + 2.4, 0.28), 'light');
        face(ring(0, 0, z + 2.4, 0.34), 'tile');
        face(ring(0, 0, z + 2.4, 0.16), 'light');
      } else if (kind === 'roundtower') {
        if (b.roof === 'flat') {
          for (let i = 0; i < 12; i++) rect(Math.cos(i * TAU / 12) * 0.44, Math.sin(i * TAU / 12) * 0.44, z + 0.6, 0.12, 0.12, 'stone');
        } else {
          const cap = h + Math.min(b.w, b.d) * 0.75;
          face(ring(0, 0, cap, 0.07, 8), 'stone');
          flag(0, 0, cap);
        }
      } else {
        for (let i = -2; i <= 2; i++) rect(i * 0.14, 0.3, z + 0.2, 0.09, 0.13, 'ink');
      }
      break;
    }
    case 'infirmary':
      rect(0, -0.15, h + 2.8, 0.22, 0.09, 'tile');
      rect(0, -0.15, h + 2.8, 0.07, 0.3, 'tile');
      break;
    case 'barn':
    case 'longhouse':
    case 'townhouse':
    case 'house-porch':
    case 'cottage':
    case 'house':
      if (b.roof === 'flat' || b.w < 4 || b.d < 3) break;
      if (kind === 'barn' || kind === 'longhouse') {
        const z = h + b.d * 0.42;
        rect(0, 0, z, 0.42, 0.13, 'shingle', 0.65);
        rect(0, 0, z + 0.28, 0.44, 0.1, b.cover, 1.22);
      } else if (plan) {
        rect(0.22, 0.08, h, 0.12, 0.14, 'stone');
        rect(0.22, 0.08, h, 0.07, 0.09, 'ink');
      }
      break;
    default:
      if (plan && isGatehouse(b) && (kind === 'gatehouse' || kind === 'gate-twin')) {
        for (const y of [-0.27, 0.27]) beam([-0.2, y, h], [0.2, y, h], 0.34, 'shingle');
      }
  }
}

function wallDetails(b: Building, { plan, face, beam }: DetailPen) {
  const h = b.storeys * STOREY_M;
  const side = Math.cos(b.rot) > 0 ? 1 : -1;
  const count = Math.max(1, Math.round(b.w / (b.kind === 'wall-buttress' ? 6 : 3.2)));
  const at = (x: number, v: number, z: number): Point => [x / count - 0.5, side * v, z];
  const run = (v: number, z: number, width: number, material: Material) => beam(at(0, v, z), at(count, v, z), width, material);
  if (b.kind === 'wall-earth') {
    for (const s of [-1, 1]) {
      face([at(0, s * 0.5, 0), at(count, s * 0.5, 0), at(count, s * 0.12, h), at(0, s * 0.12, h)], b.cover, s < 0 ? 1.15 : 0.72);
    }
    run(0, h, b.d * 0.26, 'clay');
    run(0.1, h, 0.35, 'shingle');
    return;
  }
  if (b.kind === 'wall-timber') {
    if (plan) run(0, h, 0.36, 'shingle');
    else for (let i = 1; i < 10; i++) run(0.5, i * h / 10, 0.09, 'ink');
  }
  for (let i = 0; i < count; i++) {
    if (b.kind === 'wall-timber') {
      if (!plan) beam(at(i, 0.5, 0), at(i, 0.5, h), 0.25, 'shingle');
      if (plan) beam(at(i, -0.5, h), at(i, 0.5, h), 0.13, 'ink');
    } else if (b.kind === 'wall-buttress') {
      for (const s of plan ? [1, -1] : [1]) {
        const p = at(i + 0.4, s * 0.74, 0);
        const q = at(i + 0.6, s * 0.74, 0);
        const r = at(i + 0.58, s * 0.45, h * 0.9);
        face([p, q, r, at(i + 0.42, s * 0.45, h * 0.9)], 'stone', 1.05);
        face([q, at(i + 0.6, s * 0.43, 0), r], 'stone', 0.65);
        if (!plan) {
          for (let j = 1; j < 7; j++) {
            const t = j / 7;
            const end = (k: number) => at(i + 0.5 + k * (0.1 - 0.02 * t), s * (0.74 - 0.29 * t), h * 0.9 * t);
            beam(end(-1), end(1), 0.04, 'ink');
          }
        }
      }
    } else if (b.kind === 'wall' && !plan) {
      beam(at(i, 0.5, h * 0.16), at(i + 1, 0.5, h * 0.16), 0.3, 'stone');
    }
    if (b.kind !== 'wall-timber' && (plan || b.kind === 'wall-adobe')) {
      for (const v of [-0.38, 0.38]) {
        const mat = b.kind === 'wall' || b.kind === 'wall-buttress' ? 'stone' : b.cover;
        if (plan && b.kind !== 'wall-adobe') {
          // Merlons stand proud of the walk and cast a narrow shadow.
          const block = (offset: number, light: number) => {
            const p = (t: number, y: number) => at(i + t + offset, v + y + side * offset, h);
            face([p(0.23, -0.13), p(0.77, -0.13), p(0.77, 0.13), p(0.23, 0.13)], mat, light);
          };
          block(0.04, 0.49);
          block(0, 1.17);
        }
        if (b.kind === 'wall-adobe') {
          beam(at(i + 0.23, v, h), at(i + 0.77, v, h), b.d * 0.26, mat);
          if (plan) continue;
          for (let k = 0; k < 3; k++) {
            const w = 0.3 - k * 0.08;
            const z = h + k * 0.47;
            face([at(i + 0.5 - w, v, z), at(i + 0.5 + w, v, z), at(i + 0.5 + w, v, z + 0.47), at(i + 0.5 - w, v, z + 0.47)], mat, 1.1);
          }
        }
      }
    }
  }
}
