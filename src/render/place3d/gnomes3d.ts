import type { GnomeKind } from '../../model/holidayDress';

/*
 * The three gnomes of the walls' holiday dress as bodies: the guard of a gate with his striped
 * pike and the fallen star on his shield, the one who keeps watch with a lantern, and the one who
 * sleeps at his post. Each is made once, in metres, his feet at nought and his face towards +z,
 * and set down as many times as there are posts (see holidayDress3d.ts).
 */

type V3 = [number, number, number];
type Skin = (u: number, v: number) => V3;

/** What a surface is made of, as the building shader knows it: a lamp's glass, a striped pike, wool, hair, anything smooth. */
export const GLASS = 21;
export const CANDY = 22;
export const WOOL = 23;
export const HAIR = 24;
export const PLAIN = 25;

/** A body: its corners (x, y, z, the way they face, colour, u, v, material), and its triangles. */
export interface Body {
  verts: Float32Array;
  idx: Uint32Array;
  /** Where its lantern's light is, if it has one. */
  light: V3 | null;
}
export const BODY_STRIDE = 12;

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(...a) || 1));

export class BodyMaker {
  private verts: number[] = [];
  private idx: number[] = [];
  /** Every point is raised by this much: for one who sits. */
  lift = 0;
  light: V3 | null = null;

  /** A smooth skin over a net of points, its face turned outwards. */
  skin(f: Skin, nu: number, nv: number, col: V3, mat: number) {
    const e = 1e-3;
    const pts: V3[] = [];
    const ns: V3[] = [];
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const u = i / nu;
        const v = j / nv;
        pts.push(f(u, v));
        const cu = Math.min(1 - e, Math.max(e, u));
        const cv = Math.min(1 - 4 * e, Math.max(4 * e, v));
        ns.push(norm(cross(sub(f(cu + e, cv), f(cu - e, cv)), sub(f(cu, cv + e), f(cu, cv - e)))));
      }
    const tris: number[] = [];
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const a = i * (nv + 1) + j;
        const b = a + nv + 1;
        tris.push(a, b, b + 1, a, b + 1, a + 1);
      }
    // (a net may be wound either way: the volume it holds tells which)
    const mid = mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);
    let volume = 0;
    for (let k = 0; k < tris.length; k += 3) volume += dot(sub(pts[tris[k]], mid), cross(sub(pts[tris[k + 1]], mid), sub(pts[tris[k + 2]], mid)));
    const base = this.verts.length / BODY_STRIDE;
    const turn = volume < 0 ? -1 : 1;
    pts.forEach((p, k) => this.verts.push(p[0], p[1] + this.lift, p[2], ...mul(ns[k], turn), ...col, Math.floor(k / (nv + 1)) / nu, p[1], mat));
    for (let k = 0; k < tris.length; k += 3) this.idx.push(base + tris[k], base + tris[k + (turn > 0 ? 1 : 2)], base + tris[k + (turn > 0 ? 2 : 1)]);
  }
  ball(at: V3, r: V3, col: V3, mat = PLAIN, warp: (p: V3, v: number) => V3 = (p) => p, nu = 10, nv = 6) {
    this.skin((u, v) => {
      const a = u * 2 * Math.PI;
      const b = v * Math.PI;
      return warp([at[0] + r[0] * Math.sin(b) * Math.sin(a), at[1] + r[1] * Math.cos(b), at[2] + r[2] * Math.sin(b) * Math.cos(a)], v);
    }, nu, nv, col, mat);
  }
  /** A body of turning: radii and heights from its foot up; `off`: how far its middle is moved aside at a height. */
  turned(profile: [number, number][], col: V3, mat = PLAIN, sides = 12, off: (y: number) => [number, number] = () => [0, 0]) {
    this.skin((u, v) => {
      const t = v * (profile.length - 1);
      const i = Math.min(profile.length - 2, Math.floor(t));
      const k = t - i;
      const r = profile[i][0] * (1 - k) + profile[i + 1][0] * k;
      const y = profile[i][1] * (1 - k) + profile[i + 1][1] * k;
      const a = u * 2 * Math.PI;
      const [dx, dz] = off(y);
      return [dx + r * Math.sin(a), y, dz + r * Math.cos(a)];
    }, sides, profile.length - 1, col, mat);
  }
  rod(a: V3, b: V3, r: number, col: V3, mat = PLAIN, sides = 7, r1 = r) {
    const d = norm(sub(b, a));
    const s = norm(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const t = cross(d, s);
    this.skin((u, v) => {
      const g = u * 2 * Math.PI;
      const q = r * (1 - v) + r1 * v;
      return add(add(a, mul(sub(b, a), v)), add(mul(s, q * Math.cos(g)), mul(t, q * Math.sin(g))));
    }, sides, 1, col, mat);
  }
  ring(mid: V3, r: number, thick: number, tall: number, col: V3, mat: number, upright = false) {
    this.skin((u, v) => {
      const a = u * 2 * Math.PI;
      const g = v * 2 * Math.PI;
      const q = r + thick * Math.cos(g);
      return upright ? [mid[0] + q * Math.sin(a), mid[1] + q * Math.cos(a), mid[2] + tall * Math.sin(g)] : [mid[0] + q * Math.sin(a), mid[1] + tall * Math.sin(g), mid[2] + q * Math.cos(a)];
    }, 14, 5, col, mat);
  }
  face(pts: V3[], col: V3, mat = PLAIN) {
    const n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    const base = this.verts.length / BODY_STRIDE;
    for (const p of pts) this.verts.push(p[0], p[1] + this.lift, p[2], ...n, ...col, 0, p[1], mat);
    for (let i = 1; i + 1 < pts.length; i++) this.idx.push(base, base + i, base + i + 1);
  }
  box(a: V3, b: V3, col: V3, mat = PLAIN) {
    const [x0, y0, z0] = a;
    const [x1, y1, z1] = b;
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], col, mat);
    this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], col, mat);
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], col, mat);
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], col, mat);
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], col, mat);
  }
  done(): Body {
    return { verts: new Float32Array(this.verts), idx: new Uint32Array(this.idx), light: this.light };
  }
}

const SKIN: V3 = [0.93, 0.7, 0.56];
const RED: V3 = [0.76, 0.09, 0.08];
const BOOT: V3 = [0.24, 0.15, 0.1];
const GOLD: V3 = [0.96, 0.72, 0.22];
const FUR: V3 = [0.96, 0.95, 0.92];
const WOOD: V3 = [0.4, 0.27, 0.16];
const IRON: V3 = [0.2, 0.17, 0.15];
const FLAME: V3 = [1, 0.7, 0.3];

interface Look {
  coat: V3;
  hat: V3;
  /** How far the hat's tip hangs aside, and how high the hat is. */
  bend: [number, number];
  hatH: number;
  brim: { col: V3; r: number; mat: number; tip: number };
  /** How much lower than his brows the hat is pulled. */
  low?: number;
  eyes?: 'open' | 'shut';
  sits?: boolean;
  /** Where his left and right hands are. */
  hands: [V3, V3];
  beard?: V3;
}

/** What every gnome has: a stout body, a beard to the belt, a big nose. */
function gnome(m: BodyMaker, { coat, hat, bend, hatH, brim, low = 0, eyes, sits, hands, beard = [0.93, 0.92, 0.89] }: Look) {
  const foot = m.lift;
  for (const s of [-1, 1]) {
    if (!sits) m.ball([s * 0.2, 0.11, 0.12], [0.17, 0.13, 0.27], BOOT, PLAIN, undefined, 8, 5);
    else {
      m.rod([s * 0.22, 0.14, 0.2], [s * 0.36, 0.04, 0.66], 0.13, [0.3, 0.27, 0.25], WOOL);
      m.ball([s * 0.38, 0.1, 0.74], [0.13, 0.21, 0.13], BOOT, PLAIN, undefined, 8, 5);
    }
  }
  if (sits) m.lift -= 0.12;
  m.turned([[0.05, 0.1], [0.43, 0.14], [0.52, 0.34], [0.5, 0.58], [0.4, 0.84], [0.24, 1.04]], coat, WOOL);
  m.turned([[0.505, 0.45], [0.535, 0.47], [0.53, 0.58], [0.5, 0.6]], [0.2, 0.12, 0.07]);
  m.box([-0.1, 0.44, 0.48], [0.1, 0.61, 0.56], GOLD);
  m.ball([0, 1.12, 0.05], [0.31, 0.3, 0.29], SKIN);
  m.ball([0, 0.68, 0.25], [0.33, 0.4, 0.25], beard, HAIR, (p, v) => [p[0] * (v < 0.45 ? 1 : 1 - 0.95 * ((v - 0.45) / 0.55) ** 1.5), p[1], p[2] + 0.1 * Math.sin(v * Math.PI)], 12, 8);
  m.ball([0, 1.085, 0.42], [0.105, 0.1, 0.115], [0.93, 0.5, 0.4], PLAIN, undefined, 8, 5);
  for (const s of [-1, 1]) {
    m.ball([s * 0.15, 0.985, 0.41], [0.18, 0.07, 0.085], beard, HAIR, (p) => [p[0], p[1] + 0.9 * Math.max(0, Math.abs(p[0]) - 0.16) ** 1.3 - 0.03, p[2] - 0.3 * Math.abs(p[0])], 9, 6);
    m.ball([s * 0.2, 1.07, 0.24], [0.075, 0.06, 0.06], [0.95, 0.58, 0.48], PLAIN, undefined, 7, 4);
    m.ball([s * 0.29, 1.07, 0.06], [0.07, 0.1, 0.07], SKIN, PLAIN, undefined, 7, 4);
    if (eyes === 'open') {
      m.ball([s * 0.12, 1.2, 0.315], [0.04, 0.052, 0.03], [0.05, 0.04, 0.05], PLAIN, undefined, 7, 4);
      m.ball([s * 0.135, 1.295, 0.31], [0.085, 0.032, 0.05], beard, HAIR, undefined, 7, 4);
    }
    if (eyes === 'shut') for (let i = -2; i <= 2; i++) m.ball([s * 0.13 + i * 0.03, 1.175 + 0.009 * i * i, 0.325 - 0.006 * i * s], [0.021, 0.015, 0.02], [0.22, 0.1, 0.08], PLAIN, undefined, 5, 3);
  }
  // his hat, its tip bent aside
  const b = 1.36 - low;
  const off = (y: number): [number, number] => {
    const t = Math.max(0, (y - b) / hatH);
    return [bend[0] * t * t, -0.03 + bend[1] * t * t];
  };
  m.turned([[0.36, b], [0.345, b + 0.12 * hatH], [0.275, b + 0.34 * hatH], [0.185, b + 0.58 * hatH], [0.1, b + 0.8 * hatH], [0.02, b + hatH]], hat, WOOL, 13, off);
  m.ring([0, b + 0.01, -0.03], 0.345, brim.r, brim.r * 1.15, brim.col, brim.mat);
  const [tx, tz] = off(b + hatH);
  m.ball([tx, b + hatH, tz], [brim.tip, brim.tip, brim.tip], brim.mat === HAIR ? brim.col : hat, brim.mat, undefined, 7, 4);
  hands.forEach((h, i) => {
    const s = i ? 1 : -1;
    const elbow: V3 = [s * 0.55, (0.86 + h[1]) / 2 - 0.05, h[2] * 0.45];
    m.rod([s * 0.32, 0.88, 0.04], elbow, 0.13, coat, WOOL, 8, 0.125);
    m.ball(elbow, [0.125, 0.125, 0.125], coat, WOOL, undefined, 7, 4);
    m.rod(elbow, h, 0.125, coat, WOOL, 8, 0.11);
    m.ball(h, [0.115, 0.115, 0.115], [0.93, 0.9, 0.84], WOOL, undefined, 7, 4);
  });
  m.lift = foot;
}

function lantern(m: BodyMaker, x: number, y: number, z: number) {
  const off = (): [number, number] => [x, z];
  m.turned([[0.14, y + 0.15], [0.13, y + 0.17], [0.02, y + 0.27]], IRON, PLAIN, 6, off);
  m.turned([[0.02, y - 0.17], [0.13, y - 0.17], [0.13, y - 0.13]], IRON, PLAIN, 6, off);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    m.rod([x + 0.12 * Math.cos(a), y - 0.15, z + 0.12 * Math.sin(a)], [x + 0.12 * Math.cos(a), y + 0.16, z + 0.12 * Math.sin(a)], 0.014, IRON, PLAIN, 4);
  }
  m.ball([x, y, z], [0.085, 0.13, 0.085], FLAME, GLASS, undefined, 7, 4);
  m.light = [x, y + m.lift, z];
}

const MAKE: Record<GnomeKind, (m: BodyMaker, hand: 1 | -1) => void> = {
  guard(m, hand) {
    const pike: V3 = [hand * 0.6, 0.86, 0.34];
    const shield: V3 = [-hand * 0.34, 0.68, 0.5];
    gnome(m, { coat: [0.13, 0.36, 0.2], hat: RED, bend: [0.16 * hand, -0.12], hatH: 0.95, brim: { col: FUR, r: 0.085, mat: HAIR, tip: 0.1 }, eyes: 'open', hands: hand > 0 ? [shield, pike] : [pike, shield] });
    const x = 0.62 * hand;
    m.rod([x, 0.02, 0.38], [x, 2.15, 0.38], 0.05, FUR, CANDY, 7);
    m.turned([[0.03, 2.12], [0.075, 2.16], [0.11, 2.3], [0.07, 2.48], [0.004, 2.68]], [0.72, 0.76, 0.82], PLAIN, 4, () => [x, 0.38]);
    m.ball([x, 2.13, 0.38], [0.085, 0.05, 0.085], GOLD, PLAIN, undefined, 8, 5);
    const at: V3 = [-0.4 * hand, 0.66, 0.6];
    m.skin((u, v) => [at[0] + 0.4 * v * Math.sin(u * 2 * Math.PI), at[1] + 0.4 * v * Math.cos(u * 2 * Math.PI), at[2] + 0.12 * (1 - v * v)], 14, 2, [0.62, 0.1, 0.1], PLAIN);
    m.ring(at, 0.4, 0.035, 0.035, [0.72, 0.74, 0.78], PLAIN, true);
    const point = (i: number): V3 => {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 0.112 : 0.25;
      return [at[0] + r * Math.cos(a), at[1] + r * Math.sin(a), at[2] + 0.1];
    };
    for (let i = 0; i < 10; i++) m.face([[at[0], at[1], at[2] + 0.19], point(i), point((i + 1) % 10)], GOLD);
  },
  lantern(m) {
    gnome(m, { coat: [0.3, 0.36, 0.46], hat: RED, bend: [-0.2, -0.05], hatH: 1.05, low: 0.18, brim: { col: mul(RED, 0.82), r: 0.05, mat: WOOL, tip: 0.03 }, hands: [[-0.3, 0.62, 0.52], [0.62, 0.92, 0.36]], beard: [0.8, 0.79, 0.77] });
    let q: V3 = [0.64, 1.95, 0.4];
    m.rod([0.64, 0, 0.4], q, 0.04, WOOD);
    for (let i = 1; i <= 6; i++) {
      const a = (i / 6) * Math.PI;
      const p: V3 = [0.64 + 0.17 * (1 - Math.cos(a)), 1.95 + 0.2 * Math.sin(a), 0.4];
      m.rod(q, p, 0.036, WOOD, PLAIN, 6);
      q = p;
    }
    m.rod(q, [q[0], q[1] - 0.18, q[2]], 0.014, IRON, PLAIN, 4);
    lantern(m, q[0], q[1] - 0.42, q[2]);
  },
  sleeper(m) {
    lantern(m, 0.82, 0.18, 0.25);
    m.box([-0.46, 0, -0.46], [0.46, 0.5, 0.34], [0.16, 0.34, 0.52], WOOL);
    m.box([-0.09, 0, -0.47], [0.09, 0.515, 0.352], GOLD);
    m.box([-0.475, 0, -0.15], [0.475, 0.512, 0.03], GOLD);
    m.lift = 0.5;
    gnome(m, { sits: true, coat: [0.52, 0.2, 0.17], hat: [0.2, 0.42, 0.3], bend: [0.62, 0.1], hatH: 0.72, brim: { col: FUR, r: 0.08, mat: HAIR, tip: 0.12 }, eyes: 'shut', hands: [[-0.15, 0.56, 0.6], [0.15, 0.56, 0.6]] });
    m.lift = 0.38;
    m.turned([[0.02, 0.4], [0.095, 0.4], [0.1, 0.58], [0.085, 0.58], [0.08, 0.55]], [0.9, 0.88, 0.8], PLAIN, 10, () => [0, 0.68]);
    m.lift = 0;
  },
};

const made = new Map<string, Body>();

/** A gnome, made the first time he is asked for; `hand`: which side a guard's pike is on. */
export function gnomeBody(kind: GnomeKind, hand: 1 | -1): Body {
  const key = kind + hand;
  let body = made.get(key);
  if (!body) {
    const m = new BodyMaker();
    MAKE[kind](m, hand);
    made.set(key, (body = m.done()));
  }
  return body;
}
