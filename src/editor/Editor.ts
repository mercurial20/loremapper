import { assetLibrary } from '../assets/library';
import { ANNOUNCEMENT, ANNOUNCEMENT_KEY } from '../announcement';
import { freshGeography, refreshGeographyIfShown, regionAt, resetGeography } from './geography';
import { brushRange } from '../terrain/brushes';
import { defaultPlanet, surfaceAreaKm2, type GridPreset } from '../core/planet';
import { history } from '../model/history';
import { normalizeDoc, normalizeMeta } from '../persistence/serialization';
import { emptyDocument, type MapDocument, type ProjectMeta } from '../model/types';
import { getSetting, requestPersistentStorage, setSetting } from '../persistence/db';
import { listProjects, loadProject, putProjectRecord, saveDirtyTiles } from '../persistence/projects';
import { ensureFonts } from '../render/fonts';
import { MapRenderer } from '../render/MapRenderer';
import { ObjectLayer } from '../render/ObjectLayer';
import { OverlayLayer } from '../render/OverlayLayer';
import { PathLayer } from '../render/PathLayer';
import { RiverField } from '../terrain/riverField';
import { PeakLayer } from '../render/PeakLayer';
import { STYLE_PRESETS } from '../render/styles';
import { LabelLayer, TerritoryLayer } from '../render/TerritoryLayer';
import { NameLayer } from '../render/NameLayer';
import { mapLong } from '../model/names';
import { useDoc } from '../store/docStore';
import { useEditor, useViewInfo } from '../store/editorStore';
import { renderThumbnail } from './exporter';
import { detectPeaks, resolvePeaks, type DetectedPeak } from '../terrain/peaks';
import type { ProjectionParams } from '../core/projections';
import { ProjectedView } from './projectedView';
import { ReferenceLayer } from '../render/ReferenceLayer';
import { track } from '../analytics';
import { TerrainModel } from '../terrain/TerrainModel';
import { i18n, t } from '../i18n';
import { selectedLake } from './lakes';
import { areaLands } from './areaLands';
import { watchBorders } from './regions';
import { isOpenWater } from '../terrain/lakes';
import { cancelSources } from './sourceWorker';
import { parseReliefLibrary, type ReliefLibrary } from '../terrain/reliefDetail';

export interface Layers {
  objects: ObjectLayer;
  paths: PathLayer;
  /** Political borders: drawn and shown with the territories they divide. */
  borders: PathLayer;
  territories: TerritoryLayer;
  labels: LabelLayer;
  names: NameLayer;
  peaks: PeakLayer;
  overlay: OverlayLayer;
  reference: ReferenceLayer;
}

const SAVE_DELAY = 900;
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
  private saveTimer = 0;
  private peakTimer = 0;
  private detected: DetectedPeak[] = [];
  private saving: Promise<void> | null = null;
  private resaveRequested = false;
  private thumbAt = 0;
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
      }
    } else {
      useEditor.getState().set({ welcome: true });
      // a first visit: everything is new, there is nothing to announce
      void setSetting(ANNOUNCEMENT_KEY, ANNOUNCEMENT);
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

  async createProject(name: string, grid: GridPreset, planetPatch: Partial<ProjectMeta['planet']> = {}) {
    await this.saveNow();
    const now = Date.now();
    const meta: ProjectMeta = normalizeMeta({
      id: crypto.randomUUID(),
      name,
      createdAt: now,
      updatedAt: now,
      seed: Math.floor(Math.random() * 1e9),
      planet: { ...defaultPlanet(grid), ...planetPatch },
    });
    const model = new TerrainModel(meta.planet);
    const doc = emptyDocument();
    await putProjectRecord(meta, doc, model);
    await this.mount(model, meta, doc);
    await setSetting('lastProject', meta.id);
    return meta.id;
  }

  /**
   * Create and open a new map with the given settings. `heights` (full
   * resolution, metres) fills the terrain. Never touches
   * other maps.
   */
  async createMap(name: string, planet: ProjectMeta['planet'], opts: { heights?: Float32Array; source?: string; start?: 'generate' | 'builtin' | 'empty' } = {}) {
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
    if (opts.heights) model.height.loadFull(opts.heights);
    const doc = emptyDocument();
    await putProjectRecord(meta, doc, model);
    useEditor.getState().set({ welcome: false });
    await this.mount(model, meta, doc);
    await setSetting('lastProject', meta.id);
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
    this.rivers?.dispose();
    this.rivers = null;
    this.renderer?.destroy();
    this.renderer = null;
    this.layers = null;
    history.clear();
    clearTimeout(this.peakTimer);
    this.detected = [];
  }

  private async mount(model: TerrainModel, meta: ProjectMeta, doc: MapDocument) {
    const seq = ++this.mountSeq;
    this.teardown();
    this.model = model;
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
    const objects = new ObjectLayer(() => renderer.requestRender());
    const paths = new PathLayer();
    // (roads' true widths are in metres)
    paths.setScale(model.geo.kmPerCellY);
    const borders = new PathLayer('border');
    const territories = new TerritoryLayer();
    const longSide = () => mapLong(model.W, model.H);
    // a label naming a landmass or body of water shows while that is still there
    // (and an adaptive one hides when it is smaller on screen than the name: its size as measured,
    // or as it was when the label was made)
    const labels = new LabelLayer(
      renderer.camera,
      longSide,
      (a) => isOpenWater(model, a.x, a.y) !== a.land,
      (a) => {
        const g = freshGeography();
        const r = g ? regionAt(g, a.x, a.y) : null;
        if (r && r.land === a.land) return [r.x1 - r.x0, r.y1 - r.y0];
        return a.w ? [a.w, a.h ?? a.w] : null;
      },
    );
    const names = new NameLayer(renderer.camera, longSide, model.W);
    // names keep clear of labels, peak markers of both
    names.labels = labels;
    const peaks = new PeakLayer(renderer.camera, model.W, longSide);
    peaks.avoid = names;
    const overlay = new OverlayLayer(model.geo, (id) => labels.bounds(id));
    {
      const st = useEditor.getState();
      overlay.set({ areas: { show: st.task === 'world' || st.tool === 'area', active: null, hover: null, handles: st.tool === 'area' } });
    }
    // the tracing picture sits on the terrain, under borders, rivers and symbols
    const reference = new ReferenceLayer((id) => assetLibrary.referenceBlob(id), () => renderer.requestRender());
    renderer.addLayers([reference, territories, borders, paths, objects, names, labels, peaks], overlay);
    this.layers = { objects, paths, borders, territories, labels, names, peaks, overlay, reference };
    // rivers are drawn by the terrain shader, as water
    this.rivers = new RiverField(model);
    // (a map's many rivers are drawn a few at a time, so opening it does not hold the page)
    this.rivers.onDrawn = (rect) => {
      renderer.terrain.riversChanged(rect);
      renderer.requestRender();
    };
    renderer.terrain.setRivers(this.rivers.grid);
    // the detail areas' relief, laid over the terrain
    areaLands.mount(renderer, model, meta.id);
    areaLands.onChange = () => this.scheduleSave();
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
    let camTimer = 0;

    this.unsubs.push(
      watchBorders(),
      useDoc.subscribe((s, prev) => {
        if (s.doc !== prev.doc) this.syncDoc(s.doc, prev.doc);
        if (s.meta !== prev.meta && s.meta && prev.meta && s.meta.planet !== prev.meta.planet) {
          model.updatePlanet(s.meta.planet);
          overlay.setGeo(model.geo);
          paths.setScale(model.geo.kmPerCellY);
          this.applyView();
          this.schedulePeaks();
        }
        if (s.revision !== prev.revision) this.scheduleSave();
      }),
      useEditor.subscribe((s, prev) => {
        if (s.selection !== prev.selection) {
          overlay.setContext(useDoc.getState().doc, s.selection);
          const ids = new Set(s.selection.map((r) => r.id));
          this.layers?.names.setSelected(ids);
          this.layers?.labels.setSelected(ids);
          this.pushPeaks();
          renderer.requestRender();
        }
        // detail areas show while the world task or the area tool is open, or one is worked in
        if (s.task !== prev.task || s.tool !== prev.tool || s.activeArea !== prev.activeArea || s.insideArea !== prev.insideArea) {
          const inside = s.insideArea ? useDoc.getState().doc.areas[s.insideArea] : null;
          overlay.set({
            areas: { ...overlay.state.areas, show: s.task === 'world' || s.tool === 'area' || !!inside, active: s.insideArea ?? s.activeArea, handles: s.tool === 'area' },
            dim: inside ? { x: inside.x, y: inside.y, w: inside.w, h: inside.h } : null,
          });
          renderer.requestRender();
        }
        if (s.insideArea !== prev.insideArea) {
          if (s.insideArea) void areaLands.enter(s.insideArea);
          else areaLands.leave();
        }
        if (s.fogPreview !== prev.fogPreview) renderer.setFogPreview(s.fogPreview);
        if (s.selectedLake !== prev.selectedLake || s.lakeRev !== prev.lakeRev) renderer.setLakeSelection(selectedLake());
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
        if (s.peaks !== prev.peaks) this.pushPeaks();
        if (s.units !== prev.units) {
          this.layers?.peaks.invalidate();
          renderer.requestRender();
        }
      }),
      // peak heights on the map are written in the interface language's number format
      (() => {
        const onLanguage = () => {
          this.layers?.peaks.invalidate();
          renderer.requestRender();
        };
        i18n.on('languageChanged', onLanguage);
        return () => i18n.off('languageChanged', onLanguage);
      })(),
      model.subscribe((layer) => {
        this.scheduleSave();
        if (layer === 'height') this.schedulePeaks();
        // river mouths open or close as lakes and coasts change
        if ((layer === 'lake' || layer === 'height') && this.rivers) {
          clearTimeout(riverTimer);
          riverTimer = window.setTimeout(() => {
            const rect = this.rivers?.sync(useDoc.getState().doc.paths);
            if (rect && this.renderer) {
              this.renderer.terrain.riversChanged(rect);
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
      }),
      renderer.onView(() => {
        const c = renderer.camera;
        useViewInfo.setState({ zoom: c.zoom, centerX: c.x, centerY: c.y, viewW: c.viewW, viewH: c.viewH });
        clearTimeout(camTimer);
        camTimer = window.setTimeout(() => void setSetting('camera:' + meta.id, { x: c.x, y: c.y, zoom: c.zoom }), 600);
      }),
    );
    const c = renderer.camera;
    useViewInfo.setState({ zoom: c.zoom, centerX: c.x, centerY: c.y, viewW: c.viewW, viewH: c.viewH });
    this.schedulePeaks(0);
    this.onMounted?.();
  }

  private syncDoc(doc: MapDocument, prev: MapDocument | null) {
    const L = this.layers;
    if (!L || !this.renderer) return;
    if (!prev || doc.objects !== prev.objects || doc.objectLayers !== prev.objectLayers) L.objects.sync(doc);
    if (!prev || doc.paths !== prev.paths) {
      L.paths.sync(doc);
      L.borders.sync(doc);
      const rect = this.rivers?.sync(doc.paths);
      if (rect) {
        this.renderer.terrain.riversChanged(rect);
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
    if (prev && doc.peaks !== prev.peaks) this.resolvePeaksNow();
    if (!prev || doc.view !== prev.view || doc.systemLayers !== prev.systemLayers) this.applyView();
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
    // names of objects and rivers are map text: shown with the labels, and with what they name
    L.names.setShown(doc.systemLayers.objects.visible, doc.systemLayers.paths.visible);
    L.names.container.visible = doc.systemLayers.labels.visible;
    L.names.container.alpha = doc.systemLayers.labels.opacity;
    const sl = doc.systemLayers;
    const vis = (c: { visible: boolean; alpha: number }, s: { visible: boolean; opacity: number }) => {
      c.visible = s.visible;
      c.alpha = s.opacity;
    };
    vis(L.paths.container, sl.paths);
    vis(L.territories.container, sl.territories);
    vis(L.borders.container, sl.territories);
    vis(L.objects.container, sl.objects);
    vis(L.labels.container, sl.labels);
    vis(L.peaks.container, sl.peaks);
    L.peaks.container.visible = sl.peaks.visible && doc.view.showPeaks;
    this.pushPeaks();
    r.requestRender();
  }

  // ------------------------------------------------------------ peaks

  schedulePeaks(delay = 450) {
    clearTimeout(this.peakTimer);
    this.peakTimer = window.setTimeout(() => this.computePeaks(), delay);
  }

  private computePeaks() {
    const model = this.model;
    if (!model) return;
    // a summit is the highest point within ~160 km on a planet; on a flat map,
    // within a fortieth of its width (the search cost grows with the radius in cells)
    const geo = model.geo;
    this.detected = detectPeaks(model, 300, geo.flat ? (geo.W * geo.cellKm) / 40 : 160);
    const anns = Object.values(useDoc.getState().doc.peaks);
    useEditor.getState().set({ peaks: resolvePeaks(model, this.detected, anns), landStats: this.landStats(model) });
    refreshGeographyIfShown();
  }

  /** Land area on the sphere (cells weighted by their true area). */
  private landStats(model: TerrainModel) {
    const g = model.height;
    const sea = model.seaLevel;
    const geo = model.geo;
    const total = surfaceAreaKm2(model.planet);
    let land = 0;
    let highest = -Infinity;
    const defaultLand = g.defaultValue > sea;
    for (let ty = 0; ty < g.NY; ty++) {
      for (let tx = 0; tx < g.NX; tx++) {
        const t = g.tiles.get(g.key(tx, ty));
        for (let j = 0; j < g.TS; j++) {
          const y = ty * g.TS + j;
          if (y >= model.H) break;
          const a = geo.cellAreaKm2(y);
          if (!t) {
            if (defaultLand) land += a * g.TS;
            continue;
          }
          for (let i = 0; i < g.TS; i++) {
            const h = t[j * g.TS + i];
            if (h > sea) land += a;
            if (h > highest) highest = h;
          }
        }
      }
    }
    return { areaKm2: land, fraction: land / total, highest: highest === -Infinity ? g.defaultValue - sea : highest - sea };
  }

  /** Re-apply annotations to the last detection (cheap; no terrain scan). */
  private resolvePeaksNow() {
    if (!this.model) return;
    useEditor.getState().set({ peaks: resolvePeaks(this.model, this.detected, Object.values(useDoc.getState().doc.peaks)) });
  }

  private pushPeaks() {
    const L = this.layers;
    if (!L) return;
    const { doc } = useDoc.getState();
    const sel = useEditor.getState().selection.find((s) => s.kind === 'peak')?.id ?? null;
    L.peaks.setPeaks(useEditor.getState().peaks, doc.view.peakMinElevation, sel);
    this.renderer?.requestRender();
  }

  // ------------------------------------------------------------ saving

  scheduleSave() {
    useEditor.getState().set({ saveStatus: 'pending' });
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveNow(), SAVE_DELAY);
  }

  async saveNow(): Promise<void> {
    clearTimeout(this.saveTimer);
    if (this.saving) {
      this.resaveRequested = true;
      return this.saving;
    }
    const model = this.model;
    const { meta, doc } = useDoc.getState();
    if (!model || !meta) return;
    const dirty =
      useEditor.getState().saveStatus === 'pending' || model.persistReset.size > 0 || Object.values(model.persistDirty).some((s) => s.size > 0) || areaLands.dirty();
    if (!dirty) return;
    useEditor.getState().set({ saveStatus: 'saving' });
    this.saving = (async () => {
      try {
        let thumb: Blob | undefined;
        if (Date.now() - this.thumbAt > 20000 && this.renderer) {
          this.thumbAt = Date.now();
          thumb = (await renderThumbnail().catch(() => null)) ?? undefined;
        }
        await putProjectRecord({ ...meta, updatedAt: Date.now() }, doc, model, thumb);
        await saveDirtyTiles(meta.id, model);
        await areaLands.save(meta.id);
        useEditor.getState().set({ saveStatus: 'saved', lastSavedAt: Date.now() });
      } catch (e) {
        console.error(e);
        useEditor.getState().set({ saveStatus: 'error' });
        useEditor.getState().notify(t('Saving failed: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error');
      } finally {
        this.saving = null;
      }
    })();
    await this.saving;
    if (this.resaveRequested) {
      this.resaveRequested = false;
      await this.saveNow();
    }
  }

  // ------------------------------------------------------------ helpers

  /** The rivers as the terrain shader draws them. */
  rivers: RiverField | null = null;

  /** Draw the rivers still waiting to be drawn (see RiverField.onDrawn), before a picture of the map is taken. */
  finishRivers() {
    const rect = this.rivers?.flush();
    if (rect) this.renderer?.terrain.riversChanged(rect);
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
