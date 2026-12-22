import { uid } from '../core/math';
import { t } from '../i18n';
import { brushLeast, brushRange } from '../terrain/brushes';
import { AREA_MIN_KM, AUTO_PLACE_KM, checkArea, checkPlace, gridOf, latticeAt, nextAreaName, onLattice, rectAround, rectKm, relinkAreas, type Rect } from '../model/areas';
import { history } from '../model/history';
import { builtOn } from '../model/plots';
import type { AreaLake, DetailArea } from '../model/types';
import { MIDDLE_SUFFIX, areaTileBytes, dropOrphanAreaTiles, loadAreaBiomeTiles, loadAreaLakeTiles, loadAreaTiles, saveAreaBiomeTiles, saveAreaDetailTiles, saveAreaLakeTiles, saveAreaTiles } from '../persistence/areaTiles';
import { AreaLakeLayer } from '../render/AreaLakeLayer';
import { AreaTerrainLayer } from '../render/AreaTerrainLayer';
import type { MapRenderer } from '../render/MapRenderer';
import { STYLE_PRESETS } from '../render/styles';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { CellRect, TerrainModel, TileChange } from '../terrain/TerrainModel';
import { AreaLand, joinOwnLakes, MIDDLE_RATIO, type OwnBiomes, type OwnLakes } from '../terrain/areaLand';
import { patternSeed } from '../terrain/pyramid/shore';
import { unpackWater } from '../persistence/placeWater';
import { sampleWater, type FlowFrame } from '../terrain/flowGrid';
import { SteadyPlaces } from './steadyPlaces';
import { placeFlow, usePlaceFlow } from './placeFlow';
import { lakeShapes } from '../terrain/areaLakeShapes';

/** An area is shown with its relief once it is this wide on screen (px); narrower, the world's cells under it show what it holds. */
const SHOW_PX = 48;
/** After an area's ground changes its lakes are made again once it has been still this long, ms. */
const LAKES_REST_MS = 150;
/** How many areas with relief are kept open besides the one being worked in and those edited this session. */
const KEEP_OPEN = 3;

/**
 * The detail areas' land while the map is open: which are loaded and shown, the one being worked
 * in, the first edit that makes an area's relief, and keeping it.
 */
class AreaLands {
  private lands = new Map<string, AreaLand>();
  private loading = new Map<string, Promise<AreaLand | null>>();
  private surfaces = new Map<string, FlowFrame>();
  private steady = new SteadyPlaces((land, frame) => this.showWater(land, frame));
  private layer: AreaTerrainLayer | null = null;
  private lakeLayer: AreaLakeLayer | null = null;
  private lakeRecordTimers = new Map<string, number>();
  private renderer: MapRenderer | null = null;
  private world: TerrainModel | null = null;
  private projectId: string | null = null;
  private unsubs: (() => void)[] = [];
  /** Areas by when they were last seen, latest last. */
  private seen: string[] = [];
  private timer = 0;
  /** The brushes as they were before entering an area (given back on leaving). */
  private worldBrushes: ReturnType<typeof useEditor.getState>['brushes'] | null = null;
  private insideId: string | null = null;
  /** Called when an area's land changes (to keep the project). */
  onChange: (() => void) | null = null;
  /** Those told when the land the map shows in an area changes: it is sculpted, or the area is shown or shown no more. */
  private watchers = new Set<() => void>();

  /** Be told when the land shown in an area changes (see `watchers`). Returns how to stop. */
  onShown(fn: () => void): () => void {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  }

  private lakeBump = false;
  /** The lakes of the areas, drawn on the world's map for the areas that do not show their own land now. */
  private drawLakes() {
    if (!this.lakeLayer || !this.layer) return;
    const doc = useDoc.getState().doc;
    const lakes = new Map<string, AreaLake[]>();
    const own = new Set<string>();
    for (const a of Object.values(doc.areas)) {
      if (!a.lakes?.length) continue;
      lakes.set(a.id, a.lakes);
      if (this.layer.has(a.id)) own.add(a.id);
    }
    this.lakeLayer.set(lakes, own, STYLE_PRESETS[doc.view.style] ?? STYLE_PRESETS.parchment);
    this.renderer?.requestRender();
  }

  private recordLakesSoon(land: AreaLand) {
    clearTimeout(this.lakeRecordTimers.get(land.id));
    this.lakeRecordTimers.set(
      land.id,
      window.setTimeout(() => {
        this.lakeRecordTimers.delete(land.id);
        if (this.lands.get(land.id) === land) this.recordLakes(land);
      }, 0),
    );
  }

  /**
   * What the world keeps of an area's own lakes (see AreaLake in the model), made again from the
   * area's land: each lake's place, level, area, depth and shore. A lake that was there before
   * keeps its record's id and its name (the old record whose place lies on its water).
   */
  private recordLakes(land: AreaLand) {
    const area = useDoc.getState().doc.areas[land.id];
    if (!area) return;
    const m = land.model;
    const W = m.W;
    const shapes = lakeShapes(land.ownLakeLevels(), W, (k) => m.height.get(k % W, (k / W) | 0));
    const old = area.lakes ?? [];
    const taken = new Set<string>();
    const near = (v: number) => Math.round(v * 1000) / 1000;
    const lakes: AreaLake[] = shapes.map((s) => {
      const was = old.find((o) => {
        if (taken.has(o.id)) return false;
        const [ax, ay] = land.toArea(o.at[0], o.at[1]);
        return s.has(Math.floor(ay) * W + Math.floor(ax));
      });
      if (was) taken.add(was.id);
      const [x, y] = land.toWorld(s.at[0], s.at[1]);
      return {
        id: was?.id ?? uid('lake-'),
        ...(was?.name ? { name: was.name } : {}),
        at: [near(x), near(y)],
        level: Math.round(s.level * 100) / 100,
        areaKm2: s.cells * land.cellKm * land.cellKm,
        maxDepth: Math.round(s.maxDepth * 10) / 10,
        shore: s.shore.map((ring) => {
          const out: number[] = [];
          for (let i = 0; i < ring.length; i += 2) {
            const [wx, wy] = land.toWorld(ring[i], ring[i + 1]);
            out.push(near(wx), near(wy));
          }
          return out;
        }),
      };
    });
    if (JSON.stringify(lakes) === JSON.stringify(old)) return;
    useDoc.getState().amend((doc) => {
      const a = doc.areas[land.id];
      if (!a) return {};
      const { lakes: _was, ...rest } = a;
      return { areas: { ...doc.areas, [land.id]: lakes.length ? { ...rest, lakes } : rest } };
    });
  }

  /** The areas whose ground changed, waiting to have their lakes made again. */
  private lakeTimers = new Map<string, number>();

  private lakesSoon(land: AreaLand) {
    clearTimeout(this.lakeTimers.get(land.id));
    this.lakeTimers.set(
      land.id,
      window.setTimeout(() => {
        this.lakeTimers.delete(land.id);
        if (this.lands.get(land.id) === land) land.lakesFollowGround();
      }, LAKES_REST_MS),
    );
  }

  private tellShown() {
    for (const fn of this.watchers) fn();
  }
  /** Areas whose world changed under them, waiting to have their base made again. */
  private stale = new Set<string>();
  private rebaseTimer = 0;

  /** A relief stroke on the world is going on: the areas follow when it ends, in its step of the history. */
  private worldStroke = false;

  private scheduleRebase() {
    if (this.worldStroke) return;
    clearTimeout(this.rebaseTimer);
    this.rebaseTimer = window.setTimeout(() => this.rebaseStale(), 250);
  }

  /** Make the base of the areas whose world changed again; their detail rides or goes by the brush's setting. Returns their undo records. */
  private rebaseStale(): { land: AreaLand; change: TileChange }[] {
    clearTimeout(this.rebaseTimer);
    const out: { land: AreaLand; change: TileChange }[] = [];
    const paths = useDoc.getState().doc.paths;
    const mode = useEditor.getState().areaUnderWorld;
    for (const id of this.stale) {
      const land = this.lands.get(id);
      if (!land) continue;
      // (an area with no detail of its own yet is the kernel's relief, made again whatever the setting)
      const change = land.rebase(paths, land.fresh ? 'keep' : mode);
      this.waterChanged(land);
      if (change) out.push({ land, change });
    }
    this.stale.clear();
    if (out.length) this.onChange?.();
    return out;
  }

  mount(renderer: MapRenderer, world: TerrainModel, projectId: string) {
    this.unmount();
    this.renderer = renderer;
    this.world = world;
    this.projectId = projectId;
    this.layer = new AreaTerrainLayer(renderer);
    renderer.insertAfterTerrain(this.layer);
    // (the areas' lakes as the world keeps them, drawn under the areas' own land: see AreaLakeLayer)
    this.lakeLayer = new AreaLakeLayer();
    renderer.insertAfterTerrain(this.lakeLayer);
    this.unsubs.push(
      // the world's biomes, lakes and painted water show through the areas over it
      world.subscribe((layer, rect) => {
        // the world's relief changed under an area: its base is made again (soon after, once)
        if (layer === 'height') {
          for (const land of this.lands.values()) if (!rect || this.meets(land, { x0: rect.x0 - 2, y0: rect.y0 - 2, x1: rect.x1 + 2, y1: rect.y1 + 2 })) this.stale.add(land.id);
          if (this.stale.size) this.scheduleRebase();
          return;
        }
        if (layer !== 'biome' && layer !== 'lake' && layer !== 'water') return;
        for (const land of this.lands.values()) if (!rect || this.meets(land, rect)) {
          land.derive(rect);
          if (layer === 'lake') this.waterChanged(land);
        }
      }),
      renderer.onView(() => this.schedule()),
      useDoc.subscribe((s, prev) => {
        if (s.doc.sources !== prev.doc.sources) for (const land of this.lands.values()) this.waterChanged(land);
        if (s.doc.paths !== prev.doc.paths)
          for (const land of this.lands.values())
            // (a river moved over an area moves its bed: its base is made again)
            if (land.syncRivers(s.doc.paths)) {
              this.stale.add(land.id);
              this.scheduleRebase();
            }
        // (an area's frame changed, by hand or by an undo: its land is laid in the new frame at once,
        // before anything else is done to it)
        if (s.doc.areas !== prev.doc.areas)
          for (const land of [...this.lands.values()]) {
            const a = s.doc.areas[land.id];
            if (a && (a.x !== land.rect.x || a.y !== land.rect.y || a.w !== land.rect.w || a.h !== land.rect.h)) this.reframe(land, a);
            else if (a?.water !== prev.doc.areas[land.id]?.water) this.restoreWater(land, a);
          }
        if (s.doc.areas !== prev.doc.areas) this.markKernels();
        if (s.doc.areas !== prev.doc.areas) this.schedule(0);
        if (s.doc.areas !== prev.doc.areas || s.doc.view.style !== prev.doc.view.style) this.drawLakes();
      }),
    );
    // tiles of areas deleted in an earlier session go
    void dropOrphanAreaTiles(projectId, new Set(Object.keys(useDoc.getState().doc.areas))).catch((e) => console.warn('Could not tidy the areas’ tiles', e));
    this.schedule(0);
  }

  unmount() {
    placeFlow.stop();
    clearTimeout(this.timer);
    for (const timer of this.lakeTimers.values()) clearTimeout(timer);
    this.lakeTimers.clear();
    for (const u of this.unsubs) u();
    this.unsubs = [];
    for (const stop of this.watching.values()) stop();
    this.watching.clear();
    for (const land of this.lands.values()) land.dispose();
    this.lands.clear();
    this.steady.dispose();
    clearTimeout(this.rebaseTimer);
    this.stale.clear();
    this.surfaces.clear();
    this.loading.clear();
    this.layer?.destroy();
    this.layer = null;
    for (const timer of this.lakeRecordTimers.values()) clearTimeout(timer);
    this.lakeRecordTimers.clear();
    this.lakeLayer?.destroy();
    this.lakeLayer = null;
    this.renderer = null;
    this.world = null;
    this.insideId = null;
    this.worldBrushes = null;
    this.seen = [];
  }

  /** How each open land's model is watched (see `watch`): stopped when the land goes or takes another model. */
  private watching = new Map<string, () => void>();

  /** An open land's model is watched: the project is kept after a change, its lakes follow its ground. */
  private watch(land: AreaLand) {
    this.watching.get(land.id)?.();
    // (its middle level's ground is sculpted too: the project is kept, what shows the land is told)
    const mid = land.middle?.model.subscribe((layer) => {
      if (layer === 'height' || layer === 'lake') this.waterChanged(land);
      this.onChange?.();
      this.tellShown();
    });
    const own = this.watchModel(land);
    this.watching.set(land.id, () => {
      own();
      mid?.();
    });
  }

  private watchModel(land: AreaLand): () => void {
    return (
      land.model.subscribe((layer) => {
        if (layer === 'height' || layer === 'lake') this.waterChanged(land);
        this.onChange?.();
        this.tellShown();
        // (its ground changed: its lakes' shores go by it, made again once the brush rests)
        if (layer === 'height') this.lakesSoon(land);
        // (its lakes, or the ground under them, changed: what shows a selected lake's figures is worked out again, once)
        if ((layer === 'lake' || layer === 'height') && !this.lakeBump) {
          this.lakeBump = true;
          queueMicrotask(() => {
            this.lakeBump = false;
            useEditor.getState().set({ lakeRev: useEditor.getState().lakeRev + 1 });
          });
        }
      })
    );
  }

  /**
   * An open area's frame changed. A place on the lattice is laid in the new frame as the same
   * place (see AreaLand.reframe): what shows it and watches it takes its new model. An area with
   * a grid of its own changes its frame only while it has no relief: its land, made for the old
   * frame and not kept, goes.
   */
  private reframe(land: AreaLand, area: DetailArea) {
    if (!land.sparse) {
      if (land.fresh && land.id !== this.insideId) this.close(land.id);
      return;
    }
    if (land === this.inside) placeFlow.stop();
    const shown = !!this.layer?.has(land.id);
    this.layer?.remove(land.id);
    clearTimeout(this.lakeTimers.get(land.id));
    this.lakeTimers.delete(land.id);
    land.reframe(area);
    this.watch(land);
    if (shown) this.layer?.add(land);
    this.restoreWater(land, area);
    if (land.id === this.insideId) this.renderer?.camera.setBounds(area);
    this.drawLakes();
    this.tellShown();
    this.onChange?.();
    this.renderer?.requestRender();
  }

  /** Places being painted in without having been entered: not let go of while the brush is down, though nothing is kept of them yet. */
  private held = new Set<string>();

  /**
   * The place a fine stroke at a point of the world is painted in: the smallest area that holds
   * the point and whose grid holds the brush (`group`, `radiusKm`), opened and shown; or, where
   * there is none, a place made by itself about the point (AUTO_PLACE_KM across, or less beside
   * another area; inside a larger place whose cell is too coarse for the brush, within it), with
   * no step of its own in the history: the stroke's step makes it, and takes it away again when
   * undone. Held until `release`. Null: no place can be had here (`why` says it), and the stroke
   * is the world's.
   */
  async auto(x: number, y: number, group: string, radiusKm: number): Promise<{ land: AreaLand; made: boolean; grew: boolean } | { land: null; why: 'fine' | 'room' }> {
    const world = this.world;
    if (!world || !this.layer) return { land: null, why: 'room' };
    const geo = world.geo;
    const areas = useDoc.getState().doc.areas;
    // (the areas that hold the point, the smallest first; of them the smallest whose grid holds the
    // brush: a larger place about a fine one has a cell of metres, too coarse for a brush of one)
    const holding = Object.values(areas)
      .filter((a) => {
        const dx = geo.deltaX(a.x, x);
        return dx >= 0 && dx < a.w && y >= a.y && y < a.y + a.h;
      })
      .sort((a, b) => a.w * a.h - b.w * b.h);
    const have = holding.find((a) => radiusKm >= brushLeast(gridOf(geo, a).cellKm, group) * (1 - 1e-9)) ?? null;
    let id = have?.id ?? null;
    let before: Record<string, DetailArea> | null = null;
    // (a place on the lattice grows to take the stroke in: the one the stroke begins in, when it
    // begins by its edge; or, begun on open ground, the nearest one within a place's breadth)
    let grew: { x: number; y: number; w: number; h: number; cells: number } | null = null;
    const near = have?.lattice ? have : !holding.length ? this.placeBeside(areas, x, y) : null;
    if (near) {
      const to = this.grownFrame(areas, near, x, y);
      if (to) {
        grew = { x: near.x, y: near.y, w: near.w, h: near.h, cells: near.cells };
        id = near.id;
        // (its land, if open, is laid in the new frame at once: see `reframe`)
        setAreas(relinkAreas(geo, { ...areas, [near.id]: { ...near, ...to, cells: Math.round(Math.max(to.w, to.h) * near.lattice!) } }));
      }
    }
    if (!id) {
      // (a place of a kilometre about the point, moved to lie on the map, and within the place
      // that holds the point if there is one; beside another area, a smaller one)
      let rect: Rect | null = null;
      let fine = false;
      const outer = holding[0];
      // (the place lies on the world's lattice: a cell of about a metre, its frame on whole tiles)
      const lattice = latticeAt(geo, y);
      // (about the point; or, where that would lie across a place beside it, moved off so that the
      // point is by one of its sides or in a corner of it: a stroke begun by a place's edge gets a
      // place that lies against that place)
      const OFF: [number, number][] = [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5], [0.5, 0.1], [0.5, 0.9], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9], [0.02, 0.5], [0.98, 0.5], [0.5, 0.02], [0.5, 0.98]];
      search: for (const km of [AUTO_PLACE_KM, AUTO_PLACE_KM / 2, AREA_MIN_KM]) {
        const c0 = rectAround(geo, x, y, km, km);
        for (const [fx, fy] of OFF) {
          const r: Rect = { x: c0.x + (0.5 - fx) * c0.w, y: c0.y + (0.5 - fy) * c0.h, w: c0.w, h: c0.h };
          r.y = Math.min(Math.max(0, r.y), world.H - r.h);
          if (!geo.wraps) r.x = Math.min(Math.max(0, r.x), world.W - r.w);
          if (outer && r.w <= outer.w && r.h <= outer.h) {
            r.x = outer.x + Math.min(Math.max(0, geo.deltaX(outer.x, r.x)), outer.w - r.w);
            r.y = Math.min(Math.max(outer.y, r.y), outer.y + outer.h - r.h);
          }
          const on = onLattice(geo, world, r, lattice);
          const c = checkArea(geo, world, areas, on, Math.round(Math.max(on.w, on.h) * lattice));
          if (!c.problem) {
            rect = on;
            break search;
          }
          // (a place of this size would be no finer than what it lies in, wherever it is put: a smaller one is tried)
          if (c.problem === 'coarse') {
            fine = true;
            break;
          }
        }
      }
      if (rect) {
        id = 'area-' + crypto.randomUUID().slice(0, 8);
        const area: DetailArea = { id, name: nextAreaName(areas, t('Place')), kind: 'relief', x: rect.x, y: rect.y, w: rect.w, h: rect.h, cells: Math.round(Math.max(rect.w, rect.h) * lattice), lattice, createdAt: Date.now() };
        before = areas;
        setAreas(relinkAreas(geo, { ...areas, [id]: area }));
      }
      // (no place can be made: the finest there is at the point will do, coarse as it is for this brush)
      else if (outer) id = outer.id;
      // (none at all: the world's own grid is nearly as fine as a place's, and the stroke is the world's; or there is no room)
      else return { land: null, why: fine ? 'fine' : 'room' };
    }
    this.held.add(id);
    const land = await this.open(id);
    if (!land) {
      this.held.delete(id);
      if (before) setAreas(before);
      return { land: null, why: 'room' };
    }
    if (before) land.auto = before;
    if (grew) land.grown = grew;
    this.layer?.add(land);
    this.tellShown();
    // (a broad relief stroke is sculpted on the place's middle level, a fine one on its fine grid)
    const level = land.middle && group === 'terrain' && radiusKm >= AreaLands.BROAD_CELLS * land.middle.cellKm * (1 - 1e-9) ? land.middle : land;
    return { land: level, made: !!before, grew: !!grew };
  }

  /** A relief brush of this radius or more, in cells of a place's middle level, is sculpted on that level: finer ones on the fine grid. */
  private static readonly BROAD_CELLS = 4;

  /**
   * Whether a relief stroke of a brush as coarse as the world's grid holds, begun at a point, is
   * a place's all the same, sculpted on its middle level: the point lies in a place on the
   * lattice that has such a level and is seen on the screen, and the brush is no more than a
   * quarter of the place across. (Finer strokes are a place's always; broader ones, the world's.)
   */
  broadInPlace(x: number, y: number, radiusKm: number): boolean {
    const world = this.world;
    if (!world) return false;
    const geo = world.geo;
    for (const a of Object.values(useDoc.getState().doc.areas)) {
      if (!a.lattice || a.lattice < MIDDLE_RATIO * 4) continue;
      const dx = geo.deltaX(a.x, x);
      if (dx < 0 || dx >= a.w || y < a.y || y >= a.y + a.h || !this.wanted(a)) continue;
      const { wKm, hKm } = rectKm(geo, a);
      return radiusKm * 2 <= Math.min(wKm, hKm) / 4;
    }
    return false;
  }

  /** How near a place on the lattice a stroke on open ground must begin for the place to grow over it instead of another being made (km from its frame). */
  private static readonly BESIDE_KM = AUTO_PLACE_KM;

  /** The place on the lattice nearest a point that lies outside every area, if one is within BESIDE_KM of it. */
  private placeBeside(areas: Record<string, DetailArea>, x: number, y: number): DetailArea | null {
    const geo = this.world!.geo;
    let best: DetailArea | null = null;
    let least = AreaLands.BESIDE_KM;
    for (const a of Object.values(areas)) {
      if (!a.lattice) continue;
      const dx = geo.deltaX(a.x, x);
      const offX = Math.max(0, -dx, dx - a.w) * Math.abs(geo.kmPerCellX(y));
      const offY = Math.max(0, a.y - y, y - a.y - a.h) * geo.kmPerCellY;
      const far = Math.hypot(offX, offY);
      if (far < least) {
        least = far;
        best = a;
      }
    }
    return best;
  }

  /**
   * The frame a place on the lattice grows to so that a stroke begun at a point has room: its
   * own frame and a square about the point (AUTO_PLACE_KM across; half that where the larger
   * will not do), as one. Null: the point has that room already, or the place cannot grow there
   * (it would be over the limit, or run into another area).
   */
  private grownFrame(areas: Record<string, DetailArea>, place: DetailArea, x: number, y: number): Rect | null {
    const world = this.world!;
    const geo = world.geo;
    for (const km of [AUTO_PLACE_KM, AUTO_PLACE_KM / 2]) {
      const about = onLattice(geo, world, rectAround(geo, x, y, km, km), place.lattice!);
      // (on a planet: the square as it lies beside the place, not a turn of the world away)
      const ax = place.x + geo.deltaX(place.x, about.x);
      const x0 = Math.min(place.x, ax);
      const y0 = Math.min(place.y, about.y);
      const to: Rect = { x: x0, y: y0, w: Math.max(place.x + place.w, ax + about.w) - x0, h: Math.max(place.y + place.h, about.y + about.h) - y0 };
      if (to.x === place.x && to.y === place.y && to.w === place.w && to.h === place.h) return null;
      const c = checkPlace(geo, world, areas, to, place.id);
      if (!c.problem && c.rect) return c.rect;
    }
    return null;
  }

  /** An area's frame put back as it was (a place grown for a stroke that came to nothing, or whose stroke is undone). */
  private setFrame(id: string, f: { x: number; y: number; w: number; h: number; cells: number }) {
    const areas = useDoc.getState().doc.areas;
    const a = areas[id];
    if (!a || !this.world) return;
    setAreas(relinkAreas(this.world.geo, { ...areas, [id]: { ...a, x: f.x, y: f.y, w: f.w, h: f.h, cells: f.cells } }));
  }

  /** A stroke in a place painted in without being entered has ended: a place made for it that it left unchanged goes. */
  release(level: AreaLand) {
    // (the stroke may have been on the place's middle level)
    const land = level.owner ?? level;
    this.held.delete(land.id);
    // (grown for a stroke that changed nothing: its frame is as it was)
    if (land.grown) {
      const was = land.grown;
      land.grown = null;
      this.setFrame(land.id, was);
    }
    if (land.auto && land.fresh) {
      setAreas(land.auto);
      land.auto = null;
      this.close(land.id);
    }
    this.schedule(0);
  }

  private restoreWater(land: AreaLand, area?: DetailArea) {
    this.steady.cancel(land);
    const saved = area?.water && unpackWater(land, area.water);
    this.showWater(land, saved ?? null);
    if (!saved && (!land.fresh || land.edited)) this.waterChanged(land);
  }

  private waterChanged(land: AreaLand) {
    if (this.layer?.has(land.id)) this.steady.request(land);
  }

  private showWater(land: AreaLand, frame: FlowFrame | null) {
    if (frame) this.surfaces.set(land.id, frame);
    else this.surfaces.delete(land.id);
    if (usePlaceFlow.getState().land !== land) this.layer?.setWater(land.id, frame);
  }

  surface(id: string) {
    return this.surfaces.get(id);
  }

  /** Undefined beyond a calculated surface. Within it the old course may
   * have run dry, in which case it must not prevent building there. */
  waterAt(level: AreaLand | null, x: number, y: number): boolean | undefined {
    const land = level?.owner ?? level;
    if (!land?.holds(x, y)) return;
    const frame = this.surface(land.id);
    if (!frame) return;
    const [u, v] = land.toArea(x, y);
    return !!sampleWater(frame, u / land.nx, v / land.ny, level?.owner ? null : land.model.drawnHeightAt(u, v));
  }

  startWater() {
    const land = this.inside;
    if (!land || !this.layer) return;
    placeFlow.start(land, (frame) => this.layer?.setWater(land.id, frame ?? this.surface(land.id) ?? null), this.surface(land.id));
  }

  /** The land of the area being worked in, if any. */
  get inside(): AreaLand | null {
    return this.insideId ? (this.lands.get(this.insideId) ?? null) : null;
  }

  get(id: string): AreaLand | undefined {
    return this.lands.get(id);
  }

  /** The areas shown with their own relief now. */
  shown(): AreaLand[] {
    return [...this.lands.values()].filter((land) => this.layer?.has(land.id));
  }

  /** Light the picked land's shore in an area by a mask of the area's own (see AreaTerrainLayer.setPicked; null: by the world's cells' mask). */
  setPicked(id: string, mask: Uint8Array | null, size: number) {
    this.layer?.setPicked(id, mask, size);
  }

  /** The area shown with its own relief at a place of the world, if any: the land drawn there is its own. */
  shownAt(x: number, y: number): AreaLand | null {
    for (const land of this.lands.values()) {
      const r = land.rect;
      // (a place on the lattice shows its own land only in the tiles it draws now: elsewhere the land seen is the world's)
      if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) continue;
      if (this.layer?.drawsAt(land.id, ...land.toArea(x, y))) return land;
      // (from afar the place shows its middle level there: that is the land seen; on a small map, a
      // coarser picture of its fine land, which is the land seen then too: see AreaLand.afar)
      if (land.afar && this.layer?.drawsAt(land.afar.id, ...land.afar.toArea(x, y))) return land.middle ?? land;
    }
    return null;
  }

  /**
   * The area whose own land lies at a place of the world as a close view shows it, whether or
   * not its tile there is drawn at this moment. A place on the lattice draws the tiles in view
   * (see `shownAt`); what is worked out ahead of the drawing, about the view's edge and past it,
   * must go by the same land, or it goes by the world's coarse one and is found wrong when the
   * view comes there: trees stood in the water off a place's shore. Null: no area is shown there.
   */
  closeAt(x: number, y: number): AreaLand | null {
    for (const land of this.lands.values()) {
      const r = land.rect;
      if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) continue;
      if (this.layer?.shows(land.id)) return land;
    }
    return null;
  }

  /** The place on the lattice that shows its own land at a place of the world, if any (see `shownAt`). */
  placeShownAt(x: number, y: number): AreaLand | null {
    const land = this.shownAt(x, y);
    return land?.sparse && !land.owner ? land : null;
  }

  /** Whether a rect of world cells meets an area's frame. */
  private meets(land: AreaLand, r: CellRect): boolean {
    const geo = this.world!.geo;
    const dx = geo.deltaX(land.rect.x, r.x0);
    return dx <= land.rect.w && dx + (r.x1 - r.x0 + 1) >= 0 && r.y0 <= land.rect.y + land.rect.h && r.y1 + 1 >= land.rect.y;
  }

  private schedule(ms = 120) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.update(), ms);
  }

  /** Whether an area is in view and wide enough on screen to be shown with its relief. */
  private wanted(a: DetailArea): boolean {
    const cam = this.renderer?.camera;
    if (!cam || !this.world) return false;
    if (Math.max(a.w, a.h) * cam.zoom < SHOW_PX) return false;
    const v = cam.visible;
    const dx = this.world.geo.deltaX(v.x0, a.x);
    return dx < v.x1 - v.x0 && dx + a.w > 0 && a.y < v.y1 && a.y + a.h > v.y0;
  }

  /**
   * Whether an area's own land is what the map shows of it, entered or not: it has relief of its
   * own kept, or something stands in it. What stands in a place stands on the place's ground (a
   * house by its shore, a jetty over its water), and the world's map draws that ground a little
   * otherwise (its shore is fretted close up, the place's is not): shown on the world's land, a
   * place's houses by the water stood in it as soon as the place was left.
   */
  private own(a: DetailArea): boolean {
    return !!a.baked || !!a.water || builtOn(a);
  }

  /**
   * A place something was first built in, no relief of its own kept: it is told the kernel its
   * ground was laid by (see DetailArea.kernel), so that what stands in it stays on that ground
   * when the map is opened again, whatever kernel new places are laid by then. Its land is open:
   * it is what the building was planned on.
   */
  private markKernels() {
    const areas = useDoc.getState().doc.areas;
    const mark: Record<string, number> = {};
    for (const land of this.lands.values()) {
      const a = areas[land.id];
      if (a && !a.baked && a.kernel === undefined && builtOn(a)) mark[a.id] = land.kernelVersion;
    }
    if (!Object.keys(mark).length) return;
    // (after the step that built it is in the history, and as a part of it: told while a change is
    // being told, the step is not there yet)
    queueMicrotask(() => {
      useDoc.getState().amend((doc) => ({ areas: Object.fromEntries(Object.entries(doc.areas).map(([id, a]) => [id, id in mark && !a.baked && a.kernel === undefined ? { ...a, kernel: mark[id] } : a])) }));
      history.refreshTop();
    });
  }

  /** Load the areas in view, show those that exist, let go of those not wanted. */
  private async update() {
    if (!this.layer || !this.world) return;
    const areas = useDoc.getState().doc.areas;
    for (const a of Object.values(areas)) {
      if (!this.own(a) || !this.wanted(a)) continue;
      this.seen = [...this.seen.filter((id) => id !== a.id), a.id];
      if (!this.lands.has(a.id)) void this.open(a.id);
    }
    for (const [id, land] of this.lands) {
      const a = areas[id];
      // (an area deleted is hidden, not dropped: undoing the deletion brings it back as it was)
      if (!a || (!this.wanted(a) && id !== this.insideId && !this.held.has(id))) {
        if (this.layer.has(id)) {
          this.steady.cancel(land);
          this.surfaces.delete(id);
          this.layer.remove(id);
          if (land.sparse) land.forget();
          land.afar?.forget();
        }
      } else if (land.fresh && id !== this.insideId && !this.held.has(id) && !this.own(a)) this.close(id);
      else if (!this.layer.has(id)) {
        this.layer.add(land);
        this.restoreWater(land, a);
      }
    }
    this.drawLakes();
    // the least lately seen go, unless worked in or edited
    const idle = this.seen.filter((id) => this.lands.has(id) && id !== this.insideId && !this.lands.get(id)!.edited && !(areas[id] && this.wanted(areas[id])));
    for (const id of idle.slice(0, Math.max(0, idle.length - KEEP_OPEN))) this.close(id);
  }

  private close(id: string) {
    this.layer?.remove(id);
    this.drawLakes();
    this.tellShown();
    this.watching.get(id)?.();
    this.watching.delete(id);
    const land = this.lands.get(id);
    if (land) {
      this.steady.cancel(land);
      land.dispose();
    }
    this.lands.delete(id);
    this.surfaces.delete(id);
    this.seen = this.seen.filter((x) => x !== id);
  }

  /** An area's land: as it was kept, or (without relief yet) made by the kernel, not kept until edited. */
  open(id: string): Promise<AreaLand | null> {
    const have = this.lands.get(id);
    if (have) return Promise.resolve(have);
    const busy = this.loading.get(id);
    if (busy) return busy;
    const p = (async () => {
      const world = this.world;
      const area = useDoc.getState().doc.areas[id];
      if (!world || !area || !this.projectId) return null;
      // (the shore's fretting a new place is laid with is the map's, by its seed: as the map's shader and its fine land lay it)
      const land = new AreaLand(world, area, null, patternSeed(useDoc.getState().meta?.seed ?? 0));
      const paths = useDoc.getState().doc.paths;
      const kept = area.baked ? await loadAreaTiles(this.projectId, id) : null;
      if (this.world !== world) return null;
      if (kept && kept.size) {
        // (an area kept by builds before 13 Nov 2026 holds whole heights: kept as detail from now on)
        const whole = !area.baked?.detail;
        land.load(land.fromStore(kept, 'detail'), paths, whole);
        if (whole && area.baked) useDoc.getState().amend((doc) => (doc.areas[id] ? { areas: { ...doc.areas, [id]: { ...doc.areas[id], baked: { ...area.baked!, detail: true } } } } : {}));
      } else {
        land.bake(paths);
        // (a place on the lattice keeps only the tiles worked on: with none of heights kept it is still a place kept)
        if (land.sparse && area.baked) land.fresh = false;
      }
      // (what was sculpted on its middle level, kept as its own)
      if (land.middle && area.baked) {
        const mid = await loadAreaTiles(this.projectId, land.middle.id);
        if (this.world !== world) return null;
        if (mid.size) land.middle.load(land.middle.fromStore(mid, 'detail'), paths);
      }
      // (the lakes made in it, kept with it)
      if (area.baked) {
        const lakes = await loadAreaLakeTiles(this.projectId, id);
        if (this.world !== world) return null;
        land.loadLakes(land.fromStore(lakes, 'lakes'));
        // (and the biomes painted in it)
        const biomes = await loadAreaBiomeTiles(this.projectId, id);
        if (this.world !== world) return null;
        land.loadBiomes(land.fromStore(biomes, 'biomes'));
      }
      // (rivers first: the wide ones' water stands in the lakes' layer, which deriving lays out)
      land.syncRivers(paths, false);
      land.derive();
      this.watch(land);
      this.lands.set(id, land);
      const current = useDoc.getState().doc.areas[id];
      if (current) {
        this.layer?.add(land);
        this.restoreWater(land, current);
        this.schedule();
      }
      // (what the world keeps of its lakes: made again now, and whenever they change)
      land.onLakes = () => this.recordLakesSoon(land);
      this.recordLakes(land);
      this.drawLakes();
      this.tellShown();
      return land;
    })().finally(() => this.loading.delete(id));
    this.loading.set(id, p);
    return p;
  }

  /** Work inside an area: its land is opened and shown, the view kept to it, the brushes sized to it. */
  async enter(id: string) {
    const st = useEditor.getState();
    const area = useDoc.getState().doc.areas[id];
    if (!area || !this.renderer) return;
    if (this.insideId && this.insideId !== id) this.leave();
    st.set({ busy: area.baked ? t('Opening the place…') : t('Making the place’s relief…'), busyCancel: null });
    let land: AreaLand | null = null;
    try {
      land = await this.open(id);
    } finally {
      st.set({ busy: null });
    }
    if (!land || useEditor.getState().insideArea !== id) return;
    this.insideId = id;
    this.layer?.add(land);
    const cam = this.renderer.camera;
    cam.setBounds(area);
    const zoom = (Math.min(cam.viewW, cam.viewH) * 0.8) / Math.max(area.w, area.h);
    cam.centerOn(this.world!.geo.wrapX(area.x + area.w / 2), area.y + area.h / 2, zoom);
    this.renderer.viewChanged();
    // brushes of the area's scale: about a tenth of it across
    this.worldBrushes = st.brushes;
    const geo = land.model.geo;
    const longKm = Math.max(land.nx, land.ny) * land.cellKm;
    for (const g of ['terrain'] as const) {
      const r = brushRange(geo, g);
      st.setBrush(g, { radiusKm: Math.min(r.max, Math.max(r.min, longKm / 12)) });
    }
    st.notify(t('Inside “{name}”: brushes shape its own fine grid. Esc leaves it.', { name: area.name }));
  }

  /** Leave the place being worked in: the view is free again, the brushes as they were. */
  leave() {
    const id = this.insideId;
    if (!id) return;
    placeFlow.stop();
    this.insideId = null;
    this.renderer?.camera.setBounds(null);
    this.renderer?.viewChanged();
    if (this.worldBrushes) {
      useEditor.getState().set({ brushes: this.worldBrushes });
      // (and the size asked for is the world's again, not the area's)
      useEditor.getState().setBrush('terrain', { radiusKm: this.worldBrushes.terrain.radiusKm });
    }
    this.worldBrushes = null;
    const land = this.lands.get(id);
    // (entered and left without an edit: it was never kept, and goes, unless something stands in it: see `own`)
    const area = useDoc.getState().doc.areas[id];
    if (land?.fresh && (!area || !this.own(area))) this.close(id);
    this.schedule(0);
  }

  /**
   * A brush stroke inside an area ended: the first edit makes the area's relief its own, kept from
   * now on (as the detail over the world's relief). One step in the history.
   */
  strokeEnded(land: AreaLand, change: TileChange, label: string, marks: TileChange | null = null, extra: { undo(): void; redo(): void } | null = null) {
    // (a biome brush: what it painted is the area's own from now on, on its fine grid; `extra`:
    // what else the stroke did, the Eraser's lines and objects, in the same step of the history)
    if (change.layer === 'biome') {
      this.edited(land, [], null, label, land.adoptBiomes(change), extra);
      return;
    }
    // (`marks`: ground the stroke took under the sea's level was left to the water or marked dry
    // while it was painted, see dryLand.ts; the marks are the area's own)
    // (a middle level has no lakes or marks of its own: they are the place's fine level's)
    const dry = marks && !land.owner ? land.adoptLakes(marks) : null;
    // (the lakes made in the area follow its new ground, in the stroke's own step; and all its
    // lakes are made again by that ground here, so not once more when the brush has rested)
    const own = joinOwnLakes(dry, land.ownLakesFollow(change));
    clearTimeout(this.lakeTimers.get(land.id));
    this.lakeTimers.delete(land.id);
    this.edited(land, [change], own, label);
  }

  /**
   * An edit inside an area, as one step of the history: changes of its rasters (already applied)
   * and of its own lakes (`own`: their tiles before and after, already in place). The area is
   * kept from now on.
   */
  edited(land: AreaLand, changes: TileChange[], own: OwnLakes | null, label: string, biomes: OwnBiomes | null = null, extra: { undo(): void; redo(): void } | null = null) {
    if (!changes.length && !own && !biomes && !extra) return;
    // (a place on the lattice: the hand detail of the tiles the edit wrote to is told from them now,
    // while the world under the place is as it was when the edit was made; and after each undo and redo)
    if (land.sparse) land.settle();
    // (the place grew to take this stroke in: the growth is the stroke's own, taken back and done again with it)
    // (`land` may be a place's middle level, a broad stroke's: the place is the one kept and framed)
    const place = land.owner ?? land;
    const was = place.grown;
    place.grown = null;
    const now = useDoc.getState().doc.areas[place.id];
    const grown = was && now ? { was, now: { x: now.x, y: now.y, w: now.w, h: now.h, cells: now.cells } } : null;
    const kept = this.keptFromNow(place);
    // An explicitly saved preview belongs to the old bed. The same undo
    // that restores the bed must restore that preview, including after reload.
    const oldWater = own || changes.some((c) => c.layer === 'height') ? now?.water : undefined;
    const preview = (restore: boolean) => {
      if (!oldWater) return;
      const areas = useDoc.getState().doc.areas;
      if (!areas[place.id]) return;
      const { water: _water, ...area } = areas[place.id];
      setAreas({ ...areas, [place.id]: restore ? { ...area, water: oldWater } : area });
    };
    preview(false);
    let bytes = oldWater?.data.length ?? 0;
    for (const c of changes) for (const v of [...c.before.values(), ...c.after.values()]) bytes += v?.byteLength ?? 0;
    if (own) for (const v of [...own.before.values(), ...own.after.values()]) bytes += v?.byteLength ?? 0;
    if (biomes) for (const v of [...biomes.before.values(), ...biomes.after.values()]) bytes += v?.byteLength ?? 0;
    history.push({
      label,
      cost: bytes,
      undo: () => {
        for (const c of changes.slice().reverse()) land.model.applyTiles(c, 'before');
        if (own) land.setOwnLakes(own.before);
        if (biomes) land.setOwnBiomes(biomes.before);
        if (land.sparse) land.settle();
        extra?.undo();
        kept.undo();
        // (last: the stroke's tiles are undone in the frame they were made in)
        if (grown) this.setFrame(place.id, grown.was);
        preview(true);
      },
      redo: () => {
        if (grown) this.setFrame(place.id, grown.now);
        for (const c of changes) land.model.applyTiles(c, 'after');
        if (own) land.setOwnLakes(own.after);
        if (biomes) land.setOwnBiomes(biomes.after);
        if (land.sparse) land.settle();
        extra?.redo();
        kept.redo();
        preview(false);
      },
    });
    this.onChange?.();
  }

  /**
   * An area is edited: if it is its first edit, its land is its own from now on, kept with the
   * map. Returns how that is taken back and done again, with the edit's own step of the history.
   */
  private keptFromNow(land: AreaLand): { undo(): void; redo(): void } {
    const first = land.fresh;
    land.edited = true;
    if (!first) return { undo: () => {}, redo: () => {} };
    // (a place made by itself for this very edit: before it there was none)
    const made = land.auto;
    land.auto = null;
    const now = useDoc.getState().doc.areas;
    const areasBefore = made ?? now;
    let areasAfter = now;
    land.fresh = false;
    // (an area held whole is kept whole from its first edit; a place on the lattice, by the tiles worked on alone)
    if (!land.sparse) for (const k of land.model.height.tiles.keys()) land.model.persistDirty.height.add(k);
    const seed = (useDoc.getState().meta?.seed ?? 1) >>> 0;
    const a = now[land.id];
    if (a) areasAfter = { ...now, [land.id]: { ...a, baked: { seed, kernel: land.kernelVersion, detail: true } } };
    setAreas(areasAfter);
    return {
      undo: () => {
        land.fresh = true;
        setAreas(areasBefore);
      },
      redo: () => {
        land.fresh = false;
        setAreas(areasAfter);
      },
    };
  }

  /**
   * A stroke on the world ended: the areas it went over have their base made again now, their
   * detail riding on the new land or going where it changed (the brush's setting), in the stroke's
   * own step of the history. Returns what its undo and redo do besides the world's.
   */
  afterWorldStroke(): { undo(): void; redo(): void } | null {
    this.worldStroke = false;
    const done = this.rebaseStale();
    if (!done.length) return null;
    const paths = () => useDoc.getState().doc.paths;
    return {
      undo: () => {
        // (the world is back as it was: the areas too, and their base made from it)
        for (const { land, change } of done) {
          this.stale.delete(land.id);
          land.model.applyTiles(change, 'before');
          land.resetBase(paths());
        }
      },
      redo: () => {
        for (const { land, change } of done) {
          this.stale.delete(land.id);
          land.model.applyTiles(change, 'after');
          land.resetBase(paths());
        }
      },
    };
  }

  /** Before a stroke on the world: the areas with relief that it may go over are opened, so their detail can follow. */
  openAround(x: number, y: number, reachCells: number) {
    const geo = this.world?.geo;
    if (!geo) return;
    this.worldStroke = true;
    for (const a of Object.values(useDoc.getState().doc.areas)) {
      if (!a.baked || this.lands.has(a.id)) continue;
      const dx = geo.deltaX(x, a.x + a.w / 2);
      const dy = a.y + a.h / 2 - y;
      if (Math.abs(dx) < reachCells + a.w && Math.abs(dy) < reachCells + a.h) void this.open(a.id);
    }
  }

  /** Whether an area's land has changes not kept yet. */
  dirty(): boolean {
    for (const land of this.lands.values())
      if (!land.fresh && (land.model.persistDirty.height.size || land.lakesDirty.size || land.biomesDirty.size || land.beyondIsDirty || land.middle?.model.persistDirty.height.size || land.middle?.beyondIsDirty)) return true;
    return false;
  }

  /** Keep the areas' changed tiles. */
  async save(projectId: string) {
    for (const land of this.lands.values()) {
      if (land.fresh) continue;
      if (land.model.persistDirty.height.size) await saveAreaTiles(projectId, land.id, land.model, (k) => land.detailTile(k), false, (k) => land.storeIndex(k));
      if (land.lakesDirty.size) {
        const tiles = new Map([...land.lakesDirty].map((k) => [land.storeIndex(k), land.ownLakeTile(k)] as const));
        land.lakesDirty.clear();
        await saveAreaLakeTiles(projectId, land.id, tiles);
      }
      if (land.biomesDirty.size) {
        const tiles = new Map([...land.biomesDirty].map((k) => [land.storeIndex(k), land.ownBiomeTile(k)] as const));
        land.biomesDirty.clear();
        await saveAreaBiomeTiles(projectId, land.id, tiles);
      }
      // (what was sculpted on its middle level)
      const mid = land.middle;
      if (mid?.model.persistDirty.height.size) await saveAreaTiles(projectId, mid.id, mid.model, (k) => mid.detailTile(k), false, (k) => mid.storeIndex(k));
      if (mid?.beyondIsDirty) await saveAreaDetailTiles(projectId, mid.id, mid.takeBeyondDirty().detail);
      // (work hidden outside a place's frame, changed before the frame was drawn in over it)
      if (land.beyondIsDirty) {
        const hidden = land.takeBeyondDirty();
        await saveAreaDetailTiles(projectId, land.id, hidden.detail);
        await saveAreaLakeTiles(projectId, land.id, hidden.lakes);
        await saveAreaBiomeTiles(projectId, land.id, hidden.biomes);
      }
    }
  }

  /** What an area's relief takes on disk, as kept. */
  bytes(id: string): Promise<number> {
    const p = this.projectId;
    if (!p) return Promise.resolve(0);
    return Promise.all([areaTileBytes(p, id), areaTileBytes(p, id + MIDDLE_SUFFIX)]).then(([a, b]) => a + b);
  }
}

function setAreas(areas: Record<string, DetailArea>) {
  useDoc.setState((s) => ({ doc: { ...s.doc, areas }, revision: s.revision + 1 }));
}

export const areaLands = new AreaLands();
