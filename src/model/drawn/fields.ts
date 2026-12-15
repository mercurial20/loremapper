import { hash2 } from '../../core/math';
import { wayOf } from './lines';
import { boxOf, meets, type Box, type BiomeStroke, type DrawnDoc, type DrawnLine, type GroundStroke, type Pt } from './types';

/*
 * The ground of a drawn map, worked out from its strokes for any window at any scale.
 *
 * A map keeps the strokes themselves, never a raster: each stroke is a line and a radius. For a
 * window of the map the strokes that reach it are laid in their order on a lattice as fine as the
 * picture needs, as a field of distances: how many metres a point lies inside the land (above
 * nought) or out on the water (below). From it come the shore's line, the ripples along it and
 * the shading by it, at any scale alike, and a map from a planet to a street needs no more memory
 * than its strokes do.
 *
 * A ragged shore is the same stroke with its edge moved about by a noise of many sizes, the
 * largest of them of the brush's own size. Finer sizes come in as one comes nearer, so a coast
 * drawn with one sweep from afar has its coves close up; it is the same coast each time, for the
 * noise is told by the place alone.
 */

/** A lattice over a window: its first point, its step and its count, metres. */
export interface Lattice {
  x0: number;
  y0: number;
  step: number;
  nx: number;
  ny: number;
}

const latticeBox = (g: Lattice, pad = 0): Box => ({ x0: g.x0 - pad, y0: g.y0 - pad, x1: g.x0 + (g.nx - 1) * g.step + pad, y1: g.y0 + (g.ny - 1) * g.step + pad });

// ------------------------------------------------------------------ the noise

const N = 256;
const MASK = N - 1;
let table: Float32Array | null = null;
function lattice(): Float32Array {
  if (table) return table;
  table = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) table[j * N + i] = hash2(i * 7 + 3, j * 13 + 5) * 2 - 1;
  return table;
}

/** Smooth noise, -1 … 1, its features one unit apart. */
export function noise(x: number, y: number): number {
  const t = lattice();
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const i0 = ix & MASK;
  const i1 = (ix + 1) & MASK;
  const j0 = (iy & MASK) * N;
  const j1 = ((iy + 1) & MASK) * N;
  const a = t[j0 + i0];
  const b = t[j0 + i1];
  const c = t[j1 + i0];
  const d = t[j1 + i1];
  return a + (b - a) * u + (c - a + (a - b - c + d) * u) * v;
}

/** How far an edge is moved by each size of the noise, as a share of that size. */
const SWING = 0.3;
/** How much less, each size down: below 1 the fine sizes are gentler than the broad. */
const FALL = 0.93;

/** The size, as a power of two of a metre, of the broadest noise that moves the edge of a brush of this radius. */
const topSize = (r: number) => Math.floor(Math.log2(Math.max(0.5, r * 1.1)));
/** The finest size worth working out where points lie this far apart. */
const leastSize = (step: number) => Math.ceil(Math.log2(step * 2.6));
const offX = (k: number) => hash2(k + 71, 3) * 251;
const offY = (k: number) => hash2(k + 71, 9) * 251;

/** How far an edge may be moved at most, for a brush of this radius. */
export const reachOf = (r: number, rough: number) => rough * r * 1.1;

/**
 * How far points are moved, worked out size by size and kept: the movement for a broad brush is
 * that for a narrower one with broader noise added, so strokes of any radius share the work.
 */
class Swing {
  private byTop = new Map<number, { dx: Float32Array; dy: Float32Array }>();
  private readonly least: number;
  private g: Lattice;
  constructor(g: Lattice) {
    this.g = g;
    this.least = leastSize(g.step);
  }
  at(top: number): { dx: Float32Array; dy: Float32Array } | null {
    if (top < this.least) return null;
    const had = this.byTop.get(top);
    if (had) return had;
    const below = this.at(top - 1);
    const { nx, ny, x0, y0, step } = this.g;
    const dx = new Float32Array(nx * ny);
    const dy = new Float32Array(nx * ny);
    const size = 2 ** top;
    const ox = offX(top);
    const oy = offY(top);
    const amp = SWING * size;
    for (let j = 0, n = 0; j < ny; j++) {
      const v = (y0 + j * step) / size + oy;
      for (let i = 0; i < nx; i++, n++) {
        const u = (x0 + i * step) / size + ox;
        dx[n] = amp * noise(u, v) + (below ? FALL * below.dx[n] : 0);
        dy[n] = amp * noise(u + 37.3, v + 91.7) + (below ? FALL * below.dy[n] : 0);
      }
    }
    const made = { dx, dy };
    this.byTop.set(top, made);
    return made;
  }
}

/** The same movement at one point: what a line that winds is drawn through. */
export function swingAt(x: number, y: number, r: number, step: number): Pt {
  const top = topSize(r);
  let dx = 0;
  let dy = 0;
  for (let k = Math.max(leastSize(step), top - 14); k <= top; k++) {
    const size = 2 ** k;
    const u = x / size + offX(k);
    const v = y / size + offY(k);
    dx = dx * FALL + SWING * size * noise(u, v);
    dy = dy * FALL + SWING * size * noise(u + 37.3, v + 91.7);
  }
  return [dx, dy];
}

// ------------------------------------------------------------------ distances

const boxes = new WeakMap<object, Box>();
/** The box a stroke can touch (worked out once: a stroke is never changed, only replaced). */
export function strokeBox(s: GroundStroke | BiomeStroke): Box {
  let b = boxes.get(s);
  if (!b) boxes.set(s, (b = boxOf(s.pts, s.r + reachOf(s.r, 'rough' in s ? s.rough : 0.6))));
  return b;
}

/** A stroke's points no nearer one another than is worth telling apart. */
function thin(pts: Pt[], gap: number): Pt[] {
  if (pts.length < 3) return pts;
  const out: Pt[] = [pts[0]];
  let last = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) >= gap) {
      out.push(p);
      last = p;
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * The least distance of each point of the lattice to a line, less the line's half breadth there,
 * into `d` (which holds what is nearer already); only where that is under `reach`.
 */
function near(g: Lattice, d: Float32Array, pts: Pt[], half: (i: number) => number, reach: number, swing: { dx: Float32Array; dy: Float32Array } | null, amount: number, sway: number) {
  const { nx, ny, x0, y0, step } = g;
  const n = pts.length;
  for (let s = 0; s < Math.max(1, n - 1); s++) {
    const [ax, ay] = pts[s];
    const [bx, by] = pts[Math.min(n - 1, s + 1)];
    const ra = half(s);
    const rb = half(Math.min(n - 1, s + 1));
    const pad = Math.max(ra, rb) + reach + sway;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - pad - x0) / step));
    const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx) + pad - x0) / step));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by) - pad - y0) / step));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by) + pad - y0) / step));
    if (i0 > i1 || j0 > j1) continue;
    const ex = bx - ax;
    const ey = by - ay;
    const ll = ex * ex + ey * ey;
    for (let j = j0; j <= j1; j++) {
      let k = j * nx + i0;
      const wy = y0 + j * step;
      for (let i = i0; i <= i1; i++, k++) {
        let px = x0 + i * step - ax;
        let py = wy - ay;
        if (swing) {
          px += swing.dx[k] * amount;
          py += swing.dy[k] * amount;
        }
        let t = ll > 0 ? (px * ex + py * ey) / ll : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = px - ex * t;
        const qy = py - ey * t;
        const v = Math.sqrt(qx * qx + qy * qy) - (ra + (rb - ra) * t);
        if (v < d[k]) d[k] = v;
      }
    }
  }
}

/** The part of the lattice a box covers: its columns and rows, first and last. */
function partOf(g: Lattice, b: Box, pad: number): [number, number, number, number] {
  return [
    Math.max(0, Math.floor((b.x0 - pad - g.x0) / g.step)),
    Math.min(g.nx - 1, Math.ceil((b.x1 + pad - g.x0) / g.step)),
    Math.max(0, Math.floor((b.y0 - pad - g.y0) / g.step)),
    Math.min(g.ny - 1, Math.ceil((b.y1 + pad - g.y0) / g.step)),
  ];
}

const fillPart = (f: Float32Array, nx: number, [i0, i1, j0, j1]: [number, number, number, number], v: number) => {
  for (let j = j0; j <= j1; j++) f.fill(v, j * nx + i0, j * nx + i1 + 1);
};

/** Half a river's breadth at a share of its way, metres: thin at the source, its own at the mouth. */
export const riverHalf = (l: DrawnLine, t: number) => (l.width / 2) * (l.even ? 1 : 0.16 + 0.84 * Math.pow(t, 0.8));

/** What a window's ground is worked out with besides the map: how far out from the shore distances are told, and from what breadth a river is cut into the land (a narrower one is drawn as a line). */
export interface FieldNeeds {
  reach: number;
  riverFrom: number;
}

/** How far inside the land each point of the lattice lies, metres (below nought: out on the water), true within `reach` of the shore. The broad rivers are water in it. */
export function groundField(doc: DrawnDoc, g: Lattice, needs: FieldNeeds, swing = new Swing(g)): Float32Array {
  return withRivers(doc, g, needs, strokesField(doc, g, needs.reach, swing));
}

/** The same as the strokes alone left it: no river is cut into it. */
function strokesField(doc: DrawnDoc, g: Lattice, reach: number, swing: Swing): Float32Array {
  const size = g.nx * g.ny;
  const f = new Float32Array(size).fill(doc.base === 'land' ? reach : -reach);
  const d = new Float32Array(size);
  const win = latticeBox(g, reach);
  for (const s of doc.ground) {
    // (a dab too small to be seen at this scale)
    if (s.r < g.step * 0.4 || !meets(strokeBox(s), win)) continue;
    const part = partOf(g, strokeBox(s), reach);
    fillPart(d, g.nx, part, reach);
    const sway = reachOf(s.r, s.rough);
    near(g, d, thin(s.pts, Math.max(g.step * 0.5, s.r * 0.12)), () => s.r, reach, s.rough > 0 ? swing.at(topSize(s.r)) : null, s.rough, sway);
    const land = s.kind === 'land';
    for (let j = part[2]; j <= part[3]; j++)
      for (let k = j * g.nx + part[0], e = j * g.nx + part[1]; k <= e; k++) {
        if (land) {
          if (-d[k] > f[k]) f[k] = -d[k];
        } else if (d[k] < f[k]) f[k] = d[k];
      }
  }
  for (let k = 0; k < size; k++) f[k] = f[k] > reach ? reach : f[k] < -reach ? -reach : f[k];
  return f;
}

/** The ground with the broad rivers cut into it; the field itself where there are none. */
function withRivers(doc: DrawnDoc, g: Lattice, { reach, riverFrom }: FieldNeeds, land: Float32Array): Float32Array {
  const size = land.length;
  const win = latticeBox(g, reach);
  let f = land;
  let d: Float32Array | null = null;
  for (const id in doc.lines) {
    const l = doc.lines[id];
    if (l.kind !== 'river' || l.width < riverFrom) continue;
    const way = wayOf(l, win, g.step * 2);
    if (!way) continue;
    if (!d) {
      f = land.slice();
      d = new Float32Array(size);
    }
    for (const run of way) {
      d.fill(reach);
      near(g, d, run.pts, (i) => riverHalf(l, run.t[i]), reach, null, 0, 0);
      for (let k = 0; k < size; k++) if (d[k] < f[k]) f[k] = d[k];
    }
  }
  if (d) for (let k = 0; k < size; k++) f[k] = Math.max(-reach, f[k]);
  return f;
}

/** The biomes of a window: how much of each lies at each point, 0 … 1, and how thickly its drawings stand there. */
export interface CoverField {
  ids: string[];
  share: Float32Array[];
  density: Float32Array;
}

export function coverField(doc: DrawnDoc, g: Lattice, softOf: (biome: string) => number, swing = new Swing(g)): CoverField {
  const size = g.nx * g.ny;
  const ids: string[] = [];
  const share: Float32Array[] = [];
  const density = new Float32Array(size).fill(1);
  const d = new Float32Array(size);
  const win = latticeBox(g);
  for (const s of doc.cover) {
    if (s.r < g.step * 0.4 || !meets(strokeBox(s), win)) continue;
    if (!s.biome && !ids.length) continue;
    const soft = Math.max(g.step * 0.75, s.r * (s.biome ? softOf(s.biome) : 0.2));
    const part = partOf(g, strokeBox(s), soft);
    fillPart(d, g.nx, part, soft);
    near(g, d, thin(s.pts, Math.max(g.step * 0.5, s.r * 0.12)), () => s.r, soft, swing.at(topSize(s.r)), 0.6, reachOf(s.r, 0.6));
    let at = -1;
    if (s.biome) {
      at = ids.indexOf(s.biome);
      if (at < 0) {
        at = ids.length;
        ids.push(s.biome);
        share.push(new Float32Array(size));
      }
    }
    for (let j = part[2]; j <= part[3]; j++)
      for (let k = j * g.nx + part[0], e = j * g.nx + part[1]; k <= e; k++) {
        if (d[k] >= soft) continue;
        let a = (soft - d[k]) / (2 * soft);
        a = a >= 1 ? 1 : a * a * (3 - 2 * a);
        for (let b = 0; b < ids.length; b++) share[b][k] *= 1 - a;
        if (at >= 0) share[at][k] += a;
        density[k] += (s.density - density[k]) * a;
      }
  }
  return { ids, share, density };
}

/** All fields of one window, sharing the noise. `land`: the ground before the rivers were cut into it. */
export function windowFields(doc: DrawnDoc, g: Lattice, needs: FieldNeeds, softOf: (biome: string) => number): { land: Float32Array; ground: Float32Array; cover: CoverField } {
  const swing = new Swing(g);
  const land = strokesField(doc, g, needs.reach, swing);
  return { land, ground: withRivers(doc, g, needs, land), cover: coverField(doc, g, softOf, swing) };
}

/** How far each point lies from what nothing grows on (a road, a river, a house), metres, up to `reach`. */
export function clearField(g: Lattice, reach: number, lines: { pts: Pt[]; half: (i: number) => number }[]): Float32Array {
  const d = new Float32Array(g.nx * g.ny).fill(reach);
  for (const l of lines) near(g, d, l.pts, l.half, reach, null, 0, 0);
  return d;
}

/** A field read between the points of its lattice. */
export function readField(f: Float32Array, g: Lattice, x: number, y: number): number {
  let u = (x - g.x0) / g.step;
  let v = (y - g.y0) / g.step;
  u = u < 0 ? 0 : u > g.nx - 1.001 ? g.nx - 1.001 : u;
  v = v < 0 ? 0 : v > g.ny - 1.001 ? g.ny - 1.001 : v;
  const i = Math.floor(u);
  const j = Math.floor(v);
  u -= i;
  v -= j;
  const k = j * g.nx + i;
  const a = f[k];
  const c = f[k + g.nx];
  return (a + (f[k + 1] - a) * u) * (1 - v) + (c + (f[k + g.nx + 1] - c) * u) * v;
}
