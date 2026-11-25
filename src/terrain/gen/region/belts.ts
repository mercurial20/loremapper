import { clamp, smoothstep } from '../../../core/math';
import { rangeRelief, type RangeJobRange } from '../../rangeUplift';
import { components, distanceField, thresholdForFraction } from '../grid';
import type { RegionRange } from '../region';
import { blurGrid } from './lines';
import type { Rifts } from './rifts';
import type { Setting } from './setting';
import type { Shore } from './shore';

/** Most cells the erosion of the land works on (it runs coarser on bigger grids). */
const EROSION_CELLS = 4_300_000;

/** The mountain belts, and the coast as they leave it. */
export interface Belts {
  ranges: RegionRange[];
  /** A drawn layout: the land rising toward its ranges, m. */
  piedmont: Float32Array | null;
  /** 1 on a crest, 0 beyond the belt; and the foothills about it. */
  belt: Float32Array;
  foot: Float32Array;
  /** The ranges' relief as rivers carve it, on the whole grid, land and sea alike. */
  carveRanges: () => Float32Array;
  /** A drawn layout: that relief, made already. */
  planRaw: Float32Array | null;
  /** A drawn layout's ranges that rise from the sea: how near each cell is to one, and how much of their relief lies under water, m. */
  marine: Float32Array | null;
  marineDrop: number;
  isCoast: Uint8Array;
  /** Each cell's distance to the coast, km. */
  coastKm: Float32Array;
}

/** Plate boundaries where plates collide: mountain belts (a plan's crest lines in their place); the land as the belts, the rifts and the closed seas leave it; and its coast. */
export function beltsOf(setting: Setting, shore: Shore, rifts: Rifts): Belts {
  const { g, o, w, h, N, kmCell, mapKm, fk, big, rnd, noise, n2, mountains, plan } = setting;
  const { landness, cu, cv, style, fixedShore } = shore;
  const { rift, riftShoulder, t, land } = rifts;
  o.progress?.('Moving tectonic plates', 0);
  const ranges: RegionRange[] = [];
  // How many belts: as many as cover the share of the land asked for (a belt with its foothills
  // covers about 1.4 times its width across a map it crosses). Their width is a real range's
  // (Pyrenees 80–100 km, Caucasus 100–180, Alps 150–250), whatever the map's size: on a small map
  // a belt is rarer, not narrower. Their height is the other setting's.
  const amount = clamp(o.ranges, 0, 1);
  const cover = 0.5 * amount ** 1.1;
  // (on a region a belt crosses the whole map; on a big map it is about 0.95·fk long and as many
  // are raised as cover the share of its land)
  const beltLen = 0.95 * fk;
  const expected =
    amount < 0.03 || mountains < 0.05 ? 0 : big ? (cover * style.belts * o.landFraction * mapKm * mapKm) / (1.4 * 125 * beltLen) : (cover * style.belts * mapKm) / (1.4 * 125);
  let count = Math.min(big ? Math.round(mapKm / 800) : 4, Math.floor(expected) + (rnd() < expected % 1 ? 1 : 0));
  // a piece of a continent has its range whenever there are ranges at all (it is why one draws
  // such a map); its width then gives the share of the land asked for
  if (!count && amount >= 0.2 && mountains >= 0.05 && style.belts >= 0.8) count = 1;
  // an island: half of them have a massif (Corsica, Kyushu), the rest a volcano or two
  if (!count && amount >= 0.2 && mountains >= 0.05 && o.layout === 'isle' && rnd() < 0.5) count = 1;
  if (plan) count = 0;
  const beltWidth = !count ? 0 : big ? clamp((cover * style.belts * o.landFraction * mapKm * mapKm) / (1.4 * count * beltLen), 40, 200) : clamp((cover * style.belts * mapKm) / (1.4 * count), 40, 200);
  // where the land is (belts rise where continents collide: across land, not along coasts)
  const landAt = (mx: number, my: number) => {
    const i = Math.floor((mx - g.x0) / g.step);
    const j = Math.floor((my - g.y0) / g.step);
    return i >= 0 && j >= 0 && i < w && j < h ? land[j * w + i] : 0;
  };
  for (let b = 0; b < count; b++) {
    // a line through the middle part of the map, bending gently over hundreds of km; of a few
    // tried, the one that runs most over land (and away from the belts already placed)
    let px = 0;
    let py = 0;
    let ang = 0;
    let best = -1;
    for (let tries = 0; tries < 16; tries++) {
      const cx = (0.15 + 0.7 * rnd()) * g.W * o.cellKm;
      const cy = (0.15 + 0.7 * rnd()) * g.H * o.cellKm;
      const ca = rnd() * Math.PI;
      let on = 0;
      let all = 0;
      const reach = big ? beltLen / 2 : mapKm;
      for (let s2 = -reach; s2 <= reach; s2 += reach / 40) {
        const mx = (cx + Math.cos(ca) * s2) / o.cellKm;
        const my = (cy + Math.sin(ca) * s2) / o.cellKm;
        if (mx < 0 || my < 0 || mx >= g.W || my >= g.H) continue;
        all++;
        on += landAt(mx, my);
        for (const r of ranges) for (const [qx, qy] of r.points) if (Math.hypot(qx - mx, qy - my) * o.cellKm < r.widthKm) on -= 0.02;
      }
      const score = all ? on / all : -1;
      if (score > best) {
        best = score;
        px = cx;
        py = cy;
        ang = ca;
      }
    }
    // an island's mountains are a massif in its middle (Corsica, Kyushu), not a wall from coast
    // to coast
    const isleLike = o.layout === 'isle' || o.layout === 'mainland';
    if (isleLike && b === 0) {
      px = cu * g.W * o.cellKm;
      py = cv * g.H * o.cellKm;
    }
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const width = Math.min(0.4 * mapKm, clamp(beltWidth * (0.75 + 0.5 * rnd()) * (isleLike ? 1.25 : 1), 40, 220));
    const bend = 0.08 * fk;
    const L = isleLike ? (0.16 + 0.08 * rnd()) * mapKm : big ? (0.35 + 0.25 * rnd()) * fk : 1.6 * mapKm;
    const pts: [number, number][] = [];
    for (let s = -L; s <= L; s += Math.max(2 * o.cellKm, width / 4)) {
      const off = bend * noise.fbm(s / 350, b * 7.3, 3.1, 1, 3);
      const x = px + dx * s - dy * off;
      const y = py + dy * s + dx * off;
      // only the part over the map (and a belt's width around it)
      const mx = x / o.cellKm;
      const my = y / o.cellKm;
      const pad = width / o.cellKm;
      if (mx < -pad || my < -pad || mx > g.W + pad || my > g.H + pad) continue;
      pts.push([mx, my]);
    }
    if (pts.length < 2) continue;
    const peak = clamp((1600 + 5200 * Math.pow(mountains, 1.3)) * (0.7 + 0.45 * rnd()), 700, o.maxElevation * 0.95);
    ranges.push({ points: pts, heightM: Math.round(peak / 10) * 10, widthKm: Math.round(width), asymmetry: Math.round((rnd() * 1.2 - 0.6) * 100) / 100, seed: Math.floor(rnd() * 1e9) });
  }

  // (drawn crests bend a little on their way, tens of km over hundreds: no ruled mountain fronts, and
  // lines that meet still meet, the bend being the map's)
  if (plan)
    for (const r of plan.ranges)
      ranges.push({
        ...r,
        points: r.points.map(([cx, cy]) => {
          const kx = cx * o.cellKm;
          const ky = cy * o.cellKm;
          return [cx + (95 * n2(kx, ky, 600, 3, 81.3)) / o.cellKm, cy + (95 * n2(kx, ky, 600, 3, 83.9)) / o.cellKm] as [number, number];
        }),
      });

  // distance (km) from every cell to the nearest crest, and that range's half width
  const crestD = new Float32Array(N).fill(1e9);
  const crestHalf = new Float32Array(N).fill(1);
  // (a drawn layout: the land rising toward its ranges, the higher the range the higher its piedmont)
  const piedmont = plan ? new Float32Array(N) : null;
  if (ranges.length) {
    const isCrest = new Uint8Array(N);
    const half = new Float32Array(N);
    const peakOf = new Float32Array(N);
    for (const r of ranges)
      for (let q = 1; q < r.points.length; q++) {
        const [ax, ay] = r.points[q - 1];
        const [bx, by] = r.points[q];
        const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / g.step) + 1;
        for (let s = 0; s <= steps; s++) {
          const i = Math.floor((ax + ((bx - ax) * s) / steps - g.x0) / g.step);
          const j = Math.floor((ay + ((by - ay) * s) / steps - g.y0) / g.step);
          if (i < 0 || j < 0 || i >= w || j >= h) continue;
          isCrest[j * w + i] = 1;
          half[j * w + i] = r.widthKm / 2;
          peakOf[j * w + i] = Math.max(peakOf[j * w + i], r.heightM);
        }
      }
    const df = distanceField(g, isCrest);
    for (let k = 0; k < N; k++) {
      crestD[k] = df.dist[k];
      if (df.near[k] >= 0) crestHalf[k] = half[df.near[k]];
      if (piedmont && df.near[k] >= 0) piedmont[k] = 0.05 * peakOf[df.near[k]] * Math.exp(-Math.max(0, df.dist[k] - crestHalf[k]) / 300);
    }
    // (smoothed: two ranges' piedmonts meet without a step)
    if (piedmont) blurGrid(piedmont, w, h, Math.max(1, Math.round(50 / kmCell)));
  }
  // the belts (1 on the crest, 0 beyond them), and the foothills around them
  const belt = new Float32Array(N);
  const foot = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const q = crestD[k] / crestHalf[k];
    belt[k] = 1 - smoothstep(0.55, 1.05, q);
    // (the ranges have foothills of their own: this is only the land rising toward them)
    foot[k] = 1 - smoothstep(0.9, 1.7, q);
  }
  /** The ranges' relief as rivers carve it, on the whole grid, land and sea alike. */
  const carveRanges = () => {
    o.progress?.('Raising mountains', 0);
    const rf = Math.max(1, Math.ceil(Math.sqrt(N / EROSION_CELLS)));
    const rw = Math.ceil(w / rf);
    const rh = Math.ceil(h / rf);
    const peakM = Math.max(...ranges.map((r) => r.heightM));
    const lineOf = (r: RegionRange, f: number) => ({
      pts: Float32Array.from(r.points.flatMap(([x, y]) => [(x - g.x0) / (g.step * rf), (y - g.y0) / (g.step * rf)])),
      h0: f,
      h1: f,
      freeStart: true,
      freeEnd: true,
    });
    // (a drawn layout's many small marine ridges share a job by width: each range of a job costs a
    // field the size of the map)
    const single = ranges.filter((r) => !((r as { marine?: boolean }).marine && r.widthKm < 140));
    const small = ranges.filter((r) => !single.includes(r));
    const bins = [45, 70, 100, 140].map((top, i, all) => small.filter((r) => r.widthKm < top && r.widthKm >= (i ? all[i - 1] : 0))).filter((b) => b.length);
    const jobRanges: RangeJobRange[] = [
      ...single.map((r) => ({ height: r.heightM / peakM, seed: r.seed % 1_000_003, halfWidth: r.widthKm / 2 / (kmCell * rf), irregularity: 0.6, asymmetry: r.asymmetry, lines: [lineOf(r, 1)] })),
      ...bins.map((b) => {
        const top = Math.max(...b.map((r) => r.heightM));
        return { height: top / peakM, seed: b[0].seed % 1_000_003, halfWidth: b.reduce((m, r) => m + r.widthKm, 0) / b.length / 2 / (kmCell * rf), irregularity: 0.8, asymmetry: 0, lines: b.map((r) => lineOf(r, r.heightM / top)) };
      }),
    ];
    const { relief } = rangeRelief({ w: rw, h: rh, cellKm: kmCell * rf, ox: g.x0, oy: g.y0, scale: g.step * rf, ranges: jobRanges, peakM, seed: 0, steps: 32, coarseToFine: true, refineSteps: 10, sharp: !!plan });
    const out = new Float32Array(N);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const fx = Math.min(rw - 1, (i + 0.5) / rf - 0.5);
        const fy = Math.min(rh - 1, (j + 0.5) / rf - 0.5);
        const ix = Math.max(0, Math.floor(fx));
        const iy = Math.max(0, Math.floor(fy));
        const tx = Math.max(0, fx - ix);
        const ty = Math.max(0, fy - iy);
        const at = (x: number, y: number) => relief[Math.min(rh - 1, y) * rw + Math.min(rw - 1, x)];
        out[j * w + i] = (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
      }
    return out;
  };
  // (a drawn layout's marine ranges rise from the sea: the shore is where their relief, carved by
  // the same rivers before the sea came in, stands above the water; their valleys are straits)
  const planRaw = plan && ranges.length ? carveRanges() : null;
  const marine = plan && ranges.some((r) => (r as { marine?: boolean }).marine) ? new Float32Array(N) : null;
  const marineDrop = plan?.marineDropM ?? 700;
  if (marine) {
    const isCrest = new Uint8Array(N);
    const halfM = new Float32Array(N);
    for (const r of ranges) {
      if (!(r as { marine?: boolean }).marine) continue;
      for (let q = 1; q < r.points.length; q++) {
        const [ax, ay] = r.points[q - 1];
        const [bx, by] = r.points[q];
        const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / g.step) + 1;
        for (let s = 0; s <= steps; s++) {
          const i = Math.floor((ax + ((bx - ax) * s) / steps - g.x0) / g.step);
          const j = Math.floor((ay + ((by - ay) * s) / steps - g.y0) / g.step);
          if (i < 0 || j < 0 || i >= w || j >= h) continue;
          isCrest[j * w + i] = 1;
          halfM[j * w + i] = r.widthKm / 2;
        }
      }
    }
    const df = distanceField(g, isCrest);
    for (let k = 0; k < N; k++) {
      const half = df.near[k] >= 0 ? halfM[df.near[k]] : 1;
      marine[k] = 1 - smoothstep(0.7, 1.6, df.dist[k] / half);
      if (marine[k] > 0.3 && planRaw![k] > marineDrop) land[k] = 1;
    }
  }
  // the belts stand on land: the land widens a little around them (its coast as fractal as any)
  if (ranges.length && !plan) {
    // (on a big map only where there is land already: a range does not bridge the strait between
    // two continents)
    for (let k = 0; k < N; k++) landness[k] += 0.3 * (1 - smoothstep(0.6, 3, crestD[k] / crestHalf[k])) * (big ? smoothstep(t - 0.2, t + 0.1, landness[k]) : 1);
    const t2 = fixedShore ? 0.15 : thresholdForFraction(landness, g, Math.min(0.9, o.landFraction * 1.08));
    for (let k = 0; k < N; k++) land[k] = landness[k] > t2 ? 1 : 0;
  }
  // a rift dies out against a mountain belt (it does not cut through one): its lakes lie in its
  // deepest basins away from the belts
  for (let k = 0; k < N; k++) {
    const away = 1 - smoothstep(0.05, 0.4, foot[k]);
    rift[k] *= away;
    if (land[k] && riftShoulder[k] * away > 0.5) land[k] = 0;
  }
  // a big map's land has few seas shut in by it (Earth: about 1 % of the land, the Caspian, the
  // Black Sea): of those not open to the ocean round the map, the largest is kept if broad and not
  // too big (an inner-sea map: its sea); the rest, and every hole the noise left, are land; rift
  // lakes stay
  if (big && (!fixedShore || plan)) {
    const water = Uint8Array.from(land, (v) => 1 - v);
    const wc = components(g, water);
    const open = new Uint8Array(wc.count);
    for (let i = 0; i < w; i++) {
      for (const k of [i, (h - 1) * w + i]) if (wc.label[k] >= 0) open[wc.label[k]] = 1;
    }
    for (let j = 0; j < h; j++) for (const k of [j * w, j * w + w - 1]) if (wc.label[k] >= 0) open[wc.label[k]] = 1;
    let landKm2 = 0;
    for (let k = 0; k < N; k++) if (land[k]) landKm2 += kmCell * kmCell;
    const lake = new Uint8Array(wc.count);
    for (let k = 0; k < N; k++) if (wc.label[k] >= 0 && riftShoulder[k] > 0.5) lake[wc.label[k]] = 1;
    const shut = [...Array(wc.count).keys()].filter((c) => !open[c] && !lake[c]).sort((a, b) => wc.area[b] - wc.area[a]);
    const keep = new Set<number>();
    if (shut.length && (o.layout === 'innerSea' || wc.area[shut[0]] <= 0.03 * landKm2) && wc.area[shut[0]] >= 0.004 * landKm2) keep.add(shut[0]);
    for (let k = 0; k < N; k++) {
      const c = wc.label[k];
      if (c >= 0 && !open[c] && !lake[c] && !keep.has(c)) land[k] = 1;
    }
  }

  const isCoast = new Uint8Array(N);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (i + 1 < w && land[k] !== land[k + 1]) isCoast[k] = isCoast[k + 1] = 1;
      if (j + 1 < h && land[k] !== land[k + w]) isCoast[k] = isCoast[k + w] = 1;
    }
  const coastKm = distanceField(g, isCoast).dist;
  return { ranges, piedmont, belt, foot, carveRanges, planRaw, marine, marineDrop, isCoast, coastKm };
}
