import { assetLibrary } from '../assets/library';
import { ANNOUNCEMENT, ANNOUNCEMENT_KEY, NEWS_KEY, NEWS_SINCE } from '../announcement';
import { refreshGeographyIfShown, resetGeography } from './geography/current';
import { brushRange } from '../terrain/brushes';
import { history } from '../model/history';
import { normalizeDoc, normalizeMeta } from '../persistence/serialization';
import { groupStyle, mapLong, nameGroup } from '../model/names';
import { settlementsOf } from '../model/settlements';
import { previewedPlan } from './village';
import { emptyDocument, NAME_GROUP, type MapDocument, type ProjectMeta } from '../model/types';
import { getSetting, requestPersistentStorage, setSetting } from '../persistence/db';
import { listProjects, loadProject, putProjectRecord } from '../persistence/projects';
import { ensureFonts } from '../render/fonts';
import { MapRenderer } from '../render/MapRenderer';
import { OverlayLayer } from '../render/OverlayLayer';
import { PathLayer } from '../render/PathLayer';
import { RiverField } from '../terrain/riverField';
import { STYLE_PRESETS, hexToNumber } from '../render/styles';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { lightsUp, useHoliday } from '../store/holiday';
import { buildingRiseOf, keepBuildingRise, useDrawProbes, useViewInfo } from '../store/viewInfo';
import type { ProjectionParams } from '../core/projections';
import { ProjectedView } from './projectedView';
import { track } from '../analytics';
import { TerrainModel, type RasterLayer } from '../terrain/TerrainModel';
import { i18n, t } from '../i18n';
import { selectedLake } from './lakes';
import { areaLands } from './areaLands';
import { coverObjects } from './coverObjects';
import { waterFlow } from './waterFlow';
import { fineLand } from './fineLand';
import { watchBorders } from './regions';
import { cancelSources } from './sourceWorker';
import { Autosave } from './autosave';
import { buildLayers, type Layers } from './mapLayers';
import { seaIntoDryLand } from '../terrain/dryLand';
import { PeakWatch } from './peakWatch';
import { parseReliefLibrary, type ReliefLibrary } from '../terrain/reliefDetail';

/** A bump of the lakes' revision is already queued. */
let lakeBump = false;
let lakeGeoTimer = 0;
let riverTimer = 0;
let anchorTimer = 0;

/**
 * Editor runtime: owns the active project's raster model and renderer and
 * keeps them in sync with the Zustand stores. UI and tools talk to this.
 */
class Editor {
  model: TerrainModel | null = null;
  renderer: MapRenderer | null = null;
  layers: Layers | null = null;
  private host: HTMLElement | null = null;
  private unsubs: (() => void)[] = [];
  private initialized = false;
  private mountSeq = 0;
  /** Set by the tool controller once attached. */
  onMounted: (() => void) | null = null;

  async init(host: HTMLElement) {
    this.host = host;
    if (this.initialized) return;
    this.initialized = true;
    useEditor.getState().set({ busy: t('Loading your atlas…') });
    await Promise.all([ensureFonts(), assetLibrary.init()]);
    requestPersistentStorage();
    history.subscribe(() =>
      useEditor.getState().set({ canUndo: history.canUndo, canRedo: history.canRedo, undoLabel: history.undoLabel, redoLabel: history.redoLabel }),
    );
    const last = await getSetting<string | null>('lastProject', null);
    const projects = await listProjects();
    const target = projects.find((p) => p.id === last) ?? projects[0];
    // first launch: no maps yet, so the welcome screen offers how to begin
    if (target) {
      await this.openProject(target.id);
      track('project_reopened');
      // someone who used Loremapper before: what is new since, once (not to a shared map's viewers)
      if (!useEditor.getState().readOnly && (await getSetting<string | null>(ANNOUNCEMENT_KEY, null)) !== ANNOUNCEMENT && !useEditor.getState().dialog) {
        useEditor.getState().set({ dialog: 'whatsNew' });
        track('whats_new', { action: 'shown' });
      } else if ((await getSetting<string | null>(NEWS_KEY, null)) !== NEWS_SINCE) {
        // (a smaller release's news is not put before anyone: a dot on the top bar's button, until the dialog is opened)
        useEditor.getState().set({ newsUnseen: true });
      }
    } else {
      useEditor.getState().set({ welcome: true });
      // a first visit: everything is new, there is nothing to announce
      void setSetting(ANNOUNCEMENT_KEY, ANNOUNCEMENT);
      void setSetting(NEWS_KEY, NEWS_SINCE);
    }
    useEditor.getState().set({ busy: null });
    window.addEventListener('pagehide', () => void this.saveNow());
    // warn before closing while the last edits are still being written
    window.addEventListener('beforeunload', (e) => {
      const st = useEditor.getState().saveStatus;
      if (st === 'pending' || st === 'saving') {
        void this.saveNow();
        e.preventDefault();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.saveNow();
    });
  }

  // ------------------------------------------------------------ projects

  /**
   * Create and open a new map with the given settings. `land` fills its layers (each whole, in the
   * layer's own cells), `doc` is what is drawn on it (default: nothing). Never touches other maps.
   */
  async createMap(name: string, planet: ProjectMeta['planet'], opts: { land?: Partial<Record<RasterLayer, ArrayLike<number>>>; doc?: MapDocument; source?: string; start?: 'generate' | 'builtin' | 'real' | 'empty' } = {}) {
    await this.saveNow();
    const now = Date.now();
    const meta: ProjectMeta = normalizeMeta({
      id: crypto.randomUUID(),
      name,
      createdAt: now,
      updatedAt: now,
      seed: Math.floor(Math.random() * 1e9),
      planet,
      source: opts.source,
    });
    const model = new TerrainModel(meta.planet);
    for (const [name, full] of Object.entries(opts.land ?? {})) {
      const layer = name as RasterLayer;
      if (!full) continue;
      model.grid(layer).loadFull(full);
      model.persistReset.add(layer);
    }
    const doc = opts.doc ?? emptyDocument();
    await putProjectRecord(meta, doc, model);
    useEditor.getState().set({ welcome: false });
    await this.mount(model, meta, doc);
    await setSetting('lastProject', meta.id);
    // (land given is kept at once: it is not the map maker's edits, which are saved as they are made)
    if (opts.land) void this.saveNow();
    track('map_created', { kind: planet.mapType === 'flat' ? 'flat' : 'planet', start: opts.start ?? 'empty' });
    return meta.id;
  }

  async openProject(id: string) {
    await this.saveNow();
    useEditor.getState().set({ busy: t('Opening map…') });
    try {
      const res = await loadProject(id);
      if (!res) throw new Error(t('Project not found'));
      await this.mount(res.model, res.record.meta, normalizeDoc(res.record.doc));
      await setSetting('lastProject', id);
    } finally {
      useEditor.getState().set({ busy: null });
    }
  }

  /** Close the open map without opening another (the last map was deleted): back to the welcome screen. */
  closeMap() {
    this.teardown();
    this.model = null;
    resetGeography();
    useDoc.setState({ meta: null });
    useEditor.getState().set({ selection: [], peaks: [], landStats: null, cursor: null, welcome: true });
  }

  private teardown() {
    cancelSources();
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.projView?.destroy();
    this.projView = null;
    this.layers?.objects.dispose();
    areaLands.unmount();
    fineLand.unmount();
    coverObjects.unmount();
    waterFlow.unmount();
    this.rivers?.dispose();
    this.rivers = null;
    this.renderer?.destroy();
    this.renderer = null;
    this.layers = null;
    history.clear();
    this.peaks.reset();
  }

  private async mount(model: TerrainModel, meta: ProjectMeta, doc: MapDocument) {
    const seq = ++this.mountSeq;
    this.teardown();
    this.model = model;
    // (dry lowland left beside the sea by an older build: the sea comes into it, see dryLand.ts)
    seaIntoDryLand(model);
    resetGeography();
    fitBrushesToMap(model);
    useEditor.getState().set({ selection: [], peaks: [], activeArea: null, areaPending: null, insideArea: null, saveStatus: 'saved', lastSavedAt: Date.now() });
    useDoc.getState().load(meta, doc);

    const renderer = new MapRenderer(model);
    await renderer.init(this.host!);
    if (seq !== this.mountSeq) {
      renderer.destroy();
      return;
    }
    this.renderer = renderer;
    const layers = buildLayers(renderer, model);
    const { overlay, paths } = layers;
    this.layers = layers;
    // rivers are drawn by the terrain shader, as water
    this.rivers = new RiverField(model);
    // (a map's many rivers are drawn a few at a time, so opening it does not hold the page)
    this.rivers.onDrawn = (rect) => {
      renderer.riversChanged(rect);
      // (a road crossing a river goes over a bridge: its place is the river's as drawn)
      paths.riversChanged();
      renderer.requestRender();
      coverObjects.riversDrawn();
    };
    renderer.setRivers(this.rivers.grid);
    paths.setRivers(this.rivers.grid);
    // the detail areas' relief, laid over the terrain
    areaLands.mount(renderer, model, meta.id);
    areaLands.onChange = () => this.scheduleSave();
    // the land's fine tiles about the view (an experiment)
    fineLand.mount(renderer, model);
    coverObjects.mount(renderer, model, this.rivers.grid);
    waterFlow.mount(renderer, model);
    const buildingRise = buildingRiseOf(meta.id);
    useDrawProbes.setState({ buildingRise });
    let roadsDrawing = '';
    const probes = (s: { coverRelief: boolean; coverDetail: boolean; coverSet: string }) => {
      renderer.setCoverRelief(s.coverRelief);
      renderer.setCoverDetail(s.coverDetail);
      // (roads close up are drawn from the set's drawing of their surfaces, as the ground is)
      const url = s.coverDetail ? `${import.meta.env.BASE_URL}cover/${s.coverSet}/road.png` : '';
      if (url !== roadsDrawing) {
        roadsDrawing = url;
        void this.layers?.paths.loadSurfaces(url || null, s.coverSet === 'ink', () => renderer.requestRender());
      }
    };
    probes(useDrawProbes.getState());
    layers.buildings.setRise(buildingRise);
    layers.buildings.setFestive(lightsUp());
    this.unsubs.push(useHoliday.subscribe(() => layers.buildings.setFestive(lightsUp())));
    this.unsubs.push(useDrawProbes.subscribe((s, was) => {
      if (s.buildingRise !== was.buildingRise) {
        layers.buildings.setRise(s.buildingRise);
        keepBuildingRise(meta.id, s.buildingRise);
      }
      if (s.coverRelief !== was.coverRelief || s.coverDetail !== was.coverDetail || s.coverSet !== was.coverSet) probes(s);
    }));
    // the fine relief of real land, drawn when zoomed in: off (patches laid over the land read as
    // noise and ignore its rivers; see generator-rethink)
    if (RELIEF_DETAIL)
      void loadReliefLibrary().then((lib) => {
        if (lib && seq === this.mountSeq) renderer.enableReliefDetail(lib);
      });

    this.syncDoc(useDoc.getState().doc, null);
    this.applyView();
    // a projection the user was looking at carries over to another planet, not to a flat map
    if (model.geo.flat && useEditor.getState().viewProjection) useEditor.getState().set({ viewProjection: null });
    this.applyProjection(useEditor.getState().viewProjection, true);
    // return to where the user left this map
    const cam = await getSetting<{ x: number; y: number; zoom: number } | null>('camera:' + meta.id, null);
    if (seq !== this.mountSeq) return;
    if (cam && Number.isFinite(cam.zoom)) renderer.camera.centerOn(cam.x, cam.y, cam.zoom);
    fineLand.update();
    this.unsubs.push(watchBorders(), this.watchDocument(model, overlay, paths), this.watchEditorState(renderer, overlay), this.watchLanguage(renderer), this.watchTerrain(model), this.watchView(renderer, meta.id));
    const c = renderer.camera;
    useViewInfo.setState({ zoom: c.zoom, centerX: c.x, centerY: c.y, viewW: c.viewW, viewH: c.viewH });
    this.schedulePeaks(0);
    this.onMounted?.();
  }

  private syncDoc(doc: MapDocument, prev: MapDocument | null) {
    const L = this.layers;
    if (!L || !this.renderer) return;
    this.syncLayers(doc, prev);
    // drop selections that no longer exist
    const sel = useEditor.getState().selection;
    const alive = sel.filter((r) => {
      if (r.kind === 'object') return !!doc.objects[r.id];
      if (r.kind === 'path') return !!doc.paths[r.id];
      if (r.kind === 'territory') return !!doc.territories[r.id];
      if (r.kind === 'label') return !!doc.labels[r.id];
      return true;
    });
    if (alive.length !== sel.length) useEditor.getState().select(alive);
    L.overlay.setContext(doc, useEditor.getState().selection);
    this.renderer.requestRender();
  }

  /** The layers drawn from a document: what of it differs from `prev` (all of it, given none) is drawn again. */
  private syncLayers(doc: MapDocument, prev: MapDocument | null) {
    const L = this.layers;
    if (!L || !this.renderer) return;
    if (!prev || doc.objects !== prev.objects || doc.objectLayers !== prev.objectLayers) L.objects.sync(doc);
    if (!prev || doc.areas !== prev.areas) {
      L.buildings.sync(doc.areas);
      L.buildingMarks.sync(doc.areas);
    }
    if (!prev || doc.areas !== prev.areas || doc.nameGroups !== prev.nameGroups || doc.view.settlements !== prev.view.settlements) this.markSettlements();
    if (!prev || doc.paths !== prev.paths) {
      this.renderer.channels.sync(doc.paths);
      L.paths.sync(doc);
      L.borders.sync(doc);
      const rect = this.rivers?.sync(doc.paths);
      if (rect) {
        this.renderer.riversChanged(rect);
        this.renderer.requestRender();
      }
    }
    if (!prev || doc.territories !== prev.territories) L.territories.sync(doc);
    const groupsChanged = !prev || doc.nameGroups !== prev.nameGroups;
    if (groupsChanged || doc.labels !== prev.labels) L.labels.sync(doc);
    if (groupsChanged || doc.objects !== prev.objects || doc.paths !== prev.paths || doc.objectLayers !== prev.objectLayers) L.names.sync(doc);
    if (groupsChanged || doc.peaks !== prev.peaks) {
      L.peaks.setDoc(doc);
      this.renderer.requestRender();
    }
    if (!prev || doc.reference !== prev.reference) L.reference.sync(doc);
    if (prev && doc.peaks !== prev.peaks) this.peaks.resolveNow();
    if (!prev || doc.view !== prev.view || doc.systemLayers !== prev.systemLayers) this.applyView();
  }

  /**
   * The layers drawn from another document than the kept one, `from` being the one they are drawn
   * from now: the players' map while a picture of it is taken (see model/secrets.ts). Called the
   * other way round, it brings the kept one back. Nothing that is kept changes.
   */
  showDocument(doc: MapDocument, from: MapDocument) {
    if (doc === from) return;
    this.syncLayers(doc, from);
    this.finishRivers();
    this.renderer?.requestRender();
  }

  /** The settlements of the map, marked as the view asks (see render/SettlementLayer.ts): their names written as the names of places are. */
  private markSettlements() {
    const L = this.layers;
    const model = this.model;
    const { doc } = useDoc.getState();
    if (!L || !model) return;
    const scale = (y: number) => ({ mx: Math.abs(model.geo.kmPerCellX(y)) * 1000, my: model.geo.kmPerCellY * 1000 });
    const group = nameGroup(doc, undefined, NAME_GROUP.places);
    const style = groupStyle(group, mapLong(model.W, model.H));
    const mark = group.visible ? (doc.view.settlements ?? 'symbol') : 'off';
    L.settlements.set(settlementsOf(doc.areas, scale), mark, style);
    // (the signs over a settlement's chief buildings go with its mark: shown and hidden together, in the same ink)
    L.buildingMarks.set(mark !== 'off', hexToNumber(style.color));
    this.renderer?.requestRender();
  }

  private applyView() {
    const r = this.renderer;
    const L = this.layers;
    const { doc, meta } = useDoc.getState();
    if (!r || !L || !meta) return;
    r.applyStyle(doc, meta, useEditor.getState().fogPreview);
    // flat maps never repeat; planets repeat unless the view turns it off
    const wrap = !!this.model?.geo.wraps && doc.view.repeat !== false;
    if (r.camera.wrap !== wrap) {
      r.camera.setWrap(wrap);
      r.viewChanged();
    }
    const style = STYLE_PRESETS[doc.view.style] ?? STYLE_PRESETS.parchment;
    L.paths.setStyle(style);
    L.borders.setStyle(style);
    L.territories.setStyle(style);
    L.labels.setStyle(style);
    L.names.setStyle(style);
    L.peaks.setStyle(style);
    L.settlements.setStyle(style);
    L.buildings.setInk(style.ink);
    // names of objects, rivers and roads are map text: shown with the labels, and with what they name
    L.names.setShown(doc.systemLayers.objects.visible, doc.systemLayers.paths.visible, doc.systemLayers.roads.visible);
    L.names.container.visible = doc.systemLayers.labels.visible;
    L.names.container.alpha = doc.systemLayers.labels.opacity;
    const sl = doc.systemLayers;
    const vis = (c: { visible: boolean; alpha: number }, s: { visible: boolean; opacity: number }) => {
      c.visible = s.visible;
      c.alpha = s.opacity;
    };
    // (rivers are water: the terrain draws them, by the rivers' layer; the line layer here is the roads')
    vis(L.paths.container, sl.roads);
    vis(L.territories.container, sl.territories);
    vis(L.borders.container, sl.territories);
    vis(L.objects.container, sl.objects);
    vis(L.labels.container, sl.labels);
    vis(L.peaks.container, sl.peaks);
    L.peaks.container.visible = sl.peaks.visible && doc.view.showPeaks;
    this.peaks.push();
    r.requestRender();
  }

  // ------------------------------------------------------------ peaks and saving (see peakWatch.ts, autosave.ts)

  private peaks = new PeakWatch(this);
  private autosave = new Autosave(this);

  schedulePeaks(delay = 450) {
    this.peaks.schedule(delay);
  }

  scheduleSave() {
    this.autosave.schedule();
  }

  saveNow(): Promise<void> {
    return this.autosave.now();
  }

  // ------------------------------------------------------------ keeping the picture in step

  /** The document or the planet's settings changed: the layers follow, and the map is saved. */
  private watchDocument(model: TerrainModel, overlay: OverlayLayer, paths: PathLayer) {
    return useDoc.subscribe((s, prev) => {
    if (s.doc !== prev.doc) this.syncDoc(s.doc, prev.doc);
    if (s.meta !== prev.meta && s.meta && prev.meta && s.meta.planet !== prev.meta.planet) {
      model.updatePlanet(s.meta.planet);
      overlay.setGeo(model.geo);
      paths.setScale(model.geo.kmPerCellY);
      this.applyView();
      this.schedulePeaks();
    }
    if (s.revision !== prev.revision) this.scheduleSave();
  });
  }

  /** The editor's own state changed (what is selected, the tool, what is shown): the picture follows. */
  private watchEditorState(renderer: MapRenderer, overlay: OverlayLayer) {
    return useEditor.subscribe((s, prev) => {
    if (s.selection !== prev.selection) {
      overlay.setContext(useDoc.getState().doc, s.selection);
      const ids = new Set(s.selection.map((r) => r.id));
      this.layers?.names.setSelected(ids);
      this.layers?.labels.setSelected(ids);
      this.peaks.push();
      renderer.requestRender();
    }
    // places show while the places task or the place tool is open, or one is worked in
    if (s.task !== prev.task || s.tool !== prev.tool || s.activeArea !== prev.activeArea || s.insideArea !== prev.insideArea) {
      const inside = s.insideArea ? useDoc.getState().doc.areas[s.insideArea] : null;
      overlay.set({
        areas: { ...overlay.state.areas, show: s.task === 'places' || s.tool === 'area' || !!inside, active: s.insideArea ?? s.activeArea, handles: s.tool === 'area' },
        dim: inside ? { x: inside.x, y: inside.y, w: inside.w, h: inside.h } : null,
      });
      renderer.requestRender();
    }
    if (s.insideArea !== prev.insideArea) {
      if (s.insideArea) void areaLands.enter(s.insideArea);
      else areaLands.leave();
    }
    if (s.fogPreview !== prev.fogPreview) renderer.setFogPreview(s.fogPreview);
    if (s.selectedLake !== prev.selectedLake || s.lakeRev !== prev.lakeRev) {
      // (a lake made in a detail area is on the area's grid, which draws it: its bounds are told in the world's cells, as every lake's)
      const lake = selectedLake();
      if (lake?.area) {
        const land = lake.area.land;
        const [x0, y0] = land.toWorld(lake.x0, lake.y0);
        const [x1, y1] = land.toWorld(lake.x1 + 1, lake.y1 + 1);
        renderer.setLakeSelection({ level: lake.level, x0, y0, x1, y1 });
      } else renderer.setLakeSelection(lake);
    }
    if (s.referenceEdit !== prev.referenceEdit) {
      this.layers?.reference.setEditing(s.referenceEdit);
      renderer.requestRender();
    }
    if (s.viewProjection !== prev.viewProjection) {
      const a = s.viewProjection;
      const b = prev.viewProjection;
      if (a && a.id !== b?.id) track('projection_viewed', { projection: a.id as 'orthographic' });
      this.applyProjection(a, !b || !a || a.id !== b.id || a.extent !== b.extent);
    }
    if (s.peaks !== prev.peaks) this.peaks.push();
    // (the offered sites while one is chosen; the ground drawn while it is drawn, and under the plan made of it)
    if (s.sitePick !== prev.sitePick || s.planPreview !== prev.planPreview) {
      this.layers?.sitePick.set(s.sitePick && !s.sitePick.draw ? s.sitePick.sites : []);
      this.layers?.sitePick.ground(s.sitePick?.draw ?? s.planPreview?.drawn ?? null);
    }
    if (s.planPreview !== prev.planPreview) {
      const shown = s.planPreview ? previewedPlan() : null;
      this.layers?.planPreview.set(shown?.plan ?? null, shown?.s ?? null);
    }
    if (s.units !== prev.units) {
      this.layers?.peaks.invalidate();
      renderer.requestRender();
    }
  });
  }

  /** Peak heights on the map are written in the interface language's number format. */
  private watchLanguage(renderer: MapRenderer) {
    return (() => {
    const onLanguage = () => {
      this.layers?.peaks.invalidate();
      renderer.requestRender();
    };
    i18n.on('languageChanged', onLanguage);
    return () => i18n.off('languageChanged', onLanguage);
  })();
  }

  /** The land or the lakes changed: what hangs on them is worked out again, each a moment later. */
  private watchTerrain(model: TerrainModel) {
    return model.subscribe((layer) => {
    this.scheduleSave();
    if (layer === 'height') this.schedulePeaks();
    // river mouths open or close as lakes and coasts change
    if ((layer === 'lake' || layer === 'height') && this.rivers) {
      clearTimeout(riverTimer);
      riverTimer = window.setTimeout(() => {
        const rect = this.rivers?.sync(useDoc.getState().doc.paths);
        if (rect && this.renderer) {
          this.renderer.riversChanged(rect);
          this.renderer.requestRender();
        }
      }, 120);
    }
    // a label naming a landmass or water body goes while that is gone (and comes back with it)
    if (layer === 'lake' || layer === 'height') {
      clearTimeout(anchorTimer);
      anchorTimer = window.setTimeout(() => {
        this.layers?.labels.recheckAnchors();
        this.renderer?.requestRender();
      }, 200);
    }
    // lakes split the land into islands and are water bodies of their own
    if (layer === 'lake') {
      clearTimeout(lakeGeoTimer);
      lakeGeoTimer = window.setTimeout(refreshGeographyIfShown, 450);
    }
    // lakes (and the ground under them) changed: what shows them is worked out again, once
    if ((layer === 'lake' || layer === 'height') && !lakeBump) {
      lakeBump = true;
      queueMicrotask(() => {
        lakeBump = false;
        useEditor.getState().set({ lakeRev: useEditor.getState().lakeRev + 1 });
      });
    }
  });
  }

  /** The view moved: the status bar is told, and where the map was left is remembered. */
  private watchView(renderer: MapRenderer, mapId: string) {
    let camTimer = 0;
    return renderer.onView(() => {
    const c = renderer.camera;
    useViewInfo.setState({ zoom: c.zoom, centerX: c.x, centerY: c.y, viewW: c.viewW, viewH: c.viewH });
    clearTimeout(camTimer);
    camTimer = window.setTimeout(() => void setSetting('camera:' + mapId, { x: c.x, y: c.y, zoom: c.zoom }), 600);
  });
  }

  // ------------------------------------------------------------ helpers

  /** The rivers as the terrain shader draws them. */
  rivers: RiverField | null = null;

  /** Draw the rivers still waiting to be drawn (see RiverField.onDrawn), before a picture of the map is taken. */
  finishRivers() {
    const rect = this.rivers?.flush();
    if (rect) this.renderer?.riversChanged(rect);
  }
  /** The live view in another projection, while one is chosen (planets only). */
  projView: ProjectedView | null = null;

  private applyProjection(p: ProjectionParams | null, refit: boolean) {
    const r = this.renderer;
    if (!r || !this.model) return;
    if (p && !this.model.geo.flat) {
      if (!this.projView) this.projView = new ProjectedView(r, this.host!, p);
      else this.projView.setParams(p, refit);
      r.frameOverride = () => this.projView?.render();
      // the projected view is for looking: Select (to see what is where) and Pan work there
      const st = useEditor.getState();
      if (!st.readOnly && st.tool !== 'select' && st.tool !== 'pan') st.set({ tool: 'select', prevTool: st.tool });
    } else {
      r.frameOverride = null;
      this.projView?.destroy();
      this.projView = null;
    }
    r.requestRender();
  }

  requestRender() {
    this.renderer?.requestRender();
  }

  get zoom() {
    return this.renderer?.camera.zoom ?? 1;
  }
}

export const editor = new Editor();
// handy for debugging & automated smoke tests
Object.assign(window as object, { __editor: editor, __doc: useDoc, __ui: useEditor });

/** Brush sizes that suit the map: a flat 500 km map needs much smaller brushes than a planet. */
function fitBrushesToMap(model: TerrainModel) {
  const st = useEditor.getState();
  const geo = model.geo;
  const typical = geo.flat ? (geo.W * geo.cellKm) / 14 : 260;
  for (const g of Object.keys(st.brushes) as (keyof typeof st.brushes)[]) {
    const b = st.brushes[g];
    const r = brushRange(geo, g);
    // a river brush is narrow: a couple of km on a planet, about a kilometre on a 500 km map
    const want = g === 'water' ? (geo.flat ? (geo.W * geo.cellKm) / 900 : 4) : typical;
    if (b.radiusKm < r.min || b.radiusKm > r.max || (geo.flat && b.radiusKm > want * 3)) st.setBrush(g, { radiusKm: Math.min(r.max, Math.max(r.min, want)) });
  }
}

/** Draw the relief library's patches when zoomed in (off: they read as noise). */
const RELIEF_DETAIL = false;

let reliefLibrary: Promise<ReliefLibrary | null> | null = null;
/** The library of real relief (public/relief/library.bin), loaded once. */
function loadReliefLibrary(): Promise<ReliefLibrary | null> {
  return (reliefLibrary ??= fetch(`${import.meta.env.BASE_URL}relief/library.bin`)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((b) => (b ? parseReliefLibrary(b) : null))
    .catch(() => null));
}
