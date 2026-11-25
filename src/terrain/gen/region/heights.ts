import { smoothstep } from '../../../core/math';
import { distanceField } from '../grid';
import type { Belts } from './belts';
import { blurGrid, insidePoly } from './lines';
import type { Rifts } from './rifts';
import type { Setting } from './setting';
import type { Surface } from './surface';
import type { Valleys } from './valleys';

/** The heights, m: every cell of the land falls toward its nearest valley (its sides, and the flat floor of a big river); the sea deepens from its shelves down to its floor. */
export function heightsOf(setting: Setting, rifts: Rifts, belts: Belts, surface: Surface, valleys: Valleys): Float32Array {
  const { g, o, w, h, N, kmCell, mapKm, big, n2, xKm, yKm, plan } = setting;
  const { land } = rifts;
  const { belt, coastKm } = belts;
  const { surf } = surface;
  const { fcKm, sideTan, onChan, cBed, cDepth, cArea } = valleys;
  // every cell falls toward its nearest valley: its sides, and the flat floor of a big river
  const near = distanceField(g, onChan);
  const height = new Float32Array(N);
  const cutBy = new Float32Array(N);
  // (far from the coast its distance is smoothed: the field's small errors there, steepened by the
  // slope down to the deep sea, would draw steps across the sea floor)
  const seaKm = Float32Array.from(coastKm);
  blurGrid(seaKm, w, h, Math.max(1, Math.round(Math.max(30, 0.04 * mapKm) / kmCell)));
  // an inland sea is shallower than the ocean (the Black Sea 2.2 km, the Caspian 1 km)
  const seaFloor = o.layout === 'innerSea' || o.layout === 'crater' ? Math.min(o.maxDepth, 2200) : o.maxDepth;
  // On a big map the shelf is as wide as the land behind it makes it: broad off a continent
  // (a hundred km and more), a few tens of km round an island out in the ocean, which drops to the
  // deep sea on its flanks (Hawaii, the Azores); a region keeps its shelf of 140 km all round.
  let shelfKm: Float32Array | null = null;
  let planShare: Float32Array | null = null;
  if (big) {
    const share = Float32Array.from(land);
    blurGrid(share, w, h, Math.max(1, Math.round(200 / kmCell)));
    shelfKm = new Float32Array(N);
    const shelfTop = o.layout === 'archipelago' ? 25 : 125;
    for (let k = 0; k < N; k++)
      shelfKm[k] = plan
        ? (5 + 260 * smoothstep(0.2, 0.6, share[k]) * (0.06 + 0.94 * smoothstep(-0.3, 0.45, n2(xKm(k % w), yKm((k / w) | 0), 520, 4, 61.3, 0.6)) ** 1.5))
        : (12 + shelfTop * smoothstep(0.15, 0.55, share[k])) * (0.7 + 0.6 * smoothstep(-0.5, 0.5, n2(xKm(k % w), yKm((k / w) | 0), 400, 2, 61.3)));
    if (plan) planShare = share;
    blurGrid(shelfKm, w, h, Math.max(1, Math.round(60 / kmCell)));
  }
  // (a drawn layout's ocean: its own depth, and seas of other depths)
  const planFloor = plan ? new Float32Array(N).fill(plan.abyssM ?? 4800) : null;
  if (plan?.seas)
    for (const q of plan.seas) {
      const m = new Float32Array(N);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) if (insidePoly(q.pts, (g.x0 + (i + 0.5) * g.step) / g.W, (g.y0 + (j + 0.5) * g.step) / g.H)) m[j * w + i] = 1;
      blurGrid(m, w, h, Math.max(1, Math.round((q.softKm ?? 120) / kmCell / 2)));
      for (let k = 0; k < N; k++) planFloor![k] += (q.depthM - planFloor![k]) * m[k];
    }
  for (let k = 0; k < N; k++) {
    if (!land[k]) {
      const seaFloor2 = planFloor ? planFloor[k] : seaFloor;
      // shelves: about a metre deeper every km, then down the slope to the deep sea
      const d = coastKm[k] < 20 ? coastKm[k] : coastKm[k] + (seaKm[k] - coastKm[k]) * smoothstep(20, 60, coastKm[k]);
      if (shelfKm) {
        const sw = shelfKm[k];
        // (the shelf's break a bend over tens of km, not a ledge; the slope about 1.5 %)
        const e = Math.max(0, d - sw);
        height[k] = -Math.min(seaFloor2, 3 + 137 * smoothstep(0, 1, Math.min(d, sw) / sw) * 0.6 + (82 * Math.min(d, sw)) / sw + ((planShare ? 12 + 60 * (1 - smoothstep(0.03, 0.25, planShare[k])) : 15) * e * e) / (e + 60));
      } else height[k] = -Math.min(seaFloor2, 3 + 1.1 * Math.min(d, 140) + 18 * Math.max(0, d - 140));
      continue;
    }
    let v = surf[k];
    const c = near.near[k];
    if (c >= 0) {
      const dKm = near.dist[k];
      const b = cBed[c];
      const D = cDepth[c];
      // a flat floor where a big river wanders (its width grows as the root of the water it carries)
      const floorKm = (plan ? 0.016 : 0.045) * Math.sqrt(cArea[c]);
      const sideKm = plan ? Math.max(7, (2.5 * D) / 1000 / sideTan) : Math.max(0.6 * fcKm, D / 1000 / sideTan);
      const t = Math.max(0, dKm - floorKm) / sideKm;
      if (t < 1 && v > b) {
        const carved = b + (v - b) * smoothstep(0, 1, t);
        // only land that lies in this valley, fading out with height above its bed (not across
        // a ridge into the next one); in the ranges only the floors of big rivers
        let wgt = 1 - smoothstep(1, 1.8, (v - b) / (D + 30));
        if (belt[k] > 0.5) wgt *= smoothstep(150, 1500, cArea[c]);
        v += (carved - v) * wgt;
      }
    }
    cutBy[k] = surf[k] - v;
  }
  // (the cut softened over a cell or two: a valley's edge follows its curve, not the cells of the
  // channel it was measured from)
  blurGrid(cutBy, w, h, 1);
  for (let k = 0; k < N; k++) if (land[k]) height[k] = Math.max(1, surf[k] - cutBy[k]);
  return height;
}
