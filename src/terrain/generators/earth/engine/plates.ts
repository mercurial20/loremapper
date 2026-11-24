import { mulberry32, smoothstep } from '../../../../core/math';
import { Simplex3, subSeed } from '../../../../core/noise3';
import { blurKm, cellAreaKm2, components, distanceField, sphereTables, thresholdForFraction, worldBelts, worldForms, worldZoom, type Grid } from '../../../gen/grid';

/** How continental crust is arranged on the planet. */
export type Layout = 'continents' | 'pangaea' | 'archipelago' | 'twoWorlds' | 'innerSea' | 'polar' | 'shattered' | 'mainland' | 'isle';

interface Plate {
  s: [number, number, number];
  weight: number;
  continental: boolean;
  /** rotation axis × angular speed: velocity at p is axis × p */
  axis: [number, number, number];
  area: number;
  neighbors: Set<number>;
  /** The middle of its cells (unit vector), and its area, km². */
  centre: [number, number, number];
  km2: number;
}

export interface Hotspot {
  /** unit-sphere centre */
  p: [number, number, number];
  radiusKm: number;
  strength: number;
}

export interface Tectonics {
  /** 0..1 continental crust (smoothed) */
  crust: Float32Array;
  /** 0..1 young mountain belts: along the leading edges of continents and where continents collide */
  orogen: Float32Array;
  /** 0..1 crust thickened behind a collision or within a broad cordillera: a high plateau (Tibet, the Altiplano) */
  plateau: Float32Array;
  /** 0..1 the land bent down beside a belt by its weight: a foreland basin, a low plain at the mountains' foot (the Ganges plain, the Po) */
  basin: Float32Array;
  /** 0..1 volcanic island arcs over ocean–ocean subduction */
  arc: Float32Array;
  /** 0..1 deep-sea trenches */
  trench: Float32Array;
  /** 0..1 mid-ocean ridges */
  ridge: Float32Array;
  /** 0..1 continental rifts */
  rift: Float32Array;
  /** 0..1 old, worn-down mountain belts inside continents */
  old: Float32Array;
  /** 0..1 how old the ocean floor is: 0 at a spreading ridge, 1 far from any (the floor sinks as it ages) */
  age: Float32Array;
  /** 0..1 near a margin where plates converge (a narrow shelf, a trench offshore); 0 on a passive margin (a broad shelf) */
  active: Float32Array;
  /** land potential on this grid; land = landness above a share-preserving threshold */
  landness: Float32Array;
  hotspots: Hotspot[];
}

const PLATES: Record<Layout, number> = { continents: 16, pangaea: 14, archipelago: 20, twoWorlds: 16, innerSea: 14, polar: 16, shattered: 18, mainland: 16, isle: 14 };
const HOTSPOTS: Record<Layout, number> = { continents: 6, pangaea: 6, archipelago: 26, twoWorlds: 6, innerSea: 5, polar: 6, shattered: 6, mainland: 16, isle: 3 };

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const randomUnit = (rnd: () => number): V3 => {
  const z = rnd() * 2 - 1;
  const t = rnd() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(t), r * Math.sin(t), z];
};
/**
 * Where a grid's plates (and what else is strewn over a world) are placed at random: anywhere on
 * a whole world; on a flat map's patch, about the map (within a cap a quarter wider than the map:
 * a patch is centred where the equator meets the meridian of 0°).
 */
function strewn(g: Grid): (rnd: () => number) => V3 {
  if (!g.proj) return randomUnit;
  const half = 0.5 * Math.hypot(g.W * g.proj.radPerCell, g.H * g.proj.radPerCell);
  const cap = Math.min(Math.PI, 1.25 * half);
  return (rnd) => {
    // (evenly over the cap's area)
    const c = 1 - rnd() * (1 - Math.cos(cap));
    const t = rnd() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - c * c));
    return [c, r * Math.cos(t), r * Math.sin(t)];
  };
}
const gauss = (x: number, w: number) => Math.exp(-(x / w) * (x / w));

/** Domain-warped unit vectors for every cell, so plate borders come out ragged instead of straight. */
function warpedPoints(g: Grid, warp: Simplex3, amp: number): Float32Array {
  const T = sphereTables(g);
  const q = new Float32Array(g.w * g.h * 3);
  // (on a flat map's smaller world the bends are as many times smaller and closer)
  const Z = worldZoom(g);
  amp /= Z;
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++) {
      const x = T.cosLat[j] * T.cosLon[i];
      const y = T.cosLat[j] * T.sinLon[i];
      const z = T.sinLat[j];
      const v = norm([x + amp * warp.fbm(Z * x, Z * y, Z * z, 1.7, 3), y + amp * warp.fbm(Z * x + 5.1, Z * y, Z * z, 1.7, 3), z + amp * warp.fbm(Z * x, Z * y - 7.3, Z * z, 1.7, 3)]);
      const o = (j * g.w + i) * 3;
      q.set(v, o);
    }
  return q;
}

/** Assign every cell to the nearest seed; larger weights claim larger plates. */
function partition(q: Float32Array, seeds: V3[], weights: number[]): Int32Array {
  const out = new Int32Array(q.length / 3);
  for (let k = 0; k < out.length; k++) {
    let best = 0;
    let bestD = Infinity;
    for (let p = 0; p < seeds.length; p++) {
      // (1 − cos θ) grows like θ², so dividing by weight² compares θ / weight
      const d = (1 - (q[k * 3] * seeds[p][0] + q[k * 3 + 1] * seeds[p][1] + q[k * 3 + 2] * seeds[p][2])) / (weights[p] * weights[p]);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    out[k] = best;
  }
  return out;
}

/** Everything about a world that doesn't depend on the plate layout (shared by retries). */
export interface PlateBase {
  q: Float32Array;
  paleoDist: Float32Array;
  shapeNoise: Float32Array;
}

export function plateBase(g: Grid, seed: number): PlateBase {
  const N = g.w * g.h;
  const q = warpedPoints(g, new Simplex3(subSeed(seed, 2)), 0.28);
  // old orogens: boundaries of an earlier plate configuration
  const prnd = mulberry32(subSeed(seed, 4));
  const pseeds: V3[] = [];
  const place = strewn(g);
  for (let p = 0; p < 9; p++) pseeds.push(place(prnd));
  const paleo = partition(warpedPoints(g, new Simplex3(subSeed(seed, 5)), 0.35), pseeds, pseeds.map(() => 1));
  const pB = new Uint8Array(N);
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++) {
      const k = j * g.w + i;
      if (paleo[j * g.w + ((i + 1) % g.w)] !== paleo[k] || (j + 1 < g.h && paleo[k + g.w] !== paleo[k])) pB[k] = 1;
    }
  const paleoDist = distanceField(g, pB).dist;
  // ragged, domain-warped noise for coastlines
  const shape = new Simplex3(subSeed(seed, 6));
  const T = sphereTables(g);
  const shapeNoise = new Float32Array(N);
  const Z = worldZoom(g);
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++) {
      const x = Z * T.cosLat[j] * T.cosLon[i];
      const y = Z * T.cosLat[j] * T.sinLon[i];
      const z = Z * T.sinLat[j];
      const wx = shape.fbm(x + 3.1, y, z, 1.3, 3) * 0.35;
      const wy = shape.fbm(x, y + 8.2, z, 1.3, 3) * 0.35;
      const wz = shape.fbm(x, y, z - 4.4, 1.3, 3) * 0.35;
      shapeNoise[j * g.w + i] = shape.fbm(x + wx, y + wy, z + wz, 1.9, 4);
    }
  return { q, paleoDist, shapeNoise };
}

/**
 * Choose which plates carry continental crust for a layout. Returns the clusters: plates joined
 * into one landmass, which move together (the boundaries between them are old sutures, not
 * plates meeting today).
 */
function chooseContinents(layout: Layout, plates: Plate[], target: number, rnd: () => number, middle: V3 | null): Set<number>[] {
  const clusters: Set<number>[] = [];
  const n = plates.length;
  // (the plates on the grid: on a flat map's patch some of the plates about the map lie off it)
  const order = [...Array(n).keys()].filter((p) => plates[p].area > 0.002);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const cont = new Set<number>();
  let total = 0;
  const add = (p: number) => {
    if (cont.has(p)) return;
    cont.add(p);
    total += plates[p].area;
  };
  const latOf = (p: number) => Math.asin(plates[p].s[2]);
  /** grow a connected cluster from `start` until it holds `goal` of the sphere */
  const grow = (start: number, goal: number, avoid?: Set<number>) => {
    const cluster = new Set([start]);
    add(start);
    let area = plates[start].area;
    const frontier = [...plates[start].neighbors];
    while (area < goal && frontier.length) {
      const k = Math.floor(rnd() * frontier.length);
      const p = frontier.splice(k, 1)[0];
      if (cluster.has(p) || cont.has(p) || (avoid && [...plates[p].neighbors].some((q) => avoid.has(q)))) continue;
      cluster.add(p);
      add(p);
      area += plates[p].area;
      for (const q of plates[p].neighbors) if (!cluster.has(q)) frontier.push(q);
    }
    clusters.push(cluster);
    return cluster;
  };
  /** spread separate continents that don't touch each other */
  const scatter = (goal: number, avoid: Set<number>) => {
    for (const p of order) {
      if (total >= goal) break;
      if (cont.has(p) || plates[p].area > target * 0.6) continue;
      if ([...plates[p].neighbors].some((q) => cont.has(q) || avoid.has(q))) continue;
      add(p);
    }
    // still short (few, large plates): grow the existing continents outwards
    for (const p of order) {
      if (total >= goal * 0.9) break;
      if (!cont.has(p) && [...plates[p].neighbors].some((q) => cont.has(q))) add(p);
    }
  };
  switch (layout) {
    case 'archipelago':
      break;
    case 'continents':
      scatter(target, new Set());
      break;
    case 'pangaea':
    case 'shattered': {
      const start = order.find((p) => Math.abs(latOf(p)) < 0.6) ?? order[0];
      grow(start, target);
      break;
    }
    case 'mainland':
    case 'isle': {
      // (on a flat map the land stands about the middle of the map)
      let start = order.find((p) => Math.abs(latOf(p)) < 0.8) ?? order[0];
      if (middle) for (const p of order) if (dot(plates[p].centre, middle) > dot(plates[start].centre, middle)) start = p;
      grow(start, layout === 'isle' ? target : target * 0.85);
      break;
    }
    case 'twoWorlds': {
      const a = order[0];
      let b = a;
      for (const p of order) if (dot(plates[p].s, plates[a].s) < dot(plates[b].s, plates[a].s)) b = p;
      const A = grow(a, target / 2);
      grow(b, target / 2, A);
      break;
    }
    case 'innerSea': {
      // the sea's plate: of those away from the poles, the one whose ring of neighbours holds about
      // the land asked for (a ring much larger is cut to the land's share and breaks open)
      let centre = order[0];
      let bestFit = Infinity;
      for (const p of order) {
        if (Math.abs(latOf(p)) > 0.7 || plates[p].area < 0.02) continue;
        let ringArea = 0;
        for (const q of plates[p].neighbors) ringArea += plates[q].area;
        const fit = Math.abs(ringArea - target * 0.95);
        if (fit < bestFit) {
          bestFit = fit;
          centre = p;
        }
      }
      const ring = new Set<number>();
      for (const q of plates[centre].neighbors) {
        add(q);
        ring.add(q);
      }
      // widen the ring outwards if it is too thin for the land share
      for (const p of order) {
        if (total >= target) break;
        if (p !== centre && !cont.has(p) && [...plates[p].neighbors].some((q) => ring.has(q))) add(p);
      }
      cont.delete(centre);
      clusters.push(ring);
      break;
    }
    case 'polar': {
      const north = rnd() < 0.5;
      let pole = order[0];
      for (const p of order) if ((north ? 1 : -1) * plates[p].s[2] > (north ? 1 : -1) * plates[pole].s[2]) pole = p;
      const cap = grow(pole, target * 0.5);
      scatter(target, cap);
      break;
    }
  }
  for (const p of cont) plates[p].continental = true;
  return clusters;
}

/** Plates meet (or part) at a boundary where their motion across it is at least this, of the fastest. */
const MEETING = 0.05;

/**
 * Plate tectonics on a grid (a whole world's, or a flat map's patch of a planet): the plates, the
 * continents they carry, how they move, and what forms where they meet.
 *
 * A continent rides inside its plate, not to its edges. On the side the plate moves toward, the
 * continent reaches the boundary: there the neighbour's ocean floor sinks under it (a trench
 * offshore, a mountain belt along the coast: the Andes) or another continent runs into it (a
 * broad belt, a high plateau behind it, a low plain bent down before it: the Himalaya, Tibet, the
 * Ganges). On the side it moves away from, the ocean floor it trails behind it lies between the
 * continent and the ridge where that floor is made: a passive margin, with a broad shelf and no
 * mountains (the Atlantic coasts). The ocean floor sinks as it ages, away from the ridge.
 */
export function tectonics(g: Grid, seed: number, layout: Layout, landFraction: number, base: PlateBase, plateScale = 1): Tectonics {
  const rnd = mulberry32(subSeed(seed, 1));
  const nPlates = Math.round(PLATES[layout] * plateScale * 1.5);
  const seeds: V3[] = [];
  const weights: number[] = [];
  // plate areas follow a power law (Bird 2003): a few giant plates among many small ones.
  // Area grows as weight², so a Pareto-like weight gives a heavy-tailed size distribution.
  const place = strewn(g);
  for (let p = 0; p < nPlates; p++) {
    seeds.push(place(rnd));
    weights.push(Math.min(2.2, 0.6 * Math.pow(1 - 0.94 * rnd(), -0.45)));
  }
  const plateOf = partition(base.q, seeds, weights);
  const { w, h } = g;
  const N = w * h;
  const T = sphereTables(g);
  // On a flat map's smaller world the plates are smaller, and with them what is measured against
  // a plate (how far a continent is drawn to its leading edge, how old the ocean floor grows); a
  // trench, an arc or a rift is as wide as such things are, whatever the world (`near`: for what
  // stands between, a plateau behind a belt or a basin before it).
  const Z = worldZoom(g);
  // (and on a world smaller than 3000 km they too are smaller in proportion: `forms`)
  const forms = worldForms(g);
  // (a mountain belt is as broad as its plates are great: `belt`)
  const belt = worldBelts(g);
  const far = Math.max(0.25, 1 / Z) * forms;
  const nearBy = Math.max(0.5, 1 / Z) * forms;
  const P = (k: number): V3 => {
    const j = (k / w) | 0;
    const i = k - j * w;
    return [T.cosLat[j] * T.cosLon[i], T.cosLat[j] * T.sinLon[i], T.sinLat[j]];
  };
  /** The four cells beside a cell (−1 past the grid's edge; east and west meet on a whole world). */
  const beside = (k: number): [number, number, number, number] => {
    const j = (k / w) | 0;
    const i = k - j * w;
    return [g.wrap ? j * w + ((i + 1) % w) : i + 1 < w ? k + 1 : -1, g.wrap ? j * w + ((i - 1 + w) % w) : i > 0 ? k - 1 : -1, j > 0 ? k - w : -1, j + 1 < h ? k + w : -1];
  };

  // areas, middles and neighbours
  const plates: Plate[] = seeds.map((s, k) => ({ s, weight: weights[k], continental: false, axis: [0, 0, 0], area: 0, neighbors: new Set(), centre: [0, 0, 0], km2: 0 }));
  let total = 0;
  for (let j = 0; j < h; j++) {
    const a = cellAreaKm2(g, j);
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const pl = plates[plateOf[k]];
      pl.km2 += a;
      total += a;
      const v = P(k);
      pl.centre = [pl.centre[0] + v[0] * a, pl.centre[1] + v[1] * a, pl.centre[2] + v[2] * a];
      for (const n of beside(k))
        if (n >= 0 && plateOf[n] !== plateOf[k]) {
          pl.neighbors.add(plateOf[n]);
          plates[plateOf[n]].neighbors.add(plateOf[k]);
        }
    }
  }
  for (const pl of plates) {
    pl.area = pl.km2 / total;
    pl.centre = norm(pl.centre);
  }

  // Which plates carry a continent. A continent takes up a part of its plate (most of it where
  // plates are joined into one landmass), and the crust is a little more than the land asked for
  // (the coast is cut inside it): so more plate than land is given to continents.
  const joined = layout === 'pangaea' || layout === 'shattered' || layout === 'mainland' || layout === 'isle' || layout === 'twoWorlds' || layout === 'innerSea';
  const crustShare = layout === 'archipelago' ? 0 : Math.min(0.9, landFraction * 1.2);
  const clusters = chooseContinents(layout, plates, Math.min(0.92, crustShare / (joined ? 0.85 : 0.62)), rnd, g.proj ? [1, 0, 0] : null);
  // (enough plate for the crust asked for, whatever the layout chose: where the plates on hand
  // gave too little, the continents take the plates beside them, the largest landmass's first)
  {
    const enough = Math.min(0.92, (crustShare / (joined ? 0.85 : 0.62)) * 0.9);
    let have = 0;
    for (const p of plates) if (p.continental) have += p.area;
    for (let guard = 0; have < enough && guard < plates.length; guard++) {
      let pick = -1;
      for (let id = 0; id < plates.length; id++) {
        if (plates[id].continental || plates[id].area <= 0) continue;
        if (have > 0 && ![...plates[id].neighbors].some((q) => plates[q].continental)) continue;
        if (pick < 0 || plates[id].area > plates[pick].area) pick = id;
      }
      if (pick < 0) break;
      plates[pick].continental = true;
      have += plates[pick].area;
      // (a plate joined to a landmass of several moves with it)
      if (joined) for (const c of clusters) if ([...plates[pick].neighbors].some((q) => c.has(q))) {
        c.add(pick);
        break;
      }
    }
  }
  const clusterOf = new Int32Array(plates.length).fill(-1);
  clusters.forEach((c, i) => {
    // (a lone plate is no cluster: it moves by itself)
    if (c.size > 1) for (const p of c) clusterOf[p] = i;
  });

  // motion: random Euler poles; the plates of one landmass turn about one pole (with a little of
  // their own); shattered supercontinents fly apart from their centre
  let centre: V3 = [0, 0, 0];
  for (const p of plates) if (p.continental) centre = [centre[0] + p.s[0] * p.area, centre[1] + p.s[1] * p.area, centre[2] + p.s[2] * p.area];
  centre = norm(centre);
  const shared = clusters.map(() => {
    const ax = randomUnit(rnd);
    const speed = 0.5 + rnd();
    return [ax[0] * speed, ax[1] * speed, ax[2] * speed] as V3;
  });
  plates.forEach((p, id) => {
    const speed = 0.5 + rnd();
    const own = randomUnit(rnd);
    if (layout === 'shattered' && p.continental) {
      const away = norm([p.s[0] - centre[0] * dot(p.s, centre), p.s[1] - centre[1] * dot(p.s, centre), p.s[2] - centre[2] * dot(p.s, centre)]);
      const ax = norm(cross(p.s, away));
      p.axis = [ax[0] * 1.3, ax[1] * 1.3, ax[2] * 1.3];
    } else if (clusterOf[id] >= 0) {
      const c = shared[clusterOf[id]];
      p.axis = [c[0] + 0.12 * own[0], c[1] + 0.12 * own[1], c[2] + 0.12 * own[2]];
    } else p.axis = [own[0] * speed, own[1] * speed, own[2] * speed];
  });

  // ---- boundaries: how fast the neighbour comes on across each (positive: the plates meet)
  const isB = new Uint8Array(N);
  const rawConv = new Float32Array(N);
  const bOther = new Int32Array(N).fill(-1);
  for (let k = 0; k < N; k++) {
    const a = plateOf[k];
    let conv = 0;
    let cnt = 0;
    for (const n of beside(k)) {
      if (n < 0 || plateOf[n] === a) continue;
      const b = plateOf[n];
      const p = P(k);
      const q = P(n);
      const nrm = norm([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
      const va = cross(plates[a].axis, p);
      const vb = cross(plates[b].axis, p);
      conv += -dot([vb[0] - va[0], vb[1] - va[1], vb[2] - va[2]], nrm);
      cnt++;
      bOther[k] = b;
    }
    if (cnt) {
      isB[k] = 1;
      rawConv[k] = Math.max(-1, Math.min(1, conv / cnt / 1.2));
    }
  }
  // (evened out along the boundary: a margin is one kind for hundreds of km, it does not turn
  // from trench to rift and back with every bend of the plate's edge)
  const bConv = new Float32Array(N);
  {
    const mask = Float32Array.from(isB);
    const num = blurKm(rawConv, g, 220, 2);
    const den = blurKm(mask, g, 220, 2);
    for (let k = 0; k < N; k++) if (isB[k]) bConv[k] = den[k] > 1e-6 ? Math.max(-1, Math.min(1, num[k] / den[k])) : rawConv[k];
  }
  const { dist, near } = distanceField(g, isB);
  const meeting = new Uint8Array(N);
  const parting = new Uint8Array(N);
  for (let k = 0; k < N; k++)
    if (isB[k]) {
      if (bConv[k] > MEETING) meeting[k] = 1;
      else if (bConv[k] < -MEETING) parting[k] = 1;
    }
  const toMeeting = distanceField(g, meeting, 4000).dist;
  const toParting = distanceField(g, parting, 4000).dist;

  // ---- continents: a body of crust inside each continental plate, drawn toward the edge the
  // plate leads with and away from the edge it trails
  const lead: V3[] = plates.map(() => [0, 0, 0]);
  for (let k = 0; k < N; k++) {
    if (!isB[k] || bConv[k] <= 0) continue;
    const pl = plates[plateOf[k]];
    const v = P(k);
    const l = lead[plateOf[k]];
    l[0] += bConv[k] * (v[0] - pl.centre[0]);
    l[1] += bConv[k] * (v[1] - pl.centre[1]);
    l[2] += bConv[k] * (v[2] - pl.centre[2]);
  }
  const body = plates.map((pl, id) => {
    // (as wide as a disc of the plate's area; its middle a quarter of that toward the leading edge)
    const radiusKm = Math.sqrt(pl.km2 / Math.PI);
    const l = Math.hypot(...lead[id]) > 1e-9 ? norm(lead[id]) : randomUnit(rnd);
    const shift = (clusterOf[id] >= 0 ? 0.08 : 0.36) * (radiusKm / g.R);
    return { middle: norm([pl.centre[0] + shift * l[0], pl.centre[1] + shift * l[1], pl.centre[2] + shift * l[2]]), radiusKm, fill: clusterOf[id] >= 0 ? 1.05 + 0.1 * rnd() : 0.7 + 0.22 * rnd() };
  });
  // A landmass of several plates is one body of crust over them all (its plates' joins are old
  // sutures, or the rifts along which it is breaking: not gaps between bodies): how deep inside
  // it each of its cells lies, 0 at its edge … 1 at its middle.
  const depthIn = new Float32Array(N);
  clusters.forEach((c, ci) => {
    if (c.size < 2) return;
    const edge = new Uint8Array(N);
    for (let k = 0; k < N; k++) {
      if (clusterOf[plateOf[k]] !== ci) continue;
      for (const n of beside(k)) if (n >= 0 && clusterOf[plateOf[n]] !== ci) edge[k] = 1;
    }
    const d = distanceField(g, edge).dist;
    let deepest = 1;
    for (let k = 0; k < N; k++) if (clusterOf[plateOf[k]] === ci && Number.isFinite(d[k]) && d[k] > deepest) deepest = d[k];
    for (let k = 0; k < N; k++) if (clusterOf[plateOf[k]] === ci) depthIn[k] = Number.isFinite(d[k]) ? d[k] / deepest : 1;
  });
  // how far inside its body each cell of a continental plate lies (above 0: crust), but for the
  // bodies' size, which is set below to give the crust asked for
  const reach = new Float32Array(N);
  const bias = new Float32Array(N);
  let contKm2 = 0;
  for (let j = 0; j < h; j++) {
    const a = cellAreaKm2(g, j);
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const id = plateOf[k];
      if (!plates[id].continental) continue;
      contKm2 += a;
      const b = body[id];
      const v = P(k);
      reach[k] = clusterOf[id] >= 0 ? (1 - depthIn[k]) / 1.05 : (g.R * Math.acos(Math.max(-1, Math.min(1, dot(v, b.middle))))) / (b.fill * b.radiusKm);
      // (ragged by a third of its radius: a continent is no disc)
      bias[k] = 0.7 * gauss(toMeeting[k], 550 * far) - (clusterOf[id] >= 0 ? 0.12 : 0.75) * gauss(toParting[k], 650 * far) + 0.4 * base.shapeNoise[k];
    }
  }
  const rawCrust = new Float32Array(N);
  if (contKm2 > 0) {
    const want = Math.min(0.97 * contKm2, crustShare * total);
    let lo = 0.3;
    let hi = 3;
    for (let it = 0; it < 14; it++) {
      const size = (lo + hi) / 2;
      let km2 = 0;
      for (let j = 0; j < h; j++) {
        const a = cellAreaKm2(g, j);
        for (let i = 0; i < w; i++) {
          const k = j * w + i;
          if (plates[plateOf[k]].continental && 1 - reach[k] / size + bias[k] > 0) km2 += a;
        }
      }
      if (km2 < want) lo = size;
      else hi = size;
    }
    const size = (lo + hi) / 2;
    for (let k = 0; k < N; k++) if (plates[plateOf[k]].continental && 1 - reach[k] / size + bias[k] > 0) rawCrust[k] = 1;
  }
  // (smoothed into shelves)
  const crust = blurKm(rawCrust, g, 200 * nearBy);
  // the crust on each side of a boundary, at the boundary
  const ownCont = new Uint8Array(N);
  const otherCont = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    if (!isB[k]) continue;
    ownCont[k] = rawCrust[k] > 0.5 ? 1 : 0;
    for (const n of beside(k)) if (n >= 0 && plateOf[n] !== plateOf[k] && rawCrust[n] > 0.5) otherCont[k] = 1;
  }

  // ---- what forms along the boundaries
  const orogen = new Float32Array(N);
  const plateau = new Float32Array(N);
  const basin = new Float32Array(N);
  const arc = new Float32Array(N);
  const trench = new Float32Array(N);
  const ridge = new Float32Array(N);
  const rift = new Float32Array(N);
  const suture = new Uint8Array(N);
  const spreading = new Uint8Array(N);
  const strike = new Simplex3(subSeed(seed, 3));
  for (let k = 0; k < N; k++) {
    const b = near[k];
    if (b < 0) continue;
    const own = plateOf[k];
    // the boundary cell nearest may lie on either side of the boundary
    const mine = plateOf[b] === own;
    const other = mine ? bOther[b] : plateOf[b];
    const ownC = mine ? ownCont[b] : otherCont[b];
    const othC = mine ? otherCont[b] : ownCont[b];
    const c = bConv[b];
    // (of the joins within a landmass two in five still stand as old ranges, the Urals of their
    // world; the rest were worn flat long ago: not a net of ridges along every join)
    if (isB[k] && clusterOf[own] >= 0 && clusterOf[own] === clusterOf[other] && ownC && othC && subSeed(seed, 900 + Math.min(own, other) * 97 + Math.max(own, other)) % 5 < 2) suture[k] = 1;
    if (isB[k] && c < -MEETING && !ownC && !othC) spreading[k] = 1;
    const d = dist[k];
    if (d > 1600 * forms) continue;
    if (c > MEETING) {
      // a belt is broad in places and narrow in others along its length (the Andes with and
      // without the Altiplano): one value across it, changing along it
      const q = P(b);
      const wide = 0.65 + 1.05 * smoothstep(-0.45, 0.55, strike.fbm(Z * q[0] + 9.3, Z * q[1], Z * q[2], 2.6, 2));
      if (ownC && othC) {
        // two continents meet: a broad belt on both; behind it, on the plate that rides over, the
        // crust thickened into a plateau; before it, on the other, the land bent down into a basin
        const over = own > other;
        orogen[k] = Math.min(1, 1.7 * c * gauss(d - (over ? 70 * belt : 0), 250 * wide * belt));
        if (over) plateau[k] = Math.min(1, 1.6 * c * gauss(d - 540 * nearBy, 360 * nearBy));
        else basin[k] = Math.min(1, 1.7 * c * gauss(d - 430 * nearBy, 190 * nearBy));
      } else if (ownC) {
        // an ocean's floor sinks under this continent: a belt along the coast, inland of the
        // trench; where the belt is broad a plateau between its ranges; behind it a basin
        orogen[k] = Math.min(1, 1.6 * c * gauss(d - 190 * wide * belt, 150 * wide * belt));
        if (wide > 1.15) plateau[k] = Math.min(1, 2.4 * (wide - 1.15) * c * gauss(d - 330 * wide * belt, 170 * wide * belt));
        basin[k] = Math.min(1, 1.2 * c * gauss(d - (350 * wide * belt + 210 * nearBy), 210 * nearBy));
      } else if (othC) trench[k] = c * gauss(d - 50 * forms, 50 * forms);
      else if (own > other) arc[k] = c * gauss(d - 150 * forms, 90 * forms);
      else trench[k] = c * gauss(d - 40 * forms, 40 * forms);
    } else if (c < -MEETING) {
      const e = -c;
      if (!ownC && !othC) ridge[k] = e * gauss(d, 330 * forms);
      else if (ownC && othC) rift[k] = e * gauss(d, (layout === 'shattered' ? 230 : 150) * nearBy);
      else if (!ownC) ridge[k] = 0.6 * e * gauss(d, 330 * forms);
    }
  }
  // An island with no plate's edge to raise a belt on it has its mountain all the same, as islands
  // do: a massif along its length (Corsica, Kyushu).
  if (layout === 'isle') {
    let top = 0;
    for (let k = 0; k < N; k++) if (rawCrust[k] && orogen[k] > top) top = orogen[k];
    if (top < 0.4) {
      // the island's middle, and the way it is longest
      let m: V3 = [0, 0, 0];
      let count = 0;
      for (let k = 0; k < N; k++)
        if (rawCrust[k]) {
          const v = P(k);
          m = [m[0] + v[0], m[1] + v[1], m[2] + v[2]];
          count++;
        }
      if (count > 0) {
        m = norm(m);
        const e1 = norm(cross(m, Math.abs(m[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
        const e2 = cross(m, e1);
        let aa = 0;
        let ab = 0;
        let bb = 0;
        for (let k = 0; k < N; k++)
          if (rawCrust[k]) {
            const v = P(k);
            const a = dot(v, e1) * g.R;
            const b = dot(v, e2) * g.R;
            aa += a * a;
            ab += a * b;
            bb += b * b;
          }
        const turn = 0.5 * Math.atan2(2 * ab, aa - bb);
        const mean = (aa + bb) / (2 * count);
        const diff = Math.hypot((aa - bb) / (2 * count), ab / count);
        const long = 2 * Math.sqrt(mean + diff);
        const wide = 2 * Math.sqrt(Math.max(0, mean - diff));
        // Islands are of several kinds. A spine of mountains along one coast, plains along the
        // other (Taiwan, Corsica, New Zealand); a low island of plains and hills with one modest
        // upland (Ireland, Cuba, Gotland); a massif at one end and low land beyond it (Crete to
        // Sicily). One island in three is low.
        const kind = rnd();
        const low = kind < 0.33;
        const end = kind > 0.72;
        const height = low ? 0.28 + 0.14 * rnd() : 0.7 + 0.25 * rnd();
        const broad = (low ? 0.2 : 0.14 + 0.12 * rnd()) * wide;
        const aside = (rnd() - 0.5) * 0.5 * wide;
        const middle = end ? (rnd() < 0.5 ? -0.32 : 0.32) * long : 0;
        const reach = end ? 0.42 * long : 0.95 * long;
        for (let k = 0; k < N; k++) {
          if (crust[k] < 0.2) continue;
          const v = P(k);
          const a = dot(v, e1) * g.R;
          const b = dot(v, e2) * g.R;
          const along = a * Math.cos(turn) + b * Math.sin(turn);
          const across = b * Math.cos(turn) - a * Math.sin(turn);
          const here = height * gauss(across - aside, broad) * (1 - smoothstep(0.5 * reach, reach, Math.abs(along - middle)));
          if (here > orogen[k]) orogen[k] = here;
        }
      }
    }
  }
  // (a plateau and a basin are measured from the boundary nearest: where another boundary
  // becomes the nearer they would end along a ruled line; rounded off)
  plateau.set(blurKm(plateau, g, 110 * nearBy, 2));
  basin.set(blurKm(basin, g, 90 * nearBy, 2));
  // ranges rise and fall along their length
  for (let k = 0; k < N; k++) {
    if (orogen[k] <= 0 && arc[k] <= 0) continue;
    const [x, y, z] = P(k);
    const v = 0.62 + 0.38 * strike.fbm(Z * x, Z * y, Z * z, 2.2, 3);
    orogen[k] *= v;
    arc[k] *= v;
  }

  // old orogens inside today's continents: the boundaries of an earlier arrangement of plates,
  // and the sutures along which the plates of one landmass were joined
  const old = new Float32Array(N);
  const toSuture = distanceField(g, suture, 1200).dist;
  for (let k = 0; k < N; k++) old[k] = Math.max(gauss(base.paleoDist[k], 170 * belt), 0.9 * gauss(toSuture[k], 160 * belt)) * Math.min(1, Math.max(0, (crust[k] - 0.4) * 2.5));

  // the ocean floor's age: young at the ridges where it is made, old far from them
  const age = new Float32Array(N);
  const toRidge = distanceField(g, spreading, 6000).dist;
  for (let k = 0; k < N; k++) age[k] = Number.isFinite(toRidge[k]) ? Math.min(1, toRidge[k] / (2800 * far)) : 0.8;
  const active = new Float32Array(N);
  for (let k = 0; k < N; k++) active[k] = gauss(toMeeting[k], 420 * nearBy);

  // Parts of a continent sag for ages without any plate's edge near (the basins of Hudson Bay,
  // the Baltic, the Congo, the Caspian lowland): low land, and where low enough a shallow sea in
  // the continent's side or its middle.
  const sagNoise = new Simplex3(subSeed(seed, 8));
  for (let k = 0; k < N; k++) {
    if (crust[k] < 0.3) continue;
    const [x, y, z] = P(k);
    const sag = smoothstep(0.28, 0.6, sagNoise.fbm(Z * x, Z * y, Z * z, 1.7, 3)) * smoothstep(0.3, 0.7, crust[k]) * (1 - Math.min(1, 2 * orogen[k] + 2 * plateau[k]));
    if (0.7 * sag > basin[k]) basin[k] = 0.7 * sag;
  }

  // land potential: crust with ragged edges, lifted by young ranges and plateaus, split by rifts,
  // let down in the basins (those before the ranges and those of the continents' sagging parts:
  // some of them hold a gulf or an inland sea)
  const landness = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const n = base.shapeNoise[k];
    if (layout === 'archipelago') landness[k] = 0.3 * n + 0.5 * arc[k];
    // (a rift in a continent is a valley, a lake or a narrow sea, not a channel across it)
    else landness[k] = crust[k] + 0.34 * n + 0.32 * orogen[k] + 0.22 * plateau[k] + 0.35 * arc[k] - 0.45 * rift[k] * crust[k] - 0.5 * basin[k];
  }

  // Hotspot chains trail behind the plate that carries them: the plate moves over a fixed plume,
  // which builds a volcano, then the next. The youngest stands highest; the older are worn down
  // and sink with the cooling floor (many end under water, as seamounts); they are unevenly
  // spaced, of unlike sizes, and a large island is several volcanoes grown together (Hawaii is
  // five). Most plumes never build an island at all.
  const hotspots: Hotspot[] = [];
  const hrnd = mulberry32(subSeed(seed, 7));
  for (let hs = 0; hs < HOTSPOTS[layout]; hs++) {
    const p0 = place(hrnd);
    // (the plate under it: the one whose cells lie nearest)
    let under = 0;
    let nearest = -Infinity;
    for (let k = 0; k < N; k += 7) {
      const d = dot(P(k), p0);
      if (d > nearest) {
        nearest = d;
        under = k;
      }
    }
    const pl = plates[plateOf[under]];
    const v = cross(pl.axis, p0);
    const back = norm([-v[0], -v[1], -v[2]]);
    const side = norm(cross(p0, back));
    const n = 3 + Math.floor(hrnd() * 6);
    const step = ((110 + hrnd() * 80) * forms) / g.R;
    const size = (0.7 + hrnd() * 0.6) * forms;
    // how strong the plume is: a weak one's volcanoes all stay under the sea
    const plume = 0.55 + 0.6 * hrnd();
    // (the plate's course has turned a little over the chain's life: the chain bends)
    const bend = (hrnd() - 0.5) * 0.9;
    let t = 0;
    for (let b = 0; b < n; b++) {
      const turn = bend * (b / n) * (b / n);
      const along: V3 = norm([back[0] + turn * side[0], back[1] + turn * side[1], back[2] + turn * side[2]]);
      const at = norm([Math.cos(t) * p0[0] + Math.sin(t) * along[0], Math.cos(t) * p0[1] + Math.sin(t) * along[1], Math.cos(t) * p0[2] + Math.sin(t) * along[2]]);
      const vigour = plume * (1 - b * 0.1) * (0.6 + 0.7 * hrnd());
      const cones = 1 + (hrnd() < 0.45 ? 1 : 0) + (hrnd() < 0.18 ? 1 : 0);
      for (let c = 0; c < cones; c++) {
        const radiusKm = (38 + 62 * hrnd()) * size * (1 - b * 0.06) * (c ? 0.75 : 1);
        // (the cones of one island stand about a radius apart)
        const da = c ? ((hrnd() - 0.5) * 1.8 * radiusKm) / g.R : 0;
        const ds = c ? ((hrnd() - 0.5) * 1.8 * radiusKm) / g.R : ((hrnd() - 0.5) * 50 * forms) / g.R;
        hotspots.push({ p: norm([at[0] + da * along[0] + ds * side[0], at[1] + da * along[1] + ds * side[1], at[2] + da * along[2] + ds * side[2]]), radiusKm, strength: vigour * (c ? 0.85 + 0.2 * hrnd() : 1) });
      }
      t += step * (0.55 + 1.1 * hrnd());
    }
  }
  return { crust, orogen, plateau, basin, arc, trench, ridge, rift, old, age, active, landness, hotspots };
}

/** How well a coarse land mask fits the requested layout: 0 = perfect, larger = worse. */
export function layoutMismatch(g: Grid, landness: Float32Array, landFraction: number, layout: Layout): number {
  const t = thresholdForFraction(landness, g, landFraction);
  const mask = new Uint8Array(landness.length);
  for (let k = 0; k < mask.length; k++) mask[k] = landness[k] > t ? 1 : 0;
  const c = components(g, mask);
  let land = 0;
  for (const a of c.area) land += a;
  const areas = [...c.area].sort((a, b) => b - a).map((a) => a / land);
  const big = areas.filter((a) => a >= 0.05).length;
  const largest = areas[0] ?? 0;
  const over = (v: number, max: number) => Math.max(0, v - max);
  const under = (v: number, min: number) => Math.max(0, min - v);
  switch (layout) {
    case 'continents':
      return under(big, 3) + over(big, 7) + over(largest, 0.5) * 4;
    case 'pangaea':
      return under(largest, 0.75) * 4;
    case 'mainland':
      return under(largest, 0.6) * 4;
    case 'isle':
      return under(largest, 0.85) * 4;
    case 'twoWorlds':
      return under(big, 2) + over(big, 4) + under(areas[1] ?? 0, 0.22) * 4;
    case 'shattered':
      return under(big, 4) + over(largest, 0.45) * 4;
    case 'polar':
      return under(big, 2);
    case 'innerSea': {
      // a sea the land closes round, away from the poles (not one shut in by polar land): the
      // largest such but the world's ocean, as a share of the land
      const sea = new Uint8Array(mask.length);
      for (let k = 0; k < mask.length; k++) sea[k] = 1 - mask[k];
      const sc = components(g, sea);
      let ocean = 0;
      for (let i = 1; i < sc.count; i++) if (sc.area[i] > sc.area[ocean]) ocean = i;
      let inner = 0;
      for (let i = 0; i < sc.count; i++) if (i !== ocean && Math.abs(sc.cy[i] / g.H - 0.5) < 0.28) inner = Math.max(inner, sc.area[i] / land);
      return over(big, 3) * 0.5 + under(inner, 0.08) * 40;
    }
    case 'archipelago':
      return over(largest, 0.12) * 4;
  }
}
