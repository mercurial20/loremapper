import { BufferImageSource, Container, type UniformGroup } from 'pixi.js';
import type { FlowFrame } from '../terrain/flowGrid';
import type { AreaLand } from '../terrain/areaLand';
import type { MapRenderer, WorldLayer } from './MapRenderer';
import type { RasterTileLayer } from './RasterTileLayer';
import type { ViewRect } from './vectorGeometry';

interface Entry {
  land: AreaLand;
  layer: RasterTileLayer;
  uniforms: UniformGroup;
  holder: Container;
  unsub: () => void;
  /** The broad rivers the flow picture was made of (see AreaLand.wideRivers), and the picture: which way their water runs. */
  wide: unknown;
  flow: BufferImageSource | null;
  /** The place and its middle level share a single water surface. Owned by the place. */
  water: BufferImageSource | null;
  /** (A place on the lattice.) The part of its grid the flow picture lies over, as told to the shader; and the tiles it shows now. */
  flowBox: string;
  shown: Set<number>;
  /** When it last showed a tile of its own (performance.now()), and whether it has let go of all it held since (see AreaLand.forget). */
  shownAt: number;
  forgot: boolean;
  /** The picked land's mask as the area itself draws that land (see terrain/areaPicked.ts), over its frame; none: the world's cells' mask. */
  picked: BufferImageSource | null;
}

/** The flow picture's side, points. */
const FLOW_SIZE = 512;
/**
 * A place on the lattice shows all of its land in view while the view holds this many of its
 * tiles at most (close up: a tile is 256 of its cells across); from farther off, only the tiles
 * where something was made in it, the world's own land showing between them.
 */
const CLOSE_TILES = 120;
/**
 * And of those, from afar, this many at most (the nearest the middle of the view). A place of a
 * small map, whole on the screen, may have thousands of them: where they are more, or narrower
 * than WORK_TILE_PX, the level that shows the place from afar shows them all in their stead.
 */
const FAR_TILES = 400;
/** From so far off that a tile is narrower than this on the screen, px, none is shown: the world's own land alone. */
const TILE_LEAST_PX = 6;
/**
 * A place with a middle level (see AreaLand.middle) shows all of its fine land in view while a
 * fine cell is this wide on the screen, px, and the view holds this many tiles at most; from
 * farther off its middle level shows it, with the tiles where something was made on the fine
 * grid over that while such a tile is WORK_TILE_PX wide.
 */
const CLOSE_PX = 0.5;
const CLOSE_MOST = 400;
const WORK_TILE_PX = 64;
/**
 * A place on the lattice that has shown none of its land for this long, ms, lets go of all it
 * holds: made again, the same, when it is looked at. A place built by Settle the land held its
 * few tiles (some 7 MB a place with its middle level) for as long as the map was open.
 */
const UNSEEN_MS = 20_000;

/**
 * The relief of the detail areas that are open, each drawn by the terrain shader on its own grid,
 * laid over the world's terrain in its frame. Each has its own copy of the style's uniforms: its
 * cells, its zoom and its hillshade are its own scale's. An area fades out over the outer part of its
 * frame, so its fine relief meets the world's smooth relief without a hard edge (on display only:
 * its data runs to its edge).
 */
export class AreaTerrainLayer implements WorldLayer {
  readonly container = new Container();
  private entries = new Map<string, Entry>();
  private renderer: MapRenderer;

  private stopRivers: () => void;

  constructor(renderer: MapRenderer) {
    this.renderer = renderer;
    // (the places on the lattice draw the world's rivers by the world's field: told when it is drawn again)
    this.stopRivers = renderer.onRivers((rect) => {
      for (const e of this.entries.values()) {
        if (!e.land.sparse || !renderer.rivers) continue;
        if (!rect) e.layer.setRivers(renderer.rivers, this.riverMap(e.land));
        else {
          // (the shader looks a cell of the field about a pixel's: two more either way)
          const r = e.land.areaRect({ x0: rect.x0 - 2, y0: rect.y0 - 2, x1: rect.x1 + 2, y1: rect.y1 + 2 });
          e.layer.riversChanged(r);
        }
      }
      this.renderer.requestRender();
    });
  }

  /** Where a land's cell (0, 0) lies in the world's cells, and the world's cells to one of its own: how its layer reads the world's rivers' field. */
  private riverMap(land: AreaLand): { x: number; y: number; scale: number } {
    return { x: land.rect.x, y: land.rect.y, scale: 1 / land.sx };
  }

  has(id: string) {
    return this.entries.has(id);
  }

  add(land: AreaLand) {
    if (this.entries.has(land.id)) return;
    // (the level that shows a place from afar lies under its fine grid)
    if (land.afar) this.add(land.afar);
    const { layer, uniforms } = this.renderer.createAreaTerrain(land.model);
    const holder = new Container();
    holder.addChild(layer.container);
    holder.position.set(land.rect.x, land.rect.y);
    holder.scale.set(1 / land.sx, 1 / land.sy);
    // (a place on the lattice draws the world's rivers by the world's own field, so a river is the
    // same on both sides of its frame; an area with a grid of its own, by a field of its own)
    if (land.sparse && this.renderer.rivers) layer.setRivers(this.renderer.rivers, this.riverMap(land));
    else layer.setRivers(land.rivers.grid);
    land.rivers.onDrawn = (rect) => {
      layer.riversChanged(rect);
      this.renderer.requestRender();
    };
    const told = (l: Parameters<typeof layer.onChange>[0], rect: Parameters<typeof layer.onChange>[1]) => {
      layer.onChange(l, rect);
      this.renderer.requestRender();
    };
    const stop = [land.model.subscribe(told), land.model.onRedraw(told)];
    const unsub = () => stop.forEach((f) => f());
    this.container.addChild(holder);
    this.entries.set(land.id, { land, layer, uniforms, holder, unsub, wide: null, flow: null, water: null, flowBox: '', shown: new Set(), shownAt: performance.now(), forgot: false, picked: null });
    this.renderer.requestRender();
  }

  setWater(id: string, frame: FlowFrame | null) {
    const e = this.entries.get(id);
    if (!e) return;
    if (e.water && frame && e.water.width === frame.w && e.water.height === frame.h) {
      e.water.resource = frame.data;
      e.water.update();
    } else {
      const old = e.water;
      e.water = frame ? new BufferImageSource({
        resource: frame.data, width: frame.w, height: frame.h, format: 'rgba32float', scaleMode: 'nearest',
        addressMode: 'clamp-to-edge', autoGenerateMipmaps: false, alphaMode: 'no-premultiply-alpha',
      }) : null;
      e.layer.setFlow(e.water ?? e.flow);
      const far = e.land.afar && this.entries.get(e.land.afar.id);
      if (far) far.layer.setFlow(e.water ?? far.flow);
      old?.destroy();
    }
    this.renderer.requestRender();
  }

  remove(id: string) {
    const e = this.entries.get(id);
    if (!e) return;
    if (e.land.afar) this.remove(e.land.afar.id);
    e.unsub();
    e.land.rivers.onDrawn = null;
    this.container.removeChild(e.holder);
    e.layer.destroy();
    e.flow?.destroy();
    e.water?.destroy();
    e.picked?.destroy();
    e.holder.destroy({ children: true });
    this.entries.delete(id);
    this.renderer.requestRender();
  }

  /**
   * Light the picked land's shore in an area by a mask of the area's own: `size` × `size` points
   * over its frame (a multiple of four a side), 255 where the picked land is as the area draws
   * it. Null: by the world's cells' mask again.
   */
  setPicked(id: string, mask: Uint8Array | null, size: number) {
    const e = this.entries.get(id);
    if (!e) return;
    if (!mask) {
      if (!e.picked) return;
      e.layer.setPicked(this.renderer.pickedMask);
      e.picked.destroy();
      e.picked = null;
    } else if (e.picked) {
      e.picked.resource = mask;
      if (!e.picked.resize(size, size)) e.picked.update();
    } else {
      e.picked = new BufferImageSource({ resource: mask, width: size, height: size, format: 'r8unorm', scaleMode: 'linear', addressMode: 'clamp-to-edge', autoGenerateMipmaps: false, alphaMode: 'no-premultiply-alpha' });
      e.layer.setPicked(e.picked);
    }
    this.renderer.requestRender();
  }

  /** The tiles of a land's grid a view lies over (none: `tx0 > tx1`), and the view in its cells. */
  private range(land: AreaLand, view: ViewRect) {
    const g = land.model.height;
    const TS = g.TS;
    const r = land.rect;
    // (on a planet: the copy of the view that lies over the place)
    const turn = view.wrapW ? Math.round((r.x + r.w / 2 - (view.x0 + view.x1) / 2) / view.wrapW) * view.wrapW : 0;
    const x0 = (view.x0 + turn - r.x) * land.sx;
    const x1 = (view.x1 + turn - r.x) * land.sx;
    const y0 = (view.y0 - r.y) * land.sy;
    const y1 = (view.y1 - r.y) * land.sy;
    return { x0, y0, x1, y1, tx0: Math.max(0, Math.floor(x0 / TS)), tx1: Math.min(g.NX - 1, Math.floor(x1 / TS)), ty0: Math.max(0, Math.floor(y0 / TS)), ty1: Math.min(g.NY - 1, Math.floor(y1 / TS)) };
  }

  /**
   * Whether a place on the lattice is seen close enough for all of its fine land in view to be
   * shown: with a middle level, while a fine cell is CLOSE_PX on the screen and the view holds
   * no more than CLOSE_MOST tiles (farther off the middle level shows the place); without one,
   * while the view holds CLOSE_TILES at most.
   */
  private close(land: AreaLand, view: ViewRect, zoom: number): boolean {
    const v = this.range(land, view);
    const n = Math.max(0, v.tx1 - v.tx0 + 1) * Math.max(0, v.ty1 - v.ty0 + 1);
    return land.middle ? zoom / land.sx >= CLOSE_PX && n <= CLOSE_MOST : n <= CLOSE_TILES;
  }

  /**
   * The tiles of a place on the lattice to show in a view, by key. Its fine grid: close up, all
   * in view; from farther off, only the tiles where something was made in it (over its middle
   * level, or the world's land), while they are not too small on the screen. Its middle level:
   * all in view, whenever the fine grid does not show all of the place.
   */
  private tilesInView(land: AreaLand, view: ViewRect, zoom: number): Set<number> {
    const place = land.owner ?? land;
    if (place.afar && !place.middle) return this.tilesOfSmall(place, land !== place, view, zoom);
    const keys = new Set<number>();
    const g = land.model.height;
    const TS = g.TS;
    const v = this.range(land, view);
    if (v.tx0 > v.tx1 || v.ty0 > v.ty1) return keys;
    const tilePx = (zoom * TS) / land.sx;
    if (land.owner) {
      if (!this.close(land.owner, view, zoom)) for (let ty = v.ty0; ty <= v.ty1; ty++) for (let tx = v.tx0; tx <= v.tx1; tx++) keys.add(g.key(tx, ty));
    } else if (this.close(land, view, zoom)) {
      if (tilePx >= TILE_LEAST_PX) for (let ty = v.ty0; ty <= v.ty1; ty++) for (let tx = v.tx0; tx <= v.tx1; tx++) keys.add(g.key(tx, ty));
    } else if (tilePx >= (land.middle ? WORK_TILE_PX : TILE_LEAST_PX)) {
      const cx = (v.x0 + v.x1) / 2 / TS - 0.5;
      const cy = (v.y0 + v.y1) / 2 / TS - 0.5;
      const work = land.workTiles().filter(([tx, ty]) => tx >= v.tx0 && tx <= v.tx1 && ty >= v.ty0 && ty <= v.ty1);
      if (work.length > FAR_TILES) work.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
      for (const [tx, ty] of work.slice(0, FAR_TILES)) keys.add(g.key(tx, ty));
    }
    return keys;
  }

  /**
   * The same for a place of a small map (see AreaLand.afar). Its fine grid as ever: close up, all in
   * view; from farther off, the tiles where something was made in it, over the world's own land.
   * Null: they are too narrow on the screen, or too many: the level from afar shows them.
   */
  private fineOfSmall(place: AreaLand, view: ViewRect, zoom: number): Set<number> | null {
    const g = place.model.height;
    const tilePx = (zoom * g.TS) / place.sx;
    if (tilePx < TILE_LEAST_PX) return null;
    const v = this.range(place, view);
    const keys = new Set<number>();
    if (this.close(place, view, zoom)) {
      for (let ty = v.ty0; ty <= v.ty1; ty++) for (let tx = v.tx0; tx <= v.tx1; tx++) keys.add(g.key(tx, ty));
      return keys;
    }
    if (tilePx < WORK_TILE_PX) return null;
    for (const [tx, ty] of place.workTiles()) if (tx >= v.tx0 && tx <= v.tx1 && ty >= v.ty0 && ty <= v.ty1) keys.add(g.key(tx, ty));
    return keys.size > FAR_TILES ? null : keys;
  }

  /**
   * The tiles to show of one of the two levels of a place of a small map (`far`: of the one that
   * shows it from afar, and of it only the tiles under which something was made). When one takes
   * the other's place, what was shown stays until all of the other's tiles are made: they are made
   * a few a frame, and the world's land would be seen in their stead.
   */
  private tilesOfSmall(place: AreaLand, far: boolean, view: ViewRect, zoom: number): Set<number> {
    const fine = this.fineOfSmall(place, view, zoom);
    if (far === !fine) return fine ?? this.farOfSmall(place, view);
    const e = this.entries.get(far ? place.afar!.id : place.id);
    const other = this.entries.get(far ? place.id : place.afar!.id);
    if (view.whole || !e?.shown.size || !other || other.layer.has(fine ?? this.farOfSmall(place, view))) return new Set();
    // (and once they are made, a frame without it)
    this.renderer.requestRender();
    return e.shown;
  }

  private farOfSmall(place: AreaLand, view: ViewRect): Set<number> {
    const land = place.afar!;
    const g = land.model.height;
    const v = this.range(land, view);
    const keys = place.workAfar();
    for (const k of keys) {
      const [tx, ty] = g.tileXY(k);
      if (tx < v.tx0 || tx > v.tx1 || ty < v.ty0 || ty > v.ty1) keys.delete(k);
    }
    return keys;
  }

  /**
   * What a place on the lattice holds beyond the tiles shown and those about them goes, made again
   * when looked at; and all it holds once it has shown none for a while (see UNSEEN_MS), a place's
   * middle level too.
   */
  private letGo(e: Entry, keys: Set<number>) {
    const { land } = e;
    const now = performance.now();
    if (keys.size) {
      e.shownAt = now;
      e.forgot = false;
    } else {
      // (a place that holds much lets go of it at once, as one shown does past what it shows; and
      // what is asked of it while it is not shown, by what is laid about the view, goes again)
      if (now - e.shownAt > UNSEEN_MS) {
        if (!e.forgot || land.heldTiles) land.forget();
        e.forgot = true;
      } else if (land.heldTiles > 64) land.trim(() => false);
      return;
    }
    const g = land.model.height;
    if (land.heldTiles > keys.size * 4 + 64) {
      const NX = g.NX;
      land.trim((tx, ty) => {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (keys.has((ty + dy) * NX + tx + dx) && tx + dx >= 0 && tx + dx < NX) return true;
        return false;
      });
    }
  }

  prepare(zoom: number, _zoomChanged: boolean, view: ViewRect) {
    const main = this.renderer.styleValues;
    for (const e of this.entries.values()) {
      const u = e.uniforms.uniforms as Record<string, unknown>;
      Object.assign(u, main);
      const { land } = e;
      // its own scale: pixels per cell of its own, its cells' size, the hillshade a grid that fine gets
      u.uZoom = zoom / land.sx;
      u.uCellKm = land.cellKm;
      // (the hillshade as strong as the world's: the formula that softens it on fine grids would leave
      // a hill of tens of metres on a grid of metres without a shadow, and close up it is what is shaped)
      u.uExaggeration = main.uExaggeration;
      // the patterns (paper, grass, trees, noise) laid in the world's cells, so they run on across
      // the area's edge as they are outside it
      u.uPatScale = new Float32Array([1 / land.sx, 1 / land.sy]);
      u.uPatOrigin = new Float32Array([land.rect.x, land.rect.y]);
      // its frame: the shader fades it out over the frame's outer part (a mask laid over it would be
      // a surface as great as the area on the screen, which close up no graphics card holds)
      // (a middle level's frame is the place's, a part of its own grid)
      const frame = land.frame;
      u.uFrameOrigin = new Float32Array([frame.x0, frame.y0]);
      u.uFrame = new Float32Array([frame.x1, frame.y1]);
      u.uFrameEdge = land.edgeCells;
      u.uRivMap = land.sparse && this.renderer.rivers ? new Float32Array([land.rect.x, land.rect.y, 1 / land.sx]) : new Float32Array([0, 0, 1]);
      let box = { x: 0, y: 0, w: land.nx, h: land.ny };
      if (land.sparse) {
        e.shown = this.tilesInView(land, view, zoom);
        this.letGo(e, e.shown);
        e.layer.want(e.shown);
        // (the flow picture lies over the tiles shown, so that it is as fine there as a small area's)
        if (e.shown.size) {
          const NX = land.model.height.NX;
          const TS = land.model.TS;
          let x0 = Infinity;
          let y0 = Infinity;
          let x1 = -Infinity;
          let y1 = -Infinity;
          for (const k of e.shown) {
            x0 = Math.min(x0, k % NX);
            x1 = Math.max(x1, k % NX);
            y0 = Math.min(y0, Math.floor(k / NX));
            y1 = Math.max(y1, Math.floor(k / NX));
          }
          box = { x: x0 * TS, y: y0 * TS, w: (x1 - x0 + 1) * TS, h: (y1 - y0 + 1) * TS };
        }
      }
      const boxKey = `${box.x},${box.y},${box.w},${box.h}`;
      // (the selected lake glows on the area's grid as on the world's: its level and its bounds, in
      // the world's cells, are the map's own)
      u.uDetailOn = 0;
      // (its broad rivers stand in their beds as water: the shader is told which way that water runs,
      // made again when the rivers change)
      const wide = land.wideRivers;
      const water = land.owner ? this.entries.get(land.owner.id)?.water : e.water;
      const channels = this.renderer.channelTexture;
      if (!water && !channels && (wide !== e.wide || boxKey !== e.flowBox)) {
        e.wide = wide;
        e.flowBox = boxKey;
        const data = land.flowField(FLOW_SIZE, box);
        if (!data) {
          e.layer.setFlow(null);
          e.flow?.destroy();
          e.flow = null;
        } else if (e.flow) {
          e.flow.resource = data;
          e.flow.update();
        } else {
          e.flow = new BufferImageSource({ resource: data, width: FLOW_SIZE, height: FLOW_SIZE, format: 'rgba8unorm', scaleMode: 'linear', addressMode: 'clamp-to-edge', autoGenerateMipmaps: false, alphaMode: 'no-premultiply-alpha' });
          e.layer.setFlow(e.flow);
        }
      }
      // The middle level can have coarser relief than the water grid, even missing
      // the whole bed of a narrow stream between two terrain samples.
      e.layer.setFlow(water ?? channels ?? e.flow);
      u.uFlowOn = water ? (land.owner ? 3 : 2) : channels ? 4 : e.flow ? 1 : 0;
      u.uFlowBox = channels && !water ? main.uFlowBox : water
        ? new Float32Array([frame.x0, frame.y0, frame.x1 - frame.x0, frame.y1 - frame.y0])
        : new Float32Array([box.x, box.y, box.w, box.h]);
      // (its own mask of the picked land lies over its frame, told in the world's cells)
      if (e.picked) {
        const r = land.rect;
        u.uPickedRect = new Float32Array([r.x, r.y, r.x + r.w, r.y + r.h]);
        u.uPickedLocal = 1;
      }
      // (a place on the lattice makes its tiles a few a frame: the rest in the frames after)
      if (e.layer.sync(view.whole)) this.renderer.requestRender();
    }
  }

  /** Whether an area is among those the layer draws. */
  shows(id: string): boolean {
    return this.entries.has(id);
  }

  /** Whether an area's own land is drawn at a place of its grid now (a place on the lattice shows only some of its tiles: see tilesInView). */
  drawsAt(id: string, ax: number, ay: number): boolean {
    const e = this.entries.get(id);
    if (!e) return false;
    if (!e.land.sparse) return true;
    const g = e.land.model.height;
    return e.shown.has(g.key(Math.floor(ax / g.TS), Math.floor(ay / g.TS)));
  }

  cull(x0: number, y0: number, x1: number, y1: number) {
    for (const e of this.entries.values()) {
      const { land } = e;
      const r = land.rect;
      const on = x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h;
      e.holder.visible = on;
      if (on) e.layer.cull((x0 - r.x) * land.sx, (y0 - r.y) * land.sy, (x1 - r.x) * land.sx, (y1 - r.y) * land.sy);
    }
  }

  destroy() {
    this.stopRivers();
    for (const id of [...this.entries.keys()]) this.remove(id);
    this.container.destroy();
  }
}
