import { smoothstep } from '../../../core/math';
import { thresholdForFraction } from '../grid';
import { stampLine, wobbleLine } from './lines';
import type { Setting } from './setting';
import type { Shore } from './shore';

/** A volcano's cone: its middle and radius, km, its height, m; drawn ones may be long (`stretch`, `deg`), ringed (a caldera, an atoll) and uneven. */
export interface Cone {
  x: number;
  y: number;
  r: number;
  hM: number;
  stretch?: number;
  deg?: number;
  ring?: number;
  rough?: number;
  id?: number;
}

/** Where plates part and sink: the rifts' troughs and their deepest basins, the arcs' and the plan's volcanoes; and the land as the sea's level leaves it. */
export interface Rifts {
  rift: Float32Array;
  /** The rift's deepest basins (its lakes). */
  riftShoulder: Float32Array;
  cones: Cone[];
  /** How far a place is from a cone's middle, in its radii. */
  coneDist: (c: Cone, x: number, y: number) => number;
  /** A drawn rift: how deep its floor is sunk, and how high its shoulders are raised, m. */
  planRiftDepth: Float32Array | null;
  planShoulder: Float32Array | null;
  /** The sea's level in the shore's `landness`. */
  t: number;
  land: Uint8Array;
}

/**
 * Plates parting and plates sinking: rifts and island arcs. A rift (Red Sea, Rhine graben, East
 * African valleys): where the land is pulled apart it sinks in a long trough some tens of km wide,
 * a sea if deep enough. An island arc (Kurils, Lesser Antilles): where a plate sinks under
 * another, a curved chain of volcanic islands stands offshore. Rarer than collisions, and arcs
 * belong to seas: more of them on island maps. Then the sea's level, and the land.
 */
export function riftsAndArcs(setting: Setting, shore: Shore): Rifts {
  const { g, o, w, h, N, fk, big, rnd, n2, xKm, yKm, mountains, plan } = setting;
  const { landness, style, fixedShore } = shore;
  const rift = new Float32Array(N);
  /** The rift's deepest basins (its lakes). */
  const riftShoulder = new Float32Array(N);
  const cones: { x: number; y: number; r: number; hM: number; stretch?: number; deg?: number; ring?: number; rough?: number; id?: number }[] = [];
  /** How far (x, y) is from a cone's middle, in its radii: an elongated cone's along and across, its outline uneven. */
  const coneDist = (c: (typeof cones)[number], x: number, y: number) => {
    const dx = x - c.x;
    const dy = y - c.y;
    if (c.stretch === undefined) return Math.hypot(dx, dy) / c.r;
    const a = ((c.deg ?? 0) * Math.PI) / 180;
    const al = (dx * Math.cos(a) + dy * Math.sin(a)) / c.stretch;
    const ac = (-dx * Math.sin(a) + dy * Math.cos(a)) * c.stretch;
    return (Math.hypot(al, ac) / c.r) * (1 + (c.rough ?? 0.4) * n2(x, y, c.r * 0.7, 4, 131.3 + (c.id ?? 0), 0.6));
  };
  {
    const nRift = plan ? 0 : rnd() < (0.15 + 0.1 * (fk / 1000)) * style.rifts ? (big && rnd() < 0.4 ? 2 : 1) : 0;
    const nArc = plan ? 0 : rnd() < 0.5 * style.arcs + 0.4 * Math.max(0, style.arcs - 0.6) ? (style.arcs >= 1 && rnd() < 0.5 ? 2 : 1) : 0;
    for (let b = 0; b < nRift; b++) {
      const cx = (0.25 + 0.5 * rnd()) * g.W * o.cellKm;
      const cy = (0.25 + 0.5 * rnd()) * g.H * o.cellKm;
      const ang = rnd() * Math.PI;
      // a graben 20–60 km wide (the Rhine graben 35 km, the Baikal rift 50)
      const half = 10 + 20 * rnd();
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const dx = xKm(i) - cx;
          const dy = yKm(j) - cy;
          const along = dx * Math.cos(ang) + dy * Math.sin(ang);
          // (rifts are nearly straight, bending gently over hundreds of km)
          const off = -dx * Math.sin(ang) + dy * Math.cos(ang) + Math.min(0.06 * fk, 40) * n2(along, b * 31, 320, 2, 9.4);
          // the trough, fading out at its ends (rifts open from a point)
          const len = 0.45 * fk;
          // (in segments, each a little off the last: a rift is a chain of basins, not one trench;
          // each basin narrowing to its ends)
          const seg = smoothstep(-0.3, 0.2, n2(along, b * 17, 120, 2, 9.9));
          const ends = 1 - smoothstep(0.6 * len, len, Math.abs(along));
          const step = 0.25 * half * n2(along, b * 29, 60, 1, 13.9);
          // a graben: a level floor between steep fault scarps, not a smooth dip; its walls
          // a little ragged
          const e = Math.abs(off + step) / (half * (0.35 + 0.65 * seg)) + 0.08 * n2(xKm(i), yKm(j), 6, 2, 19.7);
          const v = (1 - smoothstep(0.75, 1.0, e)) * ends * seg;
          rift[j * w + i] = Math.max(rift[j * w + i], v);
          // its deepest basins, where its lakes lie (Baikal, Tanganyika): long and narrow
          riftShoulder[j * w + i] = Math.max(riftShoulder[j * w + i], (1 - smoothstep(0.25, 0.5, e)) * smoothstep(0.6, 0.95, seg) * ends);
        }
    }
    for (let b = 0; b < nArc; b++) {
      // an arc a few hundred km across, its chain of volcanoes 30–80 km apart
      const R = (0.35 + 0.4 * rnd()) * fk;
      const ccx = (rnd() - 0.5) * g.W * o.cellKm + (rnd() < 0.5 ? -0.3 : 1.3) * g.W * o.cellKm * 0.5;
      const ccy = (0.3 + 0.4 * rnd()) * g.H * o.cellKm;
      const a0 = rnd() * Math.PI * 2;
      // (on a big map an arc is seen whole: its islands tens of km across, 60–150 km apart, as the
      // Kurils or the Lesser Antilles, not a ribbon of islets)
      const gap = big ? 60 + 90 * rnd() : 0;
      for (let a = 0; a < Math.PI * 1.2; a += (big ? 60 + 90 * rnd() : 22 + 30 * rnd()) / R) {
        const x = ccx + Math.cos(a0 + a) * R;
        const y = ccy + Math.sin(a0 + a) * R;
        if (x < 0 || y < 0 || x > g.W * o.cellKm || y > g.H * o.cellKm) continue;
        // (a little off the arc's line: chains are not ruled)
        const j2 = (rnd() - 0.5) * (big ? 0.5 * gap : 16);
        cones.push({ x: x + j2, y: y - j2, r: big ? 6 + 10 * rnd() : 3 + 5 * rnd(), hM: 500 + 2000 * rnd() * (0.4 + 0.6 * mountains) });
      }
    }
    if (plan?.isles) plan.isles.forEach((q, id) => cones.push({ x: q.u * g.W * o.cellKm, y: q.v * g.H * o.cellKm, r: q.rKm, hM: q.hM, stretch: q.stretch ?? 1, deg: q.deg, ring: q.ring, rough: q.rough, id }));
    const roundFoot = !plan && big;
    for (const c of cones)
      for (let j = 0; j < h; j++) {
        const dy = yKm(j) - c.y;
        const far = c.r * 3 * Math.max(c.stretch ?? 1, 1);
        if (Math.abs(dy) > far) continue;
        for (let i = 0; i < w; i++) {
          const dx = xKm(i) - c.x;
          if (Math.abs(dx) > far) continue;
          const d = c.stretch === undefined ? Math.hypot(dx, dy) / c.r : coneDist(c, xKm(i), yKm(j));
          const k = j * w + i;
          // (a caldera or an atoll: the sea inside its ring)
          if (c.ring && d < c.ring) continue;
          // (on a big map the cone ends in a round foot, sinking away over its last radius: the
          // window it is laid in is square, and on shallow ground its edge stood as a square island)
          const foot = roundFoot ? (d >= 3 ? Infinity : 4 * smoothstep(2, 3, d)) : 0;
          landness[k] = Math.max(landness[k], 2 * Math.exp(-d * d) - 0.6 + 0.35 * n2(xKm(i), yKm(j), 6, 3, 13.3) - foot);
        }
      }
  }

  // (a drawn rift: a sunken floor, and shoulders raised on both sides of it)
  const planRiftDepth = plan?.rifts ? new Float32Array(N) : null;
  const planShoulder = plan?.rifts ? new Float32Array(N) : null;
  if (plan?.rifts)
    for (const q of plan.rifts) {
      const half = q.widthKm / 2;
      // (a chain of basins, each a little off the last, narrowing between them: no canal)
      const line = wobbleLine(q.pts, o.cellKm, g, 110, (x, y, z) => n2(x, y, 420, 3, z));
      stampLine(line, g, o.cellKm, 6 * half, (k, d) => {
        const x = xKm(k % w);
        const y = yKm((k / w) | 0);
        const here = half * (0.45 + 0.9 * smoothstep(-0.35, 0.35, n2(x, y, 210, 2, 95.9)));
        const dk = d + 0.4 * here * n2(x, y, 40, 2, 95.1);
        const floor = (1 - smoothstep(0.7, 1.1, dk / here)) * (0.35 + 0.65 * smoothstep(-0.3, 0.2, n2(x, y, 260, 2, 96.7)));
        if (floor > rift[k]) rift[k] = floor;
        if (floor * q.depthM > planRiftDepth![k]) planRiftDepth![k] = floor * q.depthM;
        const sh = smoothstep(0.8, 1.3, dk / here) * (1 - smoothstep(1.4, 5.5, dk / here)) * q.shoulderM * (0.35 + 0.85 * smoothstep(-0.4, 0.4, n2(x, y, 180, 3, 97.7)));
        if (sh > planShoulder![k]) planShoulder![k] = sh;
      });
    }
  const t = fixedShore ? 0 : thresholdForFraction(landness, g, o.landFraction);
  const land = new Uint8Array(N);
  for (let k = 0; k < N; k++) land[k] = landness[k] > t ? 1 : 0;
  return { rift, riftShoulder, cones, coneDist, planRiftDepth, planShoulder, t, land };
}
