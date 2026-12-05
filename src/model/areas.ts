import type { Geo } from '../core/geo';
import type { DetailArea } from './types';

/** A rectangle of the world in cells: west and north edges, width and height. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Cells of an area's grid along its longer side: as made at first, and when asked for more detail. */
export const AREA_CELLS = 1024;
export const AREA_CELLS_FINE = 2048;
/** The size an area is placed at unless the user draws another (km). */
export const AREA_DEFAULT_KM = 1;
/**
 * A place made by itself under a fine stroke (see areaLands.auto): its side, km, and the cells
 * of its grid along it. A kilometre at 2048 cells is a cell of half a metre.
 */
export const AUTO_PLACE_KM = 1;
export const AUTO_PLACE_CELLS = AREA_CELLS_FINE;
/**
 * The lattice of places. A place made now has no grid of its own choosing: it lies on a lattice
 * laid over the whole world, the world's cell divided by a power of two so that a cell of the
 * lattice is about PLACE_CELL_M across, whatever the place's size. The lattice is cut into tiles
 * of PLACE_TS cells; a place's frame lies on whole tiles, and what is made in it is kept tile by
 * tile of the lattice, only where something was made. So a place of ten kilometres weighs no
 * more than what was done in it, and its frame may be changed without its land being made anew.
 */
export const PLACE_CELL_M = 1;
/** Cells of a lattice tile along a side. */
export const PLACE_TS = 256;
/** The greatest side of a place on the lattice (km): wholly worked over, such a place is hundreds of megabytes. */
export const PLACE_MAX_KM = 10;

/** The lattice at a place of the world: lattice cells to one of the world's cells along a side (a power of two, AREA_FINER at least). */
export function latticeAt(geo: Geo, y: number): number {
  const cellM = worldCellKm(geo, y) * 1000;
  return Math.max(AREA_FINER, 2 ** Math.round(Math.log2(cellM / PLACE_CELL_M)));
}

/** A lattice tile's side, in the world's cells. */
export function latticeStep(lattice: number): number {
  return PLACE_TS / lattice;
}

/**
 * A rectangle laid on whole tiles of the lattice: the whole number of tiles nearest its size (a
 * tile at least either way), about its middle (which stays within it), then kept on the map.
 */
export function onLattice(geo: Geo, map: { W: number; H: number }, r: Rect, lattice: number): Rect {
  const step = latticeStep(lattice);
  let w = Math.max(1, Math.round(r.w / step)) * step;
  let h = Math.max(1, Math.round(r.h / step)) * step;
  let x0 = Math.round((r.x + r.w / 2 - w / 2) / step) * step;
  let y0 = Math.round((r.y + r.h / 2 - h / 2) / step) * step;
  h = Math.min(h, Math.floor(map.H / step) * step);
  y0 = Math.min(Math.max(0, y0), Math.floor((map.H - h) / step + 1e-9) * step);
  if (!geo.wraps) {
    w = Math.min(w, Math.floor(map.W / step) * step);
    x0 = Math.min(Math.max(0, x0), Math.floor((map.W - w) / step + 1e-9) * step);
  }
  return { x: x0, y: y0, w, h };
}

/** An area's grid: cells along each side and the size of a cell (km). A place on the lattice has the lattice's; another, its own (see areaGrid). */
export function gridOf(geo: Geo, a: Rect & { cells: number; lattice?: number }): { nx: number; ny: number; cellKm: number } {
  if (!a.lattice) return areaGrid(geo, a, a.cells);
  return { nx: Math.round(a.w * a.lattice), ny: Math.round(a.h * a.lattice), cellKm: worldCellKm(geo, a.y + a.h / 2) / a.lattice };
}

/**
 * What a place on the lattice weighs when all of it has been worked over, bytes: its heights in
 * memory (4 a cell) and the biomes painted in it (a quarter as many cells, 8 kinds and a mark:
 * about 2 a cell), and about a twelfth of that on disk. Where nothing was made it weighs nothing.
 */
export function placeWeight(wKm: number, hKm: number, cellM = PLACE_CELL_M): { memory: number; disk: number } {
  const cells = (wKm * 1000 * hKm * 1000) / (cellM * cellM);
  const memory = Math.round(cells * 6);
  return { memory, disk: Math.round(memory / 12) };
}

/** The sizes a place is quickly grown to (km a side): see grownRect. */
export const GROW_TO_KM = [2, 5, 10, 20];
/** The smallest side of an area (km). */
export const AREA_MIN_KM = 0.25;
/** How many times finer an area's cell must be than the cell of what it lies in, or it adds nothing. */
export const AREA_FINER = 4;
/** Bytes per cell of an area's heights, as held in memory. */
const HEIGHT_BYTES = 4;
/**
 * How many times smaller its heights are on disk than in memory: heights to a centimetre, told by
 * their neighbours and deflated (measured on generated land enlarged to an area's grid: ×11).
 */
const DISK_RATIO = 10;

/** The latitude cos at a rectangle's centre is what its cells are square at. */
const centreY = (r: Rect) => r.y + r.h / 2;

/** The rectangle's size in km (east–west at its centre's latitude). */
export function rectKm(geo: Geo, r: Rect): { wKm: number; hKm: number } {
  return { wKm: r.w * Math.abs(geo.kmPerCellX(centreY(r))), hKm: r.h * geo.kmPerCellY };
}

/** A rectangle of `wKm` × `hKm` centred on a world point. */
export function rectAround(geo: Geo, x: number, y: number, wKm: number, hKm: number): Rect {
  const w = wKm / Math.max(1e-9, Math.abs(geo.kmPerCellX(y)));
  const h = hKm / geo.kmPerCellY;
  return { x: geo.wrapX(x - w / 2), y: y - h / 2, w, h };
}

/** The rectangle spanned by two corners (on a planet, the shorter way round). */
export function rectBetween(geo: Geo, a: [number, number], b: [number, number]): Rect {
  const dx = geo.deltaX(a[0], b[0]);
  return { x: geo.wrapX(dx < 0 ? a[0] + dx : a[0]), y: Math.min(a[1], b[1]), w: Math.abs(dx), h: Math.abs(b[1] - a[1]) };
}

/**
 * The frame of a larger place grown about `inner`, `wKm` × `hKm` (no smaller than `inner`
 * either way): centred on it, then moved to lie on the map, so it holds `inner` still. A place
 * is grown by nesting: the larger one is made about it with a coarser cell, and the place itself
 * stays within, its fine grid and all that was made on it as they are.
 */
export function grownRect(geo: Geo, map: { W: number; H: number }, inner: Rect, wKm: number, hKm: number): Rect {
  const cy = centreY(inner);
  const w = Math.max(inner.w, wKm / Math.max(1e-9, Math.abs(geo.kmPerCellX(cy))));
  const h = Math.max(inner.h, hKm / geo.kmPerCellY);
  let x = inner.x + inner.w / 2 - w / 2;
  let y = inner.y + inner.h / 2 - h / 2;
  y = Math.min(Math.max(0, y), Math.max(0, map.H - h));
  if (!geo.wraps) x = Math.min(Math.max(0, x), Math.max(0, map.W - w));
  else x = geo.wrapX(x);
  return { x, y, w, h };
}

/** The world's cell at a place (km): the mean of its sides, which differ on a planet away from the equator. */
export function worldCellKm(geo: Geo, y: number): number {
  return Math.sqrt(Math.abs(geo.kmPerCellX(y)) * geo.kmPerCellY);
}

/** An area's own grid: cells along each side, and the size of a cell (km). */
export function areaGrid(geo: Geo, r: Rect, cells: number): { nx: number; ny: number; cellKm: number } {
  const { wKm, hKm } = rectKm(geo, r);
  const long = Math.max(wKm, hKm, 1e-9);
  const cellKm = long / cells;
  return { nx: Math.max(1, Math.round(wKm / cellKm)), ny: Math.max(1, Math.round(hKm / cellKm)), cellKm };
}

/** What an area of this grid will weigh once its relief is made: in memory while open, and on disk. */
export function areaWeight(nx: number, ny: number): { memory: number; disk: number } {
  const memory = nx * ny * HEIGHT_BYTES;
  return { memory, disk: Math.round(memory / DISK_RATIO) };
}

/** `b` moved by a whole turn of the planet to lie nearest `a` (on a flat map, as it is). */
function near(geo: Geo, a: Rect, b: Rect): Rect {
  return { ...b, x: a.x + geo.deltaX(a.x, b.x) };
}

/** Whether `inner` lies wholly in `outer` (edges may touch). */
export function inside(geo: Geo, inner: Rect, outer: Rect): boolean {
  const o = near(geo, inner, outer);
  const e = 1e-9;
  return inner.x >= o.x - e && inner.x + inner.w <= o.x + o.w + e && inner.y >= o.y - e && inner.y + inner.h <= o.y + o.h + e;
}

/** Whether two rectangles share no ground (touching edges is not sharing). */
export function apart(geo: Geo, a: Rect, b: Rect): boolean {
  const c = near(geo, a, b);
  const e = 1e-9;
  return a.x + a.w <= c.x + e || c.x + c.w <= a.x + e || a.y + a.h <= c.y + e || c.y + c.h <= a.y + e;
}

export type AreaProblem = 'edge' | 'cross' | 'small' | 'coarse' | 'holds' | 'big';

export interface AreaCheck {
  /** What is wrong with the rectangle as an area, if anything. */
  problem: AreaProblem | null;
  /** The area it would lie in (the smallest that holds it). */
  parent: DetailArea | null;
  /** The areas that would lie in it. */
  children: DetailArea[];
  nx: number;
  ny: number;
  cellKm: number;
  /** (A place on the lattice: see checkPlace.) The frame as it would lie on the lattice's tiles, and the lattice there. */
  rect?: Rect;
  lattice?: number;
}

/**
 * Whether a rectangle can be an area of `cells` cells among `areas` (leaving out `self`, an area
 * being changed): within the map, not crossing another area's edge (one may lie wholly in another),
 * not smaller than AREA_MIN_KM, and its cell AREA_FINER times finer than the cell of what it lies in
 * (and the cells of the areas in it AREA_FINER times finer than its own).
 */
export function checkArea(geo: Geo, map: { W: number; H: number }, areas: Record<string, DetailArea>, r: Rect, cells: number, self?: string): AreaCheck {
  const grid = areaGrid(geo, r, cells);
  const out: AreaCheck = { problem: null, parent: null, children: [], ...grid };
  const { wKm, hKm } = rectKm(geo, r);
  if (r.y < 0 || r.y + r.h > map.H || (!geo.wraps && (r.x < 0 || r.x + r.w > map.W))) out.problem = 'edge';
  else if (Math.min(wKm, hKm) < AREA_MIN_KM - 1e-9) out.problem = 'small';
  const others = Object.values(areas).filter((a) => a.id !== self);
  for (const a of others) {
    if (apart(geo, r, a)) continue;
    if (inside(geo, r, a)) {
      if (!out.parent || a.w * a.h < out.parent.w * out.parent.h) out.parent = a;
    } else if (inside(geo, a, r)) out.children.push(a);
    else if (!out.problem) out.problem = 'cross';
  }
  if (out.problem) return out;
  const outerCell = out.parent ? gridOf(geo, out.parent).cellKm : worldCellKm(geo, centreY(r));
  if (grid.cellKm > outerCell / AREA_FINER + 1e-12) out.problem = 'coarse';
  else if (out.children.some((c) => gridOf(geo, c).cellKm > grid.cellKm / AREA_FINER + 1e-12)) out.problem = 'holds';
  return out;
}

/**
 * Whether a rectangle can be a place on the lattice among `areas` (leaving out `self`): laid on
 * the lattice's whole tiles (`rect`: where it would lie), it must be no more than PLACE_MAX_KM
 * across (`big`), and pass what any area must (see checkArea: on the map, across no other area's
 * edge; within an area made before only where that one's cell is AREA_FINER times its own, and
 * never within another place on the lattice or about one, their cells being the same).
 */
export function checkPlace(geo: Geo, map: { W: number; H: number }, areas: Record<string, DetailArea>, r: Rect, self?: string): AreaCheck {
  // (a place being changed keeps the lattice it was made on)
  const lattice = (self && areas[self]?.lattice) || latticeAt(geo, centreY(r));
  const step = latticeStep(lattice);
  const rect = onLattice(geo, map, r, lattice);
  // (no narrower than an area may be: a tile more where a tile alone is)
  const kmX = Math.max(1e-9, Math.abs(geo.kmPerCellX(centreY(rect))));
  while (rect.w * kmX < AREA_MIN_KM - 1e-9) rect.w += step;
  while (rect.h * geo.kmPerCellY < AREA_MIN_KM - 1e-9) rect.h += step;
  const out: AreaCheck = { ...checkArea(geo, map, areas, rect, Math.round(Math.max(rect.w, rect.h) * lattice), self), ...gridOf(geo, { ...rect, cells: 0, lattice }), rect, lattice };
  const { wKm, hKm } = rectKm(geo, rect);
  // (a tile over the limit is let be: the frame is laid on whole tiles)
  if (!out.problem && Math.max(wKm, hKm) > PLACE_MAX_KM + step * Math.max(kmX, geo.kmPerCellY)) out.problem = 'big';
  return out;
}

/** The largest side (km) an area of `cells` cells can have at a place, by the cell rule alone (in the world, not in another area). */
export function largestSideKm(geo: Geo, y: number, cells: number): number {
  return (cells * worldCellKm(geo, y)) / AREA_FINER;
}

/** Each area's parent, worked out again from where they lie (after one was made, moved, resized or removed). */
export function relinkAreas(geo: Geo, areas: Record<string, DetailArea>): Record<string, DetailArea> {
  const out: Record<string, DetailArea> = {};
  const all = Object.values(areas);
  for (const a of all) {
    let parent: DetailArea | null = null;
    for (const b of all) if (b.id !== a.id && inside(geo, a, b) && !(inside(geo, b, a) && b.id > a.id) && (!parent || b.w * b.h < parent.w * parent.h)) parent = b;
    if ((parent?.id ?? undefined) === a.parent) out[a.id] = a;
    else if (parent) out[a.id] = { ...a, parent: parent.id };
    else {
      const { parent: _p, ...rest } = a;
      out[a.id] = rest;
    }
  }
  return out;
}

/** A name for a new area that no other has: "Area 1", "Area 2"… in the language given. */
export function nextAreaName(areas: Record<string, DetailArea>, base: string): string {
  const taken = new Set(Object.values(areas).map((a) => a.name));
  for (let i = 1; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}
