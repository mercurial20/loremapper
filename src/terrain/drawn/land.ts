import { clamp, fbm, mulberry32, ridged, smoothstep } from '../../core/math';
import { allRound, bodies, quantile, smoothed, stepsTo, type Grid } from './grid';
import type { Scale } from './scale';
import type { ShapeId, SketchWish } from './wish';

/*
 * Where the land lies and where its mountains rise. A shape says where land is likelier; noise
 * of many sizes breaks it up; and the sea stands as high as leaves the share of land asked for.
 */

export interface Land {
  /** Above nought on land, below on the water; about -1 … 1. */
  level: Float32Array;
  /** Steps from a cell on land to the water, and from one on the water to the land. */
  inland: Float32Array;
  off: Float32Array;
  /** How high the ground is thought to be, 0 … 1, and how much of it is a mountain's. */
  height: Float32Array;
  ridge: Float32Array;
}

/** What share of a map is land, by its shape. */
const SHARE: Record<ShapeId, number> = { continents: 0.42, continent: 0.5, island: 0.34, archipelago: 0.24, inland: 0.72, coast: 0.56, part: 0.74, bay: 0.7, peninsula: 0.4, strait: 0.66, twolands: 0.42, land: 0.985, ring: 0.3, shards: 0.5, spiral: 0.36 };

export function landOf(g: Grid, wish: SketchWish, scale: Scale): Land {
  const { nx, ny } = g;
  const n = nx * ny;
  const { seed } = wish;
  const long = g.round ?? Math.max(nx, ny);
  const f = new Float32Array(n);
  const likely = shapeOf(wish, g.round ? 1 : nx / long, ny / long);
  const fine = wish.shape === 'archipelago' ? 9 : 5;
  const broken = scale.broken * (wish.shape === 'archipelago' ? 1.5 : wish.shape === 'shards' ? 0.42 : wish.shape === 'spiral' || wish.shape === 'ring' ? 0.75 : 1);
  const bent = 0.22 * scale.bent;
  // (the shape itself is bent, so no shore keeps the line it was told by)
  const at = allRound(g, (x, y) => {
    const bx = x + (fbm(x * 3.1, y * 3.1, seed + 1, 4) - 0.5) * bent;
    const by = y + (fbm(x * 3.1, y * 3.1, seed + 2, 4) - 0.5) * bent;
    return likely(bx, by) + (fbm(x * fine, y * fine, seed + 3, 7, 0, 0.6) - 0.5) * 2 * broken;
  }, 0);
  // (a planet is cut open where there is the least land to cut)
  const from = g.round ? seaward(at) : 0;
  for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) f[k] = at(i / long + from, j / long);
  const share = clamp(SHARE[wish.shape] + (0.5 - wish.sea) * (wish.shape === 'land' ? 0.5 : 0.7), 0.04, 0.995);
  const sea = quantile(f, 1 - share);
  for (let k = 0; k < n; k++) f[k] = Math.max(-1, Math.min(1, (f[k] - sea) * 1.6)) || 1e-3;
  drop(g, f);
  const inland = stepsTo(g, (k) => f[k] <= 0);
  const off = stepsTo(g, (k) => f[k] > 0);
  const { height, ridge } = heights(g, wish, scale, f, inland);
  return { level: f, inland, off, height, ridge };
}

/** The share of the way round at which a planet's field has the least land from pole to pole. */
function seaward(at: (x: number, y: number) => number): number {
  const m = 60;
  const high = Array.from({ length: m }, (_, i) => {
    let s = 0;
    for (let y = 0.06; y < 0.45; y += 0.013) s += Math.max(-0.2, at(i / m, y));
    return s;
  });
  const about = high.map((_, i) => [-1, 0, 1].reduce((s, q) => s + high[(i + q + m) % m], 0));
  return about.indexOf(Math.min(...about)) / m;
}

/** Specks of land and puddles go. */
function drop(g: Grid, f: Float32Array) {
  for (const land of [true, false]) {
    const b = bodies(g, (k) => f[k] > 0 === land);
    const least = land ? 9 : 26;
    for (let k = 0; k < f.length; k++) if (b.of[k] >= 0 && b.size[b.of[k]] < least) f[k] = land ? -0.06 : 0.08;
  }
}

/** How likely land is at a point of the map, by its shape alone; the map is `w` by `h`, the longer side 1. */
function shapeOf({ shape, seed, round }: SketchWish, w: number, h: number): (x: number, y: number) => number {
  const r = mulberry32(seed + 77);
  // (a planet has no sides, and at its poles the sea only where there is no land)
  const edge = (x: number, y: number, by = 0.09) => (round ? smoothstep(0, by, Math.min(x, w - x)) * 0.7 - 0.7 : smoothstep(0, by, Math.min(x, y, w - x, h - y)) * 1.4 - 1.4);
  const far = (x: number, y: number, cx = w / 2, cy = h / 2) => Math.hypot((x - cx) / w, (y - cy) / h) * 2;
  if (shape === 'land') return () => 0;
  if (shape === 'continent') return (x, y) => 0.9 - 1.5 * Math.pow(far(x, y), 1.8) + edge(x, y);
  if (shape === 'island') return (x, y) => 1.1 - 2.3 * far(x, y) + edge(x, y, 0.14);
  if (shape === 'archipelago') return (x, y) => 0.15 - 0.25 * far(x, y) + edge(x, y);
  if (shape === 'inland') {
    const [cx, cy] = [w * (0.4 + 0.2 * r()), h * (0.42 + 0.16 * r())];
    return (x, y) => Math.min(0.55, -1.2 + 2.3 * far(x, y, cx, cy));
  }
  if (shape === 'part') {
    // (the sea has a corner of the sheet, and some of the sides by it)
    const [cx, cy] = [r() < 0.5 ? 0 : w, r() < 0.5 ? 0 : h];
    return (x, y) => 2.4 * Math.hypot((x - cx) / w, (y - cy) / h) - 1.2;
  }
  if (shape === 'bay' || shape === 'peninsula') {
    // (a tongue from one side of the sheet: of water, or of land)
    const side = Math.floor(r() * 4);
    const slant = (r() - 0.5) * 0.5;
    const tip = 0.62 + 0.16 * r();
    return (x, y) => {
      const [u, v] = [x / w, y / h];
      const [along, aside] = side === 0 ? [u, v - 0.5] : side === 1 ? [1 - u, v - 0.5] : side === 2 ? [v, u - 0.5] : [1 - v, u - 0.5];
      const off = Math.abs(aside - slant * (along - 0.3)) / (shape === 'bay' ? 0.3 - 0.2 * along : 0.2 + 0.5 * Math.max(0, 0.22 - along) * 4);
      const within = Math.max(-1.2, Math.min(1.2, (1 - off) * 1.1, (tip - along) * 4));
      return shape === 'bay' ? -within : within;
    };
  }
  if (shape === 'strait') {
    const a = (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.9;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const bow = (r() - 0.5) * 0.7;
    return (x, y) => {
      const [u, v] = [(x - w / 2) / w, (y - h / 2) / h];
      const t = u * -s + v * c;
      return 5 * Math.abs(u * c + v * s + bow * (t * t * 2 - 0.12)) - 0.62;
    };
  }
  if (shape === 'twolands') {
    const [ay, by] = [h * (0.42 + 0.16 * r()), h * (0.42 + 0.16 * r())];
    const [ax, bx] = [w * (0.23 + 0.04 * r()), w * (0.74 + 0.04 * r())];
    const of = (x: number, y: number, cx: number, cy: number, broad: number) => 1 - 1.2 * Math.hypot((x - cx) / (w * broad), (y - cy) / (h * 0.44));
    return (x, y) => Math.max(of(x, y, ax, ay, 0.17), of(x, y, bx, by, 0.2)) + edge(x, y, 0.05);
  }
  if (shape === 'coast') {
    const a = Math.floor(r() * 4) * (Math.PI / 2) + (r() - 0.5) * 0.9;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return (x, y) => 2.6 * (((x - w / 2) / w) * c + ((y - h / 2) / h) * s);
  }
  if (shape === 'ring') return (x, y) => 0.8 - 5.2 * Math.abs(far(x, y) - 0.62) + edge(x, y, 0.05);
  if (shape === 'spiral') {
    const from = r() * Math.PI * 2;
    const arms = r() < 0.5 ? 1 : 2;
    return (x, y) => {
      const d = far(x, y);
      const turn = ((Math.atan2((y - h / 2) / h, (x - w / 2) / w) + from) / (Math.PI * 2)) * arms + d * 2.1 * (arms === 1 ? 1 : 1.1);
      const q = Math.abs((((turn % 1) + 1) % 1) - 0.5) * 2;
      return 1.1 - 2.6 * q * Math.min(1, d * 2.2) - 1.3 * Math.max(0, d - 0.85) + edge(x, y, 0.05);
    };
  }
  if (shape === 'shards') {
    // (pieces of one land, driven apart: near a seam between two there is water)
    const seeds = Array.from({ length: 26 }, () => [r() * w, r() * h]);
    return (x, y) => {
      let [a, b] = [9, 9];
      for (const [p, q] of seeds) {
        const d = Math.hypot(x - p, y - q);
        if (d < a) [a, b] = [d, a];
        else if (d < b) b = d;
      }
      return Math.min(0.9, (b - a) * 9 - 0.35) - 0.9 * Math.pow(far(x, y), 3) + edge(x, y, 0.05);
    };
  }
  // continents: some great bodies well apart, more of them on a whole planet
  const count = (round ? 5 : 4) + Math.floor(r() * 3);
  const at: [number, number, number][] = [];
  for (let t = 0; t < 900 && at.length < count; t++) {
    const s = (0.085 + 0.1 * r()) * (round ? 1 : 1.12);
    const c: [number, number, number] = [w * (0.1 + 0.8 * r()), h * (0.16 + 0.68 * r()), s];
    if (at.every((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) > q[2] + c[2] + 0.02)) at.push(c);
  }
  return (x, y) => Math.max(...at.map(([cx, cy, s]) => 0.95 - Math.hypot(x - cx, y - cy) / s)) + edge(x, y);
}

function heights(g: Grid, { seed, mountains }: SketchWish, scale: Scale, f: Float32Array, inland: Float32Array) {
  const { nx, ny } = g;
  const n = nx * ny;
  const long = g.round ?? Math.max(nx, ny);
  const raw = new Float32Array(n);
  const land: number[] = [];
  // (the ranges of a world are many and those of a valley two or three)
  const often = 3.1 / Math.sqrt(scale.tall);
  const crest = allRound(g, (u, v) => {
    const x = u + (fbm(u * 6, v * 6, seed + 11, 3) - 0.5) * 0.12;
    const y = v + (fbm(u * 6, v * 6, seed + 12, 3) - 0.5) * 0.12;
    // (a range is a long crest; whole parts of the map have none)
    return ridged(x * often, y * often, seed + 14, 2) * (0.35 + 0.65 * smoothstep(0.36, 0.62, fbm(x * often * 0.74, y * often * 0.74, seed + 13, 2)));
  });
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      if (f[k] <= 0) continue;
      raw[k] = crest(i / long, j / long) * smoothstep(1.5, 9, inland[k]);
      land.push(raw[k]);
    }
  // (as much of the land is mountains as was asked for)
  const share = [0, 0.03, 0.085, 0.17, 0.32];
  const q = mountains * 4;
  const lo = Math.min(3, Math.floor(q));
  const part = share[lo] + (share[lo + 1] - share[lo]) * (q - lo);
  const from = part > 0 ? quantile(land, 1 - part) : Infinity;
  const top = quantile(land, 0.998);
  const ridge = new Float32Array(n);
  const height = new Float32Array(n);
  const rolling = allRound(g, (x, y) => fbm(x * 9, y * 9, seed + 15, 4));
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      if (f[k] <= 0) continue;
      ridge[k] = clamp((raw[k] - from) / (top - from || 1), 0, 1);
      height[k] = 0.3 * (1 - Math.exp(-inland[k] / 40)) + 0.2 * rolling(i / long, j / long) * smoothstep(0, 8, inland[k]) + 0.5 * clamp(raw[k] / (top || 1), 0, 1) ** 1.6;
    }
  return { height: smoothed(g, height, 1), ridge };
}
