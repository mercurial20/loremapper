import { smoothstep } from '../../../core/math';
import { distanceField } from '../grid';
import type { RegionPlan } from '../region';
import type { Belts } from './belts';
import { stampLine } from './lines';
import type { Rifts } from './rifts';
import type { Setting } from './setting';
import type { Valleys } from './valleys';

/**
 * What only a drawn layout has, on the finished heights: the sea floor's abyssal hills, trenches
 * and seamounts, the marine ranges' roots; the sea risen into the valleys along the coast; the
 * deltas of the largest rivers; and the coast as it then stands.
 */
export function drawnSeaAndShores(setting: Setting, rifts: Rifts, belts: Belts, valleys: Valleys, height: Float32Array, plan: RegionPlan): void {
  const { g, o, w, h, N, kmCell, n2, xKm, yKm } = setting;
  const { land } = rifts;
  const { planRaw, marine, marineDrop, isCoast, coastKm } = belts;
  const { fcKm, cw, NC, routed, dr, area } = valleys;
  const trenchAt = new Float32Array(N);
  const seamountAt = new Float32Array(N);
  // the sea floor: abyssal hills, trenches, seamounts, and the marine ranges' roots
  for (let k = 0; k < N; k++) {
    if (land[k]) continue;
    const depth = -height[k];
    height[k] += Math.min(1, depth / 1500) * (260 * n2(xKm(k % w), yKm((k / w) | 0), 160, 4, 97.3, 0.55) + 90 * n2(xKm(k % w), yKm((k / w) | 0), 30, 2, 98.1));
  }
  for (const q of plan.trenches ?? [])
    stampLine(q.pts, g, o.cellKm, q.widthKm * 2.2, (k, d, f) => {
      if (land[k]) return;
      // (held once a cell: the deepest value, not one for each stamp of the line)
      const want = -q.depthM * Math.exp(-((d / q.widthKm) ** 2)) * Math.sin(Math.PI * Math.min(1, f + 0.08)) ** 0.5;
      if (want < trenchAt[k]) trenchAt[k] = want;
    });
  for (let k = 0; k < N; k++) if (!land[k] && trenchAt[k] < 0) height[k] = Math.max(-11000, height[k] + trenchAt[k]);
  for (const q of plan.seamounts ?? []) {
    stampLine([[q.u, q.v], [q.u + 1e-6, q.v]], g, o.cellKm, q.rKm * 2.2, (k, d) => {
      if (land[k]) return;
      const want = q.hM * Math.exp(-((d / q.rKm) ** 2));
      if (want > seamountAt[k]) seamountAt[k] = want;
    });
  }
  for (let k = 0; k < N; k++) if (!land[k] && seamountAt[k] > 0) height[k] = Math.min(-12, height[k] + seamountAt[k]);
  if (marine && planRaw)
    for (let k = 0; k < N; k++) if (!land[k] && marine[k] > 0) height[k] += (Math.min(-8, planRaw[k] - marineDrop) - height[k]) * marine[k];
  // the sea rose into the valleys along the coast: estuaries and rias, up from the sea only
  const rise = plan.drownM ?? 0;
  if (rise > 0) {
    const S = new Float32Array(N);
    for (let k = 0; k < N; k++) S[k] = land[k] && coastKm[k] < 200 ? rise * (0.55 + 0.45 * smoothstep(-0.5, 0.5, n2(xKm(k % w), yKm((k / w) | 0), 300, 2, 99.7))) * (1 - smoothstep(90, 200, coastKm[k])) : 0;
    const stack: number[] = [];
    for (let k = 0; k < N; k++) if (!land[k]) stack.push(k);
    const seen = new Uint8Array(N);
    while (stack.length) {
      const k = stack.pop()!;
      const i = k % w;
      const j = (k / w) | 0;
      for (let d = 0; d < 4; d++) {
        const ii = i + (d === 0 ? 1 : d === 1 ? -1 : 0);
        const jj = j + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue;
        const q = jj * w + ii;
        if (seen[q] || !land[q] || height[q] >= S[q]) continue;
        seen[q] = 1;
        stack.push(q);
      }
    }
    for (let k = 0; k < N; k++) {
      if (seen[k]) {
        height[k] = Math.min(-2, height[k] - S[k]);
        land[k] = 0;
      } else if (land[k]) height[k] = Math.max(1, height[k] - S[k]);
    }
  }
  // the largest rivers build deltas out into the sea
  if (plan.deltas) {
    const mouths: { x: number; y: number; A: number }[] = [];
    for (let kc = 0; kc < NC; kc++) {
      if (routed[kc] <= 0) continue;
      const r = dr.rcv[kc];
      if (r < 0 || routed[r] > 0) continue;
      mouths.push({ x: (kc % cw) * fcKm, y: ((kc / cw) | 0) * fcKm, A: area[kc] });
    }
    mouths.sort((a, b) => b.A - a.A);
    const chosen: typeof mouths = [];
    for (const m of mouths) {
      if (chosen.length >= plan.deltas) break;
      if (chosen.every((c) => Math.hypot(c.x - m.x, c.y - m.y) > 500)) chosen.push(m);
    }
    for (const m of chosen) {
      const R = Math.min(190, 0.2 * Math.sqrt(m.A));
      const ci = Math.round(m.x / kmCell);
      const cj = Math.round(m.y / kmCell);
      const reach = Math.ceil((R * 2) / kmCell);
      // which way the sea lies from the mouth
      let sx = 0;
      let sy = 0;
      for (let j = Math.max(0, cj - reach); j <= Math.min(h - 1, cj + reach); j++)
        for (let i = Math.max(0, ci - reach); i <= Math.min(w - 1, ci + reach); i++)
          if (!land[j * w + i]) {
            sx += i - ci;
            sy += j - cj;
          }
      const sl = Math.max(1, Math.hypot(sx, sy));
      sx /= sl;
      sy /= sl;
      for (let j = Math.max(0, cj - reach); j <= Math.min(h - 1, cj + reach); j++)
        for (let i = Math.max(0, ci - reach); i <= Math.min(w - 1, ci + reach); i++) {
          const k = j * w + i;
          if (land[k]) continue;
          const dx = (i - ci) * kmCell;
          const dy = (j - cj) * kmCell;
          const r = Math.hypot(dx, dy);
          const c = (dx * sx + dy * sy) / Math.max(1, r);
          const lim = R * (0.4 + 0.6 * Math.max(0, c)) * (1 + 0.45 * n2(xKm(i), yKm(j), R * 0.6, 4, 101.3, 0.6));
          if (c > 0.05 && r < lim && Math.abs(n2(xKm(i), yKm(j), 70, 1, 103.9)) > 0.018) {
            land[k] = 1;
            height[k] = 1.5 + 4 * (1 - r / lim);
          } else if (c > -0.2 && r < lim * 1.7) height[k] = Math.max(height[k], -3 - 35 * Math.max(0, r / lim - 0.6));
        }
    }
  }
  // the coast as it now stands
  isCoast.fill(0);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (i + 1 < w && land[k] !== land[k + 1]) isCoast[k] = isCoast[k + 1] = 1;
      if (j + 1 < h && land[k] !== land[k + w]) isCoast[k] = isCoast[k + w] = 1;
    }
  coastKm.set(distanceField(g, isCoast).dist);
}
