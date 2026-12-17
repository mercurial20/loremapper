import { RiverWindow } from '../terrain/riverSurface';
import { ReliefGPU } from './reliefGPU';
import { patternSeed } from '../terrain/pyramid/shore';
import type { ReliefLibrary } from '../terrain/reliefDetail';
import { BufferImageSource, Container, Matrix, RenderTexture, UniformGroup, autoDetectRenderer, type Renderer, type RenderSurface, type TextureSource } from 'pixi.js';
import type { CellRect, TerrainModel } from '../terrain/TerrainModel';
import type { TileGrid } from '../terrain/TileGrid';
import type { MapDocument, ProjectMeta } from '../model/types';
import { Camera } from './Camera';
import { GpuUpload } from './gpuUpload';
import { RasterTileLayer } from './RasterTileLayer';
import type { ViewRect } from './vectorGeometry';
import { RAMP_ROWS, RAMP_W, STYLE_PRESETS, buildRamp, hexToVec3, type StylePreset } from './styles';

/** A drawable layer living in world space. */
export interface WorldLayer {
  readonly container: Container;
  /** Called once per rendered frame before drawing, with the part of the world in view. */
  prepare?(zoom: number, zoomChanged: boolean, view: ViewRect): void;
  /** Called for each wrap copy, with that copy's visible world rect. */
  cull?(x0: number, y0: number, x1: number, y1: number): void;
}

export class MapRenderer {
  renderer!: Renderer;
  /**
   * Root containers in draw order. Each is drawn for every longitude wrap
   * copy before the next layer, so content crossing the antimeridian keeps
   * its z-order (a later copy's terrain never paints over earlier vectors).
   */
  private roots: { container: Container; cull?: (x0: number, y0: number, x1: number, y1: number) => void }[] = [];
  /** How many layers were inserted right over the terrain (see insertAfterTerrain). */
  private overTerrain = 0;
  camera: Camera;
  terrain!: RasterTileLayer;
  fog!: RasterTileLayer;
  readonly layers: WorldLayer[] = [];
  style: StylePreset = STYLE_PRESETS.parchment;
  private styleUniforms!: UniformGroup;
  private relief: ReliefGPU | null = null;
  private ramp!: BufferImageSource;
  /** Which cells are the picked land's or water's own, over the whole map (a single cell until one is picked); and which kind is picked, and whether it is shown. */
  private picked!: BufferImageSource;
  /** The land's fine heights about the view (a single cell until some are given): see setFine. */
  private fine!: BufferImageSource;
  /** The ground's drawing close up (a single point until one is given): see setGround. */
  private ground!: BufferImageSource;
  private ground2!: BufferImageSource;
  private pickedKind = 0;
  private pickedShown = true;
  private dirty = true;
  private raf = 0;
  private lastT = 0;
  private lastZoom = 0;
  private viewListeners = new Set<() => void>();
  private frameHooks = new Set<(dt: number) => boolean | void>();
  private unsub: (() => void) | null = null;
  canvas!: HTMLCanvasElement;
  /** Fog rendered as players see it (export of revealed areas). */
  fogPreviewOverride: boolean | null = null;
  private destroyed = false;

  private model: TerrainModel;
  /** Where the terrain's tile textures are sent (see GpuUpload). */
  private gpu!: GpuUpload;

  readonly channels: RiverWindow;
  channelTexture: BufferImageSource | null = null;
  private lastChannels: ReturnType<RiverWindow['view']> = null;

  constructor(model: TerrainModel) {
    this.model = model;
    this.camera = new Camera(model.W, model.H);
    this.channels = new RiverWindow(model);
    // Allow two CSS pixels per metre even when one map cell spans kilometres.
    this.camera.maxZoom = Math.max(this.camera.maxZoom, 2000 * model.geo.kmPerCellY);
  }

  async init(host: HTMLElement) {
    this.renderer = await autoDetectRenderer({
      preference: 'webgl',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      backgroundColor: this.style.background,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
    });
    if (this.destroyed) {
      this.renderer.destroy();
      return;
    }
    this.canvas = this.renderer.canvas as HTMLCanvasElement;
    this.canvas.classList.add('map-canvas');
    host.appendChild(this.canvas);

    this.styleUniforms = new UniformGroup({
      uSea: { value: 0, type: 'f32' },
      uMaxElev: { value: 10000, type: 'f32' },
      uMinElev: { value: -11000, type: 'f32' },
      uZoom: { value: 1, type: 'f32' },
      uHillshade: { value: 1, type: 'f32' },
      uExaggeration: { value: 14, type: 'f32' },
      uCellKm: { value: 11, type: 'f32' },
      uContours: { value: 0, type: 'f32' },
      uContourInterval: { value: 500, type: 'f32' },
      uOverlay: { value: 0, type: 'f32' },
      uGraticule: { value: 0, type: 'f32' },
      uFlat: { value: 0, type: 'f32' },
      uGridStep: { value: 256, type: 'f32' },
      uRipples: { value: 1, type: 'f32' },
      uBiomeOpacity: { value: 1, type: 'f32' },
      uBiomePattern: { value: 1, type: 'f32' },
      uPaper: { value: new Float32Array(3), type: 'vec3<f32>' },
      uPaperAmount: { value: 0, type: 'f32' },
      uGrain: { value: 0, type: 'f32' },
      uStains: { value: 0, type: 'f32' },
      uCel: { value: 0, type: 'f32' },
      uPosterize: { value: 0, type: 'f32' },
      uPixel: { value: 0, type: 'f32' },
      uHatch: { value: 0, type: 'f32' },
      uWaterVis: { value: 1, type: 'f32' },
      uRiverVis: { value: 1, type: 'f32' },
      uBiomeSoft: { value: 0.6, type: 'f32' },
      uCoastInk: { value: new Float32Array(3), type: 'vec3<f32>' },
      uCoastWidth: { value: 1.5, type: 'f32' },
      uRippleColor: { value: new Float32Array(3), type: 'vec3<f32>' },
      uRippleAlpha: { value: 0.3, type: 'f32' },
      uContourColor: { value: new Float32Array(3), type: 'vec3<f32>' },
      uShadowTint: { value: new Float32Array(3), type: 'vec3<f32>' },
      uWorldSize: { value: new Float32Array([this.model.W, this.model.H]), type: 'vec2<f32>' },
      uSeed: { value: 0, type: 'f32' },
      uPatScale: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
      uPatOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uFrame: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uFrameEdge: { value: 0, type: 'f32' },
      uFrameOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uRivMap: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' },
      uFlowBox: { value: new Float32Array([0, 0, 1, 1]), type: 'vec4<f32>' },
      uLakeSelLevel: { value: -30000, type: 'f32' },
      uPickedKind: { value: 0, type: 'f32' },
      uPickedRect: { value: new Float32Array([0, 0, 1, 1]), type: 'vec4<f32>' },
      uPickedLocal: { value: 0, type: 'f32' },
      uPickedSpan: { value: 1, type: 'f32' },
      uProbe: { value: 0, type: 'f32' },
      uFineOn: { value: 0, type: 'f32' },
      uCoverRelief: { value: 0, type: 'f32' },
      uCoverDetail: { value: 0, type: 'f32' },
      uCoverObjects: { value: 0, type: 'f32' },
      uCoverTakes: { value: 0, type: 'f32' },
      uGroundOn: { value: 0, type: 'f32' },
      uFlowTime: { value: 0, type: 'f32' },
      uFlowOn: { value: 0, type: 'f32' },
      uFineOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uFineScale: { value: 1, type: 'f32' },
      uFineSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
      uDetailOn: { value: 0, type: 'f32' },
      uDetailScale: { value: new Float32Array([250, 2000]), type: 'vec2<f32>' },
      uDetailPatch: { value: 128, type: 'f32' },
      uFieldSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
      uDetailRuns0: { value: new Float32Array(4), type: 'vec4<f32>' },
      uDetailRuns1: { value: new Float32Array(4), type: 'vec4<f32>' },
      uDetailRuns2: { value: new Float32Array(4), type: 'vec4<f32>' },
      uLakeSel: { value: new Float32Array(4), type: 'vec4<f32>' },
      // fog
      uPreview: { value: 1, type: 'f32' },
      uFogColor: { value: new Float32Array(3), type: 'vec3<f32>' },
      uFogShade: { value: new Float32Array(3), type: 'vec3<f32>' },
      uFogOpacity: { value: 1, type: 'f32' },
    });
    this.ramp = new BufferImageSource({
      resource: new Uint8Array(RAMP_W * RAMP_ROWS * 4),
      width: RAMP_W,
      height: RAMP_ROWS,
      format: 'rgba8unorm',
      scaleMode: 'linear',
      addressMode: 'clamp-to-edge',
      alphaMode: 'no-premultiply-alpha',
    });

    this.picked = new BufferImageSource({ resource: new Uint8Array(1), width: 1, height: 1, format: 'r8unorm', scaleMode: 'linear', addressMode: 'repeat', autoGenerateMipmaps: false, alphaMode: 'no-premultiply-alpha' });

    this.fine = new BufferImageSource({ resource: new Float32Array(1), width: 1, height: 1, format: 'r32float', scaleMode: 'nearest', addressMode: 'clamp-to-edge', autoGenerateMipmaps: false, alphaMode: 'no-premultiply-alpha' });

    this.ground = new BufferImageSource({ resource: new Uint8Array([128, 128, 0, 255]), width: 1, height: 1, format: 'rgba8unorm', scaleMode: 'linear', mipmapFilter: 'linear', addressMode: 'repeat', autoGenerateMipmaps: true, alphaMode: 'no-premultiply-alpha' });
    this.ground2 = new BufferImageSource({ resource: new Uint8Array([128, 128, 128, 255]), width: 1, height: 1, format: 'rgba8unorm', scaleMode: 'linear', mipmapFilter: 'linear', addressMode: 'repeat', autoGenerateMipmaps: true, alphaMode: 'no-premultiply-alpha' });

    this.gpu = new GpuUpload(this.renderer);
    this.terrain = new RasterTileLayer(this.model, 'terrain', this.gpu, this.styleUniforms, this.ramp, this.picked, this.fine, this.ground, this.ground2);
    this.fog = new RasterTileLayer(this.model, 'fog', this.gpu, this.styleUniforms, null);
    this.roots.push({ container: this.terrain.container, cull: (a, b, c, d) => this.terrain.cull(a, b, c, d) });
    this.unsub = this.model.subscribe((layer, rect) => {
      if (layer === 'height') this.relief?.changed();
      this.terrain.onChange(layer, rect);
      this.fog.onChange(layer, rect);
      this.requestRender();
    });

    this.camera.resize(host.clientWidth, host.clientHeight);
    this.camera.fitWorld();
    this.lastT = performance.now();
    this.loop();
  }

  /**
   * A terrain layer for a detail area's own model, drawn with the map's style: it gets its own copy
   * of the style's uniforms, which the caller keeps in step with the map's (and sets to its scale).
   */
  createAreaTerrain(model: TerrainModel): { layer: RasterTileLayer; uniforms: UniformGroup } {
    const src = this.styleUniforms;
    const defs: Record<string, { value: unknown; type: string }> = {};
    for (const [k, v] of Object.entries(src.uniformStructures as Record<string, { type: string }>)) {
      const val = (src.uniforms as Record<string, unknown>)[k];
      defs[k] = { value: val instanceof Float32Array ? val.slice() : val, type: v.type };
    }
    const uniforms = new UniformGroup(defs as never);
    return { layer: new RasterTileLayer(model, 'terrain', this.gpu, uniforms, this.ramp, this.picked, null, this.ground, this.ground2), uniforms };
  }

  /** The world's rivers' field (see RiverField), drawn as water by the terrain; and those told when it is drawn again. */
  rivers: TileGrid<Float32Array> | null = null;
  private riverWatchers = new Set<(rect: CellRect | null) => void>();

  /** The world's rivers' field to draw (once, when the map opens). */
  setRivers(grid: TileGrid<Float32Array>) {
    this.rivers = grid;
    this.terrain.setRivers(grid);
    for (const fn of this.riverWatchers) fn(null);
  }

  /** The world's rivers changed inside a rect of the world's cells: drawn again there, by the world and by what else draws them (detail places). */
  riversChanged(rect: CellRect) {
    this.terrain.riversChanged(rect);
    for (const fn of this.riverWatchers) fn(rect);
  }

  /** Be told when the world's rivers are drawn again (a rect of the world's cells; null: the field itself was given). Returns how to stop. */
  onRivers(fn: (rect: CellRect | null) => void): () => void {
    this.riverWatchers.add(fn);
    return () => this.riverWatchers.delete(fn);
  }

  /** The mask the picked land's shore is lit by, of the world's cells (a detail area's layer goes back to it when it has none of its own). */
  get pickedMask(): TextureSource {
    return this.picked;
  }

  /** The map's style uniforms as they are now (read by the areas' copies). */
  get styleValues(): Record<string, unknown> {
    return this.styleUniforms.uniforms as Record<string, unknown>;
  }

  /**
   * A world layer drawn right over the terrain, under everything else: the land itself (the detail
   * areas' relief), or with `over` what stands on the land (the forest's things), which is drawn
   * over every layer of the land whichever was inserted first.
   */
  insertAfterTerrain(layer: WorldLayer, over = false) {
    this.layers.push(layer);
    const i = this.roots.findIndex((r) => r.container === this.terrain.container);
    this.roots.splice(i + 1 + (over ? this.overTerrain : 0), 0, { container: layer.container, cull: layer.cull?.bind(layer) });
    this.overTerrain++;
  }

  /** Insert world layers (in draw order) between terrain and fog. */
  addLayers(layers: WorldLayer[], overlay: WorldLayer) {
    for (const l of [...layers]) {
      this.layers.push(l);
      this.roots.push({ container: l.container, cull: l.cull?.bind(l) });
    }
    this.roots.push({ container: this.fog.container, cull: (a, b, c, d) => this.fog.cull(a, b, c, d) });
    this.layers.push(overlay);
    this.roots.push({ container: overlay.container, cull: overlay.cull?.bind(overlay) });
  }

  resize(w: number, h: number) {
    if (!this.renderer) return;
    this.renderer.resize(w, h);
    this.camera.resize(w, h);
    this.requestRender();
    this.emitView();
  }

  requestRender() {
    this.dirty = true;
  }

  /** Notify view listeners (call after moving the camera directly). */
  viewChanged() {
    this.dirty = true;
    this.emitView();
  }

  onView(fn: () => void) {
    this.viewListeners.add(fn);
    return () => this.viewListeners.delete(fn);
  }

  /** Per-frame hook; return true to request continuous rendering. */
  onFrame(fn: (dt: number) => boolean | void) {
    this.frameHooks.add(fn);
    return () => this.frameHooks.delete(fn);
  }

  private emitView() {
    for (const fn of this.viewListeners) fn();
  }

  applyStyle(doc: MapDocument, meta: ProjectMeta, fogPreview: boolean) {
    if (!this.styleUniforms) return;
    const style = STYLE_PRESETS[doc.view.style] ?? STYLE_PRESETS.parchment;
    const styleChanged = style !== this.style;
    this.style = style;
    const u = this.styleUniforms.uniforms as Record<string, unknown>;
    const p = meta.planet;
    u.uSea = p.seaLevel;
    u.uMaxElev = p.maxElevation;
    u.uMinElev = p.minElevation;
    u.uCellKm = this.model.geo.kmPerCellY;
    u.uHillshade = style.hillshade * doc.view.hillshade;
    // the hillshade's vertical exaggeration is a planet's (cells of about 10 km, where real slopes
    // are faint); a flat map's finer cells show real slopes, exaggerated less, as cartographers do
    // (a few times on a km grid, not a hundred): else the gullies of a plain read as mountains
    u.uExaggeration = style.exaggeration * (this.model.geo.flat ? Math.min(1, (this.model.geo.kmPerCellY / 10) ** 0.6) : 1);
    u.uContours = doc.view.contours ? 1 : 0;
    u.uContourInterval = doc.view.contourInterval;
    u.uOverlay = doc.view.heightOverlay ? 0.82 : 0;
    u.uGraticule = doc.view.graticule ? 1 : 0;
    const geo = this.model.geo;
    u.uFlat = geo.flat ? 1 : 0;
    // flat maps: a km grid at a round spacing, about eight squares across
    u.uGridStep = geo.flat ? niceKm((geo.W * geo.cellKm) / 8) / geo.cellKm : 256;
    u.uRipples = doc.view.coastRipples ? 1 : 0;
    u.uBiomeOpacity = doc.systemLayers.biomes.visible ? doc.systemLayers.biomes.opacity : 0;
    u.uBiomePattern = style.biomePattern;
    u.uPaper = hexToVec3(style.paper);
    u.uPaperAmount = style.paperAmount;
    u.uGrain = style.grain;
    u.uStains = style.stains;
    u.uCel = style.cel ?? 0;
    u.uPosterize = style.posterize ?? 0;
    u.uPixel = style.pixel ?? 0;
    u.uHatch = style.hatch ?? 0;
    u.uWaterVis = doc.systemLayers.paths.visible ? doc.systemLayers.paths.opacity : 0;
    u.uRiverVis = u.uWaterVis;
    u.uBiomeSoft = doc.view.biomeSoftness ?? 0.7;
    u.uCoastInk = hexToVec3(style.coastInk);
    u.uCoastWidth = style.coastWidth;
    u.uRippleColor = hexToVec3(style.rippleColor);
    u.uRippleAlpha = style.rippleAlpha;
    u.uContourColor = hexToVec3(style.contourColor);
    u.uShadowTint = hexToVec3(style.shadowTint);
    u.uSeed = patternSeed(meta.seed);
    u.uPreview = (this.fogPreviewOverride ?? fogPreview) ? 1 : 0;
    u.uFogColor = hexToVec3(style.fogColor);
    u.uFogShade = hexToVec3(style.fogShade);
    u.uFogOpacity = doc.systemLayers.fog.opacity;
    const seaFrac = (p.seaLevel - p.minElevation) / (p.seaLevel + p.maxElevation - p.minElevation);
    (this.ramp.resource as Uint8Array).set(buildRamp(style, seaFrac));
    this.ramp.update();
    if (styleChanged) this.renderer.background.color = style.background;
    this.terrain.container.visible = doc.systemLayers.terrain.visible;
    this.terrain.container.alpha = doc.systemLayers.terrain.opacity;
    this.fog.container.visible = doc.systemLayers.fog.visible;
    this.requestRender();
  }

  /** Highlight a lake: its level and bounds (world cells), or none. */
  setLakeSelection(sel: { level: number; x0: number; y0: number; x1: number; y1: number } | null) {
    if (!this.styleUniforms) return;
    const u = this.styleUniforms.uniforms as Record<string, unknown>;
    u.uLakeSelLevel = sel ? sel.level : -30000;
    // (two cells wider than the lake's own cells on every side: its water is drawn where the ground
    // meets its level, up to a cell past them, and the glow ended in a straight edge inside it)
    if (sel) u.uLakeSel = new Float32Array([sel.x0 - 2, sel.y0 - 2, sel.x1 + 3, sel.y1 + 3]);
    this.requestRender();
  }

  /** Relief first (an experiment): under forest and snow the slope's light and shade are given more weight. */
  setCoverRelief(on: boolean) {
    if (!this.styleUniforms) return;
    (this.styleUniforms.uniforms as Record<string, unknown>).uCoverRelief = on ? 1 : 0;
    this.requestRender();
  }

  /** How much the land's things are drawn as objects of their own (0 … 1): by so much the shader leaves the forest's crowns to them. */
  setCoverObjects(shown: number, takes: boolean) {
    if (!this.styleUniforms) return;
    const u = this.styleUniforms.uniforms as Record<string, unknown>;
    if (u.uCoverObjects === shown && u.uCoverTakes === (takes ? 1 : 0)) return;
    u.uCoverObjects = shown;
    // (the map has objects to show close up: the shader then draws no trees of true size of its own)
    u.uCoverTakes = takes ? 1 : 0;
    this.requestRender();
  }

  /**
   * The ground close up (an experiment): `pixels`, a seamless square drawing of 16 m of ground,
   * `size` points a side, four bytes a point (a kind of ground to a channel: grass, a forest's
   * floor, specks); `more`, a second such drawing (sand, snow, rock). Null: the ground is drawn
   * plain, as it was.
   */
  setGround(pixels: Uint8Array | null, size = 1, more: Uint8Array | null = null) {
    if (!this.styleUniforms) return;
    (this.styleUniforms.uniforms as Record<string, unknown>).uGroundOn = pixels ? 1 : 0;
    if (pixels) {
      this.ground.resource = pixels;
      if (!this.ground.resize(size, size)) this.ground.update();
    }
    if (pixels && more) {
      this.ground2.resource = more;
      if (!this.ground2.resize(size, size)) this.ground2.update();
    }
    this.requestRender();
  }

  /** The time the rivers' current is drawn at, seconds: as it goes on, the strokes of the current run downstream. */
  setFlowTime(seconds: number) {
    if (!this.styleUniforms) return;
    (this.styleUniforms.uniforms as Record<string, unknown>).uFlowTime = seconds;
    this.requestRender();
  }

  /** Cover by zoom (an experiment): a forest's glades from the middle distance, and trees of their true size close up. */
  setCoverDetail(on: boolean) {
    if (!this.styleUniforms) return;
    (this.styleUniforms.uniforms as Record<string, unknown>).uCoverDetail = on ? 1 : 0;
    this.requestRender();
  }

  /**
   * The land's fine heights about the view, to draw the shore from (see terrain/pyramid): `data`,
   * `w` × `h` fine cells row by row (m; -1e9 where there are none), `scale` of them to a cell of
   * the map, the first one's corner at (`x0`, `y0`), cells of the map. Null: the map draws the
   * shore's fretting itself, as it did.
   */
  setFine(win: { data: Float32Array; w: number; h: number; x0: number; y0: number; scale: number } | null) {
    if (!this.styleUniforms) return;
    const u = this.styleUniforms.uniforms as Record<string, unknown>;
    u.uFineOn = win ? 1 : 0;
    if (win) {
      u.uFineOrigin = new Float32Array([win.x0, win.y0]);
      u.uFineScale = win.scale;
      u.uFineSize = new Float32Array([win.w, win.h]);
      this.fine.resource = win.data;
      if (!this.fine.resize(win.w, win.h)) this.fine.update();
    }
    this.requestRender();
  }

  /**
   * Light the shore of a picked land or water, as the map itself draws that shore, at every zoom:
   * `own` says, point by point of a grid `w` × `h`, which are the picked one's (255, else 0);
   * `land`: whether it is a land; `span`: how broad it is at its narrower, world cells; `rect`: the
   * part of the map the grid lies over, world cells (none: the whole map, a point a cell). Null:
   * nothing is picked.
   */
  setPicked(sel: { own: Uint8Array; w: number; h: number; land: boolean; span: number; rect?: { x0: number; y0: number; x1: number; y1: number } } | null) {
    if (!this.styleUniforms) return;
    this.pickedKind = sel ? (sel.land ? 1 : 2) : 0;
    if (sel) {
      const u = this.styleUniforms.uniforms as Record<string, unknown>;
      const r = sel.rect ?? { x0: 0, y0: 0, x1: this.model.W, y1: this.model.H };
      // (a texture of bytes is read in rows of whole fours: a grid of another width is laid in one a little wider)
      const wide = Math.ceil(sel.w / 4) * 4;
      let own = sel.own;
      if (wide !== sel.w) {
        own = new Uint8Array(wide * sel.h);
        for (let j = 0; j < sel.h; j++) own.set(sel.own.subarray(j * sel.w, (j + 1) * sel.w), j * wide);
      }
      u.uPickedRect = new Float32Array([r.x0, r.y0, r.x0 + ((r.x1 - r.x0) * wide) / sel.w, r.y1]);
      u.uPickedLocal = sel.rect ? 1 : 0;
      u.uPickedSpan = sel.span;
      this.picked.resource = own;
      if (!this.picked.resize(wide, sel.h)) this.picked.update();
    }
    this.showPicked(this.pickedShown);
  }

  /**
   * Where the screen shows land, about a point: a square of `size` pixels at the screen's own zoom
   * (the shore's fine fretting is the zoom's), its pixel `size / 2` each way lying on (x, y); 1 on
   * land, 0 on water, row by row from the top. Asked of the shader that draws the map: no sum
   * worked out apart from it can say to the pixel where a shore of a few centimetres' fall lies.
   */
  drawnLand(x: number, y: number, size: number): Uint8Array {
    const out = new Uint8Array(size * size);
    const pixels = this.probe(x, y, size, 1);
    if (pixels) for (let k = 0; k < out.length; k++) out[k] = pixels[k * 4] > 127 ? 1 : 0;
    this.requestRender();
    return out;
  }

  /**
   * How high the drawn ground stands over the sea at a point, metres (under it: below zero), as
   * the screen shows it there at its own zoom: the height the shore is drawn from, the fretting
   * of the shore in it. Never under the sea where the map draws land (but for dry lowland, which
   * lies under the sea's level: see DRY_LAND), nor over it where it draws water. Null where it
   * cannot be asked.
   */
  drawnHeightAt(x: number, y: number): number | null {
    const pixels = this.probe(x, y, 2, 2);
    if (!pixels) return null;
    // (the pixel whose middle lies on the point: the second of the second row)
    const [r, g, b] = pixels.subarray(12, 15);
    const land = r >= 128;
    const over = (((r & 127) << 16) | (g << 8) | b) / 100 - 32768;
    // (land well under the sea's level is dry lowland, told at its own height)
    if (land && over < -0.05) return over;
    return land ? Math.max(0, over) : Math.min(-0.005, over);
  }

  private probeTarget: RenderTexture | null = null;

  /** The terrain drawn as an answer (see `uProbe` in the shader) into a square of `size` pixels about a point, at the screen's zoom: its pixels, RGBA. */
  private probe(x: number, y: number, size: number, ask: number): Uint8ClampedArray | Uint8Array | null {
    if (!this.styleUniforms || this.destroyed) return null;
    const zoom = this.camera.zoom;
    const u = this.styleUniforms.uniforms as Record<string, unknown>;
    if (this.probeTarget && this.probeTarget.width !== size) {
      this.probeTarget.destroy(true);
      this.probeTarget = null;
    }
    const rt = (this.probeTarget ??= RenderTexture.create({ width: size, height: size, resolution: 1 }));
    const { visible, alpha } = this.terrain.container;
    const flow = u.uFlowOn;
    u.uFlowOn = 0;
    u.uProbe = ask;
    u.uZoom = zoom;
    this.terrain.container.visible = true;
    this.terrain.container.alpha = 1;
    this.terrain.sync();
    try {
      // (the middle of the square half a pixel on, so that a pixel's middle lies on the point)
      const cx = x - 0.5 / zoom;
      const cy = y - 0.5 / zoom;
      const half = size / 2 / zoom;
      const W = this.model.W;
      const k0 = this.camera.wrap ? Math.floor((cx - half) / W) : 0;
      const k1 = this.camera.wrap ? Math.floor((cx + half) / W) : 0;
      let first = true;
      for (let k = k0; k <= k1; k++) {
        const ox = k * W;
        this.terrain.cull(cx - half - ox, cy - half, cx + half - ox, cy + half);
        this.renderer.render({ container: this.terrain.container, transform: new Matrix(zoom, 0, 0, zoom, (ox - cx) * zoom + size / 2, -cy * zoom + size / 2), clear: first, target: rt });
        first = false;
      }
      return this.renderer.extract.pixels(rt).pixels;
    } finally {
      u.uProbe = 0;
      u.uFlowOn = flow;
      this.terrain.container.visible = visible;
      this.terrain.container.alpha = alpha;
    }
  }

  /** Whether the picked land or water is lit (not on a picture of the map). */
  showPicked(on: boolean) {
    this.pickedShown = on;
    if (!this.styleUniforms) return;
    (this.styleUniforms.uniforms as Record<string, unknown>).uPickedKind = on ? this.pickedKind : 0;
    this.requestRender();
  }

  setFogPreview(preview: boolean) {
    if (!this.styleUniforms) return;
    (this.styleUniforms.uniforms as Record<string, unknown>).uPreview = preview ? 1 : 0;
    this.requestRender();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    let moved = this.camera.tick(dt);
    for (const fn of this.frameHooks) if (fn(dt)) moved = true;
    if (moved) {
      this.dirty = true;
      this.emitView();
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.renderFrame();
  };

  /** When set, draws the frame instead of the usual view (the projected view). */
  frameOverride: (() => void) | null = null;

  /** Render the world (all wrap copies) to the screen. */
  renderFrame() {
    if (this.frameOverride) {
      this.frameOverride();
      return;
    }
    const cam = this.camera;
    this.drawWorld(cam.zoom, cam.x, cam.y, cam.viewW, cam.viewH);
  }

  /**
   * Draw the world centred on (cx, cy) at `zoom` into the current target
   * (screen by default). Used by both the live view and the PNG exporter.
   */
  drawWorld(zoom: number, cx: number, cy: number, vw: number, vh: number, target?: RenderSurface) {
    const zoomChanged = zoom !== this.lastZoom;
    this.lastZoom = zoom;
    const u = this.styleUniforms.uniforms as Record<string, unknown>;
    u.uZoom = zoom;
    // (the fine tiles lie about the screen's view: a picture of another part, at another zoom, has its shore drawn the old way)
    const fineOn = u.uFineOn;
    if (target) u.uFineOn = 0;
    const retiredChannels = this.drawChannels(cx, cy, zoom, vw, vh, !!target);
    this.terrain.sync();
    this.fog.sync();
    const W = this.model.W;
    const x0 = cx - vw / 2 / zoom;
    const x1 = cx + vw / 2 / zoom;
    const y0 = cy - vh / 2 / zoom;
    const y1 = cy + vh / 2 / zoom;
    // (a picture drawn elsewhere than on the screen is made whole at once: no frame follows it)
    const view: ViewRect = { x0, y0, x1, y1, wrapW: this.camera.wrap ? W : 0, whole: !!target };
    for (const l of this.layers) l.prepare?.(zoom, zoomChanged, view);
    // Places share this texture. Retire it only after their shaders have
    // rebound the new window too.
    retiredChannels?.destroy();
    // one copy when the map doesn't repeat (flat maps, or planets with repeat off)
    const k0 = this.camera.wrap ? Math.floor(x0 / W) : 0;
    const k1 = this.camera.wrap ? Math.floor(x1 / W) : 0;
    const copies: { m: Matrix; ox: number }[] = [];
    for (let k = k0; k <= k1; k++) {
      const ox = k * W;
      copies.push({ ox, m: new Matrix(zoom, 0, 0, zoom, (ox - cx) * zoom + vw / 2, -cy * zoom + vh / 2) });
    }
    let first = true;
    for (const root of this.roots) {
      if (!root.container.visible) continue;
      for (const { m, ox } of copies) {
        root.cull?.(x0 - ox, y0, x1 - ox, y1);
        this.renderer.render({ container: root.container, transform: m, clear: first, target });
        first = false;
      }
    }
    if (first) this.renderer.render({ container: new Container(), clear: true, target });
    u.uFineOn = fineOn;
  }

  private drawChannels(cx: number, cy: number, zoom: number, vw: number, vh: number, offscreen: boolean) {
    const win = this.channels.view(cx, cy, zoom, vw, vh);
    const u = this.styleUniforms.uniforms as Record<string, unknown>;
    u.uFlowOn = win ? 4 : 0;
    if (win) {
      const { x, y, w, h, scale } = win;
      u.uFlowBox = new Float32Array([(cx - x) * scale / w, (cy - y) * scale / h, vw * scale / (2 * zoom * w), (offscreen ? vh : -vh) * scale / (2 * zoom * h)]);
    }
    if (this.lastChannels === win) return;
    this.lastChannels = win;
    const old = this.channelTexture;
    if (old && win) {
      old.resource = win.data;
      if (!old.resize(win.w, win.h)) old.update();
      return;
    }
    this.channelTexture = win ? new BufferImageSource({
      resource: win.data, width: win.w, height: win.h, format: 'rgba32float', scaleMode: 'nearest',
      addressMode: 'clamp-to-edge', autoGenerateMipmaps: false, alphaMode: 'no-premultiply-alpha',
    }) : null;
    this.terrain.setFlow(this.channelTexture);
    return old;
  }

  /** Draw the fine relief of real land from this library (when zoomed in past the map's cells). */
  enableReliefDetail(lib: ReliefLibrary) {
    if (this.destroyed || !this.styleUniforms || this.relief) return;
    this.relief = new ReliefGPU(lib, this.model, this.styleUniforms, () => this.requestRender());
    this.terrain.setDetail({ atlas: this.relief.atlas, info: this.relief.info, field: this.relief.field });
    this.requestRender();
  }

  destroy() {
    this.relief?.destroy();
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.unsub?.();
    if (this.renderer) {
      this.terrain?.destroy();
      this.channelTexture?.destroy();
      this.fog?.destroy();
      this.picked?.destroy();
      this.fine?.destroy();
      this.probeTarget?.destroy(true);
      for (const r of this.roots) if (!r.container.destroyed) r.container.destroy({ children: true });
      this.renderer.destroy({ removeView: true });
    }
  }
}

/** A round distance (1, 2 or 5 × 10ⁿ km) close to `km`. */
function niceKm(km: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, km))));
  const m = km / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
