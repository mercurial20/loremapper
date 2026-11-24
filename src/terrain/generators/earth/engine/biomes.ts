import { smoothstep } from '../../../../core/math';
import { Simplex3, subSeed } from '../../../../core/noise3';
import { BIOME_CHANNELS } from '../../../../core/planet';
import { BIOME_DESERT, BIOME_FARM, BIOME_ROCK, BIOME_SNOW, biomeWeights, type Climate } from '../../../gen/climate';
import { distanceField, dxKm, dyKm, latOf, lonOf, sampleAt, type Grid } from '../../../gen/grid';
import type { GenRiver } from '../../contract';
import type { GenParams } from './params';
import { densify } from './shape';

/** Biome weights from climate, relief and water (rivers, flow, coasts). */
export function paintBiomes(
  p: GenParams,
  mid: Grid,
  h: Float32Array,
  clim: Climate,
  coastKm: Float32Array,
  flow: Float32Array,
  maxFlow: number,
  rivers: GenRiver[],
  bg: { x0: number; y0: number; w: number; h: number },
  /** The finished land, where it is finer than the working grid's sketch: heights (m above the sea) over the region `x0, y0, w, h` of world cells of `km` km. */
  fine?: { height: Float32Array; x0: number; y0: number; w: number; h: number; km: number } | null,
): Uint8Array {
  const N = mid.w * mid.h;
  // round watered fields, whatever the climate (a drawn layout)
  const fields = p.plan?.oases ? new Uint8Array(bg.w * bg.h) : null;
  if (fields)
    for (const q of p.plan!.oases!) {
      const cx = (q.u * p.W) / 2;
      const cy = (q.v * p.H) / 2;
      const r = q.rKm / (2 * p.flat!.cellKm!);
      for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(bg.h - 1, Math.ceil(cy + r)); j++)
        for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(bg.w - 1, Math.ceil(cx + r)); i++) if (Math.hypot(i + 0.5 - cx, j + 0.5 - cy) <= r) fields[j * bg.w + i] = 1;
    }
  // slope (m per km) on the working grid
  const slope = new Float32Array(N);
  for (let j = 0; j < mid.h; j++) {
    // (a cell's true size: on a flat map's region it is a fraction of a km)
    const dy = dyKm(mid, j);
    const dx = dxKm(mid, j);
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      const l = mid.wrap ? j * mid.w + ((i - 1 + mid.w) % mid.w) : j * mid.w + Math.max(0, i - 1);
      const r = mid.wrap ? j * mid.w + ((i + 1) % mid.w) : j * mid.w + Math.min(mid.w - 1, i + 1);
      const u = Math.max(0, j - 1) * mid.w + i;
      const d = Math.min(mid.h - 1, j + 1) * mid.w + i;
      slope[k] = Math.hypot((Math.max(0, h[r]) - Math.max(0, h[l])) / (2 * dx), (Math.max(0, h[d]) - Math.max(0, h[u])) / (2 * dy));
    }
  }
  // distance to the nearest river, and how big that river is
  const onRiver = new Uint8Array(N);
  const size = new Float32Array(N);
  for (const r of rivers)
    for (const [x, y] of densify(r.points, mid.step * 0.5)) {
      let i = Math.floor((x - mid.x0) / mid.step);
      const j = Math.floor((y - mid.y0) / mid.step);
      if (mid.wrap) i = ((i % mid.w) + mid.w) % mid.w;
      if (i < 0 || i >= mid.w || j < 0 || j >= mid.h) continue;
      const k = j * mid.w + i;
      onRiver[k] = 1;
      size[k] = Math.max(size[k], r.widthKm);
    }
  const riv = distanceField(mid, onRiver, 2000);
  const patchN = new Simplex3(subSeed(p.seed, 70));
  // on a region a few hundred km across: fields and the reach of rivers and the sea at their own
  // size (a planet's cells are 11 km; there, they are the size of a few of them)
  const regional = !!p.flat?.cellKm;
  const riverKm = regional ? 12 : 110;
  const bigRiverKm = regional ? 8 : 75;
  const coastReachKm = regional ? 20 : 90;
  const patchF = regional ? 1600 : 40;
  const out = new Uint8Array(bg.w * bg.h * BIOME_CHANNELS);
  const wts = new Float32Array(BIOME_CHANNELS);
  const logMax = Math.log(maxFlow);
  for (let j = 0; j < bg.h; j++)
    for (let i = 0; i < bg.w; i++) {
      const wx = (bg.x0 + i) * 2 + 1;
      const wy = (bg.y0 + j) * 2 + 1;
      // nearest working-grid cell for the discrete fields
      let mi = Math.floor((wx - mid.x0) / mid.step);
      const mj = Math.min(mid.h - 1, Math.max(0, Math.floor((wy - mid.y0) / mid.step)));
      mi = mid.wrap ? ((mi % mid.w) + mid.w) % mid.w : Math.min(mid.w - 1, Math.max(0, mi));
      const mk = mj * mid.w + mi;
      // coastal lowlands sit only metres above the sea: land if either the cell or its neighbourhood is
      let e = sampleAt(h, mid, wx, wy);
      // The cover lies on the land as it was finished, not as it was sketched: a valley cut into
      // a range is as much warmer than the crest over it as it is lower (forest up the valley,
      // rock and snow on the crests), and its floor is level where the sketch had a slope.
      let warmer = 0;
      let steep = slope[mk];
      if (fine) {
        const fi = Math.floor(wx - 1 - fine.x0);
        const fj = Math.floor(wy - 1 - fine.y0);
        if (fi >= 0 && fj >= 0 && fi + 1 < fine.w && fj + 1 < fine.h) {
          const fk = fj * fine.w + fi;
          const a = fine.height[fk];
          const b = fine.height[fk + 1];
          const c = fine.height[fk + fine.w];
          const d = fine.height[fk + fine.w + 1];
          const here = (a + b + c + d) / 4;
          if (Math.max(a, b, c, d) <= 0) continue;
          const sketched = Math.max(1, e, h[mk]);
          e = Math.max(1, here);
          warmer = ((sketched - e) / 1000) * 6.5;
          // (over some cells about, as the sketch's slope is over a cell of its own)
          const r = Math.max(1, Math.round(mid.step / 2));
          const i0 = Math.max(0, fi - r);
          const i1 = Math.min(fine.w - 1, fi + 1 + r);
          const j0 = Math.max(0, fj - r);
          const j1 = Math.min(fine.h - 1, fj + 1 + r);
          const up = (v: number) => Math.max(0, v);
          steep = Math.hypot((up(fine.height[fj * fine.w + i1]) - up(fine.height[fj * fine.w + i0])) / ((i1 - i0) * fine.km), (up(fine.height[j1 * fine.w + fi]) - up(fine.height[j0 * fine.w + fi])) / ((j1 - j0) * fine.km));
        } else {
          if (e <= 0 && h[mk] <= 0) continue;
          e = Math.max(e, h[mk], 1);
        }
      } else {
        if (e <= 0 && h[mk] <= 0) continue;
        e = Math.max(e, h[mk], 1);
      }
      const dRiver = riv.dist[mk];
      const bigness = riv.near[mk] >= 0 ? smoothstep(3, 9, size[riv.near[mk]]) : 0;
      const lat = latOf(mid, wy);
      const lon = lonOf(mid, wx);
      biomeWeights(
        {
          t: sampleAt(clim.temp, mid, wx, wy) + warmer,
          // (a drawn layout: moisture uneven at every scale, wetter along rivers, so forest gives way to
          // steppe through groves and strips, not along one edge)
          r: p.plan
            ? sampleAt(clim.rain, mid, wx, wy) * (1 + 0.5 * patchN.fbm((wx * p.flat!.cellKm!) / 350, (wy * p.flat!.cellKm!) / 350, 5.5, 1, 5, 0.6)) + 0.3 * Math.exp(-dRiver / 16)
            : sampleAt(clim.rain, mid, wx, wy),
          elev: e,
          slope: steep,
          flow: flow[mk] > 1 ? Math.max(0, Math.log(flow[mk]) / logMax) : 0,
          river: Math.exp(-dRiver / riverKm),
          bigRiver: Math.exp(-dRiver / bigRiverKm) * bigness,
          // (as far, for the farmland a coast draws, as 90 km on a planet)
          coast: coastKm[mk] * (90 / coastReachKm),
          patch: 0.5 + 0.5 * patchN.fbm(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat), patchF, 2),
          dry: sampleAt(clim.dry, mid, wx, wy),
        },
        wts,
      );
      if (fields?.[j * bg.w + i]) {
        wts.fill(0);
        wts[BIOME_FARM] = 1;
      }
      let total = 0;
      for (let c = 0; c < BIOME_CHANNELS; c++) total += wts[c];
      total = Math.max(1, total);
      const o = (j * bg.w + i) * BIOME_CHANNELS;
      for (let c = 0; c < BIOME_CHANNELS; c++) out[o + c] = (wts[c] / total) * 235;
    }
  return out;
}

/**
 * A waterless world: the old ocean floors become lowland basins between 20 m
 * and the old coastline (now 400 m up), and the land keeps its own relief on
 * top, so mountains stay mountains. The mid grid `h` is changed in place; the
 * returned function applies the same mapping to other heights.
 */
export function dryOut(h: Float32Array, maxE: number): (v: number) => number {
  const BASIN = 20;
  const SHORE = 400;
  let lo = -1;
  let hi = 1;
  for (const v of h) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  // land rises from the old shore; squeeze it only if it would pass the summit height
  const up = Math.min(1, (maxE * 0.95 - SHORE) / hi);
  const f = (v: number) => (v <= 0 ? BASIN + (SHORE - BASIN) * (1 - v / lo) : SHORE + v * up);
  for (let i = 0; i < h.length; i++) h[i] = f(h[i]);
  return (v) => Math.max(5, f(v));
}

/**
 * Biomes of a waterless world. Sand: dune seas in the basins and lowlands,
 * bare rock on slopes and in outcrops across the highlands. Snow: snowfields,
 * with bare rock and ground on slopes and in broad windswept patches.
 */
export function paintSurface(p: GenParams, mid: Grid, h: Float32Array, bg: { x0: number; y0: number; w: number; h: number }): Uint8Array {
  const out = new Uint8Array(bg.w * bg.h * BIOME_CHANNELS);
  const n = new Simplex3(subSeed(p.seed, 71));
  const dy = dyKm(mid);
  const sand = p.surface === 'sand';
  // highlands: the upper part of the relief (the old continents)
  const sorted = Float32Array.from(h).sort();
  const q50 = sorted[Math.floor(sorted.length * 0.5)];
  const q80 = sorted[Math.floor(sorted.length * 0.8)];
  for (let j = 0; j < bg.h; j++)
    for (let i = 0; i < bg.w; i++) {
      const wx = (bg.x0 + i) * 2 + 1;
      const wy = (bg.y0 + j) * 2 + 1;
      // slope (m per km) from the working grid, a cell apart each way
      const st = mid.step;
      const e = sampleAt(h, mid, wx, wy);
      const gx = (sampleAt(h, mid, wx + st, wy) - sampleAt(h, mid, wx - st, wy)) / (2 * dy);
      const gy = (sampleAt(h, mid, wx, wy + st) - sampleAt(h, mid, wx, wy - st)) / (2 * dy);
      const slope = Math.hypot(gx, gy);
      const lat = latOf(mid, wy);
      const lon = lonOf(mid, wx);
      const x = Math.cos(lat) * Math.cos(lon);
      const y = Math.cos(lat) * Math.sin(lon);
      const z = Math.sin(lat);
      // broad patches with ragged edges
      const patch = 0.5 + 0.5 * (0.7 * n.fbm(x, y, z, 3.5, 4) + 0.3 * n.fbm(x + 4.1, y, z, 16, 2));
      const steep = smoothstep(6, 26, slope);
      const high = smoothstep(q50, q80, e);
      const bare = sand ? Math.max(steep, high * smoothstep(0.52, 0.68, patch) * 0.9) : Math.max(steep * 0.9, smoothstep(0.56, 0.7, patch) * (0.55 + 0.35 * high));
      const o = (j * bg.w + i) * BIOME_CHANNELS;
      out[o + (sand ? BIOME_DESERT : BIOME_SNOW)] = (1 - bare) * 235;
      out[o + BIOME_ROCK] = bare * 235;
    }
  return out;
}
