import { smoothstep } from '../core/math';
import { buildingsOf, inTurned } from '../model/buildings';
import { sampleSpline } from '../model/curves';
import { plotsOf } from '../model/plots';
import { roadWidthM } from '../model/roads';
import { CoverLayer } from '../render/CoverLayer';
import type { MapRenderer } from '../render/MapRenderer';
import { useDoc } from '../store/docStore';
import { useDrawProbes } from '../store/viewInfo';
import { coverTile } from '../terrain/cover/biomes';
import { COVER_TILE_M, type CoverWorld } from '../terrain/cover/forest';
import { isOpenWater } from '../terrain/lakes';
import { valueNoise } from '../terrain/pyramid/noise';
import { riverDistance } from '../terrain/riverField';
import type { TerrainModel } from '../terrain/TerrainModel';
import type { TileGrid } from '../terrain/TileGrid';
import { areaLands } from './areaLands';
import { fineLand } from './fineLand';

/*
 * The things that stand on the land close up (an experiment: see terrain/cover). Once a pixel is
 * well under a metre of ground, the forest's symbols give way to its things: trees, bushes, fallen
 * trunks, boulders, mushrooms, each drawn at its place. The things follow the view, tile by tile.
 */

/** Metres of ground a pixel at which the things begin to show, and at which they are all there is. */
const SHOW_FROM = 0.62;
const SHOW_FULL = 0.4;
/** No more tiles than this are laid at once (a view holds a hundred or so). */
const TILES_MOST = 500;
/** Laying tiles takes no more of a frame than this, ms: the rest are laid on the frames that follow, the nearest to the view's middle first. */
const FRAME_MS = 9;
/** After a detail area's land changes the things are laid again once it has been still this long, ms (a brush stroke changes it many times a second). */
const AREA_REST_MS = 200;
/** How far from a river's line, past its own half breadth, the river is asked how near its bank is, m. */
const RIVER_REACH_M = 30;
/** The things stand this far off a road's edge, m. */
const ROAD_VERGE_M = 2.6;
/** Where a cell of the biomes' grid is this broad or broader, m, farmland goes by whole fields (see `fields` in the terrain shader). */
const WHOLE_FIELDS_FROM_M = 50;
/** Rivers and roads are kept clear: their lines are sorted into squares of this many cells. */
const BUCKET = 4;
/**
 * Buildings and plots are kept clear, with this much about them, m (a plot by a tree's crown: a
 * plot is drawn over what stands on the land, and a crown reaching over its bound would be cut
 * along a ruled line); sorted into squares of this many metres.
 */
const BUILDING_CLEAR_M = 1.5;
const PLOT_CLEAR_M = 4;
const LOT_BUCKET_M = 32;

class CoverObjects {
  private renderer: MapRenderer | null = null;
  private model: TerrainModel | null = null;
  private layer: CoverLayer | null = null;
  private unsubs: (() => void)[] = [];
  private ways = new Map<number, number[]>();
  /** The places' buildings and plots, as turned rectangles (middle, half sides, turn: metres), sorted into squares. */
  private lots = new Map<number, number[]>();
  private rivers: TileGrid<Float32Array> | null = null;
  private frame = 0;
  private areaTimer = 0;
  /** Tiles laid before the land under them changed: to be laid again. */
  private stale = new Set<string>();
  /** The ground's drawing close up (see MapRenderer.setGround), once loaded; and whether the map now draws it. */
  private ground: { pixels: Uint8Array; more: Uint8Array | null; size: number } | null = null;
  private groundOn = false;

  /** `rivers`: the rivers as the map draws them (their field), to keep the things off the water as it is drawn. */
  mount(renderer: MapRenderer, model: TerrainModel, rivers: TileGrid<Float32Array> | null = null) {
    this.unmount();
    this.renderer = renderer;
    this.model = model;
    this.rivers = rivers;
    this.layer = new CoverLayer();
    // (over the detail areas' relief too: an area is land, and the things stand on it)
    renderer.insertAfterTerrain(this.layer, true);
    this.sortWays();
    this.sortLots();
    this.loadSet();
    this.unsubs.push(
      renderer.onView(() => this.update()),
      model.subscribe((layer) => {
        // (the land, its forests or its waters changed: the things are worked out again)
        if (layer === 'height' || layer === 'biome' || layer === 'water' || layer === 'lake') this.again();
      }),
      useDoc.subscribe((s, was) => {
        if (s.doc.paths !== was.doc.paths) {
          this.sortWays();
          this.again();
        } else if (s.meta !== was.meta) this.again();
        // (a building or a plot was made, moved or taken away: nothing wild stands on one)
        if (s.doc.areas !== was.doc.areas && Object.keys({ ...s.doc.areas, ...was.doc.areas }).some((id) => s.doc.areas[id]?.content !== was.doc.areas[id]?.content)) {
          this.sortLots();
          this.again();
        }
      }),
      useDrawProbes.subscribe((s, was) => {
        if (s.coverSet !== was.coverSet) this.loadSet();
        else if (s.coverDetail !== was.coverDetail) this.update();
      }),
      // (a detail area's land was sculpted, or an area is shown or shown no more: where its land now
      // lies under water nothing stands; worked out again once the brush rests)
      areaLands.onShown(() => {
        clearTimeout(this.areaTimer);
        this.areaTimer = window.setTimeout(() => {
          // (each tile is laid again in its place, the old one standing until then: nothing blinks)
          for (const key of this.layer?.keys() ?? []) this.stale.add(key);
          this.update();
        }, AREA_REST_MS);
      }),
    );
  }

  unmount() {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    clearTimeout(this.areaTimer);
    this.layer?.destroy();
    this.layer = null;
    this.renderer = null;
    this.model = null;
    this.rivers = null;
    this.ways.clear();
    this.lots.clear();
    this.stale.clear();
    this.ground = null;
    this.groundOn = false;
  }

  private loadSet() {
    const set = useDrawProbes.getState().coverSet;
    void this.layer?.load(set, (name) => `${import.meta.env.BASE_URL}cover/${set}/${name}.png`).then(() => this.update());
    void this.loadGround(set);
  }

  /** Read the ground's drawings of a set: their points as they are in the files (a channel a kind of ground). */
  private async loadGround(set: string) {
    const read = async (name: string) => {
      const file = await fetch(`${import.meta.env.BASE_URL}cover/${set}/${name}.png`);
      if (!file.ok) throw new Error(`${name}: ${file.status}`);
      const picture = await createImageBitmap(await file.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const canvas = new OffscreenCanvas(picture.width, picture.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(picture, 0, 0);
      return { pixels: new Uint8Array(ctx.getImageData(0, 0, picture.width, picture.height).data.buffer), size: picture.width };
    };
    try {
      const [first, second] = await Promise.all([read('ground'), read('ground2').catch(() => null)]);
      if (!this.renderer || useDrawProbes.getState().coverSet !== set) return;
      this.ground = { pixels: first.pixels, more: second && second.size === first.size ? second.pixels : null, size: first.size };
      this.groundOn = false;
      this.update();
    } catch (e) {
      console.warn('Could not load the ground’s drawing', e);
    }
  }

  /** Have the map draw the ground's drawing close up, or leave the ground plain. */
  private showGround(on: boolean) {
    if (on === this.groundOn || !this.renderer) return;
    this.groundOn = on;
    this.renderer.setGround(on && this.ground ? this.ground.pixels : null, this.ground?.size, this.ground?.more ?? null);
  }

  /** The rivers were drawn anew (their field changed): the things by them are laid again, once the drawing rests. */
  riversDrawn() {
    if (!this.layer) return;
    clearTimeout(this.areaTimer);
    this.areaTimer = window.setTimeout(() => {
      for (const key of this.layer?.keys() ?? []) this.stale.add(key);
      this.update();
    }, AREA_REST_MS);
  }

  /** Lay every tile again, on the next frame. */
  private again() {
    this.layer?.clear();
    this.stale.clear();
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.update();
    });
  }

  /** The rivers' and roads' lines, as short straight pieces with their half breadths, sorted into squares of cells. */
  private sortWays() {
    this.ways.clear();
    const model = this.model;
    if (!model) return;
    const cellM = model.geo.kmPerCellY * 1000;
    for (const p of Object.values(useDoc.getState().doc.paths)) {
      if (p.hidden || p.points.length < 2 || (p.kind !== 'river' && p.kind !== 'road')) continue;
      // (a road's true breadth, not its line's from afar, and a couple of metres of verge; a river's
      // line with room to spare: how near its water the things stand is told by the river as it
      // is drawn, see onWay)
      const half = p.kind === 'river' ? -(p.width / 2 + RIVER_REACH_M / cellM) : (roadWidthM(p) / 2 + ROAD_VERGE_M) / cellM;
      // (a road is narrow: its line is followed more closely than a river's)
      const pts = sampleSpline(p.points, p.kind === 'river' ? 8 : 24, false, 6);
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        const reach = Math.abs(half);
        for (let gy = Math.floor((Math.min(ay, by) - reach) / BUCKET); gy <= Math.floor((Math.max(ay, by) + reach) / BUCKET); gy++)
          for (let gx = Math.floor((Math.min(ax, bx) - reach) / BUCKET); gx <= Math.floor((Math.max(ax, bx) + reach) / BUCKET); gx++) {
            const key = gy * 100003 + gx;
            let list = this.ways.get(key);
            if (!list) this.ways.set(key, (list = []));
            list.push(ax, ay, bx, by, half);
          }
      }
    }
  }

  /** The places' buildings and plots, sorted into squares: a tree does not stand through a roof, in a garden's beds or on a ploughed strip. */
  private sortLots() {
    this.lots.clear();
    const model = this.model;
    if (!model) return;
    const cellM = model.geo.kmPerCellY * 1000;
    const add = (x: number, y: number, w: number, d: number, rot: number, pad: number) => {
      const mx = x * cellM;
      const my = y * cellM;
      const hw = w / 2 + pad;
      const hd = d / 2 + pad;
      const r = Math.hypot(hw, hd);
      for (let gy = Math.floor((my - r) / LOT_BUCKET_M); gy <= Math.floor((my + r) / LOT_BUCKET_M); gy++)
        for (let gx = Math.floor((mx - r) / LOT_BUCKET_M); gx <= Math.floor((mx + r) / LOT_BUCKET_M); gx++) {
          const key = gy * 1000003 + gx;
          let list = this.lots.get(key);
          if (!list) this.lots.set(key, (list = []));
          list.push(mx, my, hw, hd, Math.cos(rot), Math.sin(rot));
        }
    };
    for (const a of Object.values(useDoc.getState().doc.areas)) {
      for (const b of Object.values(buildingsOf(a))) add(b.x, b.y, b.w, b.d, b.rot, BUILDING_CLEAR_M);
      for (const p of Object.values(plotsOf(a))) add(p.x, p.y, p.w, p.d, p.rot, PLOT_CLEAR_M);
    }
  }

  /** Whether a place lies on a building or a plot. */
  private onLot(x: number, y: number): boolean {
    if (!this.lots.size || !this.model) return false;
    const cellM = this.model.geo.kmPerCellY * 1000;
    const mx = x * cellM;
    const my = y * cellM;
    const list = this.lots.get(Math.floor(my / LOT_BUCKET_M) * 1000003 + Math.floor(mx / LOT_BUCKET_M));
    if (!list) return false;
    for (let i = 0; i < list.length; i += 6) {
      const du = mx - list[i];
      const dv = my - list[i + 1];
      if (inTurned(du, dv, list[i + 4], list[i + 5], list[i + 2], list[i + 3])) return true;
    }
    return false;
  }

  /** Whether a place lies on a river or a road. */
  private onWay(x: number, y: number): boolean {
    const list = this.ways.get(Math.floor(y / BUCKET) * 100003 + Math.floor(x / BUCKET));
    if (!list) return false;
    let river = false;
    for (let i = 0; i < list.length; i += 5) {
      const ax = list[i];
      const ay = list[i + 1];
      const dx = list[i + 2] - ax;
      const dy = list[i + 3] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const far = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      // (a road: within its breadth; a river, told by a breadth below zero: near enough to ask the river itself)
      if (list[i + 4] >= 0 ? far < list[i + 4] : far < -list[i + 4]) {
        if (list[i + 4] >= 0) return true;
        river = true;
      }
    }
    if (!river) return false;
    const model = this.model;
    if (!model || !this.rivers) return true;
    // The river as it is drawn: how far its bank is from here. The things come down to the water
    // unevenly, here to a couple of metres of it, there keeping a dozen off, by a noise fixed in
    // the world: a forest does not end along a line ruled beside the river.
    const cellM = model.geo.kmPerCellY * 1000;
    const bankM = riverDistance(this.rivers, x, y) * cellM;
    const keep = 2 + 11 * valueNoise(x, y, model.W, cellM / 17, 91) + 4 * valueNoise(x, y, model.W, cellM / 5, 131);
    return bankM < keep;
  }

  /** Whether a place lies on a road (within its breadth and verge). */
  private onRoad(x: number, y: number): boolean {
    const list = this.ways.get(Math.floor(y / BUCKET) * 100003 + Math.floor(x / BUCKET));
    if (!list) return false;
    for (let i = 0; i < list.length; i += 5) {
      if (list[i + 4] < 0) continue;
      const ax = list[i];
      const ay = list[i + 1];
      const dx = list[i + 2] - ax;
      const dy = list[i + 3] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < list[i + 4]) return true;
    }
    return false;
  }

  /** Lay the tiles the view reaches, and show the things as much as the view's scale asks. */
  update() {
    const { renderer, model, layer } = this;
    if (!renderer || !model || !layer) return;
    const cellM = model.geo.kmPerCellY * 1000;
    const cam = renderer.camera;
    const takes = useDrawProbes.getState().coverDetail && model.geo.flat && layer.ready;
    const shown = takes ? 1 - smoothstep(SHOW_FULL, SHOW_FROM, cellM / cam.zoom) : 0;
    layer.show(shown);
    renderer.setCoverObjects(shown, takes);
    this.showGround(useDrawProbes.getState().coverDetail && model.geo.flat && !!this.ground);
    if (shown <= 0) return;
    const v = cam.visible;
    const tile = (cells: number) => Math.floor((cells * cellM) / COVER_TILE_M);
    // (a tile beyond the view on every side: a tree at the edge is whole, with its shadow)
    const tx0 = tile(Math.max(0, v.x0)) - 1;
    const tx1 = tile(Math.min(model.W, v.x1)) + 1;
    const ty0 = tile(Math.max(0, v.y0)) - 1;
    const ty1 = tile(Math.min(model.H, v.y1)) + 1;
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > TILES_MOST) return;
    const scale = model.biome.scale;
    // (where a detail area is shown, the biomes are the area's own: the world's, with what was painted in the area on its fine grid)
    const biomeOf = (x: number, y: number, biome: number) => {
      const area = areaLands.shownAt(x, y);
      if (!area) return model.biome.sample(x / scale, y / scale, biome) / 255;
      const [ax, ay] = area.toArea(x, y);
      const g = area.model.biome;
      return g.sample(ax / g.scale, ay / g.scale, biome) / 255;
    };
    const world: CoverWorld = {
      W: model.W,
      cellM,
      seed: ((useDoc.getState().meta?.seed ?? 0) % 1000) + 0.5,
      forestAt: (x, y) => biomeOf(x, y, 1),
      biomeAt: biomeOf,
      // (as the terrain shader has it: farmland goes by whole fields where its biomes' grid is coarser than a field)
      wholeFields: (x, y) => (areaLands.shownAt(x, y)?.cellKm ?? model.geo.kmPerCellY) * 2000 >= WHOLE_FIELDS_FROM_M,
      landAt: (x, y) => {
        // (where a detail area is shown, the land is the area's own)
        const area = areaLands.shownAt(x, y);
        if (area) {
          const [ax, ay] = area.toArea(x, y);
          return (area.model.drawnHeightAt(ax, ay) - area.model.seaLevel > 0.05 || area.model.dryAt(Math.floor(ax), Math.floor(ay))) && !isOpenWater(area.model, ax, ay) && !this.onWay(x, y) && !this.onLot(x, y);
        }
        // (dry lowland is land, though it lies under the sea's level)
        return ((fineLand.overSea(x, y) ?? model.drawnHeightAt(x, y) - model.seaLevel) > 0.05 || model.dryAt(Math.floor(x), Math.floor(y))) && !isOpenWater(model, x, y) && !this.onWay(x, y) && !this.onLot(x, y);
      },
      // (the river as it is drawn; nothing of a river's stands on a road or a bridge, in a lake or the sea)
      bankAt: (x, y) => {
        const rivers = this.rivers;
        if (!rivers) return null;
        const bank = riverDistance(rivers, x, y) * cellM;
        if (bank > 1e5) return bank;
        return this.onRoad(x, y) || isOpenWater(model, x, y) ? null : bank;
      },
    };
    const wanted = new Set<string>();
    const missing: [number, number][] = [];
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        wanted.add(`${tx}/${ty}`);
        if (!layer.has(`${tx}/${ty}`) || this.stale.has(`${tx}/${ty}`)) missing.push([tx, ty]);
      }
    layer.keep(wanted);
    for (const key of this.stale) if (!wanted.has(key)) this.stale.delete(key);
    // (the nearest to the middle of the view first; what does not fit in this frame waits for the next)
    const mx = (tx0 + tx1) / 2;
    const my = (ty0 + ty1) / 2;
    missing.sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my));
    const t0 = performance.now();
    let laid = 0;
    for (const [tx, ty] of missing) {
      if (laid && performance.now() - t0 > FRAME_MS) break;
      layer.add(`${tx}/${ty}`, coverTile(world, tx, ty), cellM);
      this.stale.delete(`${tx}/${ty}`);
      laid++;
    }
    if (laid < missing.length && !this.frame)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.update();
      });
    renderer.requestRender();
  }
}

/** The open map's things. */
export const coverObjects = new CoverObjects();
