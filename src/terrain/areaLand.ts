import { HeightCache } from './detailCache';
import { gridOf } from '../model/areas';
import { builtOn } from '../model/plots';
import { riverNet, riverShape, sectionStep } from '../model/rivers';
import type { DetailArea, PathFeature, Vec2 } from '../model/types';
import { RiverField } from './riverField';
import { bedDepthM, cutBeds, enlarge, KERNEL_V1, type AreaFrame, type KernelRiver } from './detail/v1';
import { enlargeDrawn, KERNEL_V2 } from './detail/v2';
import { enlargeFretted, KERNEL_V3 } from './detail/v3';
import { DRY_LAND, isLake, NO_WATER, TerrainModel, type CellRect, type RasterLayer, type TileChange } from './TerrainModel';
import type { RasterArray } from './TileGrid';
import { lakesOverArea } from './areaLakes';
import { changeBounds, isOpenWater, lakesFollowGround } from './lakes';

/** Tiles of an area's own lakes before and after an edit, by tile key (null: none in that tile). */
export interface OwnLakes {
  before: Map<number, Float32Array | null>;
  after: Map<number, Float32Array | null>;
}

/** Two changes of an area's own lakes as one: each tile as it was before the first, and as it is after the last. */
export function joinOwnLakes(a: OwnLakes | null, b: OwnLakes | null): OwnLakes | null {
  if (!a || !b) return a ?? b;
  const out: OwnLakes = { before: new Map(a.before), after: new Map(a.after) };
  for (const [k, t] of b.before) if (!out.before.has(k)) out.before.set(k, t);
  for (const [k, t] of b.after) out.after.set(k, t);
  return out;
}

/** Tiles of an area's own biomes before and after an edit, by tile key (null: none in that tile). */
export interface OwnBiomes {
  before: Map<number, Uint8Array | null>;
  after: Map<number, Uint8Array | null>;
}

/** The version of the detail kernel new areas are made with (see terrain/detail). */
export const KERNEL_VERSION = KERNEL_V3;
/**
 * The world's heights enlarged as a version of the kernel does it: version 1 through the cells'
 * own heights, version 2 as the map draws the ground from afar, later ones as it shows the ground
 * close up, its shores fretted (a version this app does not know, of a map made by a later one, is
 * taken as the latest it has).
 */
function enlargeOf(kernel: number, land: AreaLand) {
  return (world: (ix: number, iy: number) => number, frame: AreaFrame, W: number, H: number, i0 = 0, j0 = 0): Float32Array =>
    kernel === KERNEL_V1 ? enlarge(world, frame, W, H, i0, j0) : kernel === KERNEL_V2 ? enlargeDrawn(world, frame, W, H, i0, j0) : enlargeFretted(world, frame, W, H, i0, j0, { W: land.world.W, sea: land.world.seaLevel, seed: land.patternSeed, cellM: land.world.geo.kmPerCellY * 1000 });
}

/**
 * The version of the kernel an area's relief is made by: the one its relief kept was made by; or
 * the one its ground was laid by when something was first built in it (a place built in before
 * that was told stood on version 2's ground); or, nothing made or built in it, today's.
 */
export function kernelOf(area: DetailArea): number {
  return area.baked?.kernel ?? area.kernel ?? (builtOn(area) ? KERNEL_V2 : KERNEL_VERSION);
}

/** An area grid's tiles, cells (as the world's). */
const AREA_TS = 256;
/** The band at the edge of a place on the lattice over which a stroke fades out, and the place's own land into the world's, cells. */
export const EDGE_CELLS = 24;
/** Cells of a place's fine grid to one of its middle grid, along a side (see `AreaLand.middle`). */
export const MIDDLE_RATIO = 16;
/**
 * The same on a small map, where a grid so coarse would be no finer than the world's own (its cell
 * is under some 45 m): cells of the fine grid to one of the grid that shows the place from afar
 * (see `AreaLand.afar`). A place over the whole of a map 4096 cells across, which is 4096 fine
 * tiles, is 256 tiles of it.
 */
export const SMALL_RATIO = 4;

/**
 * The frame and grid of the level that shows a place on the lattice from afar: a lattice
 * MIDDLE_RATIO times as coarse (a cell of some 15 m where the place's is a metre), or SMALL_RATIO
 * times on a small map, over the place's frame taken outwards to that lattice's whole tiles.
 * Null: the tiles would run off the map.
 */
function afarArea(world: TerrainModel, area: DetailArea): DetailArea | null {
  const lattice = area.lattice! / (area.lattice! >= MIDDLE_RATIO * 4 ? MIDDLE_RATIO : SMALL_RATIO);
  if (lattice < 1 || lattice !== Math.floor(lattice)) return null;
  const step = AREA_TS / lattice;
  const x0 = Math.floor(area.x / step) * step;
  const y0 = Math.floor(area.y / step) * step;
  const x1 = Math.ceil((area.x + area.w) / step) * step;
  const y1 = Math.ceil((area.y + area.h) / step) * step;
  if (y0 < 0 || y1 > world.H || (!world.geo.wraps && (x0 < 0 || x1 > world.W))) return null;
  return { id: `${area.id}~m`, name: area.name, kind: area.kind, x: x0, y: y0, w: x1 - x0, h: y1 - y0, cells: Math.round(Math.max(x1 - x0, y1 - y0) * lattice), lattice, createdAt: area.createdAt };
}

/**
 * Rivers up to this wide on an area's grid (cells) are drawn by the rivers' field, as in the world;
 * wider ones (its work grows with the square of the width) as water standing in their beds.
 */
const FIELD_MAX_CELLS = 24;

/** The stretch inside the place, with its position along the parent river for the inflow. */
export interface AreaRiver extends KernelRiver {
  id: string;
  along: number[];
}

const samePoints = (a: Vec2[], b: Vec2[]) => a.length === b.length && a.every(([x, y], i) => x === b[i][0] && y === b[i][1]);
const sameValues = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
/** Only geometry and drawing flags matter to the field; names and labels are drawn elsewhere. */
const sameFieldRiver = (a: PathFeature, b: PathFeature) =>
  a.width === b.width && a.physicalWidth === b.physicalWidth && a.lesser === b.lesser && a.hidden === b.hidden && a.oxbow === b.oxbow &&
  samePoints(a.points, b.points) && sameValues(a.flow!, b.flow!);

/**
 * The land of a detail area while it is open: a terrain model of its own on its fine grid, laid
 * over the world's in its frame. Its heights are the world's relief as the kernel makes it here,
 * plus the hand detail sculpted in it; its biomes, lakes and painted water are the world's,
 * enlarged, with the biomes painted in the area itself and the lakes made in it laid over them
 * (these, and the hand detail, are what is kept); its rivers are the world's lines.
 */
export class AreaLand {
  readonly id: string;
  /**
   * The version of the detail kernel its relief is made by: the one it was first worked in with
   * (its hand detail is kept as what stands over that relief), or today's while nothing is made in it.
   */
  readonly kernelVersion: number;
  /**
   * The frame it lies in, its grid and its model (an area with a grid of its own keeps the frame
   * it was made for; a place on the lattice may be laid in another: see `reframe`, which alone
   * changes these).
   */
  rect!: { x: number; y: number; w: number; h: number };
  model!: TerrainModel;
  /** Cells of its own along each side (its model's grid is rounded up to whole tiles). */
  nx!: number;
  ny!: number;
  /** Area cells per world cell, east–west and north–south. */
  sx!: number;
  sy!: number;
  cellKm!: number;
  /** Its rivers as the terrain shader draws them, on its grid. */
  rivers!: RiverField;
  /**
   * The lakes made in the area itself: their levels cell by cell of its grid, in tiles as the
   * model's lake layer has them (NO_WATER where there is none); and the marks of dry land under
   * the sea's level laid in the area (DRY_LAND). Kept with the area. The model's
   * lake layer, which is what the map draws, is the world's lakes with these laid over them.
   */
  private own = new Map<number, Float32Array>();
  /** Tiles of its own lakes changed and not kept yet. */
  readonly lakesDirty = new Set<number>();
  /**
   * The biomes painted in the area itself, on its own fine grid: in tiles as the model's biome
   * layer has them, each cell its biomes' shares and after them one byte more, 1 where the cell
   * is the area's own (painted or rubbed out here) and 0 where it is the world's still. Kept with
   * the area. The model's biome layer, which is what the map draws, is the world's biomes
   * enlarged, with these cells laid over them: the world's grid is too coarse to hold a field or
   * a clearing (a cell of it is two of the world's cells across), the area's holds them.
   */
  private ownBiome = new Map<number, Uint8Array>();
  /** Tiles of its own biomes changed and not kept yet. */
  readonly biomesDirty = new Set<number>();
  /** Made by the kernel this session and not kept yet: it weighs nothing until the first edit. */
  fresh = true;
  /** Edited this session: kept in memory, as the history may still need it. */
  edited = false;
  /**
   * Made by itself under a fine stroke (see areaLands.auto) and not edited yet: the map's areas
   * as they were before it was made. Its first edit's step of the history takes the place away
   * with the edit when undone; a stroke that changes nothing leaves no place behind.
   */
  auto: Record<string, DetailArea> | null = null;
  /**
   * Grown by itself to take a stroke in (see areaLands.auto), the stroke not ended yet: its frame
   * as it was before. The stroke's step of the history takes the growth back with the stroke when
   * undone; a stroke that changes nothing leaves the frame as it was.
   */
  grown: { x: number; y: number; w: number; h: number; cells: number } | null = null;
  readonly world: TerrainModel;
  /**
   * On the world's lattice (see model/areas.ts): a grid of a metre a cell over kilometres, never
   * held whole. Its model's layers hold a tile only while it is looked at or worked on: a tile
   * asked for is made then (see TileGrid.source), the heights as the kernel's relief there plus
   * the hand detail kept for the tile, the biomes, water and lakes from the world and its own;
   * a tile let go of (`trim`) comes back the same. What is kept is the hand detail, tile by tile,
   * only where there is any (`detail`); an area with a grid of its own is held whole, as before.
   */
  readonly sparse: boolean;
  /** (On the lattice.) The hand detail of the tiles that have any, by tile: their heights less the kernel's relief. */
  private detail = new Map<number, Float32Array>();
  /** (On the lattice.) Tiles whose heights were written to since their hand detail was last told from them (see `settle`). */
  private loose = new Set<number>();
  /** (On the lattice.) The kernel's relief of the tiles lately asked for, the latest last. */
  private bases = new HeightCache<number>();
  /** (On the lattice.) The rivers' lines its relief is made by now. */
  private paths: Record<string, PathFeature> = {};

  /**
   * (A place on the lattice.) Its middle level: the same ground on a grid MIDDLE_RATIO times as
   * coarse, a land of its own kind (`owner`: the place it is the middle level of). The place's
   * ground is the kernel's relief, plus what was sculpted on the middle level (broad strokes,
   * enlarged smoothly onto the fine grid), plus what was sculpted on the fine one; each level
   * keeps its own hand detail and nothing of the other's. The middle level shows the place from
   * afar: the kernel's relief at its own cell, its own detail, and the fine level's detail, lakes
   * and biomes each as the mean of a cell of its own. Null: the place has none: the map is small.
   */
  get middle(): AreaLand | null {
    return this.afar?.ratio === MIDDLE_RATIO ? this.afar : null;
  }
  /**
   * (A place on the lattice.) The level that shows it from afar: its middle level; on a small map,
   * where it has no such level, a grid SMALL_RATIO times as coarse as its own, which only shows
   * the place. Nothing is sculpted on that one, kept of it or read from it, so what is made in the
   * place is the same with it or without. Null: none could be laid (see afarArea).
   */
  afar: AreaLand | null = null;
  /** (A level that shows a place from afar.) Cells of the place's fine grid to one of its own, along a side. */
  readonly ratio: number;
  /** (A level that shows a place from afar.) The place. */
  readonly owner: AreaLand | null;
  /** (A middle level.) The part of its grid that is the place's frame, cells (its own frame is the place's taken outwards to whole tiles). */
  private inner: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** (The fine level.) Each tile's hand detail as the level from afar shows it: the mean of every `ratio` cells a side; of the tiles told (see `settle`). */
  private coarse = new Map<number, Float32Array>();
  /** (The fine level.) Tiles whose biomes a stroke not ended yet has painted (see `adoptBiomes`, which makes them the place's own). */
  private painted = new Set<number>();

  /** The map's pattern seed (the shader's `uSeed`): the shore's fretting its relief is laid with (see detail/v3.ts). */
  readonly patternSeed: number;

  constructor(world: TerrainModel, area: DetailArea, owner: AreaLand | null = null, patternSeed = 0.5) {
    this.world = world;
    this.id = area.id;
    this.patternSeed = owner ? owner.patternSeed : patternSeed;
    this.kernelVersion = owner ? owner.kernelVersion : kernelOf(area);
    this.sparse = !!area.lattice;
    this.owner = owner;
    this.ratio = owner ? Math.round(owner.sx / area.lattice!) : 1;
    this.lay(area);
    if (this.sparse && !owner) {
      const m = afarArea(world, area);
      if (m) this.afar = new AreaLand(world, m, this);
    }
  }

  /** Its frame, grid and model laid out for an area's frame. */
  private lay(area: DetailArea) {
    const world = this.world;
    this.rect = { x: area.x, y: area.y, w: area.w, h: area.h };
    const g = gridOf(world.geo, area);
    this.nx = g.nx;
    this.ny = g.ny;
    this.cellKm = g.cellKm;
    this.sx = g.nx / area.w;
    this.sy = g.ny / area.h;
    const up = (n: number) => Math.max(AREA_TS, Math.ceil(n / AREA_TS) * AREA_TS);
    this.model = new TerrainModel({ ...world.planet, mapType: 'flat', cellKm: g.cellKm, gridWidth: up(g.nx), gridHeight: up(g.ny), tileSize: AREA_TS });
    this.rivers = new RiverField(this.model);
    if (this.sparse) {
      const m = this.model;
      m.height.source = (tx, ty) => this.heightTile(tx, ty);
      m.biome.source = (tx, ty) => this.deriveTile('biome', tx, ty) as Uint8Array | null;
      m.water.source = (tx, ty) => this.deriveTile('water', tx, ty) as Uint8Array | null;
      m.lake.source = (tx, ty) => this.lakeTile(tx, ty);
      // (heights written to: their hand detail is told from them when the edit is done)
      m.subscribe((layer, rect) => {
        if (layer === 'biome' && rect) this.paintedIn(rect);
        if (layer !== 'height') return;
        const hg = m.height;
        if (!rect) {
          for (const k of hg.tiles.keys()) this.loose.add(k);
          return;
        }
        const TS = hg.TS;
        for (let ty = Math.max(0, Math.floor(rect.y0 / TS)); ty <= Math.min(hg.NY - 1, Math.floor(rect.y1 / TS)); ty++)
          for (let tx = Math.max(0, Math.floor(rect.x0 / TS)); tx <= Math.min(hg.NX - 1, Math.floor(rect.x1 / TS)); tx++) this.loose.add(hg.key(tx, ty));
        // (the other level shows this ground too: it is made again there, where it is looked at)
        this.tellOther(rect);
      });
      if (this.owner) {
        const o = this.owner;
        const x0 = Math.round((o.rect.x - this.rect.x) * this.sx);
        const y0 = Math.round((o.rect.y - this.rect.y) * this.sy);
        this.inner = { x0, y0, x1: x0 + o.nx / this.ratio, y1: y0 + o.ny / this.ratio };
      }
    }
  }

  // ---------------------------------------------------------------- on the lattice: the two levels

  /** (On the lattice.) Ground of this level changed in a rect of its cells (null: anywhere): the other level's ground there is made again. */
  private tellOther(rect: CellRect | null) {
    if (this.owner && this.inner) {
      const R = this.ratio;
      // (a cell of the middle level reaches two of its cells either way on the fine grid: it is enlarged smoothly)
      const i = this.inner;
      this.owner.groundAgain(rect && { x0: (rect.x0 - i.x0 - 2) * R, y0: (rect.y0 - i.y0 - 2) * R, x1: (rect.x1 - i.x0 + 3) * R, y1: (rect.y1 - i.y0 + 3) * R });
    } else this.afar?.groundAgain(rect && this.onAfar(rect));
  }

  /** (The fine level.) The cells of the level that shows it from afar over a rect of its own cells. */
  private onAfar(r: CellRect): CellRect | null {
    const i = this.afar?.inner;
    if (!i) return null;
    const R = this.afar!.ratio;
    return { x0: i.x0 + Math.floor(r.x0 / R), y0: i.y0 + Math.floor(r.y0 / R), x1: i.x0 + Math.floor(r.x1 / R), y1: i.y0 + Math.floor(r.y1 / R) };
  }

  /**
   * (On the lattice.) A stroke painted biomes in a rect of its cells. On a small map the level
   * that shows the place from afar shows the stroke while it is still on, as the fine grid would.
   */
  private paintedIn(rect: CellRect) {
    const g = this.model.biome;
    const span = g.TS * g.scale;
    for (let ty = Math.max(0, Math.floor(rect.y0 / span)); ty <= Math.min(g.NY - 1, Math.floor(rect.y1 / span)); ty++)
      for (let tx = Math.max(0, Math.floor(rect.x0 / span)); tx <= Math.min(g.NX - 1, Math.floor(rect.x1 / span)); tx++) this.painted.add(g.key(tx, ty));
    const r = this.onAfar(rect);
    if (!r || this.middle) return;
    // (laid on the tiles it has made; one that held nothing before is made when looked at)
    const far = this.afar!.model;
    const fg = far.biome;
    fg.forgetBut((tx, ty) => fg.tiles.has(fg.key(tx, ty)));
    const only = { x0: Math.floor(r.x0 / fg.scale), y0: Math.floor(r.y0 / fg.scale), x1: Math.floor(r.x1 / fg.scale), y1: Math.floor(r.y1 / fg.scale) };
    for (let ty = Math.max(0, Math.floor(only.y0 / fg.TS)); ty <= Math.min(fg.NY - 1, Math.floor(only.y1 / fg.TS)); ty++)
      for (let tx = Math.max(0, Math.floor(only.x0 / fg.TS)); tx <= Math.min(fg.NX - 1, Math.floor(only.x1 / fg.TS)); tx++) {
        const t = fg.tiles.get(fg.key(tx, ty));
        if (t) this.biomesOverMiddle(tx, ty, t, only);
      }
    far.redraw('biome', r);
  }

  /** (The fine level.) Its own biomes changed in these tiles: the level that shows it from afar takes them again there. */
  private biomesToAfar(tiles: Iterable<number>) {
    if (!this.afar) return;
    const g = this.model.biome;
    const span = g.TS * g.scale;
    let r: CellRect | null = null;
    for (const k of tiles) {
      const [tx, ty] = g.tileXY(k);
      const [x0, y0] = [tx * span, ty * span];
      r = r ? { x0: Math.min(r.x0, x0), y0: Math.min(r.y0, y0), x1: Math.max(r.x1, x0 + span - 1), y1: Math.max(r.y1, y0 + span - 1) } : { x0, y0, x1: x0 + span - 1, y1: y0 + span - 1 };
    }
    if (r) this.afar.deriveLayer('biome', this.onAfar(r));
  }

  /** (On the lattice.) The tiles of the level that shows it from afar under which something was made in the place (see `holdsWork`), by key. */
  workAfar(): Set<number> {
    const out = new Set<number>();
    const far = this.afar;
    if (!far?.inner) return out;
    const g = this.model.height;
    const fg = far.model.height;
    const n = AREA_TS / far.ratio;
    for (const tiles of this.work)
      for (const k of tiles.keys()) {
        const [tx, ty] = g.tileXY(k);
        out.add(fg.key(Math.floor((far.inner.x0 + tx * n) / AREA_TS), Math.floor((far.inner.y0 + ty * n) / AREA_TS)));
      }
    return out;
  }

  /** (On the lattice.) The ground in a rect of its cells (null: all) is made again when next looked at: the other level's part of it changed. Its own hand detail is as it was. */
  private groundAgain(rect: CellRect | null) {
    const m = this.model;
    const TS = m.TS;
    if (!rect) {
      this.bases.clear();
      m.height.forgetBut((tx, ty) => this.loose.has(m.height.key(tx, ty)));
      m.lake.forgetAll();
    } else {
      const tx0 = Math.floor(rect.x0 / TS);
      const ty0 = Math.floor(rect.y0 / TS);
      const tx1 = Math.floor(rect.x1 / TS);
      const ty1 = Math.floor(rect.y1 / TS);
      const out = (tx: number, ty: number) => tx < tx0 || tx > tx1 || ty < ty0 || ty > ty1;
      for (const k of [...this.bases.keys()]) if (!out(...m.height.tileXY(k))) this.bases.delete(k);
      m.height.forgetBut((tx, ty) => out(tx, ty) || this.loose.has(m.height.key(tx, ty)));
      // (water stands by the ground: a tile more about it)
      m.lake.forgetBut((tx, ty) => tx < tx0 - 1 || tx > tx1 + 1 || ty < ty0 - 1 || ty > ty1 + 1);
    }
    this.lakeReach = null;
    m.redraw('height', rect);
    m.redraw('lake', rect && { x0: rect.x0 - TS, y0: rect.y0 - TS, x1: rect.x1 + TS, y1: rect.y1 + TS });
  }

  /** (On the lattice.) The hand detail at a cell of its grid as it is now, a stroke still on it or not (0: none, or off its grid). */
  private liveDetail(ix: number, iy: number): number {
    const g = this.model.height;
    if (ix < 0 || iy < 0 || ix >= g.W || iy >= g.H) return 0;
    const TS = g.TS;
    const tx = (ix / TS) | 0;
    const ty = (iy / TS) | 0;
    const k = g.key(tx, ty);
    const li = (iy - ty * TS) * TS + (ix - tx * TS);
    if (this.loose.has(k)) {
      const t = g.tiles.get(k);
      if (t) return t[li] - this.baseTile(tx, ty)[li];
    }
    return this.detail.get(k)?.[li] ?? 0;
  }

  /**
   * (A middle level.) What was sculpted on it, over a tile of the place's fine grid: its hand
   * detail enlarged smoothly onto the fine cells, as the kernel enlarges the world's heights.
   * Null: nothing was sculpted on it there.
   */
  private overFine(tx: number, ty: number): Float32Array | null {
    if (!this.inner || (!this.detail.size && !this.loose.size)) return null;
    const R = this.ratio;
    const TS = AREA_TS;
    // (the cells of its own the tile lies over, and two more either way; none of them sculpted: nothing)
    const m0x = this.inner.x0 + (tx * TS) / R - 2;
    const m0y = this.inner.y0 + (ty * TS) / R - 2;
    const g = this.model.height;
    let any = false;
    for (let mty = Math.max(0, Math.floor(m0y / TS)); mty <= Math.min(g.NY - 1, Math.floor((m0y + TS / R + 4) / TS)) && !any; mty++)
      for (let mtx = Math.max(0, Math.floor(m0x / TS)); mtx <= Math.min(g.NX - 1, Math.floor((m0x + TS / R + 4) / TS)) && !any; mtx++) {
        const k = g.key(mtx, mty);
        any = this.detail.has(k) || this.loose.has(k);
      }
    if (!any) return null;
    return enlarge((ix, iy) => this.liveDetail(ix, iy), { x: this.inner.x0, y: this.inner.y0, sx: R, sy: R }, TS, TS, tx * TS, ty * TS);
  }

  /** (The fine level.) A tile's hand detail as the level from afar shows it (see `coarse`): the means of `ratio` × `ratio` cells, row by row. Null: the tile has none. */
  private coarseOf(k: number): Float32Array | null {
    const R = this.afar!.ratio;
    const TS = AREA_TS;
    const n = TS / R;
    const g = this.model.height;
    const mean = (at: (li: number) => number) => {
      const out = new Float32Array(n * n);
      for (let by = 0; by < n; by++)
        for (let bx = 0; bx < n; bx++) {
          let sum = 0;
          for (let j = 0; j < R; j++) {
            const o = (by * R + j) * TS + bx * R;
            for (let i = 0; i < R; i++) sum += at(o + i);
          }
          out[by * n + bx] = sum / (R * R);
        }
      return out;
    };
    if (this.loose.has(k)) {
      const t = g.tiles.get(k);
      if (t) {
        const b = this.baseTile(...g.tileXY(k));
        return mean((li) => t[li] - b[li]);
      }
    }
    const d = this.detail.get(k);
    if (!d) return null;
    let c = this.coarse.get(k);
    if (!c) this.coarse.set(k, (c = mean((li) => d[li])));
    return c;
  }

  /**
   * (The fine level.) The lakes made in the place, laid on a tile of the middle level's lakes
   * (`out`, as the lakes' layer holds them): a cell of that grid holds a lake's water where a
   * quarter of the fine cells under it do, at the highest of their levels; and is dry under the
   * sea's level where half of them are marked so. True: some was laid.
   */
  private lakesOverMiddle(mtx: number, mty: number, out: Float32Array): boolean {
    const mid = this.afar;
    if (!mid?.inner || !this.own.size) return false;
    const R = mid.ratio;
    const TS = AREA_TS;
    const n = TS / R;
    const g = this.model.lake;
    let any = false;
    for (const [k, t] of this.own) {
      const [tx, ty] = g.tileXY(k);
      const cx = mid.inner.x0 + tx * n - mtx * TS;
      const cy = mid.inner.y0 + ty * n - mty * TS;
      if (cx < 0 || cy < 0 || cx >= TS || cy >= TS) continue;
      for (let by = 0; by < n; by++)
        for (let bx = 0; bx < n; bx++) {
          let wet = 0;
          let dry = 0;
          let level = -Infinity;
          for (let j = 0; j < R; j++) {
            const o = (by * R + j) * TS + bx * R;
            for (let i = 0; i < R; i++) {
              const v = t[o + i];
              if (v === DRY_LAND) dry++;
              if (!isLake(v)) continue;
              wet++;
              if (v > level) level = v;
            }
          }
          if (wet * 4 < R * R && dry * 2 < R * R) continue;
          out[(cy + by) * TS + cx + bx] = wet * 4 < R * R ? DRY_LAND : level;
          any = true;
        }
    }
    return any;
  }

  /** (The fine level.) Whether biomes painted in the place lie under a tile of the middle level's biomes. */
  private biomesUnderMiddle(mtx: number, mty: number): boolean {
    const mid = this.afar;
    if (!mid?.inner || !(this.ownBiome.size + this.painted.size)) return false;
    const g = this.model.biome;
    const TS = g.TS;
    const n = TS / mid.ratio;
    for (const k of [...this.ownBiome.keys(), ...this.painted]) {
      const [tx, ty] = g.tileXY(k);
      const cx = mid.inner.x0 / 2 + tx * n - mtx * TS;
      const cy = mid.inner.y0 / 2 + ty * n - mty * TS;
      if (cx >= 0 && cy >= 0 && cx < TS && cy < TS) return true;
    }
    return false;
  }

  /**
   * (The fine level.) The biomes painted in the place, laid on a tile of the middle level's
   * biomes (`out`, as the biomes' layer holds them): a cell of that grid is the place's own where
   * half of the fine cells under it are, with the mean of their biomes. Of a tile that a stroke is
   * painting, the mean of all its cells, as they are now. `only`: the cells of the middle level's
   * biomes to be laid, all other are left as they are.
   */
  private biomesOverMiddle(mtx: number, mty: number, out: RasterArray, only: CellRect = { x0: 0, y0: 0, x1: Infinity, y1: Infinity }) {
    const mid = this.afar;
    if (!mid?.inner) return;
    const R = mid.ratio;
    const g = this.model.biome;
    const C = g.channels;
    const TS = g.TS;
    const n = TS / R;
    const sum = new Float64Array(C);
    for (const k of new Set([...this.ownBiome.keys(), ...this.painted])) {
      const live = this.painted.has(k) ? g.tiles.get(k) : undefined;
      const t = live ?? this.ownBiome.get(k);
      if (!t) continue;
      // (a cell of its own biomes has a byte more than a cell of the layer: whether it is the place's own)
      const step = live ? C : C + 1;
      const [tx, ty] = g.tileXY(k);
      const cx = mid.inner.x0 / 2 + tx * n - mtx * TS;
      const cy = mid.inner.y0 / 2 + ty * n - mty * TS;
      if (cx < 0 || cy < 0 || cx >= TS || cy >= TS) continue;
      const bx0 = Math.max(0, only.x0 - mtx * TS - cx);
      const bx1 = Math.min(n - 1, only.x1 - mtx * TS - cx);
      const by1 = Math.min(n - 1, only.y1 - mty * TS - cy);
      for (let by = Math.max(0, only.y0 - mty * TS - cy); by <= by1; by++)
        for (let bx = bx0; bx <= bx1; bx++) {
          let mine = 0;
          sum.fill(0);
          for (let j = 0; j < R; j++) {
            const o = ((by * R + j) * TS + bx * R) * step;
            for (let i = 0; i < R; i++) {
              const oi = o + i * step;
              if (!live && !t[oi + C]) continue;
              mine++;
              for (let c = 0; c < C; c++) sum[c] += t[oi + c];
            }
          }
          if (mine * 2 < R * R) continue;
          const li = ((cy + by) * TS + cx + bx) * C;
          for (let c = 0; c < C; c++) out[li + c] = sum[c] / mine;
        }
    }
  }

  /**
   * (The fine level.) What was sculpted on it, over a tile of the middle level's grid: each of
   * that grid's cells the mean of the fine detail over it. Null: nothing was sculpted there.
   */
  private overMiddle(mtx: number, mty: number): Float32Array | null {
    const mid = this.afar;
    if (!mid?.inner || (!this.detail.size && !this.loose.size)) return null;
    const TS = AREA_TS;
    const n = TS / mid.ratio;
    const g = this.model.height;
    let out: Float32Array | null = null;
    for (const k of new Set([...this.detail.keys(), ...this.loose])) {
      const [tx, ty] = g.tileXY(k);
      // (the tile's corner on the middle grid, in that tile's cells)
      const cx = mid.inner.x0 + tx * n - mtx * TS;
      const cy = mid.inner.y0 + ty * n - mty * TS;
      if (cx < 0 || cy < 0 || cx >= TS || cy >= TS) continue;
      const c = this.coarseOf(k);
      if (!c) continue;
      out ??= new Float32Array(TS * TS);
      for (let j = 0; j < n; j++) out.set(c.subarray(j * n, j * n + n), (cy + j) * TS + cx);
    }
    return out;
  }

  // ---------------------------------------------------------------- on the lattice: the frame changed

  /**
   * (On the lattice.) What was made in the place under tiles of the lattice that lie outside its
   * frame now, by the lattice's tile (see `storeIndex`): its hand detail, its lakes, its biomes.
   * A frame drawn in over work does not lose it: it is hidden, kept with the place, and shown
   * again when the frame is laid over it once more. And those of them changed and not kept yet.
   */
  private beyond = { detail: new Map<number, Float32Array>(), lakes: new Map<number, Float32Array>(), biomes: new Map<number, Uint8Array>() };
  private beyondDirty = { detail: new Set<number>(), lakes: new Set<number>(), biomes: new Set<number>() };

  /** (On the lattice.) How many of the lattice's tiles hold work hidden outside the frame. */
  get hiddenTiles(): number {
    return new Set([...this.beyond.detail.keys(), ...this.beyond.lakes.keys(), ...this.beyond.biomes.keys()]).size;
  }

  /** (On the lattice.) The hidden tiles changed and not kept yet, by the lattice's tile (null: the tile holds none any more); they count as kept from now on. */
  takeBeyondDirty(): { detail: Map<number, Float32Array | null>; lakes: Map<number, Float32Array | null>; biomes: Map<number, Uint8Array | null> } {
    const out = {
      detail: new Map([...this.beyondDirty.detail].map((i) => [i, this.beyond.detail.get(i) ?? null] as const)),
      lakes: new Map([...this.beyondDirty.lakes].map((i) => [i, this.beyond.lakes.get(i) ?? null] as const)),
      biomes: new Map([...this.beyondDirty.biomes].map((i) => [i, this.beyond.biomes.get(i) ?? null] as const)),
    };
    for (const set of Object.values(this.beyondDirty)) set.clear();
    return out;
  }

  /** (On the lattice.) Whether hidden tiles are changed and not kept yet. */
  get beyondIsDirty(): boolean {
    return this.beyondDirty.detail.size + this.beyondDirty.lakes.size + this.beyondDirty.biomes.size > 0;
  }

  /**
   * (On the lattice.) The place laid in another frame (the same area with its frame changed: its
   * lattice is the same). It is the same place: what was made in it stays where it is in the
   * world, under the lattice's tiles; what the new frame leaves outside is hidden (see `beyond`),
   * what it takes in again is shown. Its model is another (the grid is the frame's): whatever
   * holds the old one must take the new. Nothing of its land is made until it is looked at.
   */
  reframe(area: DetailArea) {
    if (!this.sparse) return;
    this.settle();
    const out = (k: number) => this.storeIndex(k);
    const carry = {
      detail: new Map([...this.beyond.detail, ...[...this.detail].map(([k, t]) => [out(k), t] as const)]),
      lakes: new Map([...this.beyond.lakes, ...[...this.own].map(([k, t]) => [out(k), t] as const)]),
      biomes: new Map([...this.beyond.biomes, ...[...this.ownBiome].map(([k, t]) => [out(k), t] as const)]),
    };
    const dirty = {
      detail: new Set([...this.beyondDirty.detail, ...[...this.model.persistDirty.height].map(out)]),
      lakes: new Set([...this.beyondDirty.lakes, ...[...this.lakesDirty].map(out)]),
      biomes: new Set([...this.beyondDirty.biomes, ...[...this.biomesDirty].map(out)]),
    };
    this.rivers.dispose();
    this.lay(area);
    this.detail.clear();
    this.own.clear();
    this.ownBiome.clear();
    this.lakesDirty.clear();
    this.biomesDirty.clear();
    this.loose.clear();
    this.painted.clear();
    this.bases.clear();
    this.riverCache = null;
    this.drawnField = null;
    this.lakeReach = null;
    for (const kind of ['detail', 'lakes', 'biomes'] as const) {
      this.beyond[kind].clear();
      this.beyondDirty[kind].clear();
    }
    const here = { detail: this.detail, lakes: this.own, biomes: this.ownBiome } as const;
    const hereDirty = { detail: this.model.persistDirty.height, lakes: this.lakesDirty, biomes: this.biomesDirty } as const;
    for (const kind of ['detail', 'lakes', 'biomes'] as const) {
      for (const [i, t] of carry[kind]) {
        const k = this.localKey(i);
        if (k >= 0) (here[kind] as Map<number, Float32Array | Uint8Array>).set(k, t);
        else (this.beyond[kind] as Map<number, Float32Array | Uint8Array>).set(i, t);
      }
      for (const i of dirty[kind]) {
        const k = this.localKey(i);
        if (k >= 0) hereDirty[kind].add(k);
        else this.beyondDirty[kind].add(i);
      }
    }
    this.riverPieces(this.paths);
    this.coarse.clear();
    // (the level that shows it from afar lies over the new frame taken outwards to its own whole tiles)
    if (this.afar) {
      const m = afarArea(this.world, area);
      if (m) this.afar.reframe(m);
      else {
        this.afar.dispose();
        this.afar = null;
      }
    }
    this.onLakes?.();
  }

  /** (On the lattice.) The tile of its grid that a tile of the lattice is (see `storeIndex`); -1: it lies outside its frame. */
  private localKey(index: number): number {
    const g = this.model.height;
    const round = this.latticeRound;
    const ty = Math.floor(index / round) - Math.round((this.rect.y * this.sy) / AREA_TS);
    let tx = (index % round) - Math.round((this.rect.x * this.sx) / AREA_TS);
    if (this.world.geo.wraps) tx = ((tx % round) + round) % round;
    return tx >= 0 && ty >= 0 && tx < g.NX && ty < g.NY ? g.key(tx, ty) : -1;
  }

  // ---------------------------------------------------------------- on the lattice: tiles made when asked for

  /** How many tiles' kernel relief is kept at hand (a tile is a quarter of a megabyte). */
  private static readonly BASES = 96;

  /** (On the lattice.) The kernel's relief of a tile, from the world as it is now. */
  private baseTile(tx: number, ty: number): Float32Array {
    const k = this.model.height.key(tx, ty);
    const have = this.bases.get(k);
    if (have) {
      this.bases.delete(k);
      this.bases.set(k, have);
      return have;
    }
    const w = this.world;
    const TS = AREA_TS;
    const h = enlargeOf(this.kernelVersion, this)((ix, iy) => w.height.get(ix, iy), { x: this.rect.x, y: this.rect.y, sx: this.sx, sy: this.sy }, TS, TS, tx * TS, ty * TS);
    cutBeds(h, TS, TS, this.pieces().kernel, tx * TS, ty * TS);
    // (and what the other level holds of the place's ground: see `middle`)
    const other = this.owner ? this.owner.overMiddle(tx, ty) : (this.afar?.overFine(tx, ty) ?? null);
    if (other) for (let i = 0; i < h.length; i++) h[i] += other[i];
    this.bases.set(k, h);
    if (this.bases.size > AreaLand.BASES) this.bases.delete(this.bases.keys().next().value!);
    return h;
  }

  /** (On the lattice.) The rivers over the place, cut from the lines its relief is made by. */
  private pieces() {
    return this.riverCache ?? this.riverPieces(this.paths);
  }

  /** (On the lattice.) A tile's heights: the kernel's relief there and the hand detail kept for the tile. */
  private heightTile(tx: number, ty: number): Float32Array {
    const out = this.baseTile(tx, ty).slice();
    const d = this.detail.get(this.model.height.key(tx, ty));
    if (d) for (let i = 0; i < out.length; i++) out[i] += d[i];
    return out;
  }

  /**
   * (On the lattice.) The hand detail of the tiles written to is told from their heights: what
   * they hold over the kernel's relief (none: the tile has no detail any more). Called when an
   * edit is done, while the world under the place is still as it was when the edit was made.
   */
  settle() {
    if (!this.loose.size) return;
    const g = this.model.height;
    for (const k of this.loose) {
      const t = g.tiles.get(k);
      // (let go of since: it is as its detail has it)
      if (!t) continue;
      const [tx, ty] = g.tileXY(k);
      const b = this.baseTile(tx, ty);
      const d = new Float32Array(t.length);
      let any = false;
      for (let i = 0; i < t.length; i++) {
        d[i] = t[i] - b[i];
        if (d[i] !== 0) any = true;
      }
      if (any) this.detail.set(k, d);
      else this.detail.delete(k);
      this.coarse.delete(k);
    }
    this.loose.clear();
  }

  /** (On the lattice.) What was made in the place, by tile: hand detail, lakes and biomes of its own, and what a stroke is making now. */
  private get work() {
    return [this.detail, this.loose, this.own, this.ownBiome, this.painted] as const;
  }

  /** (On the lattice.) Whether something made in the place lies in a tile: hand detail, a lake or a biome of its own. Such tiles are shown from afar too. */
  holdsWork(tx: number, ty: number): boolean {
    const k = this.model.height.key(tx, ty);
    return this.work.some((tiles) => tiles.has(k));
  }

  /** (On the lattice.) The tiles that hold something made in the place (see `holdsWork`). */
  workTiles(): [number, number][] {
    const g = this.model.height;
    return [...new Set(this.work.flatMap((tiles) => [...tiles.keys()]))].map((k) => g.tileXY(k));
  }

  /**
   * (On the lattice.) Let go of the tiles `keep` does not hold, in every layer: they are made
   * again, the same, when next asked for. A tile written to and not yet told (see `settle`: a
   * stroke may still be on it), or painted by a stroke not ended, is not let go of.
   */
  trim(keep: (tx: number, ty: number) => boolean) {
    const m = this.model;
    const NX = m.height.NX;
    for (const layer of ['height', 'biome', 'water', 'lake'] as const) m.grid(layer).forgetBut((tx, ty) => keep(tx, ty) || this.loose.has(ty * NX + tx) || this.painted.has(ty * NX + tx));
  }

  /**
   * (On the lattice.) Let go of all that is made again, the same, when next asked for: its tiles in
   * every layer (but those written to and not yet told, see `trim`) and the kernel's relief kept at
   * hand (some 24 MB a place at most). For a place not shown a while.
   */
  forget() {
    this.trim(() => false);
    this.bases.clear();
  }

  /** (On the lattice.) How many tiles of heights are held now. */
  get heldTiles(): number {
    return this.model.height.tiles.size;
  }

  /**
   * (On the lattice.) The world's ground or a river's bed changed under the place: its relief is
   * the kernel's of the new land wherever it is next asked for, with the hand detail riding on it.
   */
  private reground(paths: Record<string, PathFeature>) {
    this.settle();
    this.paths = paths;
    this.riverPieces(paths);
    this.bases.clear();
    this.model.height.forgetAll();
    this.model.lake.forgetAll();
    this.lakeReach = null;
    this.model.redraw('height', null);
    this.model.redraw('lake', null);
    this.afar?.reground(paths);
  }

  /**
   * The lattice's tile that a tile of its grid is: what the tile is kept under, so that a tile
   * kept stays where it is in the world when the place's frame is changed. (An area with a grid
   * of its own: the tile's key in that grid, as it was always kept.)
   */
  storeIndex(k: number): number {
    if (!this.sparse) return k;
    const g = this.model.height;
    const [tx, ty] = g.tileXY(k);
    const round = this.latticeRound;
    const gx = Math.round((this.rect.x * this.sx) / AREA_TS) + tx;
    return (Math.round((this.rect.y * this.sy) / AREA_TS) + ty) * round + (((gx % round) + round) % round);
  }

  /**
   * Tiles as they were kept (by `storeIndex`), by the tiles of its grid. Those that lie outside
   * its frame are left out; with `kind` (what they are) they are held as hidden work (see `beyond`).
   */
  fromStore<T extends Float32Array | Uint8Array>(tiles: Map<number, T>, kind?: 'detail' | 'lakes' | 'biomes'): Map<number, T> {
    if (!this.sparse) return tiles;
    const out = new Map<number, T>();
    for (const [index, t] of tiles) {
      const k = this.localKey(index);
      if (k >= 0) out.set(k, t);
      else if (kind) (this.beyond[kind] as Map<number, Float32Array | Uint8Array>).set(index, t);
    }
    return out;
  }

  /** Lattice tiles round the world, east to west. */
  private get latticeRound(): number {
    return Math.ceil((this.world.W * this.sx) / AREA_TS);
  }

  /** A world position in the area's cells. */
  toArea(x: number, y: number): Vec2 {
    return [this.world.geo.deltaX(this.rect.x, x) * this.sx, (y - this.rect.y) * this.sy];
  }

  /** A position in the area's cells in the world. */
  toWorld(ax: number, ay: number): Vec2 {
    return [this.rect.x + ax / this.sx, this.rect.y + ay / this.sy];
  }

  /** Whether a world position lies in the area. */
  holds(x: number, y: number): boolean {
    const [ax, ay] = this.toArea(x, y);
    // (a middle level: the place's frame, which is a part of its own)
    if (this.inner) return ax >= this.inner.x0 && ay >= this.inner.y0 && ax < this.inner.x1 && ay < this.inner.y1;
    return ax >= 0 && ay >= 0 && ax < this.nx && ay < this.ny;
  }

  /** The part of its grid that is the place's own frame, cells: all of it, but for a middle level (see `inner`). */
  get frame(): { x0: number; y0: number; x1: number; y1: number } {
    return this.inner ?? { x0: 0, y0: 0, x1: this.nx, y1: this.ny };
  }

  /** The breadth of the band at its frame's edge over which it fades into the world's land, cells (0: a share of the frame, as an area made before fades). */
  get edgeCells(): number {
    return !this.sparse ? 0 : this.owner ? Math.max(1, EDGE_CELLS / this.ratio) : EDGE_CELLS;
  }

  /** The area cells of a rect of world cells. */
  areaRect(r: CellRect): CellRect {
    const [x0, y0] = this.toArea(r.x0, r.y0);
    return { x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x0 + (r.x1 - r.x0 + 1) * this.sx), y1: Math.ceil(y0 + (r.y1 - r.y0 + 1) * this.sy) };
  }

  /** The world cells of a rect of area cells. */
  worldRect(r: CellRect): CellRect {
    const [x0, y0] = this.toWorld(r.x0, r.y0);
    const [x1, y1] = this.toWorld(r.x1 + 1, r.y1 + 1);
    return { x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1) - 1, y1: Math.ceil(y1) - 1 };
  }

  /**
   * Its base: the world's relief as the kernel makes it here (the world's heights enlarged, the
   * rivers' beds cut), over the model's whole grid. The area's heights are this base plus the hand
   * detail sculpted in it; only the detail is kept.
   */
  private base: Float32Array | null = null;

  /** The kernel's relief here, from the world as it is now. */
  private kernel(paths: Record<string, PathFeature>): Float32Array {
    const w = this.world;
    const m = this.model;
    const h = enlargeOf(this.kernelVersion, this)((ix, iy) => w.height.get(ix, iy), { x: this.rect.x, y: this.rect.y, sx: this.sx, sy: this.sy }, m.W, m.H);
    cutBeds(h, m.W, m.H, this.kernelRivers(paths));
    return h;
  }

  /** Its heights made by the kernel, with no detail of its own yet. */
  bake(paths: Record<string, PathFeature>) {
    const m = this.model;
    if (this.sparse) {
      // (nothing is made until it is looked at)
      this.paths = paths;
      this.riverPieces(paths);
      this.afar?.bake(paths);
      return;
    }
    this.base = this.kernel(paths);
    m.height.loadFull(this.base);
    m.changed('height', null);
    m.persistReset.clear();
    m.persistDirty.height.clear();
  }

  /**
   * Its heights from what was kept: the hand detail, laid over the kernel's relief of the world as it
   * is now (`whole`: tiles kept as whole heights by builds before 13 Nov 2026; their detail is what
   * they hold above the kernel's relief, and they are kept as detail from now on).
   */
  load(tiles: Map<number, Float32Array>, paths: Record<string, PathFeature>, whole = false) {
    const m = this.model;
    const g = m.height;
    if (this.sparse) {
      // (the hand detail alone is held; a tile's heights are made of it when the tile is looked at)
      this.paths = paths;
      this.riverPieces(paths);
      this.detail.clear();
      this.coarse.clear();
      for (const [k, t] of tiles) if (t.length === g.TS * g.TS) this.detail.set(k, t);
      g.forgetAll();
      this.bases.clear();
      this.fresh = false;
      // (its middle level: with no detail until it is given its own, see areaLands.open)
      this.afar?.bake(paths);
      this.tellOther(null);
      return;
    }
    this.base = this.kernel(paths);
    g.loadFull(this.base);
    const TS = g.TS;
    for (const [k, t] of tiles) {
      if (t.length !== TS * TS) continue;
      const [tx, ty] = g.tileXY(k);
      const dst = g.ensureTile(tx, ty);
      if (whole) dst.set(t);
      else
        for (let j = 0; j < TS; j++) {
          const o = (ty * TS + j) * m.W + tx * TS;
          for (let i = 0; i < TS; i++) dst[j * TS + i] = this.base[o + i] + t[j * TS + i];
        }
    }
    m.changed('height', null);
    m.persistReset.clear();
    m.persistDirty.height.clear();
    // (kept as detail from now on)
    if (whole) for (const k of g.tiles.keys()) m.persistDirty.height.add(k);
    this.fresh = false;
  }

  /** The hand detail of a tile of its grid, as it is kept: its heights less the kernel's relief. */
  detailTile(k: number): Float32Array | null {
    const g = this.model.height;
    if (this.sparse) {
      this.settle();
      return this.detail.get(k) ?? null;
    }
    const t = g.tiles.get(k);
    if (!t || !this.base) return null;
    const TS = g.TS;
    const W = this.model.W;
    const [tx, ty] = g.tileXY(k);
    const out = new Float32Array(TS * TS);
    for (let j = 0; j < TS; j++) {
      const o = (ty * TS + j) * W + tx * TS;
      for (let i = 0; i < TS; i++) out[j * TS + i] = t[j * TS + i] - this.base[o + i];
    }
    return out;
  }

  /**
   * The world (or a river) changed under the area: its base is made again, and its hand detail
   * either rides on the new land as it was (`keep`) or goes where the land changed (`reset`: wholly
   * where it changed by half a metre or more, less where by less). Returns the area's undo record.
   */
  rebase(paths: Record<string, PathFeature>, mode: 'keep' | 'reset'): TileChange | null {
    if (this.sparse) {
      // (on the lattice the hand detail rides on the new land whatever the setting: where the
      // land changed is not known tile by tile once the old land is gone)
      this.reground(paths);
      return null;
    }
    const old = this.base;
    const nb = this.kernel(paths);
    this.base = nb;
    if (!old) return null;
    const m = this.model;
    const g = m.height;
    const TS = g.TS;
    const W = m.W;
    const before = new Map<number, RasterArray | null>();
    for (const [k, t] of g.tiles) {
      const [tx, ty] = g.tileXY(k);
      // (a tile whose base did not change stays as it is)
      let moved = false;
      for (let j = 0; j < TS && !moved; j++) {
        const o = (ty * TS + j) * W + tx * TS;
        for (let i = 0; i < TS; i++)
          if (Math.abs(nb[o + i] - old[o + i]) > 1e-3) {
            moved = true;
            break;
          }
      }
      if (!moved) continue;
      before.set(k, t.slice());
      for (let j = 0; j < TS; j++) {
        const o = (ty * TS + j) * W + tx * TS;
        for (let i = 0; i < TS; i++) {
          const li = j * TS + i;
          let d = t[li] - old[o + i];
          if (mode === 'reset') d *= 1 - Math.min(1, Math.abs(nb[o + i] - old[o + i]) / 0.5);
          t[li] = nb[o + i] + d;
        }
      }
      m.persistDirty.height.add(k);
    }
    if (!before.size) return null;
    const after = new Map<number, RasterArray | null>();
    for (const k of before.keys()) after.set(k, g.tiles.get(k)!.slice());
    m.changed('height', null);
    return { layer: 'height', before, after };
  }

  /** Its base made again from the world as it is (after an undo restored the world and the area). */
  resetBase(paths: Record<string, PathFeature>) {
    if (this.sparse) this.reground(paths);
    else this.base = this.kernel(paths);
  }

  /**
   * How much of a brush's stroke reaches a cell of the area (0 … 1): all of it inside, less over a
   * band at its edge, none at the edge, so the hand detail meets the world's land without a seam.
   */
  edgeWeight(ax: number, ay: number): number {
    // (on the lattice a band of the same breadth whatever the place's size: a place of ten km is not faded over hundreds of metres)
    const band = this.sparse ? this.edgeCells : Math.max(8, Math.max(this.nx, this.ny) * 0.04);
    const f = this.frame;
    const d = Math.min(ax - f.x0, ay - f.y0, f.x1 - ax, f.y1 - ay);
    const t = Math.min(1, Math.max(0, d / band));
    return t * t * (3 - 2 * t);
  }

  /** The world's river lines last cut for the area, and the pieces cut from them (kept while the rivers stay as they are). */
  private riverCache: { src: PathFeature[]; water: { x: number; y: number; open: boolean }[]; field: Record<string, PathFeature>; kernel: AreaRiver[]; wide: KernelRiver[] } | null = null;

  /**
   * The rivers over the area: each river's line and widths as the map draws them (worked out in the
   * world, at a fixed step), cut to the stretches over the area and laid on its grid. Only the
   * stretches over it: a river hundreds of km long is a few km of line here.
   */
  private riverPieces(paths: Record<string, PathFeature>): { field: Record<string, PathFeature>; kernel: AreaRiver[]; wide: KernelRiver[] } {
    const geo = this.world.geo;
    const r = this.rect;
    // the rivers that come near, with the rivers they flow into (their joins and widths need them)
    const near: Record<string, PathFeature> = {};
    const keep = (p: PathFeature) => {
      if (near[p.id]) return;
      near[p.id] = p;
      if (p.outlet?.kind === 'path' && paths[p.outlet.id]) keep(paths[p.outlet.id]);
    };
    const touching: PathFeature[] = [];
    for (const p of Object.values(paths)) {
      if (p.kind !== 'river' || p.points.length < 2) continue;
      const m = p.width * 2 + 1;
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const [x, y] of p.points) {
        const dx = geo.deltaX(r.x, x);
        x0 = Math.min(x0, dx);
        x1 = Math.max(x1, dx);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      if (x1 < -m || x0 > r.w + m || y1 < r.y - m || y0 > r.y + r.h + m) continue;
      touching.push(p);
      keep(p);
    }
    const src = Object.values(near);
    const c = this.riverCache;
    if (c && c.src.length === src.length && c.src.every((p, i) => p === src[i]) && c.water.every(({ x, y, open }) => isOpenWater(this.world, x, y) === open)) return c;
    // Terrain affects a river's shape only where its mouth actually samples water.
    const water: { x: number; y: number; open: boolean }[] = [];
    const wet = (x: number, y: number) => {
      const open = isOpenWater(this.world, x, y);
      water.push({ x, y, open });
      return open;
    };
    const net = riverNet(near);
    const field: Record<string, PathFeature> = {};
    const kernel: AreaRiver[] = [];
    const wide: KernelRiver[] = [];
    // Rerunning a source removes and reinserts its paths. Keep piece order stable.
    touching.sort((a, b) => a.id.localeCompare(b.id));
    for (const p of touching) {
      // (a fixed step in the world's cells: where a river runs does not depend on the area)
      const step = sectionStep(p);
      const shape = riverShape(p, near, net, step, p.outlet?.kind === 'water', wet);
      if (!shape) continue;
      const n = shape.hw.length;
      let maxHw = 0;
      for (let i = 0; i < n; i++) maxHw = Math.max(maxHw, shape.hw[i]);
      const m = maxHw + 2 / Math.min(this.sx, this.sy) + step;
      // the stretches over the area (with a point past each end)
      let run: number[] = [];
      const runs: number[][] = [];
      for (let i = 0; i < n; i++) {
        const dx = geo.deltaX(r.x, shape.pts[i * 2]);
        const y = shape.pts[i * 2 + 1];
        if (dx >= -m && dx <= r.w + m && y >= r.y - m && y <= r.y + r.h + m) run.push(i);
        else if (run.length) {
          runs.push(run);
          run = [];
        }
      }
      if (run.length) runs.push(run);
      runs.forEach((idx, k) => {
        const first = Math.max(0, idx[0] - 1);
        const last = Math.min(n - 1, idx[idx.length - 1] + 1);
        const points: [number, number][] = [];
        const widths: number[] = [];
        const along: number[] = [];
        // (points no closer than a quarter of the river's width, in the world's terms: a wide river's
        // bed is not cut over the same cells again and again)
        let lx = NaN;
        let ly = NaN;
        for (let i = first; i <= last; i++) {
          const x = shape.pts[i * 2];
          const y = shape.pts[i * 2 + 1];
          if (i !== last && i !== first && Math.hypot(geo.deltaX(lx, x), y - ly) < Math.max(step * 0.99, shape.hw[i] / 2)) continue;
          lx = x;
          ly = y;
          points.push(this.toArea(x, y));
          widths.push(shape.hw[i] * 2 * this.sx);
          along.push(Math.min(1, i / Math.max(1, shape.end)));
        }
        if (points.length < 2) return;
        const old = c?.kernel[kernel.length];
        const same = old && old.id === p.id && sameValues(old.along, along) && samePoints(old.points, points) && sameValues(old.widths, widths);
        const piece = same ? old : { id: p.id, along, points, widths, cellM: this.cellKm * 1000 };
        kernel.push(piece);
        const wMax = Math.max(...widths);
        // (a place on the lattice draws its rivers by the world's own field, as the world does: see
        // AreaTerrainLayer. It keeps only their beds, cut in its relief)
        if (this.sparse) return;
        if (wMax > FIELD_MAX_CELLS) {
          wide.push(piece);
          return;
        }
        // drawn as water by the field: its widths along it given as the water it carries (width ∝ flow^0.4)
        const id = `${p.id}#${k}`;
        field[id] = {
          ...p,
          id,
          points,
          width: wMax,
          taper: false,
          widenBelowTributaries: undefined,
          outlet: undefined,
          source: undefined,
          flow: widths.map((w) => (w / wMax) ** 2.5),
        };
        const previous = c?.field[id];
        if (previous && sameFieldRiver(previous, field[id])) field[id] = previous;
      });
    }
    // A rerun may replace world paths while leaving their clipped pieces identical.
    // Preserve the field map too: syncRivers uses it to avoid rebuilding the area's base.
    const same = c && kernel.length === c.kernel.length && kernel.every((p, i) => p === c.kernel[i]) &&
      wide.length === c.wide.length && wide.every((p, i) => p === c.wide[i]) &&
      Object.keys(field).length === Object.keys(c.field).length && Object.entries(field).every(([id, p]) => p === c.field[id]);
    this.riverCache = same ? { ...c, src, water } : { src, water, field, kernel, wide };
    return this.riverCache;
  }

  /** The rivers as the kernel cuts their beds. */
  private kernelRivers(paths: Record<string, PathFeature>): KernelRiver[] {
    return this.riverPieces(paths).kernel;
  }

  get channels(): readonly AreaRiver[] {
    return this.pieces().kernel;
  }

  /** Sample the whole place without asking for all its metre tiles. The two levels of hand
   * work are offsets from the same kernel. Channel beds are cut on the water grid afterwards. */
  waterGround(w: number, h: number) {
    const frame = { ...this.rect, sx: w / this.rect.w, sy: h / this.rect.h };
    const ground = enlargeOf(this.kernelVersion, this)((x, y) => this.world.height.get(x, y), frame, w, h);
    const unedited = ground.slice();
    const dx = this.nx / w, dy = this.ny / h;
    const mid = this.middle;
    if (mid?.inner) {
      const offset = enlarge((x, y) => mid.liveDetail(x, y), { x: mid.inner.x0, y: mid.inner.y0, sx: MIDDLE_RATIO / dx, sy: MIDDLE_RATIO / dy }, w, h);
      for (let k = 0; k < ground.length; k++) ground[k] += offset[k];
    }
    const water = new Float32Array(w * h);
    const g = this.model.height;
    for (let j = 0; j < h; j++) {
      const y = Math.floor((j + 0.5) * dy);
      for (let i = 0; i < w; i++) {
        const x = Math.floor((i + 0.5) * dx), k = j * w + i;
        if (this.sparse) ground[k] += this.liveDetail(x, y);
        else if (this.base) ground[k] += g.get(x, y) - this.base[y * g.W + x];
        const own = this.own.get(g.key(Math.floor(x / g.TS), Math.floor(y / g.TS)));
        const v = own?.[(y % g.TS) * g.TS + x % g.TS] ?? NO_WATER;
        water[k] = v !== NO_WATER ? v : this.world.lake.get(Math.floor(this.rect.x + x / this.sx), Math.floor(this.rect.y + y / this.sy));
      }
    }
    return { ground, water, unedited };
  }

  /** Its rivers drawn again from the world's lines (nothing to do while they stay as they were). */
  syncRivers(paths: Record<string, PathFeature>, standWater = true): CellRect | null {
    if (this.sparse) {
      const was = this.riverCache?.kernel;
      this.paths = paths;
      const { kernel } = this.riverPieces(paths);
      this.afar?.syncRivers(paths, standWater);
      if (kernel === was) return null;
      // (the rivers over the place changed: their beds and their water are made again where looked at)
      this.reground(paths);
      return { x0: 0, y0: 0, x1: this.model.W - 1, y1: this.model.H - 1 };
    }
    const { field } = this.riverPieces(paths);
    if (field === this.drawnField) return null;
    // (the rivers over the area changed)
    this.drawnField = field;
    // (the wide rivers' water stands in the lakes' layer: taken from the world again, with theirs)
    if (standWater) this.deriveLayer('lake', null);
    return this.rivers.sync(field);
  }

  /**
   * The water of rivers too wide for the field, standing in their beds: on each cell of a bed, a level
   * a tenth of the bed's depth below its banks (the bottom at the middle of the bed there, plus nine
   * tenths of its depth). The terrain shader draws water where the ground is below it, as a lake's.
   */
  private standWideRivers() {
    const g = this.model.lake;
    this.standRivers(0, 0, g.W - 1, g.H - 1, (x, y, level) => {
      const tx = (x / g.TS) | 0;
      const ty = (y / g.TS) | 0;
      const tile = g.ensureTile(tx, ty);
      const li = (y - ty * g.TS) * g.TS + (x - tx * g.TS);
      const cur = tile[li];
      if (cur === NO_WATER || level > cur) tile[li] = level;
    });
  }

  /** The broad rivers' standing water (see standWideRivers) over a window of the grid's cells, both ends within it: `put` is given each cell of a bed and the water's level there. */
  private standRivers(cx0: number, cy0: number, cx1: number, cy1: number, put: (x: number, y: number, level: number) => void) {
    const wide = this.riverCache?.wide;
    if (!wide?.length) return;
    const h = this.model.height;
    for (const r of wide) {
      const pts = r.points;
      for (let s = 1; s < pts.length; s++) {
        const [ax, ay] = pts[s - 1];
        const [bx, by] = pts[s];
        const wa = r.widths[s - 1];
        const wb = r.widths[s];
        const hw = Math.max(wa, wb) / 2;
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const x0 = Math.max(cx0, Math.floor(Math.min(ax, bx) - hw - 1));
        const x1 = Math.min(cx1, Math.ceil(Math.max(ax, bx) + hw + 1));
        const y0 = Math.max(cy0, Math.floor(Math.min(ay, by) - hw - 1));
        const y1 = Math.min(cy1, Math.ceil(Math.max(ay, by) + hw + 1));
        if (x0 > x1 || y0 > y1) continue;
        // the level at the stretch's ends (between them it runs straight)
        const la = h.sample(ax, ay) + 0.9 * bedDepthM(wa * r.cellM);
        const lb = h.sample(bx, by) + 0.9 * bedDepthM(wb * r.cellM);
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const px = x + 0.5 - ax;
            const py = y + 0.5 - ay;
            let t = len2 > 0 ? (px * dx + py * dy) / len2 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const ex = px - t * dx;
            const ey = py - t * dy;
            const half = (wa + (wb - wa) * t) / 2;
            if (half <= 0 || ex * ex + ey * ey >= half * half) continue;
            put(x, y, la + (lb - la) * t);
          }
      }
    }
  }

  /** The area's broad rivers, which stand in their beds as water (see standWideRivers); another list when they change. */
  get wideRivers(): unknown {
    return this.riverCache?.wide ?? null;
  }

  /**
   * Which way the water of the area's broad rivers runs, as a picture over the area's whole frame,
   * `size` points a side, four bytes a point: the way the nearest broad river runs there (x and y,
   * each about 128); how far the place is from that river's middle line, in half breadths of the
   * river (255: two and a half of them); and the river's half breadth there, in steps of 2 m
   * (nothing: no broad river near). The map's shader draws the current by it: such water is in
   * the lakes' layer, which tells neither a way nor how far a bank is but close by the shore.
   * Null: the area has no broad river. `box`: the picture lies over that part of the grid alone
   * (its corner and size, cells): a place of kilometres is told of where it is looked at, as
   * finely as a small one.
   */
  flowField(size: number, box: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: this.nx, h: this.ny }): Uint8Array | null {
    const wide = this.riverCache?.wide;
    if (!wide?.length) return null;
    const out = new Uint8Array(size * size * 4);
    const best = new Float32Array(size * size).fill(Infinity);
    const sx = box.w / size;
    const sy = box.h / size;
    let any = false;
    for (const r of wide) {
      const pts = r.points;
      for (let s = 1; s < pts.length; s++) {
        const [ax, ay] = pts[s - 1];
        const [bx, by] = pts[s];
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        if (len2 <= 0) continue;
        const len = Math.sqrt(len2);
        const wa = r.widths[s - 1];
        const wb = r.widths[s];
        // (asked within the river's breadth and as much again, and a couple of the picture's points more)
        const reach = Math.max(wa, wb) + 2 * Math.max(sx, sy);
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - box.x) / sx));
        const i1 = Math.min(size - 1, Math.ceil((Math.max(ax, bx) + reach - box.x) / sx));
        const j0 = Math.max(0, Math.floor((Math.min(ay, by) - reach - box.y) / sy));
        const j1 = Math.min(size - 1, Math.ceil((Math.max(ay, by) + reach - box.y) / sy));
        if (i0 <= i1 && j0 <= j1) any = true;
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const px = box.x + (i + 0.5) * sx - ax;
            const py = box.y + (j + 0.5) * sy - ay;
            let t = (px * dx + py * dy) / len2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const d = Math.hypot(px - t * dx, py - t * dy);
            const half = (wa + (wb - wa) * t) / 2;
            // (how far past the river's own half breadth, in half breadths: the nearest river's way is kept)
            const far = d / Math.max(half, 1e-6);
            const k = j * size + i;
            if (far >= best[k]) continue;
            best[k] = far;
            out[k * 4] = Math.round(128 + 127 * (dx / len));
            out[k * 4 + 1] = Math.round(128 + 127 * (dy / len));
            out[k * 4 + 2] = Math.round(255 * Math.min(1, far / 2.5));
            out[k * 4 + 3] = Math.max(1, Math.min(255, Math.round((half * r.cellM) / 2)));
          }
      }
    }
    return any ? out : null;
  }

  /** The pieces of rivers the field holds now. */
  private drawnField: Record<string, PathFeature> | null = null;

  /**
   * Its biomes, lakes and painted water taken from the world again (in a rect of world cells, or
   * all): its biomes and painted water are the world's, as they are not painted finer than the
   * world's grid; its lakes are the world's with shores along its own ground.
   */
  derive(rect: CellRect | null = null) {
    const ar = rect ? this.areaRect(rect) : null;
    for (const layer of ['biome', 'lake', 'water'] as const) this.deriveLayer(layer, ar);
  }

  /**
   * The world's lakes on the area's grid: their water stands where the area's own ground lies
   * under their level (see areaLakes.ts), so a lake's shore in the area follows the area's relief.
   * The whole layer is made again each time: it goes by the ground, which is the area's own.
   */
  private deriveLakes() {
    const m = this.model;
    const g = m.lake;
    const h = m.height;
    const wl = this.world.lake;
    const TS = g.TS;
    g.tiles.clear();
    lakesOverArea(
      { x: this.rect.x, y: this.rect.y, sx: this.sx, sy: this.sy },
      m.W,
      m.H,
      (i, j) => h.get(i, j),
      (cx, cy) => {
        if (cy < 0 || cy >= wl.H || (!wl.wrap && (cx < 0 || cx >= wl.W))) return NO_WATER;
        const v = wl.get(cx, cy);
        return isLake(v) ? v : NO_WATER;
      },
      (i, j, level) => {
        const tx = (i / TS) | 0;
        const ty = (j / TS) | 0;
        g.ensureTile(tx, ty)[(j - ty * TS) * TS + (i - tx * TS)] = level;
      },
    );
    // the world's marks of dry land (see DRY_LAND), on the area's cells under them, and under the
    // cells beside them that are no sea: the area's own ground may cross the sea's level a little
    // off where the world's cells do, and no sea stands in a dry lowland's rim
    const sx = this.sx;
    const sy = this.sy;
    for (let cy = Math.floor(this.rect.y) - 1; cy <= Math.floor(this.rect.y + this.rect.h) + 1; cy++)
      for (let cx = Math.floor(this.rect.x) - 1; cx <= Math.floor(this.rect.x + this.rect.w) + 1; cx++) {
        if (cy < 0 || cy >= wl.H || (!wl.wrap && (cx < 0 || cx >= wl.W))) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) near = wl.get(cx + dx, Math.min(wl.H - 1, Math.max(0, cy + dy))) === DRY_LAND;
        if (!near || this.world.seaAt(cx, cy)) continue;
        const i0 = Math.max(0, Math.floor((cx - this.rect.x) * sx));
        const i1 = Math.min(m.W - 1, Math.ceil((cx + 1 - this.rect.x) * sx) - 1);
        const j0 = Math.max(0, Math.floor((cy - this.rect.y) * sy));
        const j1 = Math.min(m.H - 1, Math.ceil((cy + 1 - this.rect.y) * sy) - 1);
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const tx = (i / TS) | 0;
            const ty = (j / TS) | 0;
            const t = g.ensureTile(tx, ty);
            const o = (j - ty * TS) * TS + (i - tx * TS);
            if (t[o] === NO_WATER) t[o] = DRY_LAND;
          }
      }
    // (its own lakes and marks over them)
    for (const [k, t] of this.own) {
      const [tx, ty] = g.tileXY(k);
      const dst = g.ensureTile(tx, ty);
      for (let i = 0; i < t.length; i++) if (t[i] !== NO_WATER) dst[i] = t[i];
    }
  }

  /**
   * (On the lattice.) A tile of the lakes' layer, made when asked for: as `deriveLakes` makes the
   * whole layer, over the tile alone. The world's lakes stand where the place's own ground lies
   * under their level, joined to the lake within the tile and a tile about it (water reaches no
   * farther from a lake's own cells than a cell of the world, which a tile is or is more than);
   * the world's marks of dry land; the rivers' water standing in their beds; and over them the
   * lakes and marks made in the place itself. Null: the tile holds no water and no mark.
   */
  private lakeTile(tx: number, ty: number): Float32Array | null {
    const m = this.model;
    const g = m.lake;
    const h = m.height;
    const wl = this.world.lake;
    const TS = g.TS;
    const i0 = tx * TS;
    const j0 = ty * TS;
    const out = new Float32Array(TS * TS).fill(NO_WATER);
    let any = false;
    const a0 = Math.max(0, i0 - TS);
    const b0 = Math.max(0, j0 - TS);
    const a1 = Math.min(m.W, i0 + 2 * TS);
    const b1 = Math.min(m.H, j0 + 2 * TS);
    lakesOverArea(
      { x: this.rect.x + a0 / this.sx, y: this.rect.y + b0 / this.sy, sx: this.sx, sy: this.sy },
      a1 - a0,
      b1 - b0,
      (i, j) => h.get(a0 + i, b0 + j),
      (cx, cy) => {
        if (cy < 0 || cy >= wl.H || (!wl.wrap && (cx < 0 || cx >= wl.W))) return NO_WATER;
        const v = wl.get(cx, cy);
        return isLake(v) ? v : NO_WATER;
      },
      (i, j, level) => {
        const x = a0 + i - i0;
        const y = b0 + j - j0;
        if (x < 0 || y < 0 || x >= TS || y >= TS) return;
        out[y * TS + x] = level;
        any = true;
      },
    );
    // (the world's marks of dry land, as in deriveLakes)
    const sx = this.sx;
    const sy = this.sy;
    for (let cy = Math.floor(this.rect.y + j0 / sy) - 1; cy <= Math.floor(this.rect.y + (j0 + TS) / sy) + 1; cy++)
      for (let cx = Math.floor(this.rect.x + i0 / sx) - 1; cx <= Math.floor(this.rect.x + (i0 + TS) / sx) + 1; cx++) {
        if (cy < 0 || cy >= wl.H || (!wl.wrap && (cx < 0 || cx >= wl.W))) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) near = wl.get(cx + dx, Math.min(wl.H - 1, Math.max(0, cy + dy))) === DRY_LAND;
        if (!near || this.world.seaAt(cx, cy)) continue;
        const x0 = Math.max(i0, Math.floor((cx - this.rect.x) * sx));
        const x1 = Math.min(i0 + TS - 1, Math.ceil((cx + 1 - this.rect.x) * sx) - 1);
        const y0 = Math.max(j0, Math.floor((cy - this.rect.y) * sy));
        const y1 = Math.min(j0 + TS - 1, Math.ceil((cy + 1 - this.rect.y) * sy) - 1);
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const o = (y - j0) * TS + (x - i0);
            if (out[o] === NO_WATER) {
              out[o] = DRY_LAND;
              any = true;
            }
          }
      }
    this.standRivers(i0, j0, i0 + TS - 1, j0 + TS - 1, (x, y, level) => {
      const o = (y - j0) * TS + (x - i0);
      const cur = out[o];
      if (cur === NO_WATER || level > cur) out[o] = level;
      any = true;
    });
    const own = this.own.get(g.key(tx, ty));
    if (own)
      for (let i = 0; i < own.length; i++)
        if (own[i] !== NO_WATER) {
          out[i] = own[i];
          any = true;
        }
    // (a middle level: the lakes made in the place, which are the fine level's)
    if (this.owner?.lakesOverMiddle(tx, ty, out)) any = true;
    return any ? out : null;
  }

  /** Called when its own lakes change: what the world keeps of them (see AreaLake in the model) is made again. */
  onLakes: (() => void) | null = null;

  /** The cells of its grid that hold water of a lake made in it, with the lake's level there. */
  ownLakeLevels(): Map<number, number> {
    const g = this.model.lake;
    const TS = g.TS;
    const W = this.model.W;
    const out = new Map<number, number>();
    for (const [k, t] of this.own) {
      const [tx, ty] = g.tileXY(k);
      for (let o = 0; o < t.length; o++) if (isLake(t[o])) out.set((ty * TS + ((o / TS) | 0)) * W + tx * TS + (o % TS), t[o]);
    }
    return out;
  }

  /** Whether a lake made in the area itself has water on a cell of its grid. */
  ownLakeAt(ax: number, ay: number): boolean {
    const g = this.model.lake;
    const i = Math.floor(ax);
    const j = Math.floor(ay);
    if (i < 0 || j < 0 || i >= g.W || j >= g.H) return false;
    const tx = (i / g.TS) | 0;
    const ty = (j / g.TS) | 0;
    const t = this.own.get(g.key(tx, ty));
    return !!t && isLake(t[(j - ty * g.TS) * g.TS + (i - tx * g.TS)]);
  }

  /** Its own lakes as they were kept (see areaTiles). */
  loadLakes(tiles: Map<number, Float32Array>) {
    const n = this.model.lake.TS ** 2;
    this.own.clear();
    for (const [k, t] of tiles) if (t.length === n) this.own.set(k, t);
    this.lakesDirty.clear();
    this.afar?.deriveLayer('lake', null);
    this.onLakes?.();
  }

  /** A tile of its own lakes, to be kept (null: it holds none). */
  ownLakeTile(k: number): Float32Array | null {
    return this.own.get(k) ?? null;
  }

  /**
   * An edit of the lakes made on the area's model (a hollow filled, a lake drained or set to
   * another level: `change`, already applied) becomes the area's own: what the edit changed, cell
   * by cell, is taken into its own lakes. Returns the own lakes' tiles before and after, for the
   * history; null if the edit changed nothing.
   */
  adoptLakes(change: TileChange): OwnLakes | null {
    if (change.layer !== 'lake') return null;
    const n = this.model.lake.TS ** 2;
    const before = new Map<number, Float32Array | null>();
    const after = new Map<number, Float32Array | null>();
    for (const [k, a] of change.after) {
      const b = change.before.get(k) ?? null;
      const was = this.own.get(k) ?? null;
      const now = was ? was.slice() : new Float32Array(n).fill(NO_WATER);
      let differs = false;
      let any = false;
      for (let i = 0; i < n; i++) {
        const av = a ? a[i] : NO_WATER;
        if (av !== (b ? b[i] : NO_WATER)) {
          // (a lake's level, or the mark of dry land under the sea's level)
          now[i] = isLake(av) || av === DRY_LAND ? av : NO_WATER;
          differs = true;
        }
        if (now[i] !== NO_WATER) any = true;
      }
      if (!differs) continue;
      before.set(k, was);
      after.set(k, any ? now : null);
    }
    if (!after.size) return null;
    this.setOwnLakes(after);
    return { before, after };
  }

  /**
   * Its own lakes after an edit of its ground (`change`, a height change already applied): as the
   * world's lakes follow the world's ground (see lakesFollowGround), water keeps its level, fills
   * ground lowered beside it, leaves ground raised above it, and drops where a way out was opened.
   * Returns its own lakes' tiles before and after, for the edit's step of the history; null if
   * they did not change. Either way the area's lakes are left made again by its new ground.
   */
  ownLakesFollow(change: TileChange): OwnLakes | null {
    if (change.layer !== 'height') return null;
    // (ground changed far from every lake changes none of them: most strokes of a brush)
    const where = changeBounds(this.model, change);
    // (on the lattice: the water about the ground that changed, a river's in its bed too, is made again where looked at)
    if (this.sparse && where) this.deriveLayer('lake', { x0: where.x0 - AREA_TS, y0: where.y0 - AREA_TS, x1: where.x1 + AREA_TS, y1: where.y1 + AREA_TS });
    if (!where || !this.nearLakes(where)) return null;
    if (!this.own.size) {
      // (none of its own: the world's lakes over it, by its new ground)
      this.deriveLayer('lake', null);
      return null;
    }
    // (worked out on its own lakes alone: the world's lakes over the area go by its ground as it is)
    const g = this.model.lake;
    const source = g.source;
    g.source = null;
    g.forgetAll();
    for (const [k, t] of this.own) {
      const [tx, ty] = g.tileXY(k);
      g.ensureTile(tx, ty).set(t);
    }
    const followed = lakesFollowGround(this.model, change);
    g.source = source;
    const out = followed ? this.adoptLakes(followed) : null;
    if (!out) this.deriveLayer('lake', null);
    return out;
  }

  /**
   * Where lakes are or may come to be, in the area's cells: about the world's lakes over the area
   * (as far as their water may stand: see areaLakes.ts), and about its own. Null: nowhere.
   */
  private lakeReach: CellRect[] | null = null;

  /** Whether a rect of the area's cells comes near a lake, or near where one may come to be. */
  private nearLakes(r: CellRect): boolean {
    if (!this.lakeReach) {
      const out: CellRect[] = [];
      const g = this.model.lake;
      // the world's lakes: their cells under the area, and a cell of the world more on every side
      const wl = this.world.lake;
      let box: CellRect | null = null;
      for (let cy = Math.floor(this.rect.y) - 1; cy <= Math.floor(this.rect.y + this.rect.h) + 1; cy++)
        for (let cx = Math.floor(this.rect.x) - 1; cx <= Math.floor(this.rect.x + this.rect.w) + 1; cx++) {
          if (cy < 0 || cy >= wl.H || (!wl.wrap && (cx < 0 || cx >= wl.W)) || !isLake(wl.get(cx, cy))) continue;
          box = box ? { x0: Math.min(box.x0, cx), y0: Math.min(box.y0, cy), x1: Math.max(box.x1, cx), y1: Math.max(box.y1, cy) } : { x0: cx, y0: cy, x1: cx, y1: cy };
        }
      if (box) out.push(this.areaRect({ x0: box.x0 - 1, y0: box.y0 - 1, x1: box.x1 + 1, y1: box.y1 + 1 }));
      // its own: the tiles that hold them, and a few cells more
      const TS = g.TS;
      for (const k of this.own.keys()) {
        const [tx, ty] = g.tileXY(k);
        out.push({ x0: tx * TS - 4, y0: ty * TS - 4, x1: tx * TS + TS + 3, y1: ty * TS + TS + 3 });
      }
      this.lakeReach = out;
    }
    return this.lakeReach.some((b) => r.x1 >= b.x0 && r.x0 <= b.x1 && r.y1 >= b.y0 && r.y0 <= b.y1);
  }

  /** Put tiles of its own lakes (null: none in that tile), and draw the lakes again. */
  setOwnLakes(tiles: Map<number, Float32Array | null>) {
    for (const [k, t] of tiles) {
      if (t) this.own.set(k, t);
      else this.own.delete(k);
      this.lakesDirty.add(k);
    }
    this.deriveLayer('lake', null);
    this.afar?.deriveLayer('lake', null);
    this.onLakes?.();
  }

  /** Its own biomes as they were kept (see areaTiles); they are laid over the world's when the area's layers are next taken from the world (see derive). */
  loadBiomes(tiles: Map<number, Uint8Array>) {
    const g = this.model.biome;
    const n = g.TS ** 2 * (g.channels + 1);
    this.ownBiome.clear();
    this.painted.clear();
    for (const [k, t] of tiles) if (t.length === n) this.ownBiome.set(k, t);
    this.biomesDirty.clear();
    this.afar?.deriveLayer('biome', null);
  }

  /** A tile of its own biomes, to be kept (null: it holds none). */
  ownBiomeTile(k: number): Uint8Array | null {
    return this.ownBiome.get(k) ?? null;
  }

  /** Whether any biome was painted in the area itself. */
  get hasOwnBiomes() {
    return this.ownBiome.size > 0;
  }

  /**
   * A stroke of a biome brush on the area's model (`change`, already applied) becomes the area's
   * own: the cells it changed are its own from now on, holding what the stroke left in them.
   * Returns the own biomes' tiles before and after, for the history; null if it changed nothing.
   */
  adoptBiomes(change: TileChange): OwnBiomes | null {
    if (change.layer !== 'biome') return null;
    const g = this.model.biome;
    const C = g.channels;
    const cells = g.TS ** 2;
    const before = new Map<number, Uint8Array | null>();
    const after = new Map<number, Uint8Array | null>();
    // (the stroke is ended)
    this.painted.clear();
    for (const [k, a] of change.after) {
      const b = change.before.get(k) ?? null;
      const was = this.ownBiome.get(k) ?? null;
      const now = was ? was.slice() : new Uint8Array(cells * (C + 1));
      let differs = false;
      for (let i = 0; i < cells; i++) {
        let changed = false;
        for (let c = 0; c < C && !changed; c++) changed = (a ? a[i * C + c] : 0) !== (b ? b[i * C + c] : 0);
        if (!changed) continue;
        for (let c = 0; c < C; c++) now[i * (C + 1) + c] = a ? a[i * C + c] : 0;
        now[i * (C + 1) + C] = 1;
        differs = true;
      }
      if (!differs) continue;
      before.set(k, was);
      after.set(k, now);
    }
    if (!after.size) return null;
    for (const [k, t] of after) {
      this.ownBiome.set(k, t!);
      this.biomesDirty.add(k);
    }
    this.biomesToAfar(after.keys());
    return { before, after };
  }

  /** Put tiles of its own biomes (null: none in that tile), and draw the biomes again. */
  setOwnBiomes(tiles: Map<number, Uint8Array | null>) {
    for (const [k, t] of tiles) {
      if (t) this.ownBiome.set(k, t);
      else this.ownBiome.delete(k);
      this.biomesDirty.add(k);
    }
    this.painted.clear();
    this.deriveLayer('biome', null);
    this.biomesToAfar(tiles.keys());
  }

  /** The lakes made again after the area's own ground changed (their shores go by it). */
  lakesFollowGround() {
    this.deriveLayer('lake', null);
  }

  private deriveLayer(layer: Extract<RasterLayer, 'biome' | 'lake' | 'water'>, ar: CellRect | null) {
    if (this.sparse) {
      // (on the lattice a layer is made tile by tile when asked for: its tiles there are let go of,
      // and what shows them is told to ask again)
      const g = this.model.grid(layer);
      if (layer === 'lake') this.lakeReach = null;
      if (!ar) g.forgetAll();
      else {
        const span = g.TS * g.scale;
        g.forgetBut((tx, ty) => tx * span > ar.x1 + g.scale || tx * span + span < ar.x0 - g.scale || ty * span > ar.y1 + g.scale || ty * span + span < ar.y0 - g.scale);
      }
      this.model.redraw(layer, ar);
      return;
    }
    if (layer === 'lake') {
      // (the world's lakes or its own may have changed: where lakes may be is found again when asked)
      this.lakeReach = null;
      // (made again whole, and told of only where it came out otherwise than it was: the lakes are
      // made again after every stroke of a brush in the area, and mostly come out the same)
      const g = this.model.lake;
      const was = new Map(g.tiles);
      this.deriveLakes();
      this.standWideRivers();
      const TS = g.TS;
      let rect: CellRect | null = null;
      for (const k of new Set([...was.keys(), ...g.tiles.keys()])) {
        const a = was.get(k);
        const b = g.tiles.get(k);
        let same = true;
        for (let i = 0; i < TS * TS && same; i++) same = (a ? a[i] : NO_WATER) === (b ? b[i] : NO_WATER);
        if (same) continue;
        const [tx, ty] = g.tileXY(k);
        const x0 = tx * TS;
        const y0 = ty * TS;
        rect = rect ? { x0: Math.min(rect.x0, x0), y0: Math.min(rect.y0, y0), x1: Math.max(rect.x1, x0 + TS - 1), y1: Math.max(rect.y1, y0 + TS - 1) } : { x0, y0, x1: x0 + TS - 1, y1: y0 + TS - 1 };
      }
      if (rect) this.model.changed('lake', rect);
      this.model.persistReset.delete('lake');
      this.model.persistDirty.lake.clear();
      return;
    }
    const dst = this.model.grid(layer);
    const ds = dst.scale;
    const span = dst.TS * ds;
    let changed = false;
    for (let ty = 0; ty < dst.NY; ty++)
      for (let tx = 0; tx < dst.NX; tx++) {
        const ax0 = tx * span;
        const ay0 = ty * span;
        if (ar && (ax0 > ar.x1 + ds || ax0 + span < ar.x0 - ds || ay0 > ar.y1 + ds || ay0 + span < ar.y0 - ds)) continue;
        const key = dst.key(tx, ty);
        const t = this.deriveTile(layer, tx, ty);
        // (a tile under which the world has none of this layer, and the area none of its own, stays empty)
        if (!t) {
          if (dst.tiles.delete(key)) changed = true;
          continue;
        }
        dst.tiles.set(key, t);
        changed = true;
      }
    if (changed) this.model.changed(layer, null);
    this.model.persistReset.delete(layer);
    this.model.persistDirty[layer].clear();
  }

  /**
   * A tile of the area's biomes or painted water: the world's there, blended between the world's
   * cells, and (the biomes) those painted in the area itself laid over them. Null: the world has
   * none of the layer about the tile, and the area none of its own.
   */
  private deriveTile(layer: 'biome' | 'water', tx: number, ty: number): RasterArray | null {
    const src = this.world.grid(layer);
    const dst = this.model.grid(layer);
    const ws = src.scale;
    const ds = dst.scale;
    const C = dst.channels;
    const TS = dst.TS;
    const span = TS * ds;
    const ax0 = tx * span;
    const ay0 = ty * span;
    const [wx0, wy0] = this.toWorld(ax0, ay0);
    const [wx1, wy1] = this.toWorld(ax0 + span, ay0 + span);
    // (the biomes painted in the area itself, over the world's)
    const own = layer === 'biome' ? this.ownBiome.get(dst.key(tx, ty)) : undefined;
    // (a middle level: the biomes painted in the place, which are the fine level's)
    const fine = layer === 'biome' && !!this.owner?.biomesUnderMiddle(tx, ty);
    if (!own && !fine) {
      // whether the world has anything of this layer around the tile
      const st = src.TS * ws;
      let has = false;
      for (let sty = Math.max(0, Math.floor((wy0 - 2) / st)); sty <= Math.min(src.NY - 1, Math.floor((wy1 + 2) / st)) && !has; sty++)
        for (let stx = Math.floor((wx0 - 2) / st); stx <= Math.floor((wx1 + 2) / st) && !has; stx++) {
          if (!src.wrap && (stx < 0 || stx >= src.NX)) continue;
          has = src.tiles.has(src.key(src.wrapTileX(stx), sty));
        }
      if (!has) return null;
    }
    const t = dst.newTileData();
    // (biomes and water blend between the world's cells, as TileGrid.sample blends them: each
    // column's and row's two cells of the world's grid and its place between them are worked out
    // once, and the world's cells the tile lies over are read once: they are few, and the tile's
    // cells many)
    const colX = new Int32Array(TS);
    const colF = new Float64Array(TS);
    const rowY = new Int32Array(TS);
    const rowF = new Float64Array(TS);
    for (let i = 0; i < TS; i++) {
      const [wx] = this.toWorld(ax0 + (i + 0.5) * ds, 0);
      const u = wx / ws - 0.5;
      colX[i] = Math.floor(u);
      colF[i] = u - colX[i];
      const [, wy] = this.toWorld(0, ay0 + (i + 0.5) * ds);
      const v = wy / ws - 0.5;
      rowY[i] = Math.floor(v);
      rowF[i] = v - rowY[i];
    }
    const sx0 = colX[0];
    const sy0 = rowY[0];
    const sw = colX[TS - 1] + 2 - sx0;
    const sh = rowY[TS - 1] + 2 - sy0;
    const win = new Float64Array(sw * sh * C);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) for (let c = 0; c < C; c++) win[(y * sw + x) * C + c] = src.get(sx0 + x, sy0 + y, c);
    for (let j = 0; j < TS; j++) {
      const fy = rowF[j];
      const r0 = (rowY[j] - sy0) * sw;
      for (let i = 0; i < TS; i++) {
        const li = (j * TS + i) * C;
        const oi = (j * TS + i) * (C + 1);
        if (own && own[oi + C]) {
          for (let c = 0; c < C; c++) t[li + c] = own[oi + c];
          continue;
        }
        const fx = colF[i];
        const k = (r0 + colX[i] - sx0) * C;
        const kd = k + sw * C;
        for (let c = 0; c < C; c++) {
          const a = win[k + c];
          const bb = win[k + C + c];
          const d = win[kd + c];
          const e = win[kd + C + c];
          t[li + c] = (a + (bb - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
        }
      }
    }
    if (fine) this.owner!.biomesOverMiddle(tx, ty, t);
    return t;
  }

  dispose() {
    this.bases.clear();
    this.rivers.dispose();
    this.afar?.dispose();
  }
}

/**
 * How much of the usual raising a dab inside a detail area does: the usual rates suit brushes of
 * tens of km (about 150 m a dab); a brush of 100 m raises under a metre.
 */
export function areaRate(radiusKm: number): number {
  return Math.min(1, Math.max(1e-4, radiusKm / 20));
}
