import { isFenceGate, toWorld, type Building, type FenceKind, type Scale } from '../model/buildings';
import { fan, tintOf, type ColourMesh } from './colourMesh';

/*
 * A length of fence from above, each kind told by what it is made of: rails between posts, wattle
 * woven about its stakes, pales nailed to a rail, logs set side by side, a low wall of field
 * stones, a clipped hedge; and the gate in it, its two leaves ajar between their posts. 
 * On most maps one comes no nearer than half a metre to a pixel, and a pale of ten centimetres is
 * then lost between two of them. So every kind is first a whole line, a body within its dark rim,
 * a pixel broad at least even there; what it is made of is told over that, and shows as one comes nearer.
 */

type Rgb = [number, number, number];
const WOOD: Rgb = [0.6, 0.47, 0.32];
const OSIER: Rgb = [0.56, 0.45, 0.3];
const PALE: Rgb = [0.86, 0.82, 0.72];
const LOG: Rgb = [0.66, 0.52, 0.36];
const STONE: Rgb = [0.62, 0.6, 0.55];
const LEAF: Rgb = [0.33, 0.46, 0.22];
/** Half the breadth of a fence's body at the least, and the dark line about it, metres. */
const BODY_M = 0.26;
const RIM_M = 0.2;
const DARK = 0.34;
/** How far a gate's leaves stand open, radians. */
const AJAR = 0.6;
/** A length is of no more pieces than this, however long. */
const MOST = 260;
/** How dark a fence's shadow is: one sees light through rails, none through a hedge. */
const SHADE: Record<FenceKind, number> = { 'fence-rail': 0.14, 'fence-wattle': 0.24, 'fence-picket': 0.18, 'fence-palisade': 0.3, 'fence-stone': 0.28, 'fence-hedge': 0.3, 'fence-gate': 0.14, 'fence-cart': 0.22, 'fence-iron': 0.15 };

/** A length of fence added to the meshes of what stands. `shadow`: the ground its shadow covers. */
export function fenceMesh(mesh: ColourMesh, shadows: ColourMesh, b: Building, s: Scale, shadow: [number, number][]) {
  const kind = b.kind as FenceKind;
  const hw = b.w / 2;
  const hd = b.d / 2;
  const tint = 0.95 + 0.1 * tintOf(b.id);
  const chance = (k: number) => tintOf(`${b.id}/${k}`);
  const fill = (pts: [number, number][], rgb: Rgb, k: number) => fan(mesh, pts.map(([u, v]) => toWorld(b, s, u, v)), [Math.min(1, rgb[0] * k * tint), Math.min(1, rgb[1] * k * tint), Math.min(1, rgb[2] * k * tint), 1]);
  const box = (u0: number, v0: number, u1: number, v1: number, rgb: Rgb, k: number) => fill([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], rgb, k);
  const round = (u: number, v: number, r: number, rgb: Rgb, k: number, sides = 8) => fill(Array.from({ length: sides }, (_, i): [number, number] => [u + r * Math.cos(((i + 0.5) / sides) * 2 * Math.PI), v + r * Math.sin(((i + 0.5) / sides) * 2 * Math.PI)]), rgb, k);
  /** So many pieces of about a length each, one after another: each one's middle and how long it is. */
  const along = (stepM: number, piece: (u: number, step: number, i: number) => void, ends = false) => {
    const n = Math.min(MOST, Math.max(1, Math.round(b.w / stepM)));
    const step = b.w / n;
    for (let i = 0; i < (ends ? n + 1 : n); i++) piece(-hw + (i + (ends ? 0 : 0.5)) * step, step, i);
  };
  /** The body, `half` as broad, within its rim. Its ends go past the corner by half its breadth, so two that meet there leave no notch. */
  const body = (half: number, rgb: Rgb, k: number) => {
    box(-hw - half - RIM_M, -half - RIM_M, hw + half + RIM_M, half + RIM_M, rgb, DARK);
    box(-hw - half, -half, hw + half, half, rgb, k);
  };
  fan(shadows, shadow, [0, 0, 0, SHADE[kind]]);

  if (kind === 'fence-iron') {
    const iron: Rgb = [0.26, 0.28, 0.31];
    body(BODY_M * 0.7, iron, 1.15);
    along(0.4, (u) => round(u, 0, 0.11, iron, 1.8, 4));
    along(2.4, (u) => {
      box(u - 0.38, -0.38, u + 0.38, 0.38, STONE, 0.72);
      round(u, 0, 0.25, STONE, 1.33);
    }, true);
  } else if (isFenceGate(b)) {
    const leaf = hw - 0.3;
    for (const [grow, k] of [[0.18, DARK], [0, 1.16]])
      for (const side of [-1, 1]) {
        const [du, dv] = [-side * Math.cos(AJAR), Math.sin(AJAR)];
        const t = (kind === 'fence-cart' ? 0.32 : 0.2) + grow;
        const at = (a: number, o: number): [number, number] => [side * (hw - 0.12) + du * a - dv * o, dv * a + du * o];
        fill([at(0, -t), at(leaf + grow, -t), at(leaf + grow, t), at(0, t)], WOOD, k);
      }
    for (const side of [-1, 1]) {
      box(side * hw - 0.6, -0.6, side * hw + 0.6, 0.6, WOOD, DARK);
      box(side * hw - 0.4, -0.4, side * hw + 0.4, 0.4, kind === 'fence-cart' ? STONE : WOOD, 1.4);
    }
  } else if (kind === 'fence-rail') {
    body(BODY_M * 0.8, WOOD, 1.06);
    along(2.2, (u) => {
      box(u - 0.48, -0.48, u + 0.48, 0.48, WOOD, DARK);
      box(u - 0.3, -0.3, u + 0.3, 0.3, WOOD, 1.4);
    }, true);
  } else if (kind === 'fence-wattle') {
    body(BODY_M, OSIER, 0.84);
    // (the withies go now this side of a stake, now that)
    along(0.55, (u, step, i) => {
      const v = (i % 2 ? 1 : -1) * BODY_M * 0.4;
      box(u - step / 2, v - BODY_M * 0.5, u + step / 2, v + BODY_M * 0.5, OSIER, 0.96 + 0.26 * chance(i));
    });
    along(1.1, (u) => box(u - 0.1, -0.1, u + 0.1, 0.1, OSIER, 0.6), true);
  } else if (kind === 'fence-picket') {
    body(BODY_M, PALE, 0.8);
    along(0.4, (u, step, i) => box(u - step * 0.34, -BODY_M, u + step * 0.34, BODY_M, PALE, 1.04 + 0.12 * chance(i)));
  } else if (kind === 'fence-palisade') {
    body(BODY_M, LOG, 0.74);
    along(0.6, (u, step, i) => {
      round(u, 0, step * 0.5 + 0.1, LOG, 0.5);
      round(u, 0, step * 0.5, LOG, 0.96 + 0.24 * chance(i));
    });
  } else if (kind === 'fence-stone') {
    body(hd, STONE, 0.74);
    for (const side of [-1, 1])
      along(0.85, (u, step, i) => {
        const at = u + side * step * 0.22;
        const r = step * (0.38 + 0.1 * chance(i * 2 + side));
        const v = side * hd * 0.5;
        const h = hd * (0.4 + 0.08 * chance(i * 3 + side));
        const [u0, u1] = [Math.max(-hw - hd, at - r), Math.min(hw + hd, at + r)];
        fill([[u0 + 0.08, v - h], [u1 - 0.06, v - h], [u1, v], [u1 - 0.08, v + h], [u0 + 0.06, v + h], [u0, v]], STONE, 0.92 + 0.32 * chance(i * 5 + side * 7));
      });
  } else {
    along(0.8, (u, step, i) => round(u, (chance(i) - 0.5) * 0.16, step * 0.5 + hd * 0.42 + RIM_M, LEAF, 0.5));
    along(0.8, (u, step, i) => round(u, (chance(i) - 0.5) * 0.16, step * 0.5 + hd * 0.3, LEAF, 0.94 + 0.14 * chance(i * 3)));
    // (the light lies on the side of it towards the sun)
    const c = Math.cos(b.rot);
    const n = Math.sin(b.rot);
    along(0.8, (u, step, i) => round(u - (c + n) * 0.12, (chance(i) - 0.5) * 0.16 + (n - c) * 0.12, step * 0.28 + hd * 0.14, LEAF, 1.22 + 0.2 * chance(i * 7)));
  }
}
