import { clamp, mulberry32, smoothstep } from '../../../../../core/math';
import { Simplex3, subSeed } from '../../../../../core/noise3';
import { rangeRelief, type RangeJobRange } from '../../../../rangeUplift';
import { components, distanceField, thresholdForFraction, type Grid } from './grid';
import { accumulate, drain, steepest } from './hydrology';
import { applyBelts, type RealBelt } from './realBelts';

/*
 * A region's land at its true size (a flat map up to a few thousand km across): every form as
 * large as it is on Earth, whatever the size of the map. Across 500 km, Earth shows a part of one
 * or two plates: a mountain belt or two where plates collide (100–250 km wide, as the Caucasus or
 * the Alps), and around them plains, hills and plateaus, cut by rivers. So here:
 *
 * - 0–2 plate boundaries cross the region (more on bigger maps and with more mountains); where
 *   plates collide a belt rises, as a mountain range object carved by the same river erosion as a
 *   drawn one (its relief kept apart, so it can be reshaped);
 * - land and sea from fields as large as the region, with a fractal coast down to the cell;
 * - the rest of the land gently uplifted (plains), more so in zones of hills, foothills and
 *   plateaus, and carved by the same erosion: valleys and ridges come from water, not from noise;
 * - seas shallow near the coast, as continental shelves are (about a metre deeper every km).
 */

export interface RegionRange {
  /** Crest, world cells. */
  points: [number, number][];
  heightM: number;
  widthKm: number;
  asymmetry: number;
  seed: number;
}

export interface RegionalRelief {
  land: Uint8Array;
  /** Metres above sea level (negative at sea), on the grid. */
  h: Float32Array;
  /** The ranges' share of `h`. */
  rangeRelief: Float32Array;
  ranges: RegionRange[];
  /** Distance to the coast, km: positive on land, negative at sea (smooth across the coast). */
  coastSigned: Float32Array;
  /** A drawn layout's broad surfaces, metres. */
  base?: Float32Array;
}

/**
 * How the land lies on the map: wholly inside it (sea all round the edges) as one or several
 * landmasses, or running on past its edges as part of a larger land (`part`).
 */
/**
 * A layout the map maker drew: their land and their crest lines take the place of the random ones;
 * water, rock and climate still make the relief.
 */
export interface RegionPlan {
  /** 1 land, 0 sea, row by row across the whole map. */
  land: Uint8Array;
  landW: number;
  landH: number;
  ranges: (RegionRange & { marine?: boolean })[];
  /** Broad land at its own height (a plateau, a tilted tableland): an outline in map fractions, a height, or heights from one point to another. */
  surfaces?: { pts: MapPoint[]; h0: number; h1?: number; from?: MapPoint; to?: MapPoint; softKm?: number; warpKm?: number }[];
  /** Valleys laid out by hand: a river's course and the level it falls by along it (a border river, a gorge through a range). */
  troughs?: { pts: MapPoint[]; widthKm: number; h0: number; h1: number }[];
  /** Rifts where the land is pulled apart: a sunken floor between raised shoulders. */
  rifts?: { pts: MapPoint[]; widthKm: number; depthM: number; shoulderM: number }[];
  /** Depth of the open ocean, metres. */
  abyssM?: number;
  /** Seas of their own depth. */
  seas?: { pts: MapPoint[]; depthM: number; softKm?: number }[];
  /** Deep trenches along a line, metres below the sea floor around them. */
  trenches?: { pts: MapPoint[]; widthKm: number; depthM: number }[];
  /** Volcanoes and small hill islands that stand above the sea. */
  isles?: { u: number; v: number; rKm: number; hM: number; stretch?: number; deg?: number; ring?: number; rough?: number }[];
  /** Mountains that stay below the sea, metres above the floor. */
  seamounts?: { u: number; v: number; rKm: number; hM: number }[];
  /** How much of a marine range's relief lies under water, metres. */
  marineDropM?: number;
  /** Hollows for lakes, dug into the finished relief. */
  basins?: { u: number; v: number; rxKm: number; ryKm: number; deg: number; depthM: number }[];
  /** How far the sea has risen into the valleys along the coast, metres (estuaries, rias). */
  drownM?: number;
  /** How many of the largest rivers end in a delta. */
  deltas?: number;
  /** Real mountain systems laid along lines on the map. */
  belts?: RealBelt[];
  /** Winds that bring water, and how much of the rain each makes (else the one wind alone). */
  winds?: { fromDeg: number; share: number }[];
  /** Regions with their own climate (see Sketch.climate). */
  climate?: { pts: MapPoint[]; rain?: number; temp?: number }[];
  /** Round watered fields, whatever the climate. */
  oases?: { u: number; v: number; rKm: number }[];
}

type MapPoint = [u: number, v: number];

/** Point in polygon. */
function insidePoly(poly: MapPoint[], u: number, v: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ui, vi] = poly[i];
    const [uj, vj] = poly[j];
    if (vi > v !== vj > v && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) c = !c;
  }
  return c;
}

/** A hand-drawn line made to wander: subdivided, each point off the line by noise. */
function wobbleLine(pts: MapPoint[], cellKm: number, g: Grid, ampKm: number, noiseAt: (xKm: number, yKm: number, z: number) => number): MapPoint[] {
  const Wkm = g.W * cellKm;
  const Hkm = g.H * cellKm;
  const out: MapPoint[] = [];
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0] * Wkm;
    const ay = pts[i - 1][1] * Hkm;
    const bx = pts[i][0] * Wkm;
    const by = pts[i][1] * Hkm;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 20));
    for (let s = i === 1 ? 0 : 1; s <= n; s++) {
      const x = ax + ((bx - ax) * s) / n;
      const y = ay + ((by - ay) * s) / n;
      out.push([(x + ampKm * noiseAt(x, y, 121.3)) / Wkm, (y + ampKm * noiseAt(x, y, 123.9)) / Hkm]);
    }
  }
  return out;
}

/** Stamp a polyline across a grid: for each cell within reach, its distance (km) and how far along the line it lies (0 … 1). */
function stampLine(pts: MapPoint[], g: Grid, cellKm: number, reachKm: number, visit: (k: number, dKm: number, t: number) => void) {
  const Wkm = g.W * cellKm;
  const Hkm = g.H * cellKm;
  const km = pts.map(([u, v]) => [u * Wkm, v * Hkm]);
  let total = 0;
  for (let i = 1; i < km.length; i++) total += Math.hypot(km[i][0] - km[i - 1][0], km[i][1] - km[i - 1][1]);
  const stepKm = cellKm * g.step;
  const r = Math.ceil(reachKm / stepKm) + 1;
  let run = 0;
  for (let i = 1; i < km.length; i++) {
    const [ax, ay] = km[i - 1];
    const [bx, by] = km[i];
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(len / (0.5 * Math.max(stepKm, reachKm / 4))));
    for (let s = 0; s <= n; s++) {
      const f = s / n;
      const x = ax + (bx - ax) * f;
      const y = ay + (by - ay) * f;
      const ci = Math.round(x / stepKm - g.x0 / g.step);
      const cj = Math.round(y / stepKm - g.y0 / g.step);
      for (let j = Math.max(0, cj - r); j <= Math.min(g.h - 1, cj + r); j++)
        for (let q = Math.max(0, ci - r); q <= Math.min(g.w - 1, ci + r); q++) {
          const d = Math.hypot((q + 0.5) * stepKm - x, (j + 0.5) * stepKm - y);
          if (d <= reachKm) visit(j * g.w + q, d, (run + f * len) / Math.max(1e-6, total));
        }
    }
    run += len;
  }
}

export type RegionLayout = 'part' | 'coast' | 'peninsula' | 'inland' | 'isle' | 'crater' | 'continents' | 'pangaea' | 'mainland' | 'archipelago' | 'innerSea' | 'shattered';

/** What kind of mountains each layout has: belts where plates collide, island arcs, rifts. */
const MOUNTAIN_STYLE: Record<RegionLayout, { belts: number; arcs: number; rifts: number }> = {
  part: { belts: 1.2, arcs: 0.1, rifts: 1 },
  coast: { belts: 1, arcs: 0.2, rifts: 1 },
  peninsula: { belts: 0.8, arcs: 0.2, rifts: 0.6 },
  inland: { belts: 1.2, arcs: 0, rifts: 1 },
  isle: { belts: 0.45, arcs: 0.3, rifts: 0 },
  crater: { belts: 0, arcs: 0, rifts: 0 },
  continents: { belts: 1, arcs: 0.3, rifts: 1 },
  pangaea: { belts: 1, arcs: 0.2, rifts: 1 },
  mainland: { belts: 0.8, arcs: 0.7, rifts: 0.5 },
  archipelago: { belts: 0.2, arcs: 1, rifts: 0.3 },
  innerSea: { belts: 0.8, arcs: 0.2, rifts: 0.6 },
  shattered: { belts: 0.8, arcs: 0.2, rifts: 0.5 },
};

export interface RegionalOptions {
  seed: number;
  layout: RegionLayout;
  /** km per world cell. */
  cellKm: number;
  landFraction: number;
  mountains: number;
  /** 0 … 1: how much of the land the ranges cover (0.5 about a quarter, as on Earth). */
  ranges: number;
  roughness: number;
  maxElevation: number;
  /** Deepest sea floor, metres below sea level. */
  maxDepth: number;
  plan?: RegionPlan;
  progress?: (stage: string, f: number) => void;
}

/** Over this many km from the coast a belt's mountains come down to the shore. */
const COAST_EASE_KM = 12;
/** Most cells the erosion of the land works on (it runs coarser on bigger grids). */
const EROSION_CELLS = 4_300_000;

/** Box blur in place, three passes (about a Gaussian), edges clamped. */
function blurGrid(a: Float32Array, w: number, h: number, r: number) {
  const line = new Float32Array(Math.max(w, h));
  for (let p = 0; p < 3; p++) {
    for (let j = 0; j < h; j++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[j * w + Math.min(w - 1, Math.max(0, i))];
      for (let i = 0; i < w; i++) {
        line[i] = s / (2 * r + 1);
        s += a[j * w + Math.min(w - 1, i + r + 1)] - a[j * w + Math.max(0, i - r)];
      }
      a.set(line.subarray(0, w), j * w);
    }
    for (let i = 0; i < w; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += a[Math.min(h - 1, Math.max(0, j)) * w + i];
      for (let j = 0; j < h; j++) {
        line[j] = s / (2 * r + 1);
        s += a[Math.min(h - 1, j + r + 1) * w + i] - a[Math.max(0, j - r) * w + i];
      }
      for (let j = 0; j < h; j++) a[j * w + i] = line[j];
    }
  }
}

export function regionalRelief(g: Grid, o: RegionalOptions): RegionalRelief {
  const { w, h } = g;
  const N = w * h;
  const kmCell = o.cellKm * g.step;
  const mapKm = Math.max(g.W, g.H) * o.cellKm;
  // The size of the land's forms, km: the map's own size up to 3000 km (a region's continent,
  // its bays and islands scale with it), no more beyond: a bigger map shows more continents, each
  // of its true size, not one continent blown up.
  const fk = Math.min(mapKm, 3000);
  const big = mapKm >= 3000;
  const rnd = mulberry32(subSeed(o.seed, 400));
  const noise = new Simplex3(subSeed(o.seed, 401));
  const n2 = (xKm: number, yKm: number, lambdaKm: number, octaves: number, z: number, gain = 0.5) => noise.fbm(xKm / lambdaKm, yKm / lambdaKm, z, 1, octaves, gain);
  const xKm = (i: number) => (g.x0 + (i + 0.5) * g.step) * o.cellKm;
  const yKm = (j: number) => (g.y0 + (j + 0.5) * g.step) * o.cellKm;
  const mountains = clamp(o.mountains, 0, 1);
  const rough = clamp(o.roughness, 0, 1);
  const plan = o.plan;

  // ---- land and sea: fields as large as the region, a fractal coast down to the cell
  o.progress?.('Shaping coasts', 0);
  const landness = new Float32Array(N);
  const coastOct = Math.max(3, Math.round(Math.log2((0.18 * fk) / (2 * kmCell))));
  // the middle of the land, a little off the map's middle
  // (an island stays nearer the middle: off it, the sea round the map would cut its side straight)
  const off = o.layout === 'isle' || o.layout === 'mainland' ? 0.07 : 0.16;
  const cu = 0.5 + (rnd() - 0.5) * off;
  const cv = 0.5 + (rnd() - 0.5) * off;
  // the side open layouts face (where their land lies): a direction, unit length
  const side = rnd() * Math.PI * 2;
  const dirX = Math.cos(side);
  const dirY = Math.sin(side);
  const style = MOUNTAIN_STYLE[o.layout];
  // a meteorite's crater (Chicxulub is 180 km across): its middle and size
  const craterX = (0.4 + 0.2 * rnd()) * g.W * o.cellKm;
  const craterY = (0.4 + 0.2 * rnd()) * g.H * o.cellKm;
  const craterR = (0.16 + 0.1 * rnd()) * mapKm;
  // (its outline not ruled: its radius wanders by some per cent around it)
  const craterD = (x: number, y: number) => Math.hypot(x - craterX, y - craterY) / craterR + 0.07 * n2(x, y, 0.35 * craterR, 3, 24.1);
  // inland and crater maps are land wherever their own shape says (no share of sea to meet)
  const fixedShore = o.layout === 'inland' || o.layout === 'crater' || !!plan;
  // a drawn coast: how far each cell lies inside its land, km (negative at sea)
  let planKm: Float32Array | null = null;
  if (plan) {
    const isLand = new Uint8Array(N);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const lx = Math.min(plan.landW - 1, Math.floor(((g.x0 + (i + 0.5) * g.step) / g.W) * plan.landW));
        const ly = Math.min(plan.landH - 1, Math.floor(((g.y0 + (j + 0.5) * g.step) / g.H) * plan.landH));
        isLand[j * w + i] = plan.land[ly * plan.landW + lx];
      }
    const toSea = distanceField(g, Uint8Array.from(isLand, (v) => 1 - v)).dist;
    const toLand = distanceField(g, isLand).dist;
    planKm = new Float32Array(N);
    for (let k = 0; k < N; k++) planKm[k] = isLand[k] ? toSea[k] : -toLand[k];
  }
  // ---- big maps (over 3000 km): the land placed as bodies of their true size: continents of
  // their own (or a supercontinent split by rifts, or groups of islands), set apart across the map
  type Body = { x: number; y: number; r: number; e: number; a: number; group: number };
  const bodies: Body[] = [];
  const splits: { x: number; y: number; a: number; w: number; len: number }[] = [];
  const mains: { x: number; y: number; r: number }[] = [];
  const bigLayout = big && (o.layout === 'continents' || o.layout === 'shattered' || o.layout === 'archipelago');
  if (bigLayout) {
    const Wkm = g.W * o.cellKm;
    const Hkm = g.H * o.cellKm;
    const arch = o.layout === 'archipelago';
    const n = o.layout === 'shattered' ? 1 : arch ? 4 + Math.floor(4 * rnd()) : 3 + Math.floor(3 * rnd()) + (mapKm > 7000 ? 1 : 0);
    // their area: the land asked for (groups of islands hold as much sea as land)
    const area = o.landFraction * Wkm * Hkm * (arch ? 2.4 : 1.15);
    const wts = Array.from({ length: n }, () => 0.35 + rnd());
    const sum = wts.reduce((a, b) => a + b, 0);
    for (let b = 0; b < n; b++) {
      const rb = Math.sqrt((area * wts[b]) / sum / Math.PI);
      // of some places tried, the one farthest from the landmasses already set (by their sizes):
      // oceans between them, not one land of touching blobs
      let best = { x: Wkm / 2, y: Hkm / 2, s: -Infinity };
      for (let t = 0; t < 60; t++) {
        const x = (0.12 + 0.76 * rnd()) * Wkm;
        const y = (0.12 + 0.76 * rnd()) * Hkm;
        // (and clear of the map's edges, where the frame of sea would cut it straight)
        let sc = Math.min(x, Wkm - x, y, Hkm - y) / (1.5 * rb);
        for (const q of mains) sc = Math.min(sc, Math.hypot(q.x - x, q.y - y) / (q.r + rb));
        if (sc > best.s) best = { x, y, s: sc };
      }
      mains.push({ x: best.x, y: best.y, r: rb });
      // a continent of a main body and two or three lobes off it: its outline its own, with
      // peninsulas and gulfs, not an ellipse
      const lobes = arch ? 1 : 3 + Math.floor(3 * rnd());
      for (let l = 0; l < lobes; l++) {
        const main = l === 0;
        const rr = main ? rb * (arch ? 1 : 0.72) : rb * (0.22 + 0.33 * rnd());
        const ang = rnd() * 2 * Math.PI;
        const off = main ? 0 : rb * (0.45 + 0.5 * rnd());
        bodies.push({ x: best.x + Math.cos(ang) * off, y: best.y + Math.sin(ang) * off, r: rr, e: 0.45 + 0.55 * rnd(), a: rnd() * Math.PI, group: b });
      }
    }
    if (o.layout === 'shattered') {
      // narrow seas along rifts across the land, 60–200 km wide, nearly straight, crossing it
      // here and there (not all through one point)
      const m = 3 + Math.floor(3 * rnd());
      const q = mains[0];
      for (let b = 0; b < m; b++) {
        const a = rnd() * Math.PI;
        const c = (rnd() - 0.5) * 1.2 * q.r;
        splits.push({ x: q.x - Math.sin(a) * c, y: q.y + Math.cos(a) * c, a, w: 30 + 70 * rnd(), len: (0.35 + 0.45 * rnd()) * fk });
      }
    }
  }
  /**
   * 1 in the middle of the nearest body, 0 at its edge (its outline wandering), below beyond; and
   * how near another landmass comes (the second highest of the landmasses' values), where a strait
   * keeps them apart.
   */
  const groupV = new Float32Array(16);
  let second = -1;
  let topV = -1;
  const bodyAt = (x: number, y: number) => {
    let v = -3;
    groupV.fill(-3);
    for (const [gi, m] of mains.entries()) {
      // (a landmass far from here adds nothing: skipped, its noise not worked out)
      if (Math.hypot(x - m.x, y - m.y) > 2.7 * m.r) continue;
      // its outline bent by a few hundred km: peninsulas and gulfs, not a round blob (one bend for
      // all its lobes)
      const wx = x + 0.45 * m.r * n2(x, y, 0.55 * m.r, 3, 70.1 + gi) + 0.15 * m.r * n2(x, y, 0.17 * m.r, 2, 74.1 + gi);
      const wy = y + 0.45 * m.r * n2(x, y, 0.55 * m.r, 3, 72.3 + gi) + 0.15 * m.r * n2(x, y, 0.17 * m.r, 2, 76.7 + gi);
      for (const q of bodies) {
        if (q.group !== gi) continue;
        const dx = wx - q.x;
        const dy = wy - q.y;
        const along = dx * Math.cos(q.a) + dy * Math.sin(q.a);
        const across = (-dx * Math.sin(q.a) + dy * Math.cos(q.a)) / q.e;
        const d = Math.hypot(along, across) / (q.r / Math.sqrt(q.e));
        const b = 1 - d * d;
        v = Math.max(v, b);
        if (gi < 16 && b > groupV[gi]) groupV[gi] = b;
      }
    }
    let top = -3;
    second = -3;
    for (const gv of groupV)
      if (gv > top) {
        second = top;
        top = gv;
      } else if (gv > second) second = gv;
    topV = top;
    return v;
  };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = xKm(i);
      const y = yKm(j);
      const k = j * w + i;
      const coast = 0.32 * n2(x, y, 0.18 * fk, coastOct, 2.9, 0.6);
      // where on the map: u, v across it (0 … 1), r from its middle
      const u = x / (g.W * o.cellKm);
      const v = y / (g.H * o.cellKm);
      // (a landmass's outline wanders: bays and peninsulas hundreds of km across, not a disc)
      const wu = u + 0.12 * n2(x, y, 0.4 * fk, 3, 11.1);
      const wv = v + 0.12 * n2(x, y, 0.4 * fk, 3, 12.7);
      const r0 = Math.hypot(wu - cu, wv - cv) / 0.5;
      // (an island's outline has lobes and bays: capes and gulfs tens of km deep)
      const r = o.layout === 'isle' || o.layout === 'mainland' ? r0 * (1 + 0.32 * n2(x, y, 0.22 * fk, 2, 33.3)) : r0;
      // the sea round the map's edges: a frame between a circle and the map's square (1 at the
      // middle of each edge), its width wandering, so the land's outline is its own and not the
      // map's square with its sides and corners
      const se = ((Math.abs(u - 0.5) / 0.5) ** 3 + (Math.abs(v - 0.5) / 0.5) ** 3) ** (1 / 3);
      const out = se - 0.88 + 0.1 * n2(x, y, 0.25 * fk, 3, 15.5);
      // (a big map's continents are set clear of it: its edge softer and more wandering)
      const frame = bigLayout ? smoothstep(-0.3, 0.08, out + 0.08 * n2(x, y, 450, 2, 15.9)) : smoothstep(-0.15, 0.05, out);
      // which way the land lies, for layouts open to one side: 0 … 1 across the map
      const toward = (u - 0.5) * dirX + (v - 0.5) * dirY + 0.5;
      let L: number;
      if (bigLayout) {
        const body = bodyAt(x, y);
        if (o.layout === 'archipelago') {
          // islands of tens to a hundred or two km in each group, sea between them
          L = 0.55 * Math.max(-0.6, body) + 0.8 * n2(x, y, 180, 4, 6.2, 0.55) + 0.4 * coast - 0.45 - 1.6 * frame;
        } else {
          // (its coast as fractal as a region's: bays and capes at every scale down to the cell)
          // (falling on past the body's edge: the ocean between continents stays ocean, however the
          // coast's noise wanders)
          L = 1.1 * Math.max(-2.5, body) + 0.3 * n2(x, y, 700, 3, 1.7) + 0.3 * n2(x, y, 300, 3, 3.3) + 1.6 * coast - 1.4 * frame;
          // a sea between any two continents that come near each other: along the line where they
          // are equally near, hundreds of km wide (not a strait closing as the coast is drawn)
          if (o.layout === 'continents' && second > -2.5) L -= 2 * (1 - smoothstep(0.2, 1.7, topV - second)) * smoothstep(-2.5, -1.2, second);
          for (const sp of splits) {
            const dx = x - sp.x;
            const dy = y - sp.y;
            const along = dx * Math.cos(sp.a) + dy * Math.sin(sp.a);
            // (wandering, wider and narrower along its length, dying out at its ends)
            const off = Math.abs(-dx * Math.sin(sp.a) + dy * Math.cos(sp.a) + 260 * n2(along, sp.w, 1100, 3, 77.7));
            const wd = sp.w * (0.45 + 0.9 * smoothstep(-0.5, 0.5, n2(along, sp.w, 400, 2, 79.9)));
            L -= 2.2 * (1 - smoothstep(0.5 * wd, wd, off)) * (1 - smoothstep(0.6 * sp.len, sp.len, Math.abs(along)));
          }
        }
      } else switch (o.layout) {
        case 'part':
          // a region of a bigger land: land runs off the map on most sides, the sea on one
          L = 0.55 * n2(x, y, 0.8 * fk, 2, 0.3) + 0.25 * n2(x, y, 0.35 * fk, 2, 1.7) + coast + 0.9 * smoothstep(0, 0.45, toward);
          break;
        case 'coast':
          // land on one side, sea on the other, the coast winding between
          L = 2.2 * (toward - 0.5) + 0.35 * n2(x, y, 0.35 * fk, 3, 1.7) + coast;
          break;
        case 'peninsula': {
          // a tongue of land from one side of the map out into the sea, narrowing to its tip
          const across = (u - 0.5) * -dirY + (v - 0.5) * dirX + 0.07 * n2(x, y, 0.3 * fk, 2, 19.3);
          const half = 0.07 + 0.2 * smoothstep(0.2, 0.95, toward);
          L = 1 - Math.abs(across) / half + 0.25 * n2(x, y, 0.3 * fk, 2, 1.7) + coast - 2.5 * (1 - smoothstep(0.12, 0.32, toward));
          break;
        }
        case 'inland':
          // no sea at all
          L = 1;
          break;
        case 'isle':
          // one island
          L = 1.2 * (1 - Math.min(1.6, r / 0.7) ** 2) + 0.3 * n2(x, y, 0.3 * fk, 3, 1.7) + coast - 2 * frame;
          break;
        case 'crater':
          // a land struck by a meteorite: the crater a lake or a bay of the sea, its rim standing
          L = 1;
          break;
        case 'pangaea':
          // one landmass filling most of the map
          L = 1.1 * (1 - r * r) + 0.3 * n2(x, y, 0.45 * fk, 2, 1.7) + coast - 1.6 * frame;
          break;
        case 'mainland':
          // one large landmass and island chains around it
          // (on a big map its islands in groups of their own sizes, not a ring of beads)
          L = big
            ? 1.2 * (1 - Math.min(1.5, r / 0.65) ** 2) + 0.25 * n2(x, y, 0.4 * fk, 2, 1.7) + 1.6 * coast + 1.8 * smoothstep(0.62, 0.9, r) * smoothstep(0.1, 0.45, n2(x, y, 600, 2, 4.9)) * smoothstep(0.05, 0.5, n2(x, y, 90, 4, 4.4, 0.55)) - 1.6 * frame
            : 1.2 * (1 - Math.min(1.5, r / 0.65) ** 2) + 0.25 * n2(x, y, 0.4 * fk, 2, 1.7) + coast + 1.6 * smoothstep(0.7, 0.85, r) * smoothstep(0.15, 0.5, n2(x, y, 0.06 * fk, 3, 4.4)) - 1.6 * frame;
          break;
        case 'archipelago':
          // many islands, none large
          L = 0.35 * n2(x, y, 0.5 * fk, 2, 0.3) + 0.6 * n2(x, y, 0.09 * fk, 4, 6.2, 0.55) + 0.5 * coast - 1.6 * frame;
          break;
        case 'innerSea':
          // lands all round a sea in the middle, running on past the edges (on a big map: a broad
          // ring of land of its own size, the noise not breaking it into blotches)
          L = big
            ? 1.1 * (1 - ((r - 0.7) / 0.34) ** 2) + 0.3 * n2(x, y, 700, 3, 1.7) + 1.6 * coast
            : 0.55 * smoothstep(0.35, 0.8, r) - 0.7 * (1 - smoothstep(0.15, 0.55, r)) + 0.3 * n2(x, y, 0.35 * fk, 2, 1.7) + coast;
          break;
        case 'shattered':
          // one land broken apart by narrow seas along rifts
          L = 1.0 * (1 - r * r) + 0.25 * n2(x, y, 0.45 * fk, 2, 1.7) + coast - 1.1 * (1 - smoothstep(0.02, 0.07, Math.abs(n2(x, y, 0.3 * fk, 2, 8.8)))) - 1.6 * frame;
          break;
        default:
          // several landmasses, all on the map
          L = 0.6 * n2(x, y, 0.55 * fk, 2, 0.3) + 0.2 * n2(x, y, 0.3 * fk, 2, 1.7) + coast - 1.4 * frame;
      }
      if (o.layout === 'crater') {
        // the crater: its floor flooded, its rim a ring of hills, a peak in its middle
        const d = craterD(x, y);
        L = d < 0.82 + 0.04 * n2(x, y, 0.1 * fk, 2, 21.1) ? -1 : 1;
        if (d < 0.12) L = 1;
      }
      // (the drawn coast, as fractal as a generated one: its bays and capes some tens of km deep)
      if (planKm) L = clamp(planKm[k] / 200, -1.5, 1.5) + 0.75 * n2(x, y, 420, 8, 111.7, 0.68) + 0.3 * n2(x, y, 90, 5, 113.3, 0.62);
      landness[k] = L;
    }
  // ---- plates parting and plates sinking: rifts and island arcs
  // A rift (Red Sea, Rhine graben, East African valleys): where the land is pulled apart it sinks
  // in a long trough some tens of km wide, a sea if deep enough. An island arc (Kurils, Lesser
  // Antilles): where a plate sinks under another, a curved chain of volcanic islands stands
  // offshore. Rarer than collisions, and arcs belong to seas: more of them on island maps.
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
  // ---- plate boundaries where plates collide: mountain belts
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

  // ---- volcanoes on islands: an island without a range has its mountain in a volcano or two
  // (Tenerife, Etna, Hawaii's), the islands of an archipelago each their own cone
  if (o.layout === 'isle' || o.layout === 'archipelago') {
    const many = o.layout === 'archipelago';
    const want = many ? 6 + Math.floor(7 * rnd()) : ranges.length ? (rnd() < 0.4 ? 1 : 0) : 1 + (rnd() < 0.5 ? 1 : 0);
    const placed: { x: number; y: number }[] = [];
    for (let v = 0; v < want; v++) {
      // of some land cells tried, the one farthest from the coast (and from cones already there)
      let bestK = -1;
      let bestS = 0;
      for (let tries = 0; tries < 400; tries++) {
        const k = Math.floor(rnd() * N);
        if (!land[k]) continue;
        const x = xKm(k % w);
        const y = yKm((k / w) | 0);
        let sc = coastKm[k] * (0.6 + 0.4 * rnd());
        for (const q of placed) sc = Math.min(sc, Math.hypot(q.x - x, q.y - y) / 2.5);
        if (sc > bestS) {
          bestS = sc;
          bestK = k;
        }
      }
      if (bestK < 0 || coastKm[bestK] < 3) break;
      const x = xKm(bestK % w);
      const y = yKm((bestK / w) | 0);
      placed.push({ x, y });
      const r = clamp(coastKm[bestK] * 0.55, 3, many ? 0.02 * fk : 0.05 * fk) * (0.7 + 0.3 * rnd());
      cones.push({ x, y, r, hM: (many ? 600 + 1600 * rnd() : 1300 + 2600 * rnd()) * (0.4 + 0.6 * mountains) * Math.min(1, r / 10 + 0.3) });
    }
  }

  // ---- the land beyond the belts: plains, hills, foothills, plateaus; cut by water
  o.progress?.('Carving valleys', 0);
  // tablelands: hundreds of metres above the plains around them, risen over tens of km
  const plateauH = (120 + 380 * rnd()) * (0.4 + 0.6 * rough);
  // the local relief of the land beyond the belts, metres: low swells on plains, a few hundred
  // metres in hill country, more where it is rugged (the "Hills" setting)
  const hillAmp = 30 + 670 * rough ** 1.8;
  const footAmp = 60 + 200 * mountains;
  // a crater's rim: hundreds of metres to a couple of km
  const craterRim = (400 + 1600 * rnd()) * (0.5 + 0.5 * mountains);
  /** Volcanoes: steep cones, their foot not a circle (lava flows and spurs run out further on some sides). */
  const coneAt = (x: number, y: number) => {
    let v = 0;
    for (const c of cones) {
      const dx = x - c.x;
      const dy = y - c.y;
      const reach2 = c.r * 2 * Math.max(c.stretch ?? 1, 1);
      if (Math.abs(dx) > reach2 || Math.abs(dy) > reach2) continue;
      const d = c.stretch === undefined ? (Math.hypot(dx, dy) / c.r) * (1 + 0.15 * n2(x, y, c.r * 1.2, 2, 29.3)) : coneDist(c, x, y);
      // (a ring stands highest on its rim)
      const on = c.ring ? Math.abs(d - c.ring - 0.25) / 0.75 : d / 1.6;
      if (d < 1.6 && on < 1) v = Math.max(v, c.hM * (1 - on) ** 1.6);
    }
    return v;
  };
  // ---- the belts: ranges carved by rivers, as drawn ranges are
  const rangeRel = new Float32Array(N);
  if (ranges.length) {
    const raw = planRaw ?? carveRanges();
    // on land only, easing down to the coast over some km (no cliff where a belt meets the sea)
    for (let k = 0; k < N; k++) rangeRel[k] = marine && marine[k] > 0.3 && land[k] && raw[k] > marineDrop ? raw[k] - marineDrop : land[k] ? raw[k] * smoothstep(0, COAST_EASE_KM, coastKm[k]) : 0;
    // the foothills are worn by creep like the hills beyond them: rounded where the land is gentle
    // (the "Hills" setting), sharp-cut where it is rugged; the main ranges keep their valleys
    const soft = Float32Array.from(rangeRel);
    blurGrid(soft, w, h, Math.max(1, Math.round(1.5 / kmCell)));
    const keepFoot = 0.3 + 0.65 * rough;
    for (let k = 0; k < N; k++) {
      const t2 = Math.max(keepFoot, smoothstep(0.2, 0.7, belt[k]));
      rangeRel[k] = soft[k] + (rangeRel[k] - soft[k]) * t2;
    }
  }

  // ---- the land beyond the belts: a smooth surface with valleys cut into it
  // Real plains and hill country are not bumps: they are uplands, smooth between the valleys,
  // with a branching network of valleys cut into them, deeper and wider the more water they carry
  // (the balkas of the steppe, the dales of a plateau); big rivers have flat floors. The surface:
  // the coastal plain rising inland, tablelands, broad swells, the land rising toward the ranges,
  // volcanoes and a crater's rim, and the ranges themselves (their rivers run on into the plains).
  const cone = new Float32Array(N);
  const surf = new Float32Array(N);
  // (a drawn layout's broad surfaces: plateaus and tablelands at their own heights)
  const planBase = plan ? new Float32Array(N) : null;
  if (plan?.surfaces)
    for (const q of plan.surfaces) {
      const m = new Float32Array(N);
      const us = q.pts.map((p2) => p2[0]);
      const vs = q.pts.map((p2) => p2[1]);
      const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
      for (let j = 0; j < h; j++) {
        const v = (g.y0 + (j + 0.5) * g.step) / g.H;
        if (v < v0 - 0.08 || v > v1 + 0.08) continue;
        for (let i = 0; i < w; i++) {
          const u = (g.x0 + (i + 0.5) * g.step) / g.W;
          if (u < u0 - 0.08 || u > u1 + 0.08) continue;
          // (its outline bends with the ranges along it, and wanders on its own)
          const kx = u * g.W * o.cellKm;
          const ky = v * g.H * o.cellKm;
          const wk = q.warpKm ?? 60;
          const wu = u - (95 * n2(kx, ky, 600, 3, 81.3) + wk * n2(kx, ky, 260, 4, 115.1, 0.6)) / (g.W * o.cellKm);
          const wv = v - (95 * n2(kx, ky, 600, 3, 83.9) + wk * n2(kx, ky, 260, 4, 117.3, 0.6)) / (g.H * o.cellKm);
          if (insidePoly(q.pts, wu, wv)) m[j * w + i] = 1;
        }
      }
      blurGrid(m, w, h, Math.max(1, Math.round((q.softKm ?? 60) / kmCell / 2)));
      const [fu, fv] = q.from ?? [0, 0];
      const [tu, tv] = q.to ?? [1, 0];
      const den = Math.max(1e-9, (tu - fu) ** 2 + (tv - fv) ** 2);
      for (let k = 0; k < N; k++) {
        if (m[k] <= 0) continue;
        const u = (g.x0 + ((k % w) + 0.5) * g.step) / g.W;
        const v = (g.y0 + (((k / w) | 0) + 0.5) * g.step) / g.H;
        const kx = u * g.W * o.cellKm;
        const ky = v * g.H * o.cellKm;
        // (never an even slope: on one, water runs down in parallel lines. Its level lines bend, and
        // broad swells and troughs gather the water into river systems)
        const f = clamp(((u - fu) * (tu - fu) + (v - fv) * (tv - fv)) / den + 0.3 * n2(kx, ky, 800, 3, 127.1), 0, 1);
        planBase![k] += m[k] * (q.h0 + ((q.h1 ?? q.h0) - q.h0) * f) * (1 + 0.14 * n2(kx, ky, 520, 3, 119.9) + 0.2 * n2(kx, ky, 230, 3, 129.7));
      }
    }
  // how deep the valleys may cut here, metres
  const cutM = new Float32Array(N);
  const headAt = new Float32Array(N);
  const isles = o.layout === 'isle' || o.layout === 'archipelago';
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!land[k]) continue;
      const x = xKm(i);
      const y = yKm(j);
      // hill country here and there, gentler land between
      const hills = 0.3 + 0.7 * smoothstep(-0.1, 0.45, n2(x, y, 160, 3, 5.1));
      // tablelands: broad, raised, their margins easing down over tens of km
      // (across a drawn plain thousands of km wide, broad uplands easing down over hundreds of km)
      const pl = (plan ? smoothstep(0, 0.8, n2(x, y, 1000, 3, 7.7)) : smoothstep(-0.05, 0.6, n2(x, y, 300, 2, 7.7))) * (1 - foot[k]) * smoothstep(5, 60, coastKm[k]);
      // swells between the valleys, tens of km across, and a little unevenness that lets the
      // drainage branch instead of running in parallel lines
      // (low next to the valleys cut into them: on plains the valleys draw the land, not the swells)
      const swell = hillAmp * hills * (0.16 * (0.5 + 0.5 * n2(x, y, 30, 3, 41.3)) + 0.1 * n2(x, y, 10, 2, 45.1) + 0.08 * n2(x, y, 3, 2, 43.9));
      cone[k] = cones.length ? coneAt(x, y) : 0;
      // coastal plains rise gently inland (half a metre to a metre a km); islands rise steeply
      // from their shores (an island is the top of a high block, or a volcano's)
      // (the islands of an archipelago are the tops of drowned hills and blocks: small, but steep,
      // hundreds of metres high a few km in, as in the Aegean or the Philippines)
      // (a drawn layout may hold thousands of km of plain: it rises slowly all the way to its ranges,
      // as the Amazon and the Ganges do, then up the piedmont)
      // (with broad swells and troughs a thousand km and more across, which gather its water into a
      // few great rivers rather than many running side by side)
      const rise = piedmont
        ? Math.max(3, 3 + 0.09 * coastKm[k] + 45 * (1 - Math.exp(-coastKm[k] / 35)) + piedmont[k] + planBase![k] + 130 * n2(x, y, 1500, 2, 87.1) * smoothstep(0, 400, coastKm[k]))
        : o.layout === 'archipelago'
        ? 3 + 28 * Math.min(coastKm[k], 20) * (1 + 0.45 * n2(x, y, 12, 2, 47.7))
        : isles
          ? 3 + 8 * Math.min(coastKm[k], 50) * (1 + 0.35 * n2(x, y, 25, 2, 47.7))
          : 3 + 0.7 * Math.min(coastKm[k], 350);
      // (steep ground is uneven in proportion: water on it branches instead of running straight down)
      const wobble = (isles ? 0.08 * rise : 0) + 0.08 * cone[k];
      let v = rise + pl * plateauH + swell + footAmp * foot[k] * (1 - belt[k]) * (plan ? 0.2 + 0.8 * smoothstep(-0.3, 0.45, n2(x, y, 280, 3, 125.3)) : 1) + cone[k] + wobble * n2(x, y, 3, 3, 49.3);
      if (o.layout === 'crater') {
        // the rim a ring of steep hills, the ejecta thinning outward; the central peak
        const d = craterD(x, y);
        const rim = Math.exp(-(((d - 0.93) / 0.12) ** 2)) + (d > 0.93 ? 0.35 * Math.exp(-(d - 0.93) / 0.5) : 0);
        v += craterRim * rim * (0.75 + 0.5 * smoothstep(-0.4, 0.4, n2(x, y, 0.3 * craterR, 3, 23.3))) * (1 + 0.25 * n2(x, y, 6, 3, 25.9));
        if (d < 0.14) v += craterRim * 0.8 * (1 - d / 0.14) ** 1.5;
      }
      // a rift's floor is low and level: the land's own swells and hills dropped away
      v = Math.max(2, v * (1 - 0.55 * rift[k]) - (pl * plateauH + swell) * 0.8 * rift[k]);
      if (planRiftDepth) v = Math.max(8, v - planRiftDepth[k] + planShoulder![k]);
      surf[k] = v + rangeRel[k];
      // (the ranges have their own valleys; the land rising toward them and the volcanoes are cut deeper)
      cutM[k] = (hillAmp * hills + 0.6 * footAmp * foot[k] + 0.5 * cone[k] + (isles ? 0.4 * rise : 0)) * (1 - belt[k]);
      // (the great rivers of a drawn plain run well below it, whatever the hills around)
      if (plan) cutM[k] = Math.max(cutM[k], (1 - belt[k]) * Math.max(40, 0.75 * (v - planBase![k]) + 0.16 * planBase![k]));
      // (on a volcano's flanks gullies start high up)
      headAt[k] = cone[k] > 50 ? 0.25 : 1;
    }
  // (drawn valleys: a river's course at its own level, whatever stands there)
  if (plan?.troughs) {
    const dT = new Float32Array(N).fill(1e9);
    const wT = new Float32Array(N);
    const lT = new Float32Array(N);
    for (const q of plan.troughs)
      stampLine(wobbleLine(q.pts, o.cellKm, g, 95, (x, y, z) => n2(x, y, 260, 4, z, 0.55)), g, o.cellKm, q.widthKm, (k, d, f) => {
        if (d < dT[k]) {
          dT[k] = d;
          wT[k] = q.widthKm;
          lT[k] = q.h0 + (q.h1 - q.h0) * f;
        }
      });
    for (let k = 0; k < N; k++) if (land[k] && dT[k] < 1e9 && surf[k] > lT[k]) surf[k] = lT[k] + (surf[k] - lT[k]) * smoothstep(0.15, 1, dT[k] / wT[k]);
  }
  // The valley network: drained on a grid of about a kilometre (the smallest valleys it draws are
  // a few km apart), its channels then smoothed into curves and drawn on the map's own grid, so the
  // valleys follow curves, not the grid's eight directions.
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
  if (plan?.belts) applyBelts(g, o.cellKm, plan.belts, height, subSeed(o.seed, 411));
  if (plan) {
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
  const coastSigned = new Float32Array(N);
  for (let k = 0; k < N; k++) coastSigned[k] = (land[k] ? 1 : -1) * (coastKm[k] + 0.5 * kmCell);
  return { land, h: height, rangeRelief: rangeRel, ranges, coastSigned, base: planBase ?? undefined };
}
