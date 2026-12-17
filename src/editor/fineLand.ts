import type { MapRenderer } from '../render/MapRenderer';
import { useDoc } from '../store/docStore';
import { useFineInfo } from '../store/viewInfo';
import { Pyramid } from '../terrain/pyramid/pyramid';
import { FINE_TS, levelFor, patternSeed } from '../terrain/pyramid/shore';
import type { TerrainModel } from '../terrain/TerrainModel';
import { areaLands } from './areaLands';

/*
 * The fine land in view (an experiment: see terrain/pyramid). Closer than the map's own cells
 * show, the land about the view is worked out on a finer grid, tile by tile, and the map is told
 * to draw its shore from those tiles: so what the screen shows there is data, the same data that
 * says what is picked and how high the land under the pointer stands.
 *
 * The tiles follow the view: the level whose cells are one to two pixels broad, the tiles the view
 * reaches. They are made as they come into view (a tile takes a millisecond or two) and dropped
 * where the map's cells change under them, to be made again on the next frame.
 */

/** No more tiles than this are laid in one window (a view is 15 or so; more means something is off, and the map draws the shore itself). */
const WINDOW_MOST = 64;

class FineLand {
  private renderer: MapRenderer | null = null;
  private model: TerrainModel | null = null;
  private pyramid: Pyramid | null = null;
  private unsubs: (() => void)[] = [];
  /** The level in view (0: none, the map's own cells), and the window the map was last given. */
  private level = 0;
  private shown = '';
  /** What the tiles were made by: a change of either makes them all again. */
  private madeBy = '';
  private frame = 0;

  mount(renderer: MapRenderer, model: TerrainModel) {
    this.unmount();
    this.renderer = renderer;
    this.model = model;
    this.pyramid = new Pyramid(() => ({ at: (i, j) => model.height.get(i, j), W: model.W, sea: model.seaLevel, seed: this.seed(), cellM: model.geo.kmPerCellY * 1000 }));
    this.unsubs.push(
      renderer.onView(() => this.update()),
      model.subscribe((layer, rect) => {
        if (layer !== 'height') return;
        this.pyramid?.drop(rect);
        this.shown = '';
        this.later();
      }),
      useFineInfo.subscribe((s, was) => {
        if (s.on !== was.on) this.update();
      }),
      // (the sea's level and the seed are the map's settings)
      useDoc.subscribe((s, was) => {
        if (s.meta !== was.meta) this.later();
      }),
    );
    this.later();
  }

  unmount() {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.renderer = null;
    this.model = null;
    this.pyramid?.drop(null);
    this.pyramid = null;
    this.level = 0;
    this.shown = '';
    this.madeBy = '';
  }

  /** The pattern's seed, as the map's shader has it (MapRenderer: `uSeed`). */
  private seed(): number {
    return patternSeed(useDoc.getState().meta?.seed ?? 0);
  }

  /** Bring the tiles up to the view on the next frame (many changes in a frame are one). */
  private later() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.update();
    });
  }

  /** Make the tiles the view reaches and give them to the map. */
  update() {
    const { renderer, model, pyramid } = this;
    if (!renderer || !model || !pyramid) return;
    const cam = renderer.camera;
    const level = useFineInfo.getState().on ? levelFor(cam.zoom) : 0;
    if (level < 1) return this.none();
    const madeBy = `${model.seaLevel}/${this.seed()}/${model.geo.kmPerCellY}`;
    if (madeBy !== this.madeBy) {
      pyramid.drop(null);
      this.madeBy = madeBy;
      this.shown = '';
    }
    // ---- the tiles the view reaches, with the two fine cells beyond it the shore is drawn through
    const n = 2 ** level;
    const v = cam.visible;
    const tile = (cells: number) => Math.floor(cells / FINE_TS);
    let tx0 = tile(v.x0 * n - 2);
    let tx1 = tile(v.x1 * n + 2);
    const ty0 = Math.max(0, tile(v.y0 * n - 2));
    const ty1 = Math.min(tile(model.H * n - 1), tile(v.y1 * n + 2));
    if (!cam.wrap) {
      tx0 = Math.max(0, tx0);
      tx1 = Math.min(tile(model.W * n - 1), tx1);
    }
    if (tx1 < tx0 || ty1 < ty0 || (tx1 - tx0 + 1) * (ty1 - ty0 + 1) > WINDOW_MOST) return this.none();
    const key = `${level}/${tx0}/${ty0}/${tx1}/${ty1}`;
    this.level = level;
    if (key === this.shown) return;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) pyramid.make(level, tx, ty);
    const win = pyramid.window(level, tx0, ty0, tx1, ty1);
    renderer.setFine({ data: win.data, w: win.w, h: win.h, x0: (tx0 * FINE_TS) / n, y0: (ty0 * FINE_TS) / n, scale: n });
    this.shown = key;
    useFineInfo.setState({ level, tiles: pyramid.count, tileMs: pyramid.made ? pyramid.time / pyramid.made : 0, megabytes: pyramid.bytes / 1e6, cellM: (model.geo.kmPerCellY * 1000) / n });
  }

  private none() {
    if (this.shown !== 'none') this.renderer?.setFine(null);
    this.shown = 'none';
    this.level = 0;
    useFineInfo.setState({ level: 0 });
  }

  /**
   * How high the land stands over the sea at a place (m; under it: below zero), read from the
   * fine tiles in view: what the map draws there. Null where there are none (from afar, or the
   * place is out of view), and where a detail area is shown: the land drawn there is the area's
   * own, sculpted on its own grid, which the world's fine tiles know nothing of.
   */
  overSea(x: number, y: number): number | null {
    if (!this.level || !this.pyramid || !this.model) return null;
    if (areaLands.shownAt(x, y)) return null;
    const h = this.pyramid.heightAt(this.level, x, y);
    return h === null ? null : h - this.model.seaLevel;
  }
}

/** The open map's fine land. */
export const fineLand = new FineLand();
