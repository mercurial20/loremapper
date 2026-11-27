import { settleOnZero, simplifyPath } from '../core/math';

export type RegionKind = 'continent' | 'island' | 'islet' | 'ocean' | 'sea' | 'lake';

/** One landmass or body of water, measured on the sphere (or the flat map). */
export interface RegionInfo {
  /** index within `land` or `water` (largest first) */
  id: number;
  land: boolean;
  kind: RegionKind;
  areaKm2: number;
  /** coastline length, km (approximate: depends on the map's resolution) */
  coastKm: number;
  /** area-weighted centre, world cells (x in [0, W)) */
  cx: number;
  cy: number;
  /** a cell that belongs to the region, used to find it again after edits */
  anchorX: number;
  anchorY: number;
  /** bounding box in world cells; x0 may be negative or x1 > W when it crosses the antimeridian */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** highest point above sea level (land) or deepest point below it (water, negative) */
  extreme: number;
  extremeX: number;
  extremeY: number;
  /** mean height above (land) or depth below (water) sea level, metres; a lake's depth is below its own level */
  mean: number;
  /** a lake with a level of its own (not the sea's): that level, metres (datum) */
  level?: number;
  /** indices into Geography.outlines */
  outlines: number[];
}

/** What a land of this area is on a map of `mapKm2` whose cells are `cellKm2`: continents are Australia-sized and up (beside the map), islets tiny. */
export const landKind = (areaKm2: number, mapKm2: number, cellKm2: number): RegionKind => (areaKm2 >= mapKm2 * 0.008 ? 'continent' : areaKm2 < Math.max(mapKm2 * 1.5e-5, cellKm2 * 6) ? 'islet' : 'island');

/** A shoreline as a polyline [x0, y0, x1, y1, …] in world cells, between one landmass and one water body. */
export interface Outline {
  pts: Float32Array;
  land: number;
  /** −1 where the line runs along the map edge instead of water */
  water: number;
}

export interface Geography {
  W: number;
  H: number;
  /** per cell: land region id ≥ 0, water region −(id + 1) */
  labels: Int32Array;
  land: RegionInfo[];
  water: RegionInfo[];
  outlines: Outline[];
  landKm2: number;
  mapKm2: number;
}

/** The land as the map draws it: which cells it shows as land (1), and the drawn ground's height at any point (in cells, a cell's middle at i + 0.5; metres). */
export interface DrawnLand {
  land: Uint8Array;
  height: (x: number, y: number) => number;
}

/** How cells map to ground: a sphere (equirectangular rows) or a flat map with square cells. */
export type Surface = { kind: 'planet'; radiusKm: number } | { kind: 'flat'; cellKm: number };

/**
 * Landmasses and water bodies of a height map (whole metres, full
 * resolution, row-major W×H): true areas, coastlines, extremes and simplified
 * outlines for every region, in one pass over the map.
 */
/** The lake-level raster's value where a cell holds no lake. */
export const NO_LAKE = -32768;

/**
 * `lake` (optional) holds, per cell, the level of a lake standing above the ground there (whole
 * metres) or NO_LAKE: lakes are water too, so an island in a lake is an island of its own, and a
 * lake is a water body of its own (never joined to the sea or another lake beside it).
 *
 * `drawn` (optional) is the land as the map draws it (see drawnHeight.ts). Where it is given, land
 * is what the map shows as land, and the outlines run along the shore on the screen; a region's
 * heights and depths are still measured on the cells' own heights.
 */
export function analyzeGeography(height: Int16Array | Float32Array, W: number, H: number, surface: Surface, seaLevel: number, lake: Int16Array | null = null, drawn: DrawnLand | null = null): Geography {
  const N = W * H;
  const wrap = surface.kind === 'planet';
  // per-row geometry
  const rowArea = new Float64Array(H);
  const edgeX = new Float64Array(H); // east–west edge between rows j and j + 1
  let dyKm: number;
  let mapKm2: number;
  if (surface.kind === 'planet') {
    const R = surface.radiusKm;
    dyKm = (Math.PI * R) / H;
    for (let j = 0; j < H; j++) {
      const top = Math.PI / 2 - (j / H) * Math.PI;
      const bottom = Math.PI / 2 - ((j + 1) / H) * Math.PI;
      rowArea[j] = R * R * ((2 * Math.PI) / W) * (Math.sin(top) - Math.sin(bottom));
      edgeX[j] = ((2 * Math.PI * R) / W) * Math.cos(bottom);
    }
    mapKm2 = 4 * Math.PI * R * R;
  } else {
    dyKm = surface.cellKm;
    rowArea.fill(surface.cellKm * surface.cellKm);
    edgeX.fill(surface.cellKm);
    mapKm2 = N * surface.cellKm * surface.cellKm;
  }

  // ---- connected regions: land and water joined by their sides, and across a corner as the map draws it there
  const isLand = drawn ? (k: number) => drawn.land[k] === 1 && (!lake || lake[k] === NO_LAKE) : (k: number) => height[k] > seaLevel && (!lake || lake[k] === NO_LAKE);
  /** Cells that join into one region: land with land, sea with sea, a lake with the same lake. */
  const sameBody = (a: number, b: number) => (isLand(a) ? isLand(b) : !isLand(b) && (!lake || lake[a] === lake[b]));
  /**
   * Cells k and n that touch only at a corner (cx, cy), with a and b the two cells beside both: of
   * one body when one of those is too, else where the map draws their kind at the corner. So across
   * a corner land joins land or the sea joins the sea, never both: two islets that touch there on
   * the cells, and the screen shows apart, are two. (At a lake's corner, as before: joined.)
   */
  const acrossCorner = (k: number, n: number, a: number, b: number, cx: number, cy: number) => {
    if (sameBody(k, a) || sameBody(k, b)) return true;
    if (lake && (lake[k] !== NO_LAKE || lake[n] !== NO_LAKE || lake[a] !== NO_LAKE || lake[b] !== NO_LAKE)) return true;
    const ground = drawn ? drawn.height(cx, cy) : (height[k] + height[n] + height[a] + height[b]) / 4;
    return ground > seaLevel === isLand(k);
  };
  const labels = new Int32Array(N).fill(-2147483648);
  const UNSET = -2147483648;
  const areas: number[][] = [[], []]; // [water, land]
  const stack: number[] = [];
  let landCount = 0;
  let waterCount = 0;
  for (let start = 0; start < N; start++) {
    if (labels[start] !== UNSET) continue;
    const land = isLand(start);
    const id = land ? landCount++ : waterCount++;
    const value = land ? id : -(id + 1);
    let area = 0;
    stack.push(start);
    labels[start] = value;
    while (stack.length) {
      const k = stack.pop()!;
      const j = (k / W) | 0;
      const i = k - j * W;
      area += rowArea[j];
      for (let dj = -1; dj <= 1; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj >= H) continue;
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          let ii = i + di;
          if (ii < 0 || ii >= W) {
            if (!wrap) continue;
            ii = (ii + W) % W;
          }
          const n = jj * W + ii;
          if (labels[n] === UNSET && sameBody(k, n) && (!di || !dj || acrossCorner(k, n, j * W + ii, jj * W + i, i + (di > 0 ? 1 : 0), j + (dj > 0 ? 1 : 0)))) {
            labels[n] = value;
            stack.push(n);
          }
        }
      }
    }
    areas[land ? 1 : 0].push(area);
  }

  // largest first
  const rank = (a: number[]) => {
    const order = [...a.keys()].sort((x, y) => a[y] - a[x]);
    const r = new Int32Array(a.length);
    order.forEach((c, i) => (r[c] = i));
    return { order, r };
  };
  const L = rank(areas[1]);
  const Wt = rank(areas[0]);
  for (let k = 0; k < N; k++) {
    const v = labels[k];
    labels[k] = v >= 0 ? L.r[v] : -(Wt.r[-v - 1] + 1);
  }
  const blank = (id: number, land: boolean, area: number): RegionInfo => ({
    id,
    land,
    kind: 'island',
    areaKm2: area,
    coastKm: 0,
    cx: 0,
    cy: 0,
    anchorX: -1,
    anchorY: -1,
    x0: Infinity,
    x1: -Infinity,
    y0: Infinity,
    y1: -Infinity,
    extreme: land ? -Infinity : Infinity,
    extremeX: 0,
    extremeY: 0,
    mean: 0,
    outlines: [],
  });
  const land = L.order.map((c, i) => blank(i, true, areas[1][c]));
  const water = Wt.order.map((c, i) => blank(i, false, areas[0][c]));
  const regionOf = (k: number) => (labels[k] >= 0 ? land[labels[k]] : water[-labels[k] - 1]);

  // ---- centres: area-weighted mean of unit vectors (planet) or positions (flat), so wrap is handled
  const sx = new Float64Array(land.length + water.length);
  const sy = new Float64Array(land.length + water.length);
  const sz = new Float64Array(land.length + water.length);
  const slot = (k: number) => (labels[k] >= 0 ? labels[k] : land.length - labels[k] - 1);
  for (let j = 0; j < H; j++) {
    const a = rowArea[j];
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      const s = slot(k);
      if (wrap) {
        const lon = ((i + 0.5) / W) * 2 * Math.PI;
        sx[s] += a * Math.cos(lon);
        sy[s] += a * Math.sin(lon);
      } else sx[s] += a * (i + 0.5);
      sz[s] += a * (j + 0.5);
    }
  }
  const all = [...land, ...water];
  all.forEach((r, s) => {
    r.cx = wrap ? ((((Math.atan2(sy[s], sx[s]) / (2 * Math.PI)) * W) % W) + W) % W : sx[s] / r.areaKm2;
    r.cy = sz[s] / r.areaKm2;
  });

  // ---- statistics, bounds, anchors and coastline length
  for (let j = 0; j < H; j++) {
    const a = rowArea[j];
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      const r = regionOf(k);
      const own = lake && lake[k] !== NO_LAKE;
      if (own) r.level = lake[k];
      const v = height[k] - (own ? lake[k] : seaLevel);
      r.mean += v * a;
      if (r.land ? v > r.extreme : v < r.extreme) {
        r.extreme = v;
        r.extremeX = i + 0.5;
        r.extremeY = j + 0.5;
      }
      // bounds unwrapped around the centre; the cell nearest the centre becomes the anchor
      let ux = i + 0.5;
      if (wrap) {
        while (ux - r.cx > W / 2) ux -= W;
        while (ux - r.cx < -W / 2) ux += W;
      }
      if (ux - 0.5 < r.x0) r.x0 = ux - 0.5;
      if (ux + 0.5 > r.x1) r.x1 = ux + 0.5;
      if (j < r.y0) r.y0 = j;
      if (j + 1 > r.y1) r.y1 = j + 1;
      const d = Math.abs(ux - r.cx) + Math.abs(j + 0.5 - r.cy);
      if (r.anchorX < 0 || d < Math.abs(r.anchorX - r.cx) + Math.abs(r.anchorY - r.cy)) {
        r.anchorX = ux;
        r.anchorY = j + 0.5;
      }
      // coastline: every edge between land and water counts for both sides
      if (i + 1 < W || wrap) {
        const e = j * W + ((i + 1) % W);
        if (labels[e] >= 0 !== labels[k] >= 0) {
          r.coastKm += dyKm;
          regionOf(e).coastKm += dyKm;
        }
      }
      if (j + 1 < H && labels[k + W] >= 0 !== labels[k] >= 0) {
        r.coastKm += edgeX[j];
        regionOf(k + W).coastKm += edgeX[j];
      }
    }
  }
  let landKm2 = 0;
  for (const r of land) landKm2 += r.areaKm2;
  for (const r of all) {
    r.mean /= Math.max(1e-9, r.areaKm2);
    // a grid outline is a staircase; on average it is 4/π longer than the smooth coast
    r.coastKm *= Math.PI / 4;
    if (wrap) r.anchorX = ((r.anchorX % W) + W) % W;
  }

  // ---- kinds: continents are Australia-sized and up (relative to the map), islets tiny
  const cellKm2 = rowArea[H >> 1];
  for (const r of land) r.kind = landKind(r.areaKm2, mapKm2, cellKm2);
  water.forEach((r, i) => (r.kind = r.level !== undefined ? 'lake' : i === 0 ? (wrap ? 'ocean' : 'sea') : r.areaKm2 >= mapKm2 * 5e-4 ? 'sea' : 'lake'));

  const outlines = traceOutlines(labels, W, H, wrap, height, seaLevel, lake, drawn, (id) => water[id].level !== undefined);
  outlines.forEach((o, n) => {
    land[o.land].outlines.push(n);
    if (o.water >= 0) water[o.water].outlines.push(n);
  });
  return { W, H, labels, land, water, outlines, landKm2, mapKm2 };
}

/** An outline lies no farther than this from its shore, in cells, once thinned. */
const OUTLINE_FINE = 0.1;
/** Along a drawn shore an outline has a point this often at the least, in cells: an islet a cell across is round as the map draws it, not a diamond of four points. */
const OUTLINE_STEP = 0.34;

/**
 * Marching squares on the land/water labels (corners at cell centres),
 * chained into polylines and simplified. Each line separates one landmass
 * from one water body (or from the map edge). A line's points lie where the
 * ground comes down to the water's level between a land cell's middle and a
 * water cell's, as the map draws the shore: not half-way between the two,
 * which made a diamond of an islet a cell across and a zigzag of any shore.
 */
function traceOutlines(labels: Int32Array, W: number, H: number, wrap: boolean, height: Int16Array | Float32Array, seaLevel: number, lake: Int16Array | null, drawn: DrawnLand | null, lakeWater: (water: number) => boolean): Outline[] {
  const at = (i: number, j: number) => {
    if (j < 0 || j >= H) return null;
    if (i < 0 || i >= W) {
      if (!wrap) return null;
      i = (i + W) % W;
    }
    return labels[j * W + i];
  };
  // segment endpoints in half-cell units, packed into one integer key
  const KW = 2 * W + 8;
  const key = (x2: number, y2: number) => (y2 + 4) * KW + (x2 + 4);
  const segA: number[] = [];
  const segB: number[] = [];
  const segLand: number[] = [];
  const segWater: number[] = [];
  const i0 = wrap ? 0 : -1;
  for (let j = -1; j < H; j++)
    for (let i = i0; i < W; i++) {
      const a = at(i, j);
      const b = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const d = at(i, j + 1);
      const isL = (v: number | null) => v !== null && v >= 0;
      const code = (isL(a) ? 1 : 0) | (isL(b) ? 2 : 0) | (isL(c) ? 4 : 0) | (isL(d) ? 8 : 0);
      if (code === 0 || code === 15) continue;
      let landId = -1;
      let waterId = -1;
      for (const v of [a, b, c, d]) {
        if (v === null) continue;
        if (v >= 0) landId = v;
        else waterId = -v - 1;
      }
      // edge midpoints, doubled: top (i+1, j+.5), right (i+1.5, j+1), bottom (i+1, j+1.5), left (i+.5, j+1)
      const T = key(2 * i + 2, 2 * j + 1);
      const Rt = key(2 * i + 3, 2 * j + 2);
      const B = key(2 * i + 2, 2 * j + 3);
      const Lf = key(2 * i + 1, 2 * j + 2);
      const add = (p: number, q: number, land = landId, water = waterId) => {
        segA.push(p);
        segB.push(q);
        segLand.push(land);
        segWater.push(water);
      };
      // (two cells of land touching at the corner, two of water: the lands are joined there, or
      // the waters, as the map draws it, which the labels follow; see acrossCorner)
      const lid = (v: number | null) => v!;
      const wid = (v: number | null) => -v! - 1;
      const landAcross = () => {
        const ks = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([ci, cj]) => cj * W + ((ci + W) % W));
        if (lake && ks.some((k) => lake[k] !== NO_LAKE)) return code === 5 ? a === c : b === d;
        const ground = drawn ? drawn.height(i + 1, j + 1) : ks.reduce((s, k) => s + height[k], 0) / 4;
        return ground > seaLevel;
      };
      switch (code) {
        case 1:
        case 14:
          add(Lf, T);
          break;
        case 2:
        case 13:
          add(T, Rt);
          break;
        case 3:
        case 12:
          add(Lf, Rt);
          break;
        case 4:
        case 11:
          add(Rt, B);
          break;
        case 6:
        case 9:
          add(T, B);
          break;
        case 7:
        case 8:
          add(Lf, B);
          break;
        case 5:
          if (landAcross()) {
            add(T, Rt, lid(a), wid(b));
            add(Lf, B, lid(a), wid(d));
          } else {
            add(Lf, T, lid(a), wid(b));
            add(Rt, B, lid(c), wid(b));
          }
          break;
        case 10:
          if (landAcross()) {
            add(Lf, T, lid(b), wid(a));
            add(Rt, B, lid(b), wid(c));
          } else {
            add(T, Rt, lid(b), wid(a));
            add(Lf, B, lid(d), wid(a));
          }
          break;
      }
    }
  // chain segments that share endpoints (and belong to the same pair of regions)
  const S = segA.length;
  const byPoint = new Map<number, number[]>();
  const link = (p: number, s: number) => {
    const l = byPoint.get(p);
    if (l) l.push(s);
    else byPoint.set(p, [s]);
  };
  for (let s = 0; s < S; s++) {
    link(segA[s], s);
    link(segB[s], s);
  }
  const used = new Uint8Array(S);
  /** How far from the first cell's middle toward the second's the shore lies between them (0 … 1): half-way where one of them is off the map. */
  const shore = (i: number, j: number, i1: number, j1: number): number => {
    const a = at(i, j);
    const b = at(i1, j1);
    if (a === null || b === null || (a >= 0) === (b >= 0)) return 0.5;
    const ka = j * W + ((i + W) % W);
    const kb = j1 * W + ((i1 + W) % W);
    const [kl, kw] = a >= 0 ? [ka, kb] : [kb, ka];
    const byLake = !!lake && lake[kw] !== NO_LAKE;
    if (drawn && !byLake) {
      // the sea's shore as the map draws it: where the drawn ground comes down to the sea between the two middles, by halves
      const y0 = j + 0.5;
      const y1 = j1 + 0.5;
      const over = (t: number) => drawn.height(i + 0.5 + (i1 - i) * t, y0 + (y1 - y0) * t) - seaLevel;
      let lo = 0;
      let hi = 1;
      // (from the land's middle to the water's)
      const toward = a >= 0 ? (t: number) => t : (t: number) => 1 - t;
      for (let q = 0; q < 5; q++) {
        const mid = (lo + hi) / 2;
        if (over(toward(mid)) > 0) lo = mid;
        else hi = mid;
      }
      return toward((lo + hi) / 2);
    }
    // (a lake's shore: where the ground comes down to the lake's own level)
    const level = byLake ? lake![kw] : seaLevel;
    const above = Math.max(1e-3, height[kl] - level);
    const under = Math.max(0, level - height[kw]);
    const t = above / (above + under);
    return a >= 0 ? t : 1 - t;
  };
  // (a point's key is in half cells: between two cells side by side its y is odd, one above the other its x)
  const unkey = (k: number): [number, number] => {
    const x2 = (k % KW) - 4;
    const y2 = Math.floor(k / KW) - 4;
    if (y2 & 1) {
      const i = x2 / 2 - 1;
      const j = (y2 - 1) / 2;
      return [i + 0.5 + shore(i, j, i + 1, j), j + 0.5];
    }
    const i = (x2 - 1) / 2;
    const j = y2 / 2 - 1;
    return [i + 0.5, j + 0.5 + shore(i, j, i, j + 1)];
  };
  const next = (p: number, from: number) => {
    for (const s of byPoint.get(p)!) if (!used[s] && segLand[s] === segLand[from] && segWater[s] === segWater[from]) return s;
    return -1;
  };
  const out: Outline[] = [];
  for (let s0 = 0; s0 < S; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    // grow both ways from the first segment
    const fwd: number[] = [segB[s0]];
    let tail = segB[s0];
    for (let s = next(tail, s0); s >= 0; s = next(tail, s0)) {
      used[s] = 1;
      tail = segA[s] === tail ? segB[s] : segA[s];
      fwd.push(tail);
    }
    const back: number[] = [];
    let head = segA[s0];
    for (let s = next(head, s0); s >= 0; s = next(head, s0)) {
      used[s] = 1;
      head = segA[s] === head ? segB[s] : segA[s];
      back.push(head);
    }
    const keys = [...back.reverse(), segA[s0], ...fwd];
    let line = keys.map(unkey);
    // (the sea's shore as fine as the map draws it; a lake's is the map's own to show, and the map's edge is no shore)
    const water = segWater[s0];
    if (drawn && water >= 0 && !lakeWater(water)) {
      const closed = line.length > 3 && keys[0] === keys[keys.length - 1];
      line = settleOnZero(closed ? line.slice(0, -1) : line, closed, (x, y) => drawn.height(x, y) - seaLevel, OUTLINE_STEP, 0.5);
      if (closed) line.push(line[0]);
    }
    const pts = simplifyPath(line, OUTLINE_FINE);
    const flat = new Float32Array(pts.length * 2);
    pts.forEach(([x, y], n) => {
      flat[2 * n] = x;
      flat[2 * n + 1] = y;
    });
    out.push({ pts: flat, land: segLand[s0], water: segWater[s0] });
  }
  return out;
}
