import { clamp } from '../../../core/math';
import type { Grid } from '../grid';
import { accumulate, drain, steepest, type Drainage } from '../hydrology';
import type { Rifts } from './rifts';
import type { Setting } from './setting';
import type { Surface } from './surface';

/** The valley network: the coarse grid it was drained on, and the streams drawn on the map's own grid. */
export interface Valleys {
  /** The coarse grid: a cell's side, km; its cells across and in all. */
  fcKm: number;
  cw: number;
  NC: number;
  /** On the coarse grid: the heights the water was routed over, its ways, and the land draining to each cell, km². */
  routed: Float32Array;
  dr: Drainage;
  area: Float32Array;
  /** The slope of the valley sides. */
  sideTan: number;
  /** On the map's grid: the cells a stream crosses, with its bed, m, its depth, m, and the land it drains, km². */
  onChan: Uint8Array;
  cBed: Float32Array;
  cDepth: Float32Array;
  cArea: Float32Array;
}

/**
 * The valley network: drained on a grid of about a kilometre (the smallest valleys it draws are a
 * few km apart), its channels then smoothed into curves and drawn on the map's own grid, so the
 * valleys follow curves, not the grid's eight directions.
 */
export function valleysOf(setting: Setting, rifts: Rifts, surface: Surface): Valleys {
  const { g, w, h, N, kmCell, n2, xKm, yKm, rough, plan } = setting;
  const { land } = rifts;
  const { surf, cutM, headAt } = surface;
  const fc = Math.max(1, Math.round(1 / kmCell));
  const fcKm = fc * kmCell;
  const cw = Math.ceil(w / fc);
  const ch = Math.ceil(h / fc);
  const gc: Grid = { ...g, w: cw, h: ch, step: g.step * fc };
  const NC = cw * ch;
  const sc = new Float32Array(NC);
  const cutC = new Float32Array(NC);
  const headC = new Float32Array(NC);
  for (let jc = 0; jc < ch; jc++)
    for (let ic = 0; ic < cw; ic++) {
      let sum = 0;
      let cut = 0;
      let head = 0;
      let nl = 0;
      let n = 0;
      for (let j = jc * fc; j < Math.min(h, (jc + 1) * fc); j++)
        for (let i = ic * fc; i < Math.min(w, (ic + 1) * fc); i++) {
          const k = j * w + i;
          n++;
          if (!land[k]) continue;
          nl++;
          sum += surf[k];
          cut += cutM[k];
          head += headAt[k];
        }
      const kc = jc * cw + ic;
      if (nl * 2 < n) {
        sc[kc] = -1;
        continue;
      }
      sc[kc] = Math.max(0.5, sum / nl);
      cutC[kc] = cut / nl;
      headC[kc] = head / nl;
    }
  // ground uneven in proportion to its slope: on an even slope water would run down in parallel
  // lines; here it gathers into branching valleys
  {
    const at = (i: number, j: number) => sc[clamp(j, 0, ch - 1) * cw + clamp(i, 0, cw - 1)];
    const add = new Float32Array(NC);
    for (let jc = 0; jc < ch; jc++)
      for (let ic = 0; ic < cw; ic++) {
        const kc = jc * cw + ic;
        if (sc[kc] <= 0) continue;
        const gx = Math.max(0, at(ic + 1, jc)) - Math.max(0, at(ic - 1, jc));
        const gy = Math.max(0, at(ic, jc + 1)) - Math.max(0, at(ic, jc - 1));
        const slopeCell = Math.hypot(gx, gy) / 2;
        const x = xKm(ic * fc + fc / 2);
        const y = yKm(jc * fc + fc / 2);
        add[kc] = slopeCell * (2.5 * n2(x, y, 5 * fcKm, 3, 51.7) + 1.2 * n2(x, y, 12 * fcKm, 2, 57.1) + (plan ? 22 * n2(x, y, 100, 3, 59.3) : 0));
      }
    for (let kc = 0; kc < NC; kc++) if (sc[kc] > 0) sc[kc] = Math.max(0.5, sc[kc] + add[kc]);
  }
  const routed = Float32Array.from(sc);
  const dr = steepest(gc, routed, drain(gc, routed, true));
  const area = accumulate(gc, dr, null);
  // a valley begins where this much land drains to it, km²: a few on rugged land, tens on gentle
  // (a drawn layout: valleys only where a good deal of water gathers; the land between them stays
  // the land it was, not drawn down to their floors)
  const headKm2 = plan ? 500 : 2 + 22 * (1 - rough) ** 2;
  // the slope of the valley sides: a few degrees on gentle land, steep in rugged hills
  // (balkas of the steppe: 3–6°; dales of hill country: 10–20°)
  const sideTan = Math.tan(((2.5 + 18 * rough ** 1.5) * Math.PI) / 180);
  // the bed, from the mouths up: cut in by the depth the water carries, never rising downstream
  const bed = new Float32Array(NC);
  const depth = new Float32Array(NC);
  const chan = new Uint8Array(NC);
  for (let n = 0; n < dr.count; n++) {
    const k = dr.order[n];
    if (routed[k] <= 0) continue;
    const A = area[k];
    const head = headKm2 * headC[k];
    // (on a drawn plain the depth keeps growing with the water: great rivers stand out from their
    // tributaries, as the Amazon's do)
    const cut = A < head ? 0 : cutC[k] * Math.min(1, Math.log(A / head) / Math.log(plan ? 60000 : 400)) ** (plan ? 0.7 : 0.6);
    const r = dr.rcv[k];
    // (a drawn layout: a bed keeps a share of the land's own fall, so a valley's floor is never a shelf)
    const below = r >= 0 && routed[r] > 0 ? bed[r] + (plan ? Math.max(0.05 * fcKm, 0.4 * Math.max(0, routed[k] - routed[r])) : 0.05 * fcKm) : 1;
    bed[k] = Math.min(routed[k], Math.max(below, routed[k] - cut));
    depth[k] = routed[k] - bed[k];
    if (A >= head) chan[k] = 1;
  }
  // channel points: the coarse cells' middles a little off the grid, then smoothed along the
  // streams (each point toward its neighbours up and down the stream)
  const px = new Float32Array(NC);
  const py = new Float32Array(NC);
  const main = new Int32Array(NC).fill(-1);
  for (let kc = 0; kc < NC; kc++) {
    const ic = kc % cw;
    const jc = (kc / cw) | 0;
    const x = xKm(ic * fc + fc / 2);
    const y = yKm(jc * fc + fc / 2);
    px[kc] = (ic + 0.5) * fc + 0.35 * fc * n2(x, y, 2 * fcKm, 1, 53.3);
    py[kc] = (jc + 0.5) * fc + 0.35 * fc * n2(x, y, 2 * fcKm, 1, 55.9);
  }
  for (let n = 0; n < dr.count; n++) {
    const k = dr.order[n];
    const r = dr.rcv[k];
    if (!chan[k] || r < 0) continue;
    if (main[r] < 0 || area[k] > area[main[r]]) main[r] = k;
  }
  for (let pass = 0; pass < 3; pass++) {
    const qx = Float32Array.from(px);
    const qy = Float32Array.from(py);
    for (let kc = 0; kc < NC; kc++) {
      const r = dr.rcv[kc];
      const u = main[kc];
      if (!chan[kc] || r < 0 || u < 0) continue;
      qx[kc] = 0.5 * px[kc] + 0.25 * (px[r] + px[u]);
      qy[kc] = 0.5 * py[kc] + 0.25 * (py[r] + py[u]);
    }
    px.set(qx);
    py.set(qy);
  }
  // drawn on the map's grid: the bed, depth and water of the stream at each cell it crosses
  const onChan = new Uint8Array(N);
  const cBed = new Float32Array(N);
  const cDepth = new Float32Array(N);
  const cArea = new Float32Array(N);
  for (let kc = 0; kc < NC; kc++) {
    if (!chan[kc]) continue;
    const r = dr.rcv[kc];
    const to = r >= 0 ? r : kc;
    const toLand = r >= 0 && routed[r] > 0;
    const len = Math.hypot(px[to] - px[kc], py[to] - py[kc]);
    const steps = Math.max(1, Math.ceil(len / 0.5));
    for (let st = 0; st <= steps; st++) {
      const tt = st / steps;
      const i = Math.floor(px[kc] + (px[to] - px[kc]) * tt);
      const j = Math.floor(py[kc] + (py[to] - py[kc]) * tt);
      if (i < 0 || j < 0 || i >= w || j >= h) continue;
      const k = j * w + i;
      if (!land[k] || (onChan[k] && cArea[k] >= area[kc])) continue;
      onChan[k] = 1;
      cBed[k] = toLand ? bed[kc] + (bed[to] - bed[kc]) * tt : bed[kc];
      cDepth[k] = toLand ? depth[kc] + (depth[to] - depth[kc]) * tt : depth[kc];
      cArea[k] = area[kc];
    }
  }
  return { fcKm, cw, NC, routed, dr, area, sideTan, onChan, cBed, cDepth, cArea };
}
