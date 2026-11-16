import { RIVER_HW_MIN, RIVER_MIN_PX, riverCurve, riverNet, riverShape, type RiverNet, type RiverShape } from '../model/rivers';
import { smoothstep } from '../core/math';
import { isOpenWater, waterNear } from '../terrain/lakes';
import type { PathFeature } from '../model/types';
import type { CellRect, TerrainModel } from '../terrain/TerrainModel';
import { TileGrid } from '../terrain/TileGrid';

/*
 * Rivers drawn by the terrain shader, as the same water as the sea and lakes: where they meet,
 * the waters merge into one shape with one shore line, and the rivers take the map's water
 * colour, paper and grain.
 *
 * The shader needs to know, finer than the cells, how far each pixel is from the nearest river's
 * bank. Each cell near a river holds, for the two rivers whose banks are nearest (a river and a
 * tributary where they join), a small piece of the river near the cell: a point of it, its
 * direction and half width there, its curvature ahead and behind (two arcs meeting smoothly at the
 * point, so a winding river is followed), and how far ahead and behind the arcs stay on the river
 * (to a fraction of a pixel close up). A pixel measures its distance to that arc, and past
 * the arc's ends to the ends themselves, rounded; it keeps the nearest bank among the cells
 * around it. Every point it measures to lies on the river, so no water is ever drawn beside one,
 * however thin the river or tight its bends; the rounded ends make a river's source, its mouth and
 * a tributary's end inside its river.
 */

/**
 * Channels, per cell: for the nearest river (0–3) and the next nearest (4–7), its point's offset
 * from the cell's middle with how far the arcs reach ahead (x) and behind (y), packed (see
 * packOffset); half width and the curvature ahead, packed (see packWidth; 0 = no river,
 * negative = fades from afar); the
 * direction and the curvature behind, packed (see packDirKappa). For wide rivers, reaches are
 * in units of max(1, kept half width), and curvatures in its reciprocal: large bends retain the
 * same relative accuracy as small ones, without spending any more channels.
 */
export const RIVER_CHANNELS = 8;
/** The longest an arc reaches from its point, in units of max(1, kept half width). */
const ALONG_MAX = 1.0;
/** Wide arcs stay within this many cells of their bank, even where a river is many cells wide. */
const WIDE_TOL = 0.02;
/** The largest curvature kept (a bend of a sixteenth of a cell's radius). */
const MAX_CURVATURE = 16;
/** The thinnest half width kept, cells (widths are kept to 0.5 %, up to 64 cells). */
const HW_MIN = RIVER_HW_MIN;
/** Offsets are kept to 1/1024 of a cell, up to 32 cells; an arc's reach to 1/31 of ALONG_MAX. */
const OFF_Q = 1024;
/** Thin physical rivers keep sub-pixel bank error at 250 px/cell. */
const NARROW_TOL = 2 / OFF_Q;
const OFF_MID = 32768;
const REACH_Q = 31;
/** The half width's change along the arcs, relative to it, per cell: up to ±8, in six bits on a cubic scale (exactly 0, finely near it), three in each offset. */
const SLOPE_MAX = 8;

/** Pack a direction (−π … π) and a curvature (1/cells) into one float, exactly. */
export const packDirKappa = (ang: number, kappa: number) =>
  Math.round((ang + Math.PI) * 1000) * 2048 + Math.round(((Math.max(-MAX_CURVATURE, Math.min(MAX_CURVATURE, kappa)) + MAX_CURVATURE) / (2 * MAX_CURVATURE)) * 2046);
export function unpackDirKappa(v: number): [number, number] {
  const aq = Math.floor((v + 0.5) / 2048);
  return [aq / 1000 - Math.PI, ((v - aq * 2048) / 2046) * 2 * MAX_CURVATURE - MAX_CURVATURE];
}

/**
 * Pack an offset (cells), how far an arc reaches that way (cells, rounded down) and three bits
 * more (half of the width slope) into one float, exactly.
 */
export function packOffset(off: number, reach: number, bits = 0): number {
  const o = Math.max(-OFF_MID + 1, Math.min(OFF_MID - 1, Math.round(off * OFF_Q))) + OFF_MID;
  return (o * 32 + Math.max(0, Math.min(REACH_Q, Math.floor((reach / ALONG_MAX) * REACH_Q + 1e-6)))) * 8 + bits;
}
/** [offset, reach, the three bits]. */
export function unpackOffset(v: number): [number, number, number] {
  // These are exact integers. Adding 0.5 on the GPU rounds odd values above 2^23 up, carrying
  // slope bits into the reach (and sometimes a full reach into the offset).
  const a = Math.floor(v / 8);
  const o = Math.floor(a / 32);
  return [(o - OFF_MID) / OFF_Q, ((a - o * 32) / REACH_Q) * ALONG_MAX, v - a * 8];
}
/** A width slope (relative, per cell) as six bits, and back. */
export const slopeBits = (rel: number) => 31 + Math.round(Math.cbrt(Math.max(-SLOPE_MAX, Math.min(SLOPE_MAX, rel)) / SLOPE_MAX) * 31);
export const slopeOf = (bits: number) => SLOPE_MAX * ((Math.min(bits, 62) - 31) / 31) ** 3;

/** Pack a half width (cells, on a log scale) and a curvature (1/cells) into one float, exactly; never 0. */
export function packWidth(hw: number, kappa: number): number {
  const hq = Math.max(0, Math.min(2047, Math.round(Math.log2(Math.max(hw, HW_MIN) / HW_MIN) * 128)));
  const kq = Math.round(((Math.max(-MAX_CURVATURE, Math.min(MAX_CURVATURE, kappa)) + MAX_CURVATURE) / (2 * MAX_CURVATURE)) * 4094);
  return hq * 4096 + kq + 1;
}
/** A packed half width and curvature: [half width, curvature]. */
export function unpackWidth(v: number): [number, number] {
  const a = Math.abs(v) - 1;
  const hq = Math.floor((a + 0.5) / 4096);
  return [HW_MIN * Math.pow(2, hq / 128), ((a - hq * 4096) / 4094) * 2 * MAX_CURVATURE - MAX_CURVATURE];
}

/** An offset and a half width as the field keeps them: what unpackOffset and unpackWidth read back of them packed. */
export const keptOffset = (off: number) => (Math.max(-OFF_MID + 1, Math.min(OFF_MID - 1, Math.round(off * OFF_Q))) + OFF_MID - OFF_MID) / OFF_Q;
export const keptWidth = (hw: number) => HW_MIN * Math.pow(2, Math.max(0, Math.min(2047, Math.round(Math.log2(Math.max(hw, HW_MIN) / HW_MIN) * 128))) / 128);

/** How far a river must go away from a cell and come back to it to count as another piece of it, cells. */
const PIECE = 0.15;
/** The most pieces of one river kept apart near a cell. */
const PIECES = 4;

/** Scratch for a river's points near one of its points: along, across, half width. */
const SU = new Float64Array(256);
const SV = new Float64Array(256);
const SH = new Float64Array(256);

/** Scratch for drawing a river: per cell of a 16×16 block, its nearest point for each piece of it. */
const BS = 16;
interface Block {
  seen: Uint8Array;
  required: Uint8Array;
  cur: Uint8Array;
  min: Float32Array;
  max: Float32Array;
  bestS: Float32Array;
  bestK: Int32Array;
}
const pool: Block[] = [];
function takeBlock(): Block {
  const b = pool.pop();
  if (b) return b;
  const N = BS * BS;
  return { seen: new Uint8Array(N), required: new Uint8Array(N), cur: new Uint8Array(N), min: new Float32Array(N), max: new Float32Array(N), bestS: new Float32Array(N * PIECES), bestK: new Int32Array(N * PIECES) };
}
function giveBlock(b: Block) {
  b.seen.fill(0);
  b.required.fill(0);
  if (pool.length < 4096) pool.push(b);
}
/** How far from a river's bank cells keep its data, cells (the shader looks a cell or so around). */
const REACH = 2.5;
// Field coordinates and local offsets are bounded by the map; scaled hypot is unnecessary.
const length2 = (x: number, y: number) => Math.sqrt(x * x + y * y);
/** Refine only groups whose coarse arcs could not cover the entire narrow channel. */
const refined = new WeakSet<PathFeature>();
const steps = new WeakMap<PathFeature, number>();
const stepFor = (p: PathFeature) => {
  if (refined.has(p)) return Math.max(0.01, Math.min(0.25, p.width * 0.2));
  const saved = steps.get(p);
  if (saved !== undefined) return saved;
  let step = Math.max(0.05, Math.min(0.25, p.width * 0.5));
  if (p.physicalWidth && !p.lesser) {
    const curve = riverCurve(p.points);
    for (let i = 1; i < curve.length - 1; i++) {
      const ax = curve[i][0] - curve[i - 1][0], ay = curve[i][1] - curve[i - 1][1];
      const bx = curve[i + 1][0] - curve[i][0], by = curve[i + 1][1] - curve[i][1];
      const a = length2(ax, ay), b = length2(bx, by);
      if (a <= 1e-9 || b <= 1e-9) continue;
      const curvature = Math.abs(ax * by - ay * bx) / (a * b * (a + b) / 2);
      // A bend tighter than the separation between distinct pieces needs the finest
      // samples: coverage has to distinguish its returning branches within a cell.
      if (curvature * PIECE >= 1) { refined.add(p); step = Math.max(0.01, Math.min(0.25, p.width * 0.2)); break; }
      // A chord strays by about curvature * step² / 8. Spend at most a quarter
      // of the bank tolerance on sampling; fitting and packing use the rest.
      if (curvature > 0) step = Math.min(step, Math.max(0.01, Math.sqrt(2 * NARROW_TOL / curvature)));
    }
  }
  steps.set(p, step);
  return step;
};

let nextId = 1;
const ids = new WeakMap<object, number>();
const idOf = (o: object) => {
  let n = ids.get(o);
  if (!n) ids.set(o, (n = nextId++));
  return n;
};

/** One river as drawn: what it depends on, its shape, the cells it reaches and the blocks of cells it is written in. */
interface FieldShape extends RiverShape { starts?: number[] }

interface Drawn {
  key: string;
  shape: FieldShape;
  fades: boolean;
  box: CellRect;
  blocks: Int32Array;
  prepared: PreparedRiver;
}

interface Mouth {
  dependencies: string;
  cells: number[];
  heights: number[];
  lakes: number[];
  sea: number;
  shape: RiverShape | null;
  key: string;
}

/** Worker-prepared packed cells for one source, ready to merge with the editor's field. */
export interface PreparedRiver {
  ids: string[];
  shape: FieldShape;
  fades: boolean;
  box: CellRect;
  blocks: Int32Array;
  tiles: Map<number, Float32Array>;
  required: Map<number, number>;
  coverageComplete: boolean;
}

const prepared = new WeakMap<PathFeature, { paths: Record<string, PathFeature>; field: PreparedRiver }>();

/** Delivery cache only: consumed by the next draw, never stored in the document or history. */
export function registerPreparedRivers(paths: Record<string, PathFeature>, fields: PreparedRiver[]) {
  for (const field of fields) for (const id of field.ids) if (paths[id]) prepared.set(paths[id], { paths, field });
}

/** A river to draw, and what its drawing depends on. */
interface Waiting {
  id: string;
  p: PathFeature;
  parts: PathFeature[];
  key: string;
}

const union = (a: CellRect | null, b: CellRect | null): CellRect | null =>
  !a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };

/** How long new rivers are drawn at a stretch before the page gets its turn, ms (see RiverField.onDrawn). */
const SLICE_MS = 8;
/** How often the rivers drawn in the background are shown, ms (each time their tiles go to the GPU again). */
const SHOW_MS = 250;
const now = () => performance.now();
/**
 * Call `fn` once the page has had its turn (its events, a frame), and at once after: a message to
 * itself where there is a page, since timers are held back there (to 4 ms, and far longer in a
 * window out of sight). Returns how to call it off.
 */
function afterTurn(fn: () => void): () => void {
  if (typeof window === 'undefined' || typeof MessageChannel === 'undefined') {
    const t = setTimeout(fn, 0);
    return () => clearTimeout(t);
  }
  const ch = new MessageChannel();
  let off = false;
  ch.port1.onmessage = () => {
    ch.port1.close();
    if (!off) fn();
  };
  ch.port2.postMessage(0);
  return () => {
    off = true;
    ch.port1.close();
  };
}

export class RiverField {
  readonly grid: TileGrid<Float32Array>;
  private model: TerrainModel;
  private drawn = new Map<string, Drawn>();
  private mouths = new WeakMap<PathFeature, Mouth>();
  /** CPU-only selection bits for arcs needed to cover a narrow channel; no extra texture channels. */
  private required = new Map<number, number>();
  /** Blocks of BS × BS cells across the map. */
  private readonly BW: number;
  /** Scratch: the blocks being drawn again, by block. */
  private readonly again: Uint8Array;
  /** New rivers not drawn yet, the widest first; `at` is the next of them. What they are drawn from: */
  private waiting: Waiting[] = [];
  private at = 0;
  private paths: Record<string, PathFeature> = {};
  private net: RiverNet | null = null;
  /** Calls off the next stretch of drawing in the background, while one is due. */
  private due: (() => void) | null = null;
  /** The area drawn in the background and not shown yet, and when the last was. */
  private unshown: CellRect | null = null;
  private shownAt = 0;
  /** How long rivers are drawn at a stretch in the background, ms. */
  sliceMs = SLICE_MS;
  /**
   * Set, a map's new rivers are drawn a few at a time (a map of thousands of rivers would hold the
   * page for seconds drawn all at once): `sync` draws what it can in a moment and the rest follows
   * in the background, this being called with each area drawn since. Unset, `sync` draws them all.
   * Rivers edited or removed are always drawn at once.
   */
  onDrawn: ((rect: CellRect) => void) | null = null;

  constructor(model: TerrainModel) {
    this.model = model;
    this.grid = new TileGrid(model.W, model.H, model.TS, RIVER_CHANNELS, (n) => new Float32Array(n), 0, 1, model.height.wrap);
    this.BW = Math.ceil(model.W / BS);
    this.again = new Uint8Array(this.BW * Math.ceil(model.H / BS));
  }

  /** Fit and allocate a changed source's arcs off the UI thread. Neighbour widths still use the whole network. */
  static prepareSources(model: TerrainModel, paths: Record<string, PathFeature>, sources: Set<string>): PreparedRiver[] {
    const groups = riverGroups(paths), net = riverNet(paths), out: PreparedRiver[] = [];
    for (const [id, parts] of groups) {
      if (!parts.some((p) => p.source && sources.has(p.source))) continue;
      for (const p of parts) stepFor(p);
      if (parts.some((p) => refined.has(p))) for (const p of parts) refined.add(p);
      const f = new RiverField(model);
      f.paths = paths; f.net = net;
      const p = parts.reduce((a, b) => a.width > b.width ? a : b);
      // Populate mouth caches once, as sync does, without merging into an editor grid.
      for (const part of parts) f.keyOf(part, paths, net);
      f.add({ id, p, parts, key: '' }, true);
      const d = f.drawn.get(id);
      if (d) out.push(d.prepared);
    }
    return out;
  }

  /**
   * Draw what changed: rivers edited, added or removed, rivers whose tributaries or main river
   * changed, and mouths that now meet water or no longer do (a lake filled or removed). Only the
   * cells under a river that changed are drawn again: the other rivers there, and the river as it
   * is now. Returns the area that changed, or null.
   */
  sync(paths: Record<string, PathFeature>): CellRect | null {
    const net = riverNet(paths);
    this.paths = paths;
    this.net = net;
    const next = new Map<string, Drawn>();
    const live = new Set<string>();
    const changed: Waiting[] = [];
    const added: Waiting[] = [];
    // the blocks of the rivers that changed or went: forgotten, then drawn again
    const again = this.again;
    const blocks: number[] = [];
    const forget = (d: Drawn) => {
      for (const b of d.blocks)
        if (!again[b]) {
          again[b] = 1;
          blocks.push(b);
        }
    };
    for (const [id, parts] of riverGroups(paths)) {
      for (const p of parts) stepFor(p);
      if (parts.some((p) => refined.has(p))) for (const p of parts) {
        if (!refined.has(p)) this.mouths.delete(p);
        refined.add(p);
      }
      const p = parts.reduce((a, b) => a.width > b.width ? a : b);
      live.add(id);
      const key = parts.map((p) => this.keyOf(p, paths, net)).join(';');
      const old = this.drawn.get(id);
      if (old && old.key === key) next.set(id, old);
      else if (old) {
        forget(old);
        changed.push({ id, p, parts, key });
      } else added.push({ id, p, parts, key });
    }
    for (const [id, d] of this.drawn) if (!live.has(id)) forget(d);
    this.drawn = next;
    let dirty: CellRect | null = null;
    if (blocks.length) {
      dirty = this.clear(blocks);
      for (const d of next.values()) if (d.blocks.some((b) => again[b])) {
        this.mergePrepared(d.prepared, again);
      }
      for (const b of blocks) again[b] = 0;
    }
    for (const w of changed) dirty = union(dirty, this.add(w));
    // the new ones: the widest first, so a map filling with rivers shows its great ones at once
    added.sort((a, b) => b.p.width - a.p.width);
    this.waiting = added;
    this.at = 0;
    dirty = union(dirty, this.drawWaiting(this.onDrawn ? this.sliceMs : Infinity));
    this.later();
    return dirty;
  }

  /** Draw the rivers still waiting, now (for a picture of the whole map). Returns the area drawn and not shown yet, or null. */
  flush(): CellRect | null {
    const rect = union(this.unshown, this.drawWaiting(Infinity));
    this.unshown = null;
    return rect;
  }

  /** Stop drawing in the background (the map is closed). */
  dispose() {
    this.due?.();
    this.due = null;
    this.waiting = [];
    this.at = 0;
  }

  /** Draw a river that is not drawn (new, or forgotten because it changed). Returns the cells it reaches, or null if it has no shape. */
  private add(w: Waiting, prepareOnly = false): CellRect | null {
    const ready = prepared.get(w.p);
    if (ready?.paths === this.paths) {
      const f = ready.field;
      for (const id of f.ids) prepared.delete(this.paths[id]);
      this.mergePrepared(f, null);
      this.drawn.set(w.id, { key: w.key, shape: f.shape, fades: f.fades, box: f.box, blocks: f.blocks, prepared: f });
      return f.box;
    }
    const parts = w.parts.map((p) => p.outlet?.kind === 'water' ? this.mouths.get(p)!.shape : riverShape(p, this.paths, this.net!, stepFor(p), false)).filter((s): s is RiverShape => !!s);
    if (!parts.length) return null;
    const shape: FieldShape = parts.length === 1 ? parts[0] : combineShapes(parts);
    const box = boxOf(shape);
    // Saved cartographic rivers keep their former visibility, without changing their data.
    const fades = !!w.p.lesser || !w.p.physicalWidth;
    const fine = w.parts.every((p) => refined.has(p));
    const field = this.prepare(shape, fades, box, w.parts.map((p) => p.id), fine);
    if (!field.coverageComplete && !fades && !fine) {
      // Refinement is local to this connected group, never to every river on the map.
      for (const p of w.parts) { refined.add(p); this.mouths.delete(p); }
      const key = w.parts.map((p) => this.keyOf(p, this.paths, this.net!)).join(';');
      return this.add({ ...w, key }, prepareOnly);
    }
    if (!prepareOnly) this.mergePrepared(field, null);
    this.drawn.set(w.id, { key: w.key, shape, box, fades, blocks: field.blocks, prepared: field });
    return box;
  }

  private mergePrepared(field: PreparedRiver, only: Uint8Array | null) {
    const g = this.grid, TS = g.TS, W = this.model.W;
    const scratch = new Float32Array(RIVER_CHANNELS);
    const candidates: { data: Float32Array; offset: number; score: number; required: number }[] = [];
    for (const block of field.blocks) {
      if (only && !only[block]) continue;
      const bx = block % this.BW * BS, by = Math.floor(block / this.BW) * BS;
      const src = field.tiles.get(block);
      if (!src) continue;
      const dst = g.ensureTile(Math.floor(bx / TS), Math.floor(by / TS));
      for (let y = by; y < Math.min(this.model.H, by + BS); y++) for (let x = bx; x < Math.min(W, bx + BS); x++) {
        const offset = (y % TS * TS + x % TS) * RIVER_CHANNELS;
        const sourceOffset = ((y - by) * BS + x - bx) * RIVER_CHANNELS;
        if (!src[sourceOffset + 2] && !src[sourceOffset + 6]) continue;
        const cell = y * W + x;
        if (!dst[offset + 2] && !dst[offset + 6]) {
          for (let j = 0; j < RIVER_CHANNELS; j++) dst[offset + j] = src[sourceOffset + j];
          const mask = field.required.get(cell);
          if (mask) this.required.set(cell, mask);
          continue;
        }
        candidates.length = 0;
        for (const [data, mask, start] of [[dst, this.required.get(cell) ?? 0, offset], [src, field.required.get(cell) ?? 0, sourceOffset]] as const) for (let s = 0; s < 2; s++) {
          const o = start + 4 * s;
          candidates.push({ data, offset: o, required: mask >> s & 1, score: data[o + 2] ? length2(unpackOffset(data[o])[0], unpackOffset(data[o + 1])[0]) - unpackWidth(data[o + 2])[0] : Infinity });
        }
        candidates.sort((a, b) => {
          const order = b.required - a.required || a.score - b.score;
          if (order) return order;
          // Equal distances occur in parallel channels. Break ties by packed geometry,
          // so an incremental redraw keeps the same slots as a fresh field.
          for (let j = 0; j < 4; j++) {
            const delta = a.data[a.offset + j] - b.data[b.offset + j];
            if (delta) return delta;
          }
          return 0;
        });
        for (let s = 0; s < 2; s++) for (let j = 0; j < 4; j++) scratch[s * 4 + j] = candidates[s].data[candidates[s].offset + j];
        dst.set(scratch, offset);
        const mask = candidates[0].required | candidates[1].required << 1;
        if (mask) this.required.set(cell, mask); else this.required.delete(cell);
      }
    }
  }

  /** Draw waiting rivers for up to `ms` (one at least). Returns the area drawn, or null. */
  private drawWaiting(ms: number): CellRect | null {
    let rect: CellRect | null = null;
    const t0 = now();
    while (this.at < this.waiting.length) {
      rect = union(rect, this.add(this.waiting[this.at++]));
      if (now() - t0 >= ms) break;
    }
    if (this.at >= this.waiting.length) {
      this.waiting = [];
      this.at = 0;
    }
    return rect;
  }

  /** Go on drawing the waiting rivers once the page has had its turn. */
  private later() {
    if (this.due || !this.waiting.length) return;
    this.due = afterTurn(() => {
      this.due = null;
      this.unshown = union(this.unshown, this.drawWaiting(this.sliceMs));
      if (this.unshown && (!this.waiting.length || now() - this.shownAt >= SHOW_MS)) {
        const rect = this.unshown;
        this.unshown = null;
        this.shownAt = now();
        this.onDrawn?.(rect);
      }
      this.later();
    });
  }

  /** What a river's drawing depends on: itself, the tributaries joining it, the river it joins, whether its mouth meets water. */
  private keyOf(p: PathFeature, paths: Record<string, PathFeature>, net: RiverNet): string {
    const o = p.outlet;
    const from = (net.inflows.get(p.id) ?? []).map((f) => `${f.t.toFixed(5)}:${f.q.toFixed(4)}`).join(',');
    let into = '';
    if (o?.kind === 'path') {
      const main = paths[o.id];
      into = main ? `${idOf(main)}:${(net.inflows.get(main.id) ?? []).map((f) => f.q.toFixed(4)).join(',')}` : '-';
    }
    let mouth = '';
    if (o?.kind === 'water') {
      const end = p.points[p.points.length - 1];
      const continuation = !!p.source && Object.values(paths).some((r) => r.id !== p.id && r.kind === 'river' && !r.hidden && !r.oxbow && r.source === p.source && r.points.length >= 2 && length2(r.points[0][0] - end[0], r.points[0][1] - end[1]) < 1e-6);
      mouth = this.mouthOf(p, paths, net, `${from}|${continuation}|${stepFor(p)}`).key;
    }
    return `${idOf(p)}:${stepFor(p)}|${from}|${into}${mouth}`;
  }

  /** Only the cells actually sampled by a mouth can change its visible meeting with water. */
  private mouthOf(p: PathFeature, paths: Record<string, PathFeature>, net: RiverNet, dependencies: string): Mouth {
    const m = this.model, W = m.W;
    const old = this.mouths.get(p);
    if (old && old.dependencies === dependencies && old.sea === m.seaLevel && old.cells.every((k, i) =>
      m.height.get(k % W, Math.floor(k / W)) === old.heights[i] && Object.is(m.lake.get(k % W, Math.floor(k / W)), old.lakes[i]))) return old;
    const sampled = new Set<number>();
    const wet = (x: number, y: number) => {
      // Bilinear ground and B-spline lake depth read this same 4×4 neighbourhood.
      const ix = Math.floor(x - 0.5), iy = Math.floor(y - 0.5);
      for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) {
        const cx = m.geo.wraps ? m.geo.wrapX(ix + dx) : Math.max(0, Math.min(W - 1, ix + dx));
        sampled.add(Math.max(0, Math.min(m.H - 1, iy + dy)) * W + cx);
      }
      return isOpenWater(m, x, y);
    };
    const end = p.points.at(-1)!;
    const open = waterNear(m, ...end, 2, wet);
    const shape = riverShape(p, paths, net, stepFor(p), open, wet);
    const cells = [...sampled];
    // Changes below an already submerged mouth do not change its key either.
    const key = shape ? `|${open}:${shape.end}:${shape.hw.length}:${shape.pts[2 * shape.end]}:${shape.pts[2 * shape.end + 1]}:${shape.pts.at(-2)}:${shape.pts.at(-1)}` : '|empty';
    const result: Mouth = { dependencies, cells, heights: cells.map((k) => m.height.get(k % W, Math.floor(k / W))), lakes: cells.map((k) => m.lake.get(k % W, Math.floor(k / W))), sea: m.seaLevel, shape, key };
    this.mouths.set(p, result);
    return result;
  }

  /** Forget the rivers in these blocks of cells (they are drawn again). Returns the cells forgotten. */
  private clear(blocks: number[]): CellRect {
    const g = this.grid;
    const { W, H } = this.model;
    const TS = g.TS;
    const C = RIVER_CHANNELS;
    const rect: CellRect = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const keys = new Set<number>();
    for (const b of blocks) {
      const bx = (b % this.BW) * BS;
      const by = Math.floor(b / this.BW) * BS;
      const ex = Math.min(W, bx + BS);
      const ey = Math.min(H, by + BS);
      rect.x0 = Math.min(rect.x0, bx);
      rect.y0 = Math.min(rect.y0, by);
      rect.x1 = Math.max(rect.x1, ex - 1);
      rect.y1 = Math.max(rect.y1, ey - 1);
      for (let y = by; y < ey; y++)
        for (let x = bx; x < ex; x++) {
          this.required.delete(y * W + x);
          const t = g.getTile((x / TS) | 0, (y / TS) | 0);
          if (!t) continue;
          const c = (y % TS) * TS + (x % TS);
          t.fill(0, c * C, c * C + C);
          keys.add(g.key((x / TS) | 0, (y / TS) | 0));
        }
    }
    // tiles left empty are dropped, so the map stops drawing rivers there
    for (const k of keys) {
      const t = g.tiles.get(k);
      if (!t) continue;
      let any = false;
      for (let i = 2; i < t.length; i += C)
        if (t[i] !== 0) {
          any = true;
          break;
        }
      if (!any) {
        g.tiles.delete(k);
      }
    }
    return rect;
  }

  /**
   * Fit a group's arcs once and keep their packed blocks, independent of other groups.
   * Their nearest/required ordering is retained when merged into the editor's field.
   */
  private prepare(shape: FieldShape, fades: boolean, box: CellRect, ids: string[], fine: boolean): PreparedRiver {
    const { W, H } = this.model;
    // A compact cache per 16×16 block. Restoring an overlapping river then only copies
    // affected blocks; neither its samples nor its narrow-channel allocation are repeated.
    const g = new TileGrid(W, H, BS, RIVER_CHANNELS, (n) => new Float32Array(n), 0, 1, this.grid.wrap);
    const required = new Map<number, number>();
    const C = RIVER_CHANNELS;
    const { pts, hw } = shape;
    const n = hw.length;
    const widths = new Float64Array(n);
    const widthOf = (k: number) => widths[k] || (widths[k] = keptWidth(hw[k]));
    const narrow = !fades && hw.some((h) => h < PIECE);
    let coverageComplete = true;
    const begin = shape.starts ? new Uint32Array(n) : null, end = shape.starts ? new Uint32Array(n) : null;
    if (shape.starts) for (let i = 0; i < shape.starts.length; i++) {
      const a = shape.starts[i], b = shape.starts[i + 1] ?? n;
      begin!.fill(a, a, b); end!.fill(b - 1, a, b);
    }
    const cum = new Float32Array(n);
    for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + (begin?.[k] === k ? 0 : length2(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]));
    const total = cum[n - 1];
    const dirAt = (k: number): [number, number] => {
      const a = Math.max(begin?.[k] ?? 0, k - 1);
      const b = Math.min(end?.[k] ?? n - 1, k + 1);
      const dx = pts[2 * b] - pts[2 * a];
      const dy = pts[2 * b + 1] - pts[2 * a + 1];
      const l = length2(dx, dy) || 1;
      return [dx / l, dy / l];
    };
    // the piece of the river a cell keeps of point k: two arcs, ahead and behind, and how far each
    // stays on the river (to `tol`), so every point measured to lies on it
    const pieces = new Map<number, [number, number, number, number, number, number, number]>();
    // scratch: the river's points one way from a point, in its frame
    const pieceOf = (k: number) => {
      let pc = pieces.get(k);
      if (pc) return pc;
      const qx = pts[2 * k];
      const qy = pts[2 * k + 1];
      const firstIndex = begin?.[k] ?? 0, lastIndex = end?.[k] ?? n - 1;
      const [tx, ty] = dirAt(k);
      const h0 = hw[k];
      const scale = Math.max(1, widthOf(k));
      const alongMax = ALONG_MAX * scale;
      // how the half width changes along the arcs (over a short stretch around the point), as kept
      const ka0 = Math.max(begin?.[k] ?? 0, k - 2);
      const kb0 = Math.min(end?.[k] ?? n - 1, k + 2);
      const sb = slopeBits(kb0 > ka0 ? (hw[kb0] - hw[ka0]) / Math.max(1e-6, cum[kb0] - cum[ka0]) / Math.max(h0, HW_MIN) : 0);
      const slope = slopeOf(sb) * h0;
      // Physical rivers need an absolute bound: a relative width tolerance leaves visible
      // bumps in the bank when viewed close up. Old cartographic lines retain their tolerance.
      // Where the arc draws too wide or off its line it stops; other cells' arcs fill widening.
      const tol = scale > 1 ? WIDE_TOL : !fades && h0 < PIECE ? NARROW_TOL - (fine ? 0 : 0.5 / OFF_Q) : Math.max(0.006, 0.1 * h0);
      // the river's points one way, in the frame of the point: along, across, half width (into the
      // scratch buffers; returns how many)
      const side = (dir: 1 | -1) => {
        let c = 0;
        let last = 0;
        for (let j = k + dir; j >= firstIndex && j <= lastIndex && c < SU.length; j += dir) {
          const dx = pts[2 * j] - qx;
          const dy = pts[2 * j + 1] - qy;
          const u = (dx * tx + dy * ty) * dir;
          if (u <= last) break;
          SU[c] = u;
          SV[c] = -dx * ty + dy * tx;
          SH[c] = hw[j];
          c++;
          last = u;
          if (u > alongMax) break;
        }
        return c;
      };
      let dirSign = 1;
      // how far an arc of curvature `kappa` stays on the river: checked at its points, and between
      // them (the river is straight from one to the next) to where it strays
      const reachWith = (cnt: number, kappa: number) => {
        // (off its line and too wide add up at a bank)
        const ok = (u: number, v: number, h: number) => {
          const ku = kappa * u;
          const remaining = tol - Math.max(0, h0 + slope * u * dirSign - h);
          const error = v - 0.5 * ku * u;
          return remaining >= 0 && error * error <= remaining * remaining * (1 + ku * ku);
        };
        let pu = 0;
        let pv = 0;
        let ph = h0;
        for (let i = 0; i < cnt; i++) {
          const u = SU[i];
          const v = SV[i];
          const h = SH[i];
          // up to the arc's longest, or this point: the first place on the way it strays
          const end = u <= alongMax ? 1 : (alongMax - pu) / (u - pu);
          if (!ok(pu + end * (u - pu), pv + end * (v - pv), ph + end * (h - ph))) {
            let lo = 0;
            let hi = end;
            for (let it = 0; it < 7; it++) {
              const mid = (lo + hi) / 2;
              if (ok(pu + mid * (u - pu), pv + mid * (v - pv), ph + mid * (h - ph))) lo = mid;
              else hi = mid;
            }
            return pu + lo * (u - pu);
          }
          if (end < 1) return alongMax;
          pu = u;
          pv = v;
          ph = h;
        }
        return pu;
      };
      // the curvature that keeps the arc on the river furthest: fitted over a few lengths
      const fit = (cnt: number): [number, number] => {
        let bestK = 0;
        let bestR = reachWith(cnt, 0);
        if (bestR >= alongMax) return [0, bestR];
        let num = 0;
        let den = 0;
        let i = 0;
        let tried1 = 0, tried2 = 0;
        for (const U of [0.25 * scale, 0.5 * scale, scale]) {
          for (; i < cnt && SU[i] <= U; i++) {
            const u2 = SU[i] * SU[i];
            num += SV[i] * u2;
            den += u2 * u2;
          }
          if (den <= 0) continue;
          // (as it will be kept)
          const kq = unpackDirKappa(packDirKappa(0, (2 * num) / den * scale))[1] / scale;
          if (kq === 0 || kq === tried1 || kq === tried2) continue;
          tried2 = tried1; tried1 = kq;
          const r = reachWith(cnt, kq);
          if (r > bestR) {
            bestR = r;
            bestK = kq;
          }
          if (bestR >= alongMax) break;
        }
        return [bestK, bestR];
      };
      dirSign = 1;
      const [ka, ra] = fit(side(1));
      dirSign = -1;
      const [kb, rb] = fit(side(-1));
      pc = [qx, qy, ra / scale, rb / scale, packWidth(h0, ka * scale), packDirKappa(Math.atan2(ty, tx), kb * scale), sb];
      pieces.set(k, pc);
      return pc;
    };
    // first, per cell this river reaches, its nearest point for each piece of it (a river that goes
    // away and comes back, round a hairpin or a loop, nears a cell again as another piece); then
    // each cell keeps the two nearest pieces among those and what it held, of other rivers
    const blocks = new Map<number, Block>();
    const BW = this.BW;
    // stamped every eighth of a cell or so: which point a cell keeps hardly matters, its arcs reach
    const stride = Math.max(1, Math.floor(0.12 / Math.max(1e-6, total / Math.max(1, n - 1))));
    for (let k = 0; ; k = Math.min(n - 1, k + stride)) {
      const qx = pts[2 * k];
      const qy = pts[2 * k + 1];
      const h = hw[k];
      const R = h + REACH;
      const x0 = Math.floor(qx - R);
      const x1 = Math.floor(qx + R);
      const y0 = Math.max(0, Math.floor(qy - R));
      const y1 = Math.min(H - 1, Math.floor(qy + R));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          let wx = x;
          if (g.wrap) wx = ((x % W) + W) % W;
          else if (x < 0 || x >= W) continue;
          const bk = Math.floor(y / BS) * BW + Math.floor(wx / BS);
          // (inside a river counts as nearer still)
          const score = length2(qx - x - 0.5, qy - y - 0.5) - h;
          if (score > REACH) continue;
          let bl = blocks.get(bk);
          if (!bl) blocks.set(bk, (bl = takeBlock()));
          const c = (y % BS) * BS + (wx % BS);
          if (!bl.seen[c]) {
            bl.seen[c] = 1;
            bl.cur[c] = 0;
            bl.min[c] = bl.max[c] = bl.bestS[c * PIECES] = score;
            bl.bestK[c * PIECES] = k;
            continue;
          }
          if (score < bl.min[c]) bl.min[c] = bl.max[c] = score;
          else if (score > bl.max[c]) bl.max[c] = score;
          else if (bl.max[c] - bl.min[c] > PIECE && score < bl.max[c] - PIECE && bl.cur[c] < PIECES - 1) {
            // gone away and coming back: another piece of the river
            const p = ++bl.cur[c];
            bl.min[c] = bl.max[c] = bl.bestS[c * PIECES + p] = score;
            bl.bestK[c * PIECES + p] = k;
            continue;
          }
          const i = c * PIECES + bl.cur[c];
          if (score < bl.bestS[i]) {
            bl.bestS[i] = score;
            bl.bestK[i] = k;
          }
        }
      if (k === n - 1) break;
    }
    // The arcs nearest cell centres can miss tight sub-cell bends. Allocate coverage
    // first, then fill spare slots with nearest pieces. A source and its oxbows share
    // this allocation, so a nearby abandoned loop cannot evict the live channel.
    // Doing this independently of already drawn groups keeps drawing order irrelevant.
    if (narrow) {
      // Overlap to the fitting tolerance plus half an offset quantum. Checking only
      // that the centre is underwater leaves pinched banks at the rounded arc ends.
      const coverageTolerance = NARROW_TOL + 0.5 / OFF_Q;
      for (const bl of blocks.values()) for (let c = 0; c < BS * BS; c++) {
        if (!bl.seen[c]) continue;
        const offset = c * PIECES;
        let first = 0, second = -1;
        for (let i = 1; i <= bl.cur[c]; i++) {
          if (bl.bestS[offset + i] < bl.bestS[offset + first]) { second = first; first = i; }
          else if (second < 0 || bl.bestS[offset + i] < bl.bestS[offset + second]) second = i;
        }
        const a = bl.bestK[offset + first], b = bl.bestK[offset + (second < 0 ? first : second)];
        bl.bestK[offset + 2] = a;
        bl.bestK[offset + 3] = b;
        bl.cur[c] = 0;
      }
      const arcs = new Map<number, number[]>();
      const distance = (k: number, x: number, y: number) => {
        let a = arcs.get(k);
        if (!a) {
          const p = pieceOf(k), [h, ka] = unpackWidth(p[4]), [angle, kb] = unpackDirKappa(p[5]);
          const scale = Math.max(1, h);
          a = [p[0], p[1], Math.cos(angle), Math.sin(angle), Math.floor(p[2] * REACH_Q) / REACH_Q * scale, Math.floor(p[3] * REACH_Q) / REACH_Q * scale, h, slopeOf(p[6]) * h, ka / scale, kb / scale];
          arcs.set(k, a);
        }
        const dx = x - a[0], dy = y - a[1];
        return arcDistance(dx * a[2] + dy * a[3], -dx * a[3] + dy * a[2], a[4], a[5], a[6], a[7], a[8], a[9], 0);
      };
      let covered: { k: number; x: number; y: number } | null = null;
      samples: for (let k = 0; k < n; k++) {
        if (hw[k] >= PIECE) continue;
        const x = pts[2 * k], y = pts[2 * k + 1];
        if (covered && Math.abs(Math.floor(x) - covered.x) <= 1 && Math.abs(Math.floor(y) - covered.y) <= 1 && distance(covered.k, x, y) < coverageTolerance - hw[k]) continue;
        let freeDistance = Infinity;
        let free: { block: Block; cell: number; x: number; y: number } | null = null;
        for (const cell of [4, 3, 5, 1, 7, 0, 2, 6, 8]) {
          const dx = cell % 3 - 1, dy = Math.floor(cell / 3) - 1;
          const cy = Math.floor(y) + dy;
          let cx = Math.floor(x) + dx;
          if (g.wrap) cx = ((cx % W) + W) % W;
          if (cx < 0 || cx >= W || cy < 0 || cy >= H) continue;
          const bl = blocks.get(Math.floor(cy / BS) * BW + Math.floor(cx / BS));
          const c = (cy % BS) * BS + (cx % BS);
          if (!bl?.seen[c]) continue;
          for (let i = 0; i < bl.cur[c]; i++) {
            const candidate = bl.bestK[c * PIECES + i];
            if (distance(candidate, x, y) < coverageTolerance - hw[k]) {
              covered = { k: candidate, x: Math.floor(x) + dx, y: cy };
              continue samples;
            }
          }
          const d = length2(Math.floor(x) + dx + 0.5 - x, cy + 0.5 - y);
          if (bl.cur[c] < 2 && d < freeDistance) { freeDistance = d; free = { block: bl, cell: c, x: Math.floor(x) + dx, y: cy }; }
        }
        if (!free) { coverageComplete = false; continue; }
        // Centre the new arc ahead of the first uncovered sample when it can still
        // reach back to it. This leaves fewer redundant short arcs in tight bends.
        let chosen = k, reach = cum[k] + pieceOf(k)[2];
        const lookStep = Math.max(1, Math.floor(0.1 * (n - 1) / Math.max(1e-6, total)));
        let far = k;
        while (far < (end?.[k] ?? n - 1) && cum[far + 1] - cum[k] < ALONG_MAX) far++;
        for (let j = far; j > k && cum[j] + ALONG_MAX > reach; j -= lookStep) {
          const ahead = cum[j] + pieceOf(j)[2];
          if (ahead > reach && distance(j, x, y) < coverageTolerance - hw[k]) { chosen = j; reach = ahead; }
        }
        const around = chosen;
        for (let j = Math.max(k, around - lookStep + 1); j <= Math.min(end?.[k] ?? n - 1, around + lookStep - 1) && cum[j] - cum[k] < ALONG_MAX; j++) {
          if (cum[j] + ALONG_MAX <= reach) continue;
          const ahead = cum[j] + pieceOf(j)[2];
          if (ahead > reach && distance(j, x, y) < coverageTolerance - hw[k]) { chosen = j; reach = ahead; }
        }
        covered = { k: chosen, x: free.x, y: free.y };
        free.block.required[free.cell] |= 1 << free.block.cur[free.cell];
        free.block.bestK[free.cell * PIECES + free.block.cur[free.cell]++] = chosen;
      }
      for (const bl of blocks.values()) for (let c = 0; c < BS * BS; c++) {
        if (!bl.seen[c]) continue;
        for (let i = 2; i < 4 && bl.cur[c] < 2; i++) {
          const k = bl.bestK[c * PIECES + i];
          if (bl.cur[c] && bl.bestK[c * PIECES] === k) continue;
          bl.bestK[c * PIECES + bl.cur[c]++] = k;
        }
        bl.cur[c]--;
      }
    }
    const cands: { score: number; k: number; required: number }[] = [];
    for (const [bk, bl] of blocks) {
      const bx = (bk % BW) * BS;
      const by = Math.floor(bk / BW) * BS;
      const t = g.ensureTile(bk % BW, Math.floor(bk / BW));
      for (let c = 0; c < BS * BS; c++) {
        if (!bl.seen[c]) continue;
        const wx = bx + (c % BS);
        const y = by + Math.floor(c / BS);
        const o = c * C;
        // The two nearest of this group's pieces; other groups are merged later.
        cands.length = 0;
        // (its pieces are measured as they will be kept, so that against another river's they come
        // out the same whichever was drawn first: the field does not depend on the order of drawing)
        for (let p = 0; p <= bl.cur[c]; p++) {
          const k = bl.bestK[c * PIECES + p];
          cands.push({ score: length2(keptOffset(this.model.geo.deltaX(wx + 0.5, pts[2 * k])), keptOffset(pts[2 * k + 1] - y - 0.5)) - widthOf(k), k, required: (bl.required[c] >> p) & 1 });
        }
        cands.sort((a, b) => b.required - a.required || a.score - b.score);
        const nextMask = cands[0].required | ((cands[1]?.required ?? 0) << 1);
        if (nextMask) required.set(y * W + wx, nextMask);
        for (let s = 0; s < Math.min(2, cands.length); s++) {
          const pc = pieceOf(cands[s].k);
          t[o + 4 * s] = packOffset(this.model.geo.deltaX(wx + 0.5, pc[0]), pc[2], pc[6] >> 3);
          t[o + 4 * s + 1] = packOffset(pc[1] - y - 0.5, pc[3], pc[6] & 7);
          t[o + 4 * s + 2] = fades ? -pc[4] : pc[4];
          t[o + 4 * s + 3] = pc[5];
        }
      }
      giveBlock(bl);
    }
    return { ids, shape, fades, box, blocks: Int32Array.from(blocks.keys()), tiles: g.tiles, required, coverageComplete };
  }
}

function riverGroups(paths: Record<string, PathFeature>): Map<string, PathFeature[]> {
  const rivers = Object.values(paths).filter((p) => p.kind === 'river' && !p.hidden && p.points.length >= 2);
  const parent = new Map(rivers.map((p) => [p.id, p.id]));
  const root = (id: string): string => {
    const p = parent.get(id)!;
    if (p === id) return id;
    const r = root(p);
    parent.set(id, r);
    return r;
  };
  const join = (a: string, b: string) => {
    const ra = root(a), rb = root(b);
    parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  const source = new Map<string, string>();
  for (const p of rivers) {
    if (!p.physicalWidth || p.lesser) continue;
    if (p.source) {
      const first = source.get(p.source);
      if (first) join(p.id, first); else source.set(p.source, p.id);
    }
    const main = p.outlet?.kind === 'path' ? paths[p.outlet.id] : undefined;
    if (main?.physicalWidth && !main.lesser && parent.has(main.id)) join(p.id, main.id);
  }
  const groups = new Map<string, PathFeature[]>();
  for (const p of rivers) {
    // Connected channels allocate their pieces together. Independently prepared
    // tributaries otherwise evict each other's required arcs at a narrow junction.
    const id = root(p.id);
    const group = groups.get(id);
    if (group) group.push(p); else groups.set(id, [p]);
  }
  // Short, tightly curved loops have fewer choices of cells than the long channel.
  for (const parts of groups.values()) parts.sort((a, b) => Number(!!b.oxbow) - Number(!!a.oxbow) || a.id.localeCompare(b.id));
  return groups;
}

/** A source's channels and abandoned loops share the available slots, without connecting them. */
function combineShapes(parts: RiverShape[]): FieldShape {
  const n = parts.reduce((n, p) => n + p.hw.length, 0);
  const pts = new Float64Array(n * 2), hw = new Float32Array(n), starts: number[] = [];
  let at = 0;
  for (const p of parts) {
    starts.push(at);
    pts.set(p.pts, at * 2); hw.set(p.hw, at);
    at += p.hw.length;
  }
  return { pts, hw, end: n - 1, starts };
}

/** The cells a river's shape reaches. */
function boxOf(shape: RiverShape): CellRect {
  const { pts, hw } = shape;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let k = 0; k < hw.length; k++) {
    const r = hw[k] + REACH + 1;
    x0 = Math.min(x0, pts[2 * k] - r);
    x1 = Math.max(x1, pts[2 * k] + r);
    y0 = Math.min(y0, pts[2 * k + 1] - r);
    y1 = Math.max(y1, pts[2 * k + 1] + r);
  }
  return { x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1) };
}

/**
 * How far a point is from the nearest river's bank (world cells, negative inside), worked out from
 * the field as the terrain shader does it (shaders.ts, "rivers"): the same estimate per slot, the
 * same blending. For tests, and for anything that must agree with what is drawn.
 */
export function riverDistance(grid: TileGrid<Float32Array>, wx: number, wy: number, minHw = 0, pixelSize = 0): number {
  const sds: number[] = [];
  const wts: number[] = [];
  const hws: number[] = [];
  let sd = 1e6;
  let rhw = 0;
  let fades = false;
  const rcx = Math.floor(wx);
  const rcy = Math.floor(wy);
  for (let k = 0; k < 9; k++) {
    const px = rcx + (k % 3) - 1;
    const py = rcy + Math.floor(k / 3) - 1;
    const cx = px + 0.5;
    const cy = py + 0.5;
    const r = Math.max(0, 1 - Math.max(Math.abs(wx - cx), Math.abs(wy - cy)) / 1.5);
    for (let s = 0; s < 2; s++) {
      const hz = grid.get(px, py, 4 * s + 2);
      if (hz === 0) continue;
      const [ox, ahead, sh] = unpackOffset(grid.get(px, py, 4 * s));
      const [oy, behind, sl] = unpackOffset(grid.get(px, py, 4 * s + 1));
      const [hw0, kappa] = unpackWidth(hz);
      const [ang, kappaB] = unpackDirKappa(grid.get(px, py, 4 * s + 3));
      const scale = Math.max(1, hw0);
      const d = riverSlotDistance(wx - cx - ox, wy - cy - oy, ahead * scale, behind * scale, hw0, slopeOf(sh * 8 + sl) * hw0, kappa / scale, kappaB / scale, ang, minHw, pixelSize, hz < 0);
      if (d === 1e6) continue;
      sds.push(d);
      wts.push(r * r);
      hws.push(hw0);
      if (d < sd) {
        sd = d;
        rhw = hw0;
        fades = hz < 0;
      }
    }
  }
  // Physical channels use a compact blend: an exponential tail lets distant arc
  // ends outweigh a valid arc near the neighbourhood's edge. Cartographic lines
  // retain their softer blend. Estimates near the nearest are blended (so where two arcs meet
  // there is no step), the others left out; an average of estimates no nearer than the nearest, it
  // never adds water
  let acc = 0;
  let wsum = 0;
  for (let i = 0; i < sds.length; i++) {
    const fade = Math.max(0.003, Math.min(0.05, 0.1 * Math.min(rhw, hws[i])));
    const near = Math.max(0, 1 - (sds[i] - sd) / (2 * fade));
    const wk = wts[i] * (fades ? Math.exp(-Math.max(0, sds[i] - sd) / fade) : near * near);
    acc += Math.min(sds[i], sd + 8 * fade) * wk;
    wsum += wk;
  }
  return wsum > 1e-5 ? acc / wsum : sd;
}

/**
 * One cell's estimate: the distance from (dx, dy) (from its point) to the bank of its arcs. The
 * nearest point of the arcs is found by a few Newton steps from straight across, kept within their
 * reach (beyond it: their ends, rounded); the distance is to that point, which lies on the river.
 */
export function riverSlotDistance(dx: number, dy: number, ahead: number, behind: number, hw0: number, slope: number, kappaA: number, kappaB: number, ang: number, minHw: number, pixelSize = 0, fades = false): number {
  const tx = Math.cos(ang);
  const ty = Math.sin(ang);
  // in the arcs' frame: along them, and across (to the left)
  const x = dx * tx + dy * ty;
  const y = -dx * ty + dy * tx;
  return arcDistance(x, y, ahead, behind, hw0, slope, kappaA, kappaB, minHw, pixelSize, fades);
}

function arcDistance(x: number, y: number, ahead: number, behind: number, hw0: number, slope: number, kappaA: number, kappaB: number, minHw: number, pixelSize = 0, fades = false): number {
  let u = Math.max(-behind, Math.min(ahead, x));
  for (let i = 0; i < 3; i++) {
    const k = u >= 0 ? kappaA : kappaB;
    const e = 0.5 * k * u * u - y;
    const g = u - x + e * k * u;
    const h = 1 + k * k * u * u + e * k;
    u = Math.max(-behind, Math.min(ahead, u - g / Math.max(h, 0.3)));
  }
  const k = u >= 0 ? kappaA : kappaB;
  const shown = fades && pixelSize > 0 ? smoothstep(RIVER_MIN_PX, 2 * RIVER_MIN_PX, (hw0 + slope * u) / pixelSize) : 1;
  if (shown <= 0) return 1e6;
  return length2(x - u, y - 0.5 * k * u * u) - Math.max(hw0 + slope * u, minHw * shown);
}
