import { mulberry32 } from '../../../../core/math';
import { subSeed } from '../../../../core/noise3';

/*
 * A piece of a continent: a map of a region's size shows a part of a land far greater than the
 * map (its coast, its mountains running off the map). The land is a world made about the map,
 * several times its size, with plates and belts of their true size; the map is a window on it.
 * A preset is a promise about what the window shows (a coast with the sea on one side, a tongue
 * of land out into the sea, land all round): so the window is looked for. Many places on the
 * world are tried; the land each would show is read on a coarse grid of the map's proportions, at
 * the sea level that gives the preset's own share of land; the place that keeps the promise best
 * is taken.
 */

/** A world's fields the search reads, on the world's coarse grid of `w` × `h` cells. */
export interface WorldFields {
  w: number;
  h: number;
  /** Land potential less the world's own sea level: positive on the world's land. */
  land: Float32Array;
  /** Mountain belts, young and old, 0 … 1. */
  raised: Float32Array;
}

/** The presets that are a piece of a continent. */
export type Piece = 'part' | 'coast' | 'peninsula' | 'inland' | 'crater';

/** The share of land a preset is looked for with. */
export const pieceLand = (piece: Piece) => (piece === 'part' ? 0.68 : piece === 'coast' ? 0.5 : piece === 'peninsula' ? 0.3 : 1);

/** What the land of a tried window looks like, read on a coarse grid. */
interface Shape {
  /** How far the sea's level lies from the world's own to give the preset's share of land. */
  shift: number;
  /** The share of each side's outer row that is land: north, east, south, west. */
  edge: [number, number, number, number];
  /** The largest land's share of the land. */
  largest: number;
  /** The largest sea the land closes round, as a share of the window. */
  innerSea: number;
  /** The share of land in the middle third of the window. */
  middle: number;
  /** Mountain belts under the window's land, 0 … 1 (mean). */
  raised: number;
  /** The shares of the land that are mountain belt, and that are far from any. */
  high: number;
  plain: number;
  /** The share of the window under the world's own sea. */
  sea: number;
  /** How uneven the coast is: the share of land cells with sea beside them. */
  shore: number;
}

const under = (v: number, min: number) => Math.max(0, min - v);
const over = (v: number, max: number) => Math.max(0, v - max);

/** How badly a window keeps a preset's promise: 0 = wholly, larger = worse. */
function mismatch(piece: Piece, s: Shape, quiet: boolean): number {
  const [n, e, so, w] = s.edge;
  // (a sea level far from the world's own makes land of deep ocean or sea of a continent's heart:
  // the relief under it no longer fits its coast)
  const m = 1.6 * Math.abs(s.shift) + 6 * over(Math.abs(s.shift), 0.2);
  // Mountains on the land (it is what the mountain settings are for: a place with no belt gives
  // them nothing to raise) and plains beside them (a map all mountains shows no range: a range is
  // seen against the land it rises from); or, one seed in five, a quiet land without.
  // (about half of the Earth's land is level, a quarter hills, a quarter mountains: Meybeck et al.
  // 2001; a belt's foothills take as much of a map again as its range)
  const relief = quiet ? 1.2 * s.raised : 3 * under(s.high, 0.12) + 2.5 * under(s.plain, 0.5) + 2.5 * over(s.high, 0.3);
  switch (piece) {
    case 'inland':
    case 'crater':
      return 6 * s.sea + relief;
    case 'coast': {
      // land on one side, sea on the other; a coast with some shape to it
      const facing = Math.max(Math.abs(n - so), Math.abs(e - w));
      return m + 2 * (1 - facing) + 3 * (1 - s.largest) + 4 * s.innerSea + relief;
    }
    case 'part': {
      // the sea on one side, the land running off the others
      const seaSide = 1 - Math.min(n, e, so, w);
      const landSides = [n, e, so, w].sort((a, b) => b - a);
      return m + 1.5 * under(seaSide, 0.6) + 1.5 * under((landSides[0] + landSides[1]) / 2, 0.85) + 3 * (1 - s.largest) + 3 * s.innerSea + relief;
    }
    case 'peninsula': {
      // joined to the land off one side of the map, the sea round the rest of it
      const sides = [n, e, so, w].sort((a, b) => b - a);
      return m + 2 * under(sides[0], 0.3) + 5 * (sides[1] + sides[2] + sides[3]) + 3 * under(s.largest, 0.85) + 2 * under(s.middle, 0.35) + relief;
    }
  }
}

/** A field's value at a place between its cells (cells' middles at half-integers). */
function at(f: Float32Array, w: number, h: number, x: number, y: number): number {
  const u = Math.min(w - 1.001, Math.max(0, x - 0.5));
  const v = Math.min(h - 1.001, Math.max(0, y - 0.5));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fx = u - i;
  const fy = v - j;
  const k = j * w + i;
  return (f[k] * (1 - fx) + f[k + 1] * fx) * (1 - fy) + (f[k + w] * (1 - fx) + f[k + w + 1] * fx) * fy;
}

/**
 * The window for a piece of a continent on a world: its west and north edges, in the world's
 * coarse cells, and how well it keeps the preset's promise (0 = wholly). `wide`, `high`: the
 * window's size in those cells. `quiet`: a land without mountains is looked for.
 */
export function findWindow(world: WorldFields, wide: number, high: number, piece: Piece, seed: number, quiet: boolean): { x: number; y: number; mismatch: number } {
  const rnd = mulberry32(subSeed(seed, 430));
  const want = pieceLand(piece);
  const read = (x0: number, y0: number, long: number): Shape => {
    const nx = Math.max(6, Math.round((long * wide) / Math.max(wide, high)));
    const ny = Math.max(6, Math.round((long * high) / Math.max(wide, high)));
    const N = nx * ny;
    const L = new Float32Array(N);
    const R = new Float32Array(N);
    let sea = 0;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const x = x0 + ((i + 0.5) / nx) * wide;
        const y = y0 + ((j + 0.5) / ny) * high;
        const k = j * nx + i;
        L[k] = at(world.land, world.w, world.h, x, y);
        R[k] = at(world.raised, world.w, world.h, x, y);
        if (L[k] <= 0) sea++;
      }
    // the sea's level that gives the preset's share of land
    let level = -Infinity;
    if (want < 0.999) {
      const sorted = Float32Array.from(L).sort();
      level = sorted[Math.min(N - 1, Math.max(0, N - Math.round(N * want)))];
    }
    const land = new Uint8Array(N);
    let raised = 0;
    let belts = 0;
    let plains = 0;
    let cells = 0;
    let shore = 0;
    for (let k = 0; k < N; k++)
      if (L[k] >= level) {
        land[k] = 1;
        cells++;
        raised += R[k];
        if (R[k] > 0.4) belts++;
        else if (R[k] < 0.12) plains++;
      }
    const share = (i0: number, j0: number, i1: number, j1: number) => {
      let sum = 0;
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) sum += land[j * nx + i];
      return sum / Math.max(1, (i1 - i0) * (j1 - j0));
    };
    const edge: Shape['edge'] = [share(0, 0, nx, 1), share(nx - 1, 0, nx, ny), share(0, ny - 1, nx, ny), share(0, 0, 1, ny)];
    const middle = share(Math.floor(nx / 3), Math.floor(ny / 3), Math.ceil((2 * nx) / 3), Math.ceil((2 * ny) / 3));
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        if (land[j * nx + i] && ((i > 0 && !land[j * nx + i - 1]) || (i < nx - 1 && !land[j * nx + i + 1]) || (j > 0 && !land[(j - 1) * nx + i]) || (j < ny - 1 && !land[(j + 1) * nx + i]))) shore++;
    // lands, and the seas the land closes round (those that do not reach the window's edge)
    const seen = new Uint8Array(N);
    const stack = new Int32Array(N);
    const fill = (start: number, what: number) => {
      let size = 0;
      let open = false;
      let sp = 0;
      stack[sp++] = start;
      seen[start] = 1;
      while (sp) {
        const k = stack[--sp];
        size++;
        const i = k % nx;
        const j = (k - i) / nx;
        if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) open = true;
        if (i > 0 && !seen[k - 1] && land[k - 1] === what) seen[(stack[sp++] = k - 1)] = 1;
        if (i < nx - 1 && !seen[k + 1] && land[k + 1] === what) seen[(stack[sp++] = k + 1)] = 1;
        if (j > 0 && !seen[k - nx] && land[k - nx] === what) seen[(stack[sp++] = k - nx)] = 1;
        if (j < ny - 1 && !seen[k + nx] && land[k + nx] === what) seen[(stack[sp++] = k + nx)] = 1;
      }
      return { size, open };
    };
    let largest = 0;
    let innerSea = 0;
    for (let k = 0; k < N; k++) {
      if (seen[k]) continue;
      const c = fill(k, land[k]);
      if (land[k]) largest = Math.max(largest, c.size);
      else if (!c.open) innerSea = Math.max(innerSea, c.size);
    }
    return { shift: level === -Infinity ? 0 : level, edge, largest: cells ? largest / cells : 0, innerSea: innerSea / N, middle, raised: raised / Math.max(1, cells), high: belts / Math.max(1, cells), plain: plains / Math.max(1, cells), sea: sea / N, shore: shore / Math.max(1, cells) };
  };
  // many places on a coarse grid; the best of them looked at closely and moved about a little
  // (a window keeps clear of the world's edges: the world's sea frame is not its geography)
  const marginX = Math.min(0.12 * world.w, (world.w - wide) / 2);
  const marginY = Math.min(0.12 * world.h, (world.h - high) / 2);
  const spanX = Math.max(0, world.w - wide - 2 * marginX);
  const spanY = Math.max(0, world.h - high - 2 * marginY);
  const tried: { x: number; y: number; m: number }[] = [];
  for (let n = 0; n < 1600; n++) {
    const x = marginX + rnd() * spanX;
    const y = marginY + rnd() * spanY;
    tried.push({ x, y, m: mismatch(piece, read(x, y, 12), quiet) });
  }
  tried.sort((a, b) => a.m - b.m);
  let best = { x: tried[0].x, y: tried[0].y, m: Infinity };
  for (const t of tried.slice(0, 16)) {
    let here = { x: t.x, y: t.y, m: mismatch(piece, read(t.x, t.y, 32), quiet) };
    for (let step = 0.14 * Math.min(wide, high), round = 0; round < 2; round++, step /= 2)
      for (let d = 0; d < 8; d++) {
        const a = (d * Math.PI) / 4;
        const x = Math.min(marginX + spanX, Math.max(marginX, here.x + Math.cos(a) * step));
        const y = Math.min(marginY + spanY, Math.max(marginY, here.y + Math.sin(a) * step));
        const m = mismatch(piece, read(x, y, 32), quiet);
        if (m < here.m) here = { x, y, m };
      }
    if (here.m < best.m) best = here;
  }
  return { x: best.x, y: best.y, mismatch: best.m };
}
