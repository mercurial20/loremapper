import { ROOF_PITCH, eavesM, outline, roofFaces, roofRiseM, type Building } from '../../model/buildings';
import { DECK_BOX_M, dressOf, type DressPoint } from '../../model/holidayDress';
import type { StructureBuilder } from './buildings3d';
import { BODY_STRIDE, BodyMaker, GLASS, PLAIN, WOOL, gnomeBody, type Body } from './gnomes3d';

/*
 * The holiday dress of a wall, a tower or a gate stood up in the 3D view: what hangs where is told
 * by model/holidayDress.ts, and here it is made into bodies among the building's own. Of each lamp
 * the view is told besides (LAMP_STRIDE), for the light about it in the evening.
 */

type V3 = [number, number, number];

/** Of a lamp: x, the ground under it, z, how high over that, its colour, how far its light is seen, which of three it goes out with (none: never). */
export const LAMP_STRIDE = 9;
/** A lamp that burns without going out. */
const STEADY = 9;

export const LAMP_COLOURS: readonly V3[] = [[1, 0.72, 0.22], [0.95, 0.2, 0.16], [0.28, 0.58, 1], [0.24, 0.82, 0.38]];
const WIRE: V3 = [0.1, 0.3, 0.16];
export const SNOW: V3 = [0.94, 0.96, 1];
const LAMP_R = 0.13;
/** The three edges of a wire: how far across it and how far up, metres. */
const WIRE_SIDES = [[0.04, -0.02], [0, 0.045], [-0.04, -0.02]] as const;

/** The corners and the faces of a small round thing, 12 and 20 of them: near enough to a lamp's glass. */
const ICO = (() => {
  const g = (1 + Math.sqrt(5)) / 2;
  const pts: V3[] = [];
  for (const a of [-1, 1]) for (const b of [-g, g]) pts.push([a, b, 0], [0, a, b], [b, 0, a]);
  const n = Math.hypot(1, g);
  const at = pts.map((p): V3 => [p[0] / n, p[1] / n, p[2] / n]);
  const faces: V3[] = [];
  const side = 2 / n + 1e-6;
  const near = (i: number, j: number) => Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1], at[i][2] - at[j][2]) <= side;
  for (let i = 0; i < 12; i++)
    for (let j = i + 1; j < 12; j++)
      for (let k = j + 1; k < 12; k++) {
        if (!near(i, j) || !near(j, k) || !near(i, k)) continue;
        const [a, b, c] = [at[i], at[j], at[k]];
        const out = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
        faces.push(out > 0 ? [i, j, k] : [i, k, j]);
      }
  return { at, faces };
})();

/** The wreath over a gate, its lamps apart: made once, a metre in radius, facing +z. */
let wreath: Body | null = null;
function wreathBody(): Body {
  if (wreath) return wreath;
  const m = new BodyMaker();
  for (let i = 0; i < 44; i++) {
    const a = i * 2.399;
    const q = 1 + 0.22 * Math.sin(i * 5.1);
    const b = 0.3 + 0.07 * Math.sin(i * 3.3);
    const k = 1 + 0.5 * Math.sin(i * 1.7);
    m.ball([q * Math.cos(a), q * Math.sin(a), 0.12 * Math.sin(i * 7.7)], [b, b, b * 0.8], [WIRE[0] * k, WIRE[1] * k, WIRE[2] * k], WOOL, undefined, 6, 4);
  }
  const red: V3 = [0.78, 0.1, 0.1];
  for (const s of [-1, 1]) {
    m.ball([s * 0.4, -0.95, 0.46], [0.42, 0.28, 0.15], red, WOOL, undefined, 8, 6);
    m.rod([0, -1, 0.46], [s * 0.4, -1.95, 0.4], 0.11, red, WOOL, 6, 0.16);
  }
  m.ball([0, -0.95, 0.56], [0.15, 0.17, 0.13], red, WOOL, undefined, 7, 5);
  return (wreath = m.done());
}

/**
 * One part of a dressed building, over the part as it stands. `toXZ`: a point of the part's plan in
 * the scene; `groundY`: what the part's heights are counted from; `groundAt`: the ground elsewhere.
 */
export function addHolidayDress(out: StructureBuilder, whole: Building, parts: readonly Building[], index: number, toXZ: (u: number, v: number) => [number, number], groundY: number, groundAt: (x: number, z: number) => number) {
  const part = parts[index];
  const dress = dressOf(whole, parts, index);
  const [x0, z0] = toXZ(0, 0);
  const [x1, z1] = toXZ(1, 0);
  const cos = x1 - x0;
  const sin = z1 - z0;

  /** A body set down at a point of the plan, its face the way it is told, its feet on the ground given. */
  const place = (body: Body, [u, v, z]: DressPoint, facing: 1 | -1, scale: number, ground: number) => {
    const base = out.verts.length / STRIDE_OUT;
    const [ox, oz] = toXZ(u, v);
    const c = cos * facing;
    const s = sin * facing;
    const b = body.verts;
    for (let i = 0; i < b.length; i += BODY_STRIDE)
      out.pushVert(
        ox + (b[i] * c - b[i + 2] * s) * scale, ground, oz + (b[i] * s + b[i + 2] * c) * scale, z + b[i + 1] * scale,
        b[i + 3] * c - b[i + 5] * s, b[i + 4], b[i + 3] * s + b[i + 5] * c,
        b[i + 6], b[i + 7], b[i + 8], b[i + 9], b[i + 10], b[i + 11], b[i + 11] === GLASS ? STEADY : 0,
      );
    for (const k of body.idx) out.idx.push(base + k);
    if (body.light) {
      const [lx, ly, lz] = body.light;
      out.lamps.push(ox + (lx * c - lz * s) * scale, ground, oz + (lx * s + lz * c) * scale, z + ly * scale, 1, 0.6, 0.26, 2.6, STEADY);
    }
  };
  const lamp = ([u, v, z]: DressPoint, hue: number, beat: number, r = LAMP_R) => {
    const base = out.verts.length / STRIDE_OUT;
    const [x, zz] = toXZ(u, v);
    const col = LAMP_COLOURS[hue];
    for (const n of ICO.at) out.pushVert(x + n[0] * r, groundY, zz + n[2] * r, z + n[1] * r * 1.3, n[0], n[1], n[2], col[0], col[1], col[2], 0, 0, GLASS, beat);
    for (const f of ICO.faces) out.idx.push(base + f[0], base + f[1], base + f[2]);
    out.lamps.push(x, groundY, zz, z, col[0], col[1], col[2], r * 9, beat);
  };

  // (a wire: three-sided, thin)
  for (const wire of dress.wires) {
    const base = out.verts.length / STRIDE_OUT;
    const at = wire.map(([u, v]) => toXZ(u, v));
    wire.forEach(([, , z], i) => {
      const [ax, az] = at[Math.max(0, i - 1)];
      const [bx, bz] = at[Math.min(at.length - 1, i + 1)];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const sx = -(bz - az) / len;
      const sz = (bx - ax) / len;
      for (const [across, up] of WIRE_SIDES) out.pushVert(at[i][0] + sx * across, groundY, at[i][1] + sz * across, z + up, sx * across * 25, up * 22, sz * across * 25, ...WIRE, 0, 0, PLAIN, 0);
      if (!i) return;
      const b = base + i * 3;
      for (let k = 0; k < 3; k++) {
        const n = (k + 1) % 3;
        out.idx.push(b - 3 + k, b - 3 + n, b + n, b - 3 + k, b + n, b + k);
      }
    });
  }
  for (const l of dress.lamps) lamp(l.at, l.hue, l.beat);
  for (const w of dress.wreaths) {
    place(wreathBody(), w.at, w.facing, w.r, groundY);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 2 * Math.PI;
      lamp([w.at[0] + w.r * Math.cos(a), w.at[1] + w.facing * w.r * 0.42, w.at[2] + w.r * Math.sin(a)], i % 4, i % 3, 0.075);
    }
  }
  for (const g of dress.gnomes) {
    if (!g.ground) {
      const [u, v, z] = g.at;
      out.localBox(toXZ, u - 0.75, v - 0.62, u + 0.95, v + 0.62, z - DECK_BOX_M, z, groundY, [0.45, 0.33, 0.22], 14, 0);
      place(gnomeBody(g.kind, g.hand), g.at, g.facing, 1, groundY);
      continue;
    }
    // (on the ground he stands on his own spot of it, however the wall by him is set into a slope)
    const [x, z] = toXZ(g.at[0], g.at[1]);
    place(gnomeBody(g.kind, g.hand), g.at, g.facing, 1, groundAt(x, z));
  }
  if (part.roof !== 'flat') addRoofSnow(out, part, toXZ, groundY);
}

/** The buildings' own stride (see STRUCT_STRIDE): told here so the two files do not wait on each other. */
const STRIDE_OUT = 14;

/** How high up a peaked roof the snow lies, metres, and how thick. */
const SNOW_UP_M = 0.9;
const SNOW_M = 0.07;

/** Snow along the eaves of a peaked roof: the foot of each of its faces, a little over the roof. */
function addRoofSnow(out: StructureBuilder, b: Building, toXZ: (u: number, v: number) => [number, number], groundY: number) {
  const eaves = eavesM(b);
  const lay = (pts: V3[]) => {
    const w = pts.map(([u, v, z]): V3 => {
      const [x, zz] = toXZ(u, v);
      return [x, z + SNOW_M, zz];
    });
    // (its upper side: the way round that faces up)
    for (let i = 1; i + 1 < w.length; i++) {
      const [p, q, r] = [w[0], w[i], w[i + 1]];
      const up = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
      if (up > 0) out.tri(p, q, r, groundY, SNOW);
      else out.tri(p, r, q, groundY, SNOW);
    }
  };
  if (b.figure === 'round') {
    const rise = Math.max(0.8, roofRiseM(b)) + 0.15;
    const k = Math.min(0.5, SNOW_UP_M / rise);
    const ring = outline(b, 0.36);
    ring.forEach(([u, v], i) => {
      const [u1, v1] = ring[(i + 1) % ring.length];
      const low = eaves - 0.17;
      lay([[u, v, low], [u1, v1, low], [u1 * (1 - k), v1 * (1 - k), low + rise * k], [u * (1 - k), v * (1 - k), low + rise * k]]);
    });
    return;
  }
  const pad = 0.34;
  const sx = (b.w / 2 + pad) / Math.max(0.5, b.w / 2);
  const sz = (b.d / 2 + pad) / Math.max(0.5, b.d / 2);
  const top = eaves + SNOW_UP_M * 0.7;
  for (const f of roofFaces(b)) {
    const pts = f.points.map(([u, v, z]): V3 => {
      const low = z < 1e-4;
      return [low || b.roof === 'gable' ? u * sx : u, low ? v * sz : v, eaves + z - (low ? pad * ROOF_PITCH * 0.65 : 0)];
    });
    const cut: V3[] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      if (p[2] <= top) cut.push(p);
      if (p[2] <= top !== q[2] <= top) {
        const t = (top - p[2]) / (q[2] - p[2]);
        cut.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, top]);
      }
    });
    if (cut.length > 2) lay(cut);
  }
}
