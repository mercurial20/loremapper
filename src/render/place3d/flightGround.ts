import { SURROUND_STRIDE } from './surroundMesh';

/*
 * The land beyond the place: the world about the camera, wherever it is. Made for a flight, which
 * leaves the place, and used by every camera, since it is finer by the place than what was there.
 *
 * The first ground about a place (surroundMesh.ts) is rings about the place, each coarser than the
 * last, the nearest of the world's own cells: three hundred metres wide by a town on a wide map,
 * its shore in teeth, and twenty kilometres off a ring is two kilometres wide. Here the ground is
 * square sheets about the camera instead, one inside another: each of the same number of cells,
 * each cell twice the size of the sheet's within it, so the ground is fine under the camera and
 * coarse at the horizon, wherever the camera is. The rings are drawn only until the sheets are
 * ready, in the first moments of the view.
 *
 * A sheet's points stand on a lattice of its own cell that does not move: as the camera flies the
 * sheet is shifted by whole cells (an even number, so that its edge lies on the next sheet's lines),
 * the points it keeps are not asked for again, and the ground does not swim under the camera.
 * Towards its edge a sheet is brought to the coarser sheet's shape, so that the two meet with no
 * crack and no step in the light. The points a shift brings in are asked for a little each frame,
 * the coarser sheets first, and until they are all known the sheet is drawn where it was: nothing
 * is ever missing under the camera, only coarser for a moment where a sheet has not caught up.
 *
 * Nothing here knows of the graphics card: it gives the vertices, in the layouts the surrounding
 * ground and its water have (surroundMesh.ts), and the renderer draws them.
 */

/** Cells along a sheet's side. Half of it is even, so a sheet two cells off its neighbour still lies on that one's lines. */
export const FLIGHT_CELLS = 192;
/** Points kept beyond a sheet's edge: what the light at the edge and the meeting with the coarser sheet are told by. */
const APRON = 2;
/** Points along a side of what a sheet keeps. */
const SIDE = FLIGHT_CELLS + 1 + 2 * APRON;
/** What a point of the ground is told by: height, water level (NaN: dry), red, green, blue, snow, forest. */
export const GROUND_FIELDS = 7;
/** How many cells in from its edge a sheet is brought to the coarser sheet's shape. */
const BAND = 8;
/** A sheet is shifted when the camera has gone this many of its cells from its middle (even: see above). */
const STEP = 8;
/** A sheet is not drawn finer than the camera can tell: its cell is kept between these shares of the camera's height above the ground. */
const FINEST_SHARE = 1 / 80;
const COARSEST_SHARE = 1 / 30;
const MOST_SHEETS = 12;

/** What the ground is at a point (metres east and south of the scene's middle), written to `out` from `at`: see GROUND_FIELDS. */
export type GroundSampler = (x: number, z: number, out: Float32Array, at: number) => void;

/** One sheet of the flight's ground. */
export class FlightSheet {
  /** Which sheet: its cell is the finest cell doubled this many times. */
  readonly k: number;
  /** Its cell, metres. */
  readonly cell: number;
  /** The lattice point the first of its vertices stands on (west and north), in cells: where it is drawn. */
  ox = 0;
  oz = 0;
  /** Goes up each time its vertices are made again: what has it on the card is out of date when this differs. Zero: it has none yet. */
  version = 0;
  /** Its ground: x, height, z, the normal, colour, snow, forest (as the surrounding ground's). */
  readonly vertices = new Float32Array((FLIGHT_CELLS + 1) * (FLIGHT_CELLS + 1) * SURROUND_STRIDE);
  /** Its water: x, level, z, the bed, flow east and south (as the surrounding water's). */
  waterVertices = new Float32Array(0);
  waterIndices = new Uint32Array(0);

  /** Where its points are being gathered for: the same as where it is drawn, but while a shift is being filled. */
  private wx = 0;
  private wz = 0;
  private placed = false;
  private raw = new Float32Array(SIDE * SIDE * GROUND_FIELDS);
  private spare = new Float32Array(SIDE * SIDE * GROUND_FIELDS);
  private have = new Uint8Array(SIDE * SIDE);
  private spareHave = new Uint8Array(SIDE * SIDE);
  private missing = SIDE * SIDE;
  private scan = 0;
  private stale = true;
  /** Whether a coarser sheet lies about it, to whose shape it is brought towards its edge. */
  private readonly meets: boolean;

  constructor(k: number, cell: number, meets: boolean) {
    this.k = k;
    this.cell = cell;
    this.meets = meets;
  }

  /** The square it covers: west, north, east, south, metres. */
  get rect(): [number, number, number, number] {
    const c = this.cell;
    return [this.ox * c, this.oz * c, (this.ox + FLIGHT_CELLS) * c, (this.oz + FLIGHT_CELLS) * c];
  }

  /**
   * Brought about the camera: shifted by whole cells once the camera has gone STEP cells from its
   * middle. The points it keeps stay known. Not while an earlier shift is still being filled: a
   * camera faster than the filling would else never let it be whole.
   */
  follow(eyeX: number, eyeZ: number) {
    if (this.placed && this.missing) return;
    const c = this.cell;
    const half = FLIGHT_CELLS / 2;
    if (this.placed && Math.abs(eyeX - (this.wx + half) * c) < STEP * c && Math.abs(eyeZ - (this.wz + half) * c) < STEP * c) return;
    const ox = 2 * Math.round(eyeX / (2 * c)) - half;
    const oz = 2 * Math.round(eyeZ / (2 * c)) - half;
    if (this.placed && ox === this.wx && oz === this.wz) return;
    const dx = ox - this.wx;
    const dz = oz - this.wz;
    const next = this.spare;
    const nextHave = this.spareHave;
    nextHave.fill(0);
    let kept = 0;
    if (this.placed && Math.abs(dx) < SIDE && Math.abs(dz) < SIDE) {
      // (the part of the old sheet that lies in the new one, a row at a time)
      const i0 = Math.max(0, -dx);
      const i1 = Math.min(SIDE, SIDE - dx);
      for (let j = Math.max(0, -dz); j < Math.min(SIDE, SIDE - dz); j++) {
        const from = (j + dz) * SIDE + i0 + dx;
        const to = j * SIDE + i0;
        const n = i1 - i0;
        next.set(this.raw.subarray(from * GROUND_FIELDS, (from + n) * GROUND_FIELDS), to * GROUND_FIELDS);
        for (let i = 0; i < n; i++) {
          if (this.have[from + i]) {
            nextHave[to + i] = 1;
            kept++;
          }
        }
      }
    }
    this.spare = this.raw;
    this.spareHave = this.have;
    this.raw = next;
    this.have = nextHave;
    this.wx = ox;
    this.wz = oz;
    this.placed = true;
    this.missing = SIDE * SIDE - kept;
    this.scan = 0;
    this.stale = true;
  }

  /** How many of its points are not known yet. */
  get wanting(): number {
    return this.missing;
  }

  /** The points it lacks are asked for, until all are known or `until` (performance.now) has come. */
  fill(sample: GroundSampler, until: number) {
    if (!this.missing) return;
    const c = this.cell;
    let n = 0;
    for (; this.scan < SIDE * SIDE && this.missing; this.scan++) {
      if (this.have[this.scan]) continue;
      const i = this.scan % SIDE;
      const j = (this.scan - i) / SIDE;
      sample((this.wx + i - APRON) * c, (this.wz + j - APRON) * c, this.raw, this.scan * GROUND_FIELDS);
      this.have[this.scan] = 1;
      this.missing--;
      if ((++n & 63) === 0 && performance.now() > until) {
        this.scan++;
        break;
      }
    }
  }

  /** Its vertices made where its points now are, if all are known and they have changed. True: they were made again. */
  build(): boolean {
    if (this.missing || !this.stale) return false;
    this.stale = false;
    this.ox = this.wx;
    this.oz = this.wz;
    shape(this, this.raw, this.meets);
    this.version++;
    return true;
  }

  /** Whether `inner`, as drawn, lies within this sheet as drawn, clear of the band where this one is brought to its own coarser sheet. */
  holds(inner: FlightSheet): boolean {
    const [w, n, e, s] = this.rect;
    const [iw, in_, ie, is] = inner.rect;
    const m = (BAND + 1) * this.cell;
    return iw >= w + m && in_ >= n + m && ie <= e - m && is <= s - m;
  }
}

// (what is worked in, kept between sheets: none is built while another is)
const shown = new Float32Array(SIDE * SIDE * GROUND_FIELDS);
const waterOf = new Int32Array((FLIGHT_CELLS + 1) * (FLIGHT_CELLS + 1));

/** A sheet's vertices, of its points: towards its edge the coarser sheet's shape, the light by the slopes about each point, and its water. */
function shape(sheet: FlightSheet, raw: Float32Array, meets: boolean) {
  const N = FLIGHT_CELLS;
  const c = sheet.cell;
  // (what is shown at each point: its own ground, or towards the edge the coarser sheet's, which stands on every second point)
  for (let j = 0; j < SIDE; j++) {
    const gj = j - APRON;
    const ej = 2 * Math.floor(gj / 2);
    const fj = (gj - ej) / 2;
    for (let i = 0; i < SIDE; i++) {
      const gi = i - APRON;
      const o = (j * SIDE + i) * GROUND_FIELDS;
      const inside = Math.min(gi, N - gi, gj, N - gj);
      const w = meets ? Math.min(1, Math.max(0, 1 - inside / BAND)) : 0;
      if (w <= 0) {
        for (let f = 0; f < GROUND_FIELDS; f++) shown[o + f] = raw[o + f];
        continue;
      }
      const ei = 2 * Math.floor(gi / 2);
      const fi = (gi - ei) / 2;
      const a = ((ej + APRON) * SIDE + ei + APRON) * GROUND_FIELDS;
      const b = fi ? a + 2 * GROUND_FIELDS : a;
      const d = fj ? a + 2 * SIDE * GROUND_FIELDS : a;
      const e = d + (b - a);
      for (let f = 0; f < GROUND_FIELDS; f++) {
        // (the water's level is not mixed: a point is wet or dry)
        if (f === 1) {
          shown[o + 1] = raw[o + 1];
          continue;
        }
        const coarse = (raw[a + f] * (1 - fi) + raw[b + f] * fi) * (1 - fj) + (raw[d + f] * (1 - fi) + raw[e + f] * fi) * fj;
        shown[o + f] = raw[o + f] * (1 - w) + coarse * w;
      }
    }
  }
  const v = sheet.vertices;
  let p = 0;
  for (let gj = 0; gj <= N; gj++) {
    for (let gi = 0; gi <= N; gi++) {
      const s = (gj + APRON) * SIDE + gi + APRON;
      const o = s * GROUND_FIELDS;
      const dhdx = (shown[o + GROUND_FIELDS] - shown[o - GROUND_FIELDS]) / (2 * c);
      const dhdz = (shown[o + SIDE * GROUND_FIELDS] - shown[o - SIDE * GROUND_FIELDS]) / (2 * c);
      const len = Math.hypot(dhdx, 1, dhdz);
      v[p] = (sheet.ox + gi) * c;
      v[p + 1] = shown[o];
      v[p + 2] = (sheet.oz + gj) * c;
      v[p + 3] = -dhdx / len;
      v[p + 4] = 1 / len;
      v[p + 5] = -dhdz / len;
      v[p + 6] = shown[o + 2];
      v[p + 7] = shown[o + 3];
      v[p + 8] = shown[o + 4];
      v[p + 9] = shown[o + 5];
      v[p + 10] = shown[o + 6];
      p += SURROUND_STRIDE;
    }
  }

  // Its water: over every cell with a wet corner, at the wet corners' level; a dry corner takes the cell's, and where its
  // ground lies well below that (a valley under a lake's level, a hollow by the sea) the water is kept off it.
  waterOf.fill(-1);
  const wv: number[] = [];
  const wi: number[] = [];
  const row = N + 1;
  const corner = (gi: number, gj: number, level: number): number => {
    const at = gj * row + gi;
    if (waterOf[at] >= 0) return waterOf[at];
    const o = ((gj + APRON) * SIDE + gi + APRON) * GROUND_FIELDS;
    const own = shown[o + 1];
    const y = Number.isNaN(own) ? level : own;
    const ground = shown[o];
    waterOf[at] = wv.length / 6;
    wv.push((sheet.ox + gi) * c, y, (sheet.oz + gj) * c, Number.isNaN(own) && ground < y - 0.8 ? y + 1 : ground, 0, 0);
    return waterOf[at];
  };
  for (let gj = 0; gj < N; gj++) {
    for (let gi = 0; gi < N; gi++) {
      const o = ((gj + APRON) * SIDE + gi + APRON) * GROUND_FIELDS;
      let level = NaN;
      for (const q of [o, o + GROUND_FIELDS, o + SIDE * GROUND_FIELDS, o + (SIDE + 1) * GROUND_FIELDS]) {
        const w = shown[q + 1];
        if (!Number.isNaN(w) && !(w <= level)) level = w;
      }
      if (Number.isNaN(level)) continue;
      const a = corner(gi, gj, level);
      const b = corner(gi + 1, gj, level);
      const d = corner(gi, gj + 1, level);
      const e = corner(gi + 1, gj + 1, level);
      wi.push(a, d, e, a, e, b);
    }
  }
  sheet.waterVertices = new Float32Array(wv);
  sheet.waterIndices = new Uint32Array(wi);
}

/** The triangles of a sheet's ground, the same for every sheet: two to a cell, facing up. */
export function flightIndices(): Uint32Array {
  const N = FLIGHT_CELLS;
  const row = N + 1;
  const out = new Uint32Array(N * N * 6);
  let p = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * row + i;
      out[p++] = a;
      out[p++] = a + row;
      out[p++] = a + row + 1;
      out[p++] = a;
      out[p++] = a + row + 1;
      out[p++] = a + 1;
    }
  }
  return out;
}

/** The ground a flight goes over: its sheets, kept about the camera. */
export class FlightGround {
  private readonly sample: GroundSampler;
  private readonly finest: number;
  /** The coarsest sheet: it reaches as far as is ever seen. */
  readonly top: number;
  private readonly sheets = new Map<number, FlightSheet>();
  /** The finest sheet kept now. */
  private from = -1;

  /** `finestCellM`: the cell of the finest sheet, no finer than the world itself is known; `reachM`: how far the ground is to reach from the camera. */
  constructor(sample: GroundSampler, finestCellM: number, reachM: number) {
    this.sample = sample;
    this.finest = finestCellM;
    let top = 0;
    while (top < MOST_SHEETS - 1 && (FLIGHT_CELLS / 2) * finestCellM * 2 ** top < reachM) top++;
    this.top = top;
  }

  private cellOf(k: number): number {
    return this.finest * 2 ** k;
  }

  /**
   * The sheets brought about the camera (`heightM`: how high it is above the ground under it) and
   * filled for no longer than `budgetMs`. Returns the sheets to draw, the coarsest first: each has
   * its vertices, and each lies in the one before it. None: the coarsest is not whole yet.
   */
  update(eyeX: number, eyeZ: number, heightM: number, budgetMs: number): FlightSheet[] {
    // (the finest sheet worth keeping: finer as the camera comes down, coarser as it rises, and not both at one height)
    const h = Math.max(1, heightM);
    if (this.from < 0) this.from = this.top;
    while (this.from > 0 && this.cellOf(this.from) > h * COARSEST_SHARE) this.from--;
    while (this.from < this.top && this.cellOf(this.from) < h * FINEST_SHARE) this.from++;
    for (const k of [...this.sheets.keys()]) if (k < this.from) this.sheets.delete(k);

    const until = performance.now() + budgetMs;
    const drawn: FlightSheet[] = [];
    let chain = true;
    for (let k = this.top; k >= this.from; k--) {
      let sheet = this.sheets.get(k);
      if (!sheet) {
        sheet = new FlightSheet(k, this.cellOf(k), k < this.top);
        this.sheets.set(k, sheet);
      }
      sheet.follow(eyeX, eyeZ);
      // (the coarser sheets first: what time is left goes to the finer)
      if (sheet.wanting && performance.now() < until) sheet.fill(this.sample, until);
      sheet.build();
      // (drawn if it has vertices and lies within the sheet before it as that one is drawn; else it and all finer wait)
      const outer = drawn[drawn.length - 1];
      chain = chain && sheet.version > 0 && (!outer || outer.holds(sheet));
      if (chain) drawn.push(sheet);
    }
    return drawn;
  }

  /** Every sheet filled to the end, whatever time it takes (for tests, and for a still picture). */
  settle(eyeX: number, eyeZ: number, heightM: number): FlightSheet[] {
    for (let i = 0; i < 4; i++) this.update(eyeX, eyeZ, heightM, Infinity);
    return this.update(eyeX, eyeZ, heightM, Infinity);
  }
}
