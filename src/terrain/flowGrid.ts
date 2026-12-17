import { bspline } from './drawnHeight';

/*
 * Water in a place, in SI units. A cell holds a column of water. Each shared face has just
 * one discharge per metre, positive east or south. Accelerate it by the slope of the surface,
 * with bed friction treated implicitly. The higher of the two beds is the sill: a deep pool
 * exerts no pressure across a dry bank. Limit the sum leaving each donor before moving any
 * water. The receiving cell gets exactly what the donor loses, even at a four-way split.
 */
export interface FlowGrid {
  w: number;
  h: number;
  cellM: number;
  bed: Float32Array;
  /** Initial depth, including water already in channels and ponds. */
  depth: Float32Array;
  /** Water entering at springs and upstream boundaries, m³/s by cell. */
  feeds: Map<number, number>;
  /** Open boundaries at lakes and exits (1) and the open sea (2). */
  drains: Uint8Array;
  /** Explicitly drawn or filled lakes. Only an edit to such a level resets that cell. */
  lakes?: Float32Array;
}

const G = 9.81;
const ROUGHNESS = 0.035;
const DRY_M = 0.0001;
const COURANT = 0.32;

/** Unit discharge through a face. A receding front cannot draw water from a dry cell. */
function flux(b0: number, b1: number, d0: number, d1: number, q: number, dt: number, dx: number): number {
  if (d0 < DRY_M && d1 < DRY_M) return 0;
  const a = b0 + d0, b = b1 + d1;
  const wet = Math.max(a, b) - Math.max(b0, b1);
  if (wet < DRY_M) return 0;
  const drag = G * ROUGHNESS * ROUGHNESS * Math.abs(q) / (wet * wet * Math.cbrt(wet));
  const next = (q + G * wet * dt * (a - b) / dx) / (1 + dt * drag);
  // A free fall at a wet/dry front is limited by the head above the lip, not the drop below.
  const limit = wet * Math.sqrt(G * wet);
  return next > 0 ? Math.min(next, limit) : Math.max(next, -limit);
}

export interface FlowFrame {
  w: number;
  h: number;
  cellM: number;
  data: Float32Array<ArrayBuffer>;
  seconds: number;
  volume: number;
  inflow: number;
  outflow: number;
  /** No supply and no motion. Wait for a change of terrain or water. */
  still?: boolean;
}

export type WaterSurface = Pick<FlowFrame, 'w' | 'h' | 'data'>;

/** Read the same wet neighbours as the terrain shader. x and y are fractions of the place. */
export function sampleWater(frame: WaterSurface, x: number, y: number, ground: number | null) {
  const { w, h, data } = frame;
  const u = x * w - 0.5, v = y * h - 0.5;
  const ix = Math.floor(u), iy = Math.floor(v);
  let depth = 0, wet = 0, vx = 0, vy = 0;
  const local = 'cellM' in frame;
  const fx = u - ix, fy = v - iy;
  const wx = local ? bspline(fx) : [1 - fx, fx], wy = local ? bspline(fy) : [1 - fy, fy];
  for (let b = 0; b < wy.length; b++) for (let a = 0; a < wx.length; a++) {
    const i = ix + a - Number(local), j = iy + b - Number(local);
    const k = 4 * (Math.min(h - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, i)));
    const d = Math.min(1, Math.max(0, (data[k + 1] - 0.001) / 0.019));
    const weight = wx[a] * wy[b] * d * d * (3 - 2 * d);
    wet += weight;
    depth += weight * (ground === null ? data[k + 1] : data[k] - ground);
    vx += weight * data[k + 2];
    vy += weight * data[k + 3];
  }
  if (wet < 0.35 || depth <= 0) return null;
  return { depth: depth / wet, speed: Math.hypot(vx, vy) / wet };
}

export class FlowState {
  grid: FlowGrid;
  readonly depth: Float64Array;
  readonly east: Float32Array;
  readonly south: Float32Array;
  private readonly scale: Float64Array;
  private readonly delta: Float64Array;
  private maxDepth = 0;
  seconds = 0;
  added = 0;
  left = 0;
  volume = 0;
  /** The greatest change of stage over one second, m/s. */
  rate = 0;

  constructor(grid: FlowGrid, saved?: FlowFrame) {
    this.grid = grid;
    const n = grid.bed.length;
    this.depth = new Float64Array(grid.depth);
    if (saved) {
      this.seconds = saved.seconds;
      for (let i = 0; i < n; i++) this.depth[i] = saved.data[i * 4 + 1];
    }
    this.east = new Float32Array(n);
    this.south = new Float32Array(n);
    this.scale = new Float64Array(n);
    this.delta = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (grid.drains[i]) this.depth[i] = 0;
      else if (saved) {
        // Reconstruct face discharges from the saved cell velocities. A newly
        // closed face is checked against its sill by the first step.
        const d = this.depth[i];
        if ((i + 1) % grid.w) this.east[i] = (saved.data[4 * i + 2] * d + saved.data[4 * (i + 1) + 2] * this.depth[i + 1]) / 2;
        if (i + grid.w < n) this.south[i] = (saved.data[4 * i + 3] * d + saved.data[4 * (i + grid.w) + 3] * this.depth[i + grid.w]) / 2;
      }
      this.maxDepth = Math.max(this.maxDepth, this.depth[i]);
      this.volume += this.depth[i] * grid.cellM ** 2;
    }
  }

  /** Keep the volume, not the old surface elevation, when an embankment is raised in the water. */
  reshape(next: FlowGrid) {
    const { bed, drains } = this.grid;
    const { w } = next;
    if (w !== this.grid.w || next.h !== this.grid.h || next.cellM !== this.grid.cellM) throw new Error('Water grid changed size');
    this.maxDepth = 0;
    this.volume = 0;
    for (let i = 0; i < bed.length; i++) {
      const drawn = this.grid.lakes?.[i] !== next.lakes?.[i];
      if (drawn || next.drains[i]) {
        const change = (next.drains[i] ? 0 : next.depth[i]) - this.depth[i];
        this.added += Math.max(0, change) * next.cellM ** 2;
        this.left -= Math.min(0, change) * next.cellM ** 2;
        this.depth[i] += change;
      }
      this.volume += this.depth[i] * next.cellM ** 2;
      this.maxDepth = Math.max(this.maxDepth, this.depth[i]);
      if (!drawn && bed[i] === next.bed[i] && drains[i] === next.drains[i]) continue;
      this.east[i] = this.south[i] = 0;
      if (i % w) this.east[i - 1] = 0;
      if (i >= w) this.south[i - w] = 0;
    }
    this.grid = next;
  }

  /** One simultaneous, conservative step. A deep wave shortens the next step. */
  step() {
    const { w, bed, drains, cellM: dx, feeds } = this.grid;
    const { depth: d, east, south, scale, delta } = this;
    const n = d.length;
    const dt = COURANT * dx / Math.sqrt(G * Math.max(0.1, this.maxDepth));
    const travel = dt / dx;
    for (const [i, q] of feeds) {
      if (drains[i]) continue;
      delta[i] += q / dx;
      this.added += q * dt;
    }
    for (let i = 0; i < n; i++) {
      const u = (i + 1) % w ? flux(bed[i], bed[i + 1], d[i], d[i + 1], east[i], dt, dx) : 0;
      const v = i + w < n ? flux(bed[i], bed[i + w], d[i], d[i + w], south[i], dt, dx) : 0;
      east[i] = u;
      south[i] = v;
      const out = Math.max(0, east[i]) + Math.max(0, south[i]) - (i % w ? Math.min(0, east[i - 1]) : 0) - (i >= w ? Math.min(0, south[i - w]) : 0);
      scale[i] = out > 0 ? Math.min(1, d[i] / (travel * out)) : 1;
    }
    for (let i = 0; i < n; i++) {
      if (east[i]) {
        const q = east[i] * scale[east[i] > 0 ? i : i + 1];
        east[i] = q;
        delta[i] -= q;
        delta[i + 1] += q;
      }
      if (south[i]) {
        const q = south[i] * scale[south[i] > 0 ? i : i + w];
        south[i] = q;
        delta[i] -= q;
        delta[i + w] += q;
      }
    }
    let highest = 0, sum = 0, loss = 0, moved = 0;
    for (let i = 0; i < n; i++) {
      const value = Math.max(0, d[i] + travel * delta[i]);
      delta[i] = 0;
      if (drains[i]) {
        loss += value;
        continue;
      }
      moved = Math.max(moved, Math.abs(value - d[i]));
      d[i] = value;
      sum += value;
      if (value > highest) highest = value;
    }
    this.volume = sum * dx * dx;
    this.left += loss * dx * dx;
    this.maxDepth = highest;
    this.rate = moved / dt;
    this.seconds += dt;
    return dt;
  }

  /** RGBA: water surface in metres, depth in metres and the two velocity components in m/s.
   * Dry cells carry no level into the interpolation across a shore. */
  picture(data = new Float32Array(this.depth.length * 4)) {
    const { depth, east, south, grid: { bed, w } } = this;
    for (let i = 0; i < depth.length; i++) {
      const d = depth[i];
      const speed = d > DRY_M ? 0.5 / d : 0;
      data[i * 4] = bed[i] + d;
      data[i * 4 + 1] = d;
      data[i * 4 + 2] = (east[i] + (i % w ? east[i - 1] : 0)) * speed;
      data[i * 4 + 3] = (south[i] + (i >= w ? south[i - w] : 0)) * speed;
    }
    return data;
  }
}
