import type { Building } from '../model/buildings';
import type { DetailPen, Material, Point } from './buildingDetails';

export const CAMP_PLANS = new Set([
  'yurt', 'yurt-great', 'yurt-workshop', 'yurt-small', 'yurt-guest', 'yurt-pair', 'yurt-wagon',
  'cart', 'ovoo', 'council-tent', 'tent-audience', 'tent-guard', 'camp-kumys', 'camp-saddler',
  'camp-hearth', 'camp-kurt', 'horse-line', 'fold-rails', 'north-rack',
]);

/** Felt panels meet at a timber crown. In the camp frame the entrance is at -v.
 * The plan and the oblique map use exactly the same roof, wheel and rope anchors. */
export function campDetails(b: Building, pen: DetailPen) {
  const { plan, face, beam } = pen;
  const kind = b.kind;
  const cos = Math.cos(b.rot);
  const sin = Math.sin(b.rot);
  const rect = (x: number, y: number, z: number, w: number, d: number, mat: Material, light = 1) =>
    face([[x - w / 2, y - d / 2, z], [x + w / 2, y - d / 2, z], [x + w / 2, y + d / 2, z], [x - w / 2, y + d / 2, z]], mat, light);
  const pole = (x: number, y: number, h: number) => {
    if (plan) rect(x, y, h, 0.24 / b.w, 0.24 / b.d, 'shingle', 0.64);
    else beam([x, y, 0], [x, y, h], 0.19, 'shingle');
  };
  const sides = 20;
  const round = (x: number, y: number, z: number, rx: number, ry: number): Point[] =>
    Array.from({ length: sides }, (_, k) => [x + rx * Math.cos(k * 2 * Math.PI / sides), y + ry * Math.sin(k * 2 * Math.PI / sides), z]);
  const band = (a: Point[], c: Point[], mat: Material, upright = false) => {
    a.forEach((p, i) => {
      const j = (i + 1) % sides;
      const angle = (i + 0.5) * 2 * Math.PI / sides + b.rot;
      if (upright && (plan || Math.sin(angle) <= 0)) return;
      face([p, a[j], c[j], c[i]], mat, 0.96 - 0.22 * Math.cos(angle) - 0.13 * Math.sin(angle), 'wash');
    });
  };
  const yurt = (x: number, y: number, rx: number, ry: number, floor = 0) => {
    const lord = kind === 'yurt-great';
    const radius = Math.min(rx * b.w, ry * b.d);
    const wall = floor + (lord ? 3.3 : 2.25) * b.storeys;
    const peak = wall + radius * 0.53;
    const ring = (r: number, z: number) => round(x, y, z, rx * r, ry * r);
    const edge: Material = lord ? 'tile' : 'shingle';
    if (!plan) {
      band(ring(1, floor), ring(1, wall), b.cover, true);
      for (const z of [floor + 0.1, wall - 0.43]) band(ring(1, z), ring(1, z + 0.15), edge, true);
      if (cos < 0) {
        const half = Math.min(rx * 0.3, (lord ? 1.1 : 0.61) / b.w);
        const door = (t: number, z: number): Point => [x + t * half, y - ry, floor + z * (wall - floor)];
        face([door(-1, 0), door(1, 0), door(1, 0.84), door(-1, 0.84)], 'shingle', 0.67);
        for (const t of [-1, 0, 1]) beam(door(t, 0), door(t, 0.84), 0.11, 'tile');
        beam(door(-1.12, 0.84), door(1.12, 0.84), 0.17, 'light');
      }
    }
    const rim = ring(1, wall);
    const crown = ring(0.245, peak);
    face(rim, edge, 0.68);
    band(rim, crown, b.cover);
    band(rim, ring(0.91, wall + radius * 0.06), edge);
    if (lord || kind === 'yurt-guest') {
      const hem = ring(0.9, wall + radius * 0.07);
      const trim = ring(0.76, wall + radius * 0.17);
      band(hem, trim, lord ? 'glaze' : 'tile');
      // Woven diamonds between the radial ropes.
      for (let k = 0; k < sides; k += 2) {
        const mid = (j: number): Point => hem[j].map((v, i) => (v + trim[j][i]) / 2) as Point;
        face([mid(k), hem[k + 1], mid((k + 2) % sides), trim[k + 1]], 'light', 1.05, 'wash');
      }
    }
    for (let k = 0; k < sides; k += lord ? 2 : 4) beam(rim[k], crown[k], lord ? 0.11 : 0.07, 'shingle');
    face(crown, 'tile');
    face(ring(0.175, peak + 0.04), 'ink');
    for (const t of [-0.055, 0.055]) {
      beam([x + rx * t, y - ry * 0.16, peak], [x + rx * t, y + ry * 0.16, peak], 0.08, 'light');
      beam([x - rx * 0.16, y + ry * t, peak], [x + rx * 0.16, y + ry * t, peak], 0.08, 'light');
    }
    if (plan || cos < 0) rect(x, y - ry, wall - 0.12, rx * 0.54, ry * 0.16, 'tile', 0.87);
  };

  const wagon = kind === 'yurt-wagon';
  if (kind === 'cart' || wagon) {
    const deck = wagon ? 1.15 : 0.85;
    rect(-0.06, 0, deck, 0.74, 0.73, 'shingle');
    for (const s of [-1, 1]) {
      beam([0.2, 0.2 * s, deck], [0.5, s * 0.09, deck], 0.15, 'shingle');
      for (const a of [-0.29, 0.18]) {
        const rim: Point[] = Array.from({ length: 12 }, (_, i) => {
          const t = i * Math.PI / 6;
          return [a + Math.cos(t) * deck * 0.74 / b.w, 0.42 * s, deck * (0.74 + 0.72 * Math.sin(t))];
        });
        if (plan) beam(rim[0], rim[6], 0.19, 'ink');
        else if (s * cos > 0) rim.forEach((pt, i) => {
          beam(pt, rim[(i + 1) % rim.length], 0.13, 'ink');
          if (i % 2 === 0) beam(pt, rim[i + 6 < rim.length ? i + 6 : i - 6], 0.07, 'shingle');
        });
      }
    }
    if (wagon) yurt(-0.06, 0, 0.36, 0.4, deck);
    else {
      const hoop = (u: number, k: number): Point => [u, Math.cos(k * Math.PI / 6) * 0.35, deck + 1.12 * Math.sin(k * Math.PI / 6)];
      for (let k = 0; k < 6; k++) {
        face([hoop(-0.39, k), hoop(0.21, k), hoop(0.21, k + 1), hoop(-0.39, k + 1)], b.cover, 0.77 + 0.12 * k, 'wash');
        for (const u of [-0.39, -0.09, 0.21]) beam(hoop(u, k), hoop(u, k + 1), 0.095, 'shingle');
      }
    }
    return;
  }
  if (kind?.startsWith('yurt')) {
    if (kind === 'yurt-pair') {
      rect(0, 0, 1.95, 0.25, 0.32, 'canvas');
      for (const s of sin > 0 ? [-1, 1] : [1, -1]) yurt(0.275 * s, 0, 0.218, 0.46);
    } else if (kind === 'yurt-workshop') {
      const awning = () => {
        for (const y of [-0.24, 0.26]) pole(0.46, y, 1.9);
        rect(0.31, 0.03, 0.9, 0.21, 0.35, 'shingle');
        for (let i = 0; i < 5; i++) rect(0.32, -0.19 + i * 0.1, 2.05, 0.32, 0.1, i % 2 ? 'tile' : 'canvas');
      };
      if (sin < 0) awning();
      yurt(-0.15, 0, 0.34, 0.48);
      if (sin >= 0) awning();
    } else if (kind === 'yurt-guest') {
      const entry = () => rect(0, -0.386, 2.1, 0.29, 0.22, 'tile');
      if (cos >= 0) entry();
      yurt(0, 0.08, 0.46, 0.4);
      if (cos < 0) entry();
    } else yurt(0, 0, 0.49, 0.49);
    return;
  }
  if (kind === 'ovoo' || kind === 'camp-hearth') {
    const hearth = kind === 'camp-hearth';
    face(round(0, 0, 0, 0.39, 0.39), 'ink');
    for (let row = 0; row < (hearth ? 1 : 4); row++) {
      const n = 10 - 2 * row;
      for (let i = 0; i < n; i++) {
        const a = (i + row * 0.35) * 2 * Math.PI / n;
        const r = 0.37 - row * 0.09;
        face(round(r * Math.cos(a), r * Math.sin(a), row * 0.4 + 0.1, 0.109, 0.09), i % 3 ? 'stone' : 'slate', 0.74 + i % 4 * 0.12);
      }
    }
    if (hearth) {
      face(round(0, 0, 0.3, 0.24, 0.24), 'tile');
      for (const i of [0, 1, 2]) beam([Math.cos(i * 2.1) * 0.43, Math.sin(i * 2.1) * 0.43, 0], [0, 0, 2.3], 0.12, 'shingle');
      face(round(0, 0, 1, 0.16, 0.16), 'ink');
    } else {
      pole(0, 0, 4.3);
      for (let i = 0; i < 5; i++) {
        const a = i * 1.26;
        const z = 4.1 - i * 0.32;
        face([[0, 0, z], [0.08 * Math.sin(a), -0.08 * Math.cos(a), z - 0.27], [0.38 * Math.cos(a), 0.38 * Math.sin(a), z - 0.66]], i % 2 ? 'tile' : 'glaze');
      }
    }
    return;
  }
  if (kind === 'horse-line' || kind === 'fold-rails') {
    const fence = kind === 'fold-rails';
    for (const y of fence ? [-0.46, 0.46] : [0]) {
      for (let i = -2; i <= 2; i++) pole(i * 0.23, y, 1.65);
      for (const z of plan ? [1.4] : [0.65, 1.4]) {
        beam([-0.46, y, z], [0.46, y, z], 0.14, 'shingle');
        if (fence) beam([y, -0.46, z], [y, 0.46, z], 0.14, 'shingle');
      }
      if (!fence) for (const x of [-0.34, -0.12, 0.12, 0.34]) beam([x, 0, 1.4], [x + 0.05, 0.32, 0.7], 0.08, 'ink');
    }
    return;
  }
  if (kind === 'camp-kurt' || kind === 'north-rack') {
    const fish = kind === 'north-rack';
    for (const x of [-0.45, 0.45]) for (const y of [-0.39, 0.39]) pole(x, y, fish ? 2.5 : 1.25);
    for (const y of [-0.39, 0, 0.39]) {
      const z = fish ? 2.5 : 1.25;
      beam([-0.46, y, z], [0.46, y, z], 0.2, 'shingle');
      for (let i = -4; i <= 4; i++) {
        if (fish) beam([i / 10, y, z], [i / 10 + 0.03, y + 0.13, 1.4], 0.18, i % 2 ? 'stone' : 'slate');
        else rect(i / 10, y, z + 0.08, 0.08, 0.14, 'light');
      }
    }
    return;
  }

  // Light shelters: guy ropes, open sides, a contrasting sewn border.
  const high = b.storeys * 2.15;
  const winged = kind === 'tent-audience';
  const trim: Material = kind === 'tent-guard' ? 'slate' : kind === 'camp-kumys' ? 'glaze' : 'tile';
  for (const x of [-0.39, 0.39]) for (const y of [-0.38, 0.38]) {
    pole(x, y, high);
    beam([x, y, high], [x * 1.27, y * 1.3, 0], 0.1, 'shingle');
  }
  const council = kind === 'council-tent';
  if (!plan) {
    if (council || winged) {
      rect(0, 0, 0.05, 0.72, 0.65, 'tile');
      rect(0, 0, 0.08, 0.58, 0.48, 'glaze');
      for (const s of [-1, 1]) {
        rect(0, 0.28 * s, 0.6, 0.59, 0.08, 'shingle');
        for (const x of [-0.39, 0.39]) {
          const inset = x * 0.69;
          face([[x, 0.38 * s, high], [inset, 0.38 * s, high], [x, 0.38 * s, high * 0.36]], 'tile');
        }
      }
    } else rect(0, 0, 0.7, 0.6, 0.4, 'shingle');
  }
  const edge: Point[] = [[-0.4, -0.4, high], [0.4, -0.4, high], [0.4, 0.4, high], [-0.4, 0.4, high]];
  const ridge = (x: number): Point => [Math.sign(x) * (winged ? 0.13 : council ? 0.04 : kind === 'tent-guard' ? 0.4 : 0.21), 0, high + b.d * 0.24];
  edge.forEach((p, i) => {
    const q = edge[(i + 1) % 4];
    face([p, q, ridge(q[0]), ridge(p[0])], b.cover, [1.13, 0.75, 0.83, 1.04][i]);
    beam(p, q, 0.22, trim);
    if ((winged || council) && i % 2 === 0) {
      const scallop = (t: number, depth: number): Point =>
        [p[0] + t * (q[0] - p[0]), p[1] * (1 + 0.14 * depth), high - depth * 0.47];
      for (let j = 0; j < 12; j++) {
        face([scallop(j / 12, 0), scallop((j + 1) / 12, 0), scallop((j + 0.5) / 12, 1)], j % 2 ? 'glaze' : 'tile', 1, 'wash');
      }
    }
  });
  if (winged) for (const s of [-1, 1]) {
    face([[s * 0.2, -0.39, high], [s * 0.47, -0.39, high - 1], [s * 0.47, 0.28, high - 1], [s * 0.2, 0.28, high]], 'tile');
  }
  beam(ridge(-1), ridge(1), 0.19, trim);
  if (kind === 'camp-kumys') {
    for (const x of [-0.28, -0.1, 0.08]) {
      const top = round(x, 0.41, 1.06, 0.07, 0.09);
      if (!plan) band(round(x, 0.41, 0, 0.064, 0.08), top, 'shingle', true);
      face(top, 'light');
      face(round(x, 0.41, 1.09, 0.052, 0.07), 'shingle');
    }
  } else if (kind === 'camp-saddler') {
    for (const x of [-0.33, 0.33]) pole(x, 0.47, 1.8);
    beam([-0.36, 0.47, 1.8], [0.36, 0.47, 1.8], 0.13, 'shingle');
    for (const x of [-0.22, 0, 0.22]) {
      face([[x - 0.09, 0.4, 1.82], [x + 0.09, 0.4, 1.82], [x + 0.062, 0.5, 0.53], [x - 0.08, 0.5, 0.7]], x ? 'tile' : 'shingle');
    }
  } else if (kind === 'tent-guard') {
    for (const s of [-1, 1]) beam([0.23 + 0.12 * s, 0.46, 0], [0.23 - 0.16 * s, 0.39, 3.6], 0.11, 'shingle');
    const shield = round(0.23, 0, 1, 0.105, 0.62).map(([x, y, z]): Point => [x, 0.44 + y * 0.1, z + y]);
    face(shield, 'tile');
    beam([0.23, 0.42, 0.4], [0.23, 0.49, 1.6], 0.13, 'light');
  }
}
