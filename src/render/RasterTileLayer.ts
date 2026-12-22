import { detailCache } from '../terrain/detailCache';
import { BufferImageSource, Container, Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import type { TextureSource } from 'pixi.js';
import type { CellRect, RasterLayer, TerrainModel } from '../terrain/TerrainModel';
import type { RasterArray, TileGrid } from '../terrain/TileGrid';
import { dropCopy, emptyOf, type GpuUpload } from './gpuUpload';
import { riverReaches } from './riverReach';
import { FOG_FRAGMENT, TERRAIN_FRAGMENT, TILE_VERTEX } from './shaders';

/** Cells of neighbour data copied around each tile texture (keeps shading seamless). */
export const APRON = 4;

type Kind = 'terrain' | 'fog';

interface TileEntry {
  tx: number;
  ty: number;
  mesh: Mesh<Geometry, Shader>;
  own: Partial<Record<'height' | 'biomeA' | 'biomeB' | 'fog' | 'water' | 'lake' | 'river' | 'river2', BufferImageSource>>;
  hasOwnHeight: boolean;
  hasOwnBiome: boolean;
  hasOwnFog: boolean;
  hasOwnWater: boolean;
  hasOwnLake: boolean;
  hasOwnRiver: boolean;
  dirty: boolean;
  /** Only the rivers' texture needs uploading. */
  riverDirty: boolean;
  /** Its textures hold its land (a tile of a layer that makes its tiles when wanted is not drawn until they do). */
  ready: boolean;
  /** When it was last wanted (see `want`). */
  seen: number;
}

/** How long, in ms, a layer that makes its tiles when wanted spends making them before a frame is drawn; the rest follow in the frames after. */
const MAKE_MS = 12;
/** A tile not wanted for this many frames gives its textures back. */
const KEEP_FRAMES = 240;

interface Segment {
  out: RasterArray;
  /** Channels of the grid copied into this output, starting at chFrom. */
  chFrom: number;
  chCount: number;
}

let terrainProgram: GlProgram | null = null;
let fogProgram: GlProgram | null = null;

/** A tile's mesh destroyed with its geometry and the geometry's buffers (a mesh destroyed alone leaves them to the renderer, held a minute more). */
function dropMesh(mesh: Mesh<Geometry, Shader>) {
  const geometry = mesh.geometry;
  mesh.destroy();
  geometry.destroy(true);
}

/**
 * Draws a sparse raster layer as one quad per tile with a custom shader.
 * Brush edits re-upload only the tiles whose texture (incl. apron) was touched.
 */
export class RasterTileLayer {
  readonly container = new Container();
  private tiles = new Map<number, TileEntry>();
  private defaults: Partial<Record<'height' | 'biome' | 'fog' | 'water' | 'lake' | 'river', BufferImageSource>> = {};
  /** The rivers' field textures: the nearest river, the next nearest (see RiverField). */
  private static readonly RIVER_TEX = [
    ['river', 0],
    ['river2', 4],
  ] as const;
  /** The rivers' field (see RiverField), drawn as water by the terrain shader. */
  private rivers: TileGrid<Float32Array> | null = null;
  private riverMap: { x: number; y: number; scale: number } | null = null;
  private anyDirty = true;
  /** Texture edge length for full-res (height) and half-res (biome, fog) tiles. */
  private readonly S: number;
  private readonly Sh: number;
  /** Texture edge length for the finer water tiles. */
  private readonly Sw: number;
  private readonly tileUniforms = new Map<number, UniformGroup>();
  /** The fine relief's textures (see reliefGPU.ts), or stand-ins until the library is loaded. */
  private detail: { atlas: TextureSource; info: TextureSource; field: TextureSource } | null = null;
  private detailStandIn: BufferImageSource | null = null;

  private model: TerrainModel;
  private kind: Kind;
  /** Where the tiles' textures are sent once filled (the page keeps no copy). */
  private gpu: GpuUpload;
  private stopLost: () => void;
  private styleUniforms: UniformGroup;
  private ramp: TextureSource | null;
  /** Which cells are the picked land's or water's own (see MapRenderer.setPicked). */
  private picked: TextureSource | null;
  /** The land's fine heights about the view (see MapRenderer.setFine); none for a layer that is not the world's own. */
  private fine: TextureSource | null;
  /** The ground's drawing close up (see MapRenderer.setGround). */
  private ground: TextureSource | null;
  private ground2: TextureSource | null;
  /** Which way a detail area's broad rivers run (see AreaLand.flowField); none: the layer has no such water. */
  private flow: TextureSource | null = null;
  /**
   * The model makes its tiles when they are asked for (see TileGrid.source): a detail place on
   * the lattice, kilometres of cells a metre across. The layer then has a tile, with textures,
   * only where it is told one is wanted (see `want`), makes a few of them a frame, and gives
   * back those no longer wanted.
   */
  private readonly sparse: boolean;
  private wanted = new Set<number>();
  private frame = 0;

  constructor(model: TerrainModel, kind: Kind, gpu: GpuUpload, styleUniforms: UniformGroup, ramp: TextureSource | null, picked: TextureSource | null = null, fine: TextureSource | null = null, ground: TextureSource | null = null, ground2: TextureSource | null = null) {
    this.model = model;
    this.kind = kind;
    this.gpu = gpu;
    this.stopLost = gpu.onLost(() => this.lost());
    this.styleUniforms = styleUniforms;
    this.ramp = ramp;
    this.picked = picked;
    this.fine = fine;
    this.ground = ground;
    this.ground2 = ground2;
    this.S = model.TS + APRON * 2;
    this.Sh = model.biome.TS + APRON * 2;
    this.Sw = model.water.TS + APRON * 2;
    if (model.W % model.TS !== 0) throw new Error('Grid width must be a multiple of the tile size');
    if (kind === 'terrain' && !terrainProgram) terrainProgram = GlProgram.from({ vertex: TILE_VERTEX, fragment: TERRAIN_FRAGMENT, name: 'terrain' });
    if (kind === 'fog' && !fogProgram) fogProgram = GlProgram.from({ vertex: TILE_VERTEX, fragment: FOG_FRAGMENT, name: 'fog' });
    this.buildDefaults();
    const g = model.height;
    this.sparse = kind === 'terrain' && !!g.source;
    if (!this.sparse) for (let ty = 0; ty < g.NY; ty++) for (let tx = 0; tx < g.NX; tx++) this.createTile(tx, ty);
  }

  /**
   * (A layer that makes its tiles when wanted.) The tiles to be shown now, by key: those it has
   * not are begun (made over the next frames: see `sync`), the others stay hidden, and give
   * their textures back when they have not been wanted for a while.
   */
  want(keys: Set<number>) {
    if (!this.sparse) return;
    this.wanted = keys;
    this.frame++;
    const NX = this.model.height.NX;
    for (const k of keys) {
      const t = this.tiles.get(k);
      if (t) {
        if (t.seen < this.frame - 1) detailCache.release(t);
        t.seen = this.frame;
        if (t.dirty || t.riverDirty) this.anyDirty = true;
      } else {
        this.createTile(k % NX, Math.floor(k / NX));
        this.anyDirty = true;
      }
    }
    for (const [k, t] of this.tiles) {
      if (keys.has(k)) continue;
      t.mesh.visible = false;
      if (this.frame - t.seen === 1) {
        let bytes = 0;
        for (const s of Object.values(t.own)) if (s) {
          const bpp = s.format === 'rgba32float' ? 16 : s.format === 'r8unorm' ? 1 : 4;
          bytes += s.width * s.height * bpp;
        }
        detailCache.keep(t, bytes, () => this.dropTile(k, t));
      }
      if (this.frame - t.seen > KEEP_FRAMES) this.dropTile(k, t);
    }
  }

  /** (A layer that makes its tiles when wanted.) Whether all of these tiles are made: shown, they would be seen at once. */
  has(keys: Iterable<number>): boolean {
    for (const k of keys) if (!this.tiles.get(k)?.ready) return false;
    return true;
  }

  /** How many tiles have textures now. */
  get tileCount(): number {
    return this.tiles.size;
  }

  private dropTile(key: number, t: TileEntry) {
    detailCache.release(t);
    this.container.removeChild(t.mesh);
    t.mesh.shader?.destroy(false);
    dropMesh(t.mesh);
    for (const s of Object.values(t.own)) s?.destroy();
    this.tiles.delete(key);
    this.tileUniforms.delete(key);
  }

  private makeSource(format: 'r32float' | 'rgba32float' | 'rgba8unorm' | 'r8unorm', data: RasterArray, linear: boolean, size = format === 'r32float' || format === 'rgba32float' ? this.S : this.Sh): BufferImageSource {
    return new BufferImageSource({
      resource: data,
      width: size,
      height: size,
      format,
      scaleMode: linear ? 'linear' : 'nearest',
      addressMode: 'clamp-to-edge',
      autoGenerateMipmaps: false,
      alphaMode: 'no-premultiply-alpha',
      // (never unloaded by the renderer when idle: a tile's texture has no copy to load it again from)
      autoGarbageCollect: false,
    });
  }

  /** A tile's own texture, empty until filled and sent (see GpuUpload.put). */
  private makeTexture(format: 'r32float' | 'rgba32float' | 'rgba8unorm' | 'r8unorm', linear: boolean, size?: number): BufferImageSource {
    const src = this.makeSource(format, emptyOf(format), linear, size);
    dropCopy(src);
    return src;
  }

  /** The GPU lost its textures (see GpuUpload): every tile is filled again before it is drawn. */
  private lost() {
    for (const t of this.tiles.values()) {
      t.dirty = true;
      if (this.sparse) t.ready = false;
    }
    this.anyDirty = true;
  }

  private buildDefaults() {
    const n = this.S * this.S;
    const nh = this.Sh * this.Sh;
    if (this.kind === 'terrain') {
      this.defaults.height = this.makeSource('r32float', new Float32Array(n).fill(this.model.height.defaultValue), false);
      this.defaults.biome = this.makeSource('rgba8unorm', new Uint8Array(nh * 4), true);
      this.defaults.water = this.makeSource('r8unorm', new Uint8Array(this.Sw * this.Sw), true, this.Sw);
      this.defaults.lake = this.makeSource('r32float', new Float32Array(n).fill(this.model.lake.defaultValue), false);
      this.defaults.river = this.makeSource('rgba32float', new Float32Array(n * 4), false);
    } else {
      this.defaults.fog = this.makeSource('r8unorm', new Uint8Array(nh).fill(this.model.fog.defaultValue), true);
    }
  }

  private refreshDefaults() {
    if (this.kind === 'terrain') {
      const src = this.defaults.height!;
      (src.resource as Float32Array).fill(this.model.height.defaultValue);
      src.update();
    } else {
      const src = this.defaults.fog!;
      (src.resource as Uint8Array).fill(this.model.fog.defaultValue);
      src.update();
    }
  }

  private createTile(tx: number, ty: number) {
    const TS = this.model.TS;
    const x0 = tx * TS;
    const y0 = ty * TS;
    const x1 = x0 + TS;
    const y1 = Math.min(this.model.H, y0 + TS);
    const geometry = new Geometry({
      attributes: { aPosition: { buffer: new Float32Array([x0, y0, x1, y0, x1, y1, x0, y1]), format: 'float32x2' } },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const key = ty * this.model.height.NX + tx;
    const hTS = this.model.biome.TS;
    // half-res texture origin, in half-res grid cells
    const halfOrigin = new Float32Array([tx * hTS - APRON, ty * hTS - APRON]);
    const tu =
      this.kind === 'terrain'
        ? new UniformGroup({
            uTexOrigin: { value: new Float32Array([x0 - APRON, y0 - APRON]), type: 'vec2<f32>' },
            uTexSize: { value: this.S, type: 'f32' },
            uBioOrigin: { value: halfOrigin, type: 'vec2<f32>' },
            uBioSize: { value: this.Sh, type: 'f32' },
            // water texture origin, in water cells
            uWatOrigin: { value: new Float32Array([tx * this.model.water.TS - APRON, ty * this.model.water.TS - APRON]), type: 'vec2<f32>' },
            uWatSize: { value: this.Sw, type: 'f32' },
            uLakeOn: { value: 0, type: 'f32' },
            uRiverOn: { value: 0, type: 'f32' },
            // (the tile's river textures: as its heights', unless the field is another grid's: see setRivers)
            uRivTex: { value: new Float32Array([x0 - APRON, y0 - APRON, this.S]), type: 'vec3<f32>' },
          })
        : new UniformGroup({
            uTexOrigin: { value: halfOrigin, type: 'vec2<f32>' },
            uTexSize: { value: this.Sh, type: 'f32' },
          });
    this.tileUniforms.set(key, tu);
    const entry: TileEntry = {
      tx,
      ty,
      mesh: new Mesh({ geometry, shader: this.buildShader(key, {}) }),
      own: {},
      hasOwnHeight: false,
      hasOwnBiome: false,
      hasOwnFog: false,
      hasOwnWater: false,
      hasOwnLake: false,
      hasOwnRiver: false,
      dirty: true,
      riverDirty: false,
      ready: !this.sparse,
      seen: this.frame,
    };
    entry.mesh.visible = this.kind === 'terrain' && !this.sparse;
    this.tiles.set(key, entry);
    this.container.addChild(entry.mesh);
  }

  private buildShader(key: number, own: TileEntry['own']): Shader {
    const tu = this.tileUniforms.get(key)!;
    if (this.kind === 'terrain') {
      return new Shader({
        glProgram: terrainProgram!,
        resources: {
          uHeight: (own.height ?? this.defaults.height)!,
          uBiomeA: (own.biomeA ?? this.defaults.biome)!,
          uBiomeB: (own.biomeB ?? this.defaults.biome)!,
          uWater: (own.water ?? this.defaults.water)!,
          uLake: (own.lake ?? this.defaults.lake)!,
          uRiver: (own.river ?? this.defaults.river)!,
          uRiver2: (own.river2 ?? this.defaults.river)!,
          uRamp: this.ramp!,
          uPicked: this.picked ?? this.standIn(),
          uFine: this.fine ?? this.standIn(),
          uGround: this.ground ?? this.standIn(),
          uGround2: this.ground2 ?? this.standIn(),
          uFlow: this.flow ?? this.standIn(),
          uDetailAtlas: this.detail?.atlas ?? this.standIn(),
          uDetailInfo: this.detail?.info ?? this.standIn(),
          uDetailField: this.detail?.field ?? this.standIn(),
          style: this.styleUniforms,
          tile: tu,
        },
      });
    }
    return new Shader({
      glProgram: fogProgram!,
      resources: { uFog: (own.fog ?? this.defaults.fog)!, style: this.styleUniforms, tile: tu },
    });
  }

  private standIn(): BufferImageSource {
    return (this.detailStandIn ??= new BufferImageSource({ resource: new Float32Array(4), width: 1, height: 1, format: 'rgba32float', scaleMode: 'nearest', addressMode: 'clamp-to-edge', autoGenerateMipmaps: false, alphaMode: 'no-premultiply-alpha' }));
  }

  /** Light the picked land's shore by this mask (see MapRenderer.setPicked; a detail area's layer may have one of its own). */
  setPicked(picked: TextureSource | null) {
    if (this.kind !== 'terrain' || picked === this.picked) return;
    this.picked = picked;
    for (const [key, t] of this.tiles) t.mesh.shader = this.buildShader(key, t.own);
  }

  /** Draw the running water of a detail area's broad rivers by this (null: it has none). */
  setFlow(flow: TextureSource | null) {
    if (this.kind !== 'terrain' || flow === this.flow) return;
    this.flow = flow;
    for (const [key, t] of this.tiles) {
      const old = t.mesh.shader;
      t.mesh.shader = this.buildShader(key, t.own);
      old?.destroy(false);
    }
  }

  /** Draw the fine relief of real land with these textures. */
  setDetail(d: { atlas: TextureSource; info: TextureSource; field: TextureSource }) {
    if (this.kind !== 'terrain') return;
    this.detail = d;
    for (const [key, t] of this.tiles) t.mesh.shader = this.buildShader(key, t.own);
  }

  /** Raster change notification → mark affected tile textures dirty. */
  onChange(layer: RasterLayer, rect: CellRect | null) {
    // the ranges' relief is drawn as part of the height, which changes with it
    if (layer === 'relief') return;
    if (this.kind === 'terrain' && layer === 'fog') return;
    if (this.kind === 'fog' && layer === 'water') return;
    if (this.kind === 'fog' && layer !== 'fog') return;
    this.anyDirty = true;
    if (!rect) {
      this.refreshDefaults();
      for (const t of this.tiles.values()) t.dirty = true;
      return;
    }
    const { TS, H } = this.model;
    const NX = this.model.height.NX;
    const NY = this.model.height.NY;
    // aprons of half-res textures span twice as many world cells
    const A = APRON * 2;
    const tx0 = Math.floor((rect.x0 - A) / TS);
    const tx1 = Math.floor((rect.x1 + A) / TS);
    const ty0 = Math.max(0, Math.floor((rect.y0 - A) / TS));
    const ty1 = Math.min(NY - 1, Math.floor(Math.min(H - 1, rect.y1 + A) / TS));
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const wx = this.model.height.wrap ? ((tx % NX) + NX) % NX : tx;
        if (wx < 0 || wx >= NX) continue;
        const t = this.tiles.get(ty * NX + wx);
        if (t) t.dirty = true;
      }
  }

  /** The rivers' field to draw (once, when the map opens). */
  setRivers(grid: TileGrid<Float32Array>, map: { x: number; y: number; scale: number } | null = null) {
    this.rivers = grid;
    // (`map`: the field is another grid's, a detail place drawing the world's rivers: where this
    // layer's cell (0, 0) lies in the field's cells, and the field's cells to one of this layer's)
    this.riverMap = map;
    this.anyDirty = true;
    for (const t of this.tiles.values()) t.riverDirty = true;
  }

  /** Cells of the field kept about a tile's own in its river textures when the field is another grid's: the shader looks a cell about the pixel's. */
  private static readonly RIVER_APRON = 2;

  /**
   * (The field is another grid's: see setRivers.) The cells of the field a tile's river textures
   * hold: their corner in the field's cells and how many a side.
   */
  private riverWindow(tx: number, ty: number): { x: number; y: number; n: number } {
    const m = this.riverMap!;
    const TS = this.model.TS;
    const A = RasterTileLayer.RIVER_APRON;
    return { x: Math.floor(m.x + tx * TS * m.scale) - A, y: Math.floor(m.y + ty * TS * m.scale) - A, n: Math.ceil(TS * m.scale) + 2 * A + 1 };
  }

  /** (The field is another grid's.) A tile's river textures filled from the field's cells under it; false: no river is near, and the tile needs none. */
  private fillRiverWindow(tx: number, ty: number, a: Float32Array | null, b: Float32Array | null): boolean {
    const g = this.rivers!;
    const { x, y, n } = this.riverWindow(tx, ty);
    let any = false;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const cy = y + j;
        // (off the field: no river)
        const off = cy < 0 || cy >= g.H || (!g.wrap && (x + i < 0 || x + i >= g.W));
        for (let c = 0; c < 8; c++) {
          const v = off ? 0 : g.get(x + i, cy, c);
          if (v !== 0) any = true;
          const out = c < 4 ? a : b;
          if (out) out[(j * n + i) * 4 + (c % 4)] = v;
        }
      }
    return any;
  }

  /** The rivers changed inside a rect of world cells: upload their texture there again. */
  riversChanged(rect: CellRect) {
    if (this.kind !== 'terrain') return;
    this.anyDirty = true;
    const TS = this.model.TS;
    const NX = this.model.height.NX;
    const NY = this.model.height.NY;
    const tx0 = Math.floor((rect.x0 - APRON) / TS);
    const tx1 = Math.floor((rect.x1 + APRON) / TS);
    const ty0 = Math.max(0, Math.floor((rect.y0 - APRON) / TS));
    const ty1 = Math.min(NY - 1, Math.floor((rect.y1 + APRON) / TS));
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const wx = this.model.height.wrap ? ((tx % NX) + NX) % NX : tx;
        if (wx < 0 || wx >= NX) continue;
        const t = this.tiles.get(ty * NX + wx);
        if (t) t.riverDirty = true;
      }
  }

  private neighbourhoodAllocated(grid: TileGrid<RasterArray>, tx: number, ty: number): boolean {
    for (let oy = -1; oy <= 1; oy++) {
      const y = ty + oy;
      if (y < 0 || y >= grid.NY) continue;
      for (let ox = -1; ox <= 1; ox++) {
        if (!grid.wrap && (tx + ox < 0 || tx + ox >= grid.NX)) continue;
        // (a grid that makes its tiles when asked for: asked now)
        if (grid.tileAt(grid.wrapTileX(tx + ox), y)) return true;
      }
    }
    return false;
  }

  /** Copy a tile plus apron from `grid` into the segment outputs. */
  private fill(grid: TileGrid<RasterArray>, tx: number, ty: number, segs: Segment[]) {
    const { TS, H } = grid;
    const S = TS + APRON * 2;
    const C = grid.channels;
    const def = grid.defaultValue;
    const A = APRON;
    const parts: [number, number, number, number][] = [
      // [dest x offset, src tile dx, src lx start, count]
      [0, -1, TS - A, A],
      [A, 0, 0, TS],
      [A + TS, 1, 0, A],
    ];
    for (let j = 0; j < S; j++) {
      const y = Math.min(H - 1, Math.max(0, ty * TS - A + j));
      const sty = (y / TS) | 0;
      const ly = y - sty * TS;
      for (const [dx, tdx, lx0, count] of parts) {
        // past the edge of a map that doesn't wrap, repeat the edge column
        const edge = !grid.wrap && (tx + tdx < 0 || tx + tdx >= grid.NX);
        if (edge) {
          const src = grid.tileAt(tx, sty);
          const elx = tdx < 0 ? 0 : TS - 1;
          for (const seg of segs) {
            const oc = seg.chCount;
            let o = (j * S + dx) * oc;
            for (let k = 0; k < count; k++) {
              for (let c = 0; c < oc; c++) seg.out[o + c] = src ? src[(ly * TS + elx) * C + seg.chFrom + c] : seg.chFrom + c >= C ? 0 : def;
              o += oc;
            }
          }
          continue;
        }
        const src = grid.tileAt(grid.wrapTileX(tx + tdx), sty);
        for (const seg of segs) {
          const oc = seg.chCount;
          const out = seg.out;
          let o = (j * S + dx) * oc;
          if (!src) {
            const v = seg.chFrom >= C ? 0 : def;
            out.fill(v, o, o + count * oc);
            continue;
          }
          let si = (ly * TS + lx0) * C + seg.chFrom;
          if (oc === 1 && C === 1) {
            out.set(src.subarray(si, si + count), o);
            continue;
          }
          for (let k = 0; k < count; k++) {
            for (let c = 0; c < oc; c++) out[o + c] = src[si + c];
            o += oc;
            si += C;
          }
        }
      }
    }
  }

  /**
   * Upload dirty tiles. Call once per frame before rendering. True: tiles are still to be made
   * (a layer that makes its tiles when wanted makes them for a few milliseconds a frame), and
   * another frame is to be drawn. `whole`: all are made now, for no frame follows this one (a
   * picture to be saved).
   */
  sync(whole = false): boolean {
    if (!this.anyDirty) return false;
    this.anyDirty = false;
    // sources dropped this pass; destroyed only after no shader references them
    const retired: BufferImageSource[] = [];
    const began = this.sparse ? performance.now() : 0;
    let more = false;
    for (const [key, t] of this.tiles) {
      if (!t.dirty && !t.riverDirty) continue;
      if (this.sparse) {
        // (a tile not wanted now waits; so do the rest once this frame's time is spent)
        if (!this.wanted.has(key)) continue;
        if (!whole && (more || performance.now() - began > MAKE_MS)) {
          more = true;
          continue;
        }
        t.ready = true;
      }
      const full = t.dirty;
      t.dirty = false;
      t.riverDirty = false;
      let rebuild = false;
      if (this.kind === 'terrain' && this.rivers) {
        // (the field of another grid: a few of its cells about the tile, in small textures of their own)
        const win = this.riverMap ? this.riverWindow(t.tx, t.ty) : null;
        const needR = win ? this.fillRiverWindow(t.tx, t.ty, null, null) : riverReaches(this.rivers, t.tx, t.ty, APRON);
        if (needR !== t.hasOwnRiver) {
          rebuild = true;
          t.hasOwnRiver = needR;
          (this.tileUniforms.get(key)!.uniforms as Record<string, unknown>).uRiverOn = needR ? 1 : 0;
          for (const [name] of RasterTileLayer.RIVER_TEX) {
            if (needR) t.own[name] = this.makeTexture('rgba32float', false, win?.n);
            else {
              if (t.own[name]) retired.push(t.own[name]!);
              delete t.own[name];
            }
          }
        }
        if (win) (this.tileUniforms.get(key)!.uniforms as Record<string, unknown>).uRivTex = new Float32Array([win.x, win.y, win.n]);
        const riverTex = t.own.river ? [t.own.river, t.own.river2!] : null;
        if (riverTex && win) this.gpu.put(riverTex, ([a, b]) => this.fillRiverWindow(t.tx, t.ty, a as Float32Array, b as Float32Array));
        else if (riverTex) this.gpu.put(riverTex, (outs) => this.fill(this.rivers as TileGrid<RasterArray>, t.tx, t.ty, RasterTileLayer.RIVER_TEX.map(([, ch], i) => ({ out: outs[i], chFrom: ch, chCount: 4 }))));
      }
      if (!full) {
        if (rebuild) {
          const old = t.mesh.shader;
          t.mesh.shader = this.buildShader(key, t.own);
          old?.destroy(false);
        }
        continue;
      }
      if (this.kind === 'terrain') {
        const needH = this.neighbourhoodAllocated(this.model.height, t.tx, t.ty);
        const needB = this.neighbourhoodAllocated(this.model.biome, t.tx, t.ty);
        if (needH !== t.hasOwnHeight) {
          rebuild = true;
          t.hasOwnHeight = needH;
          if (needH) t.own.height = this.makeTexture('r32float', false);
          else {
            if (t.own.height) retired.push(t.own.height);
            delete t.own.height;
          }
        }
        if (needB !== t.hasOwnBiome) {
          rebuild = true;
          t.hasOwnBiome = needB;
          if (needB) {
            t.own.biomeA = this.makeTexture('rgba8unorm', true);
            t.own.biomeB = this.makeTexture('rgba8unorm', true);
          } else {
            if (t.own.biomeA) retired.push(t.own.biomeA);
            if (t.own.biomeB) retired.push(t.own.biomeB);
            delete t.own.biomeA;
            delete t.own.biomeB;
          }
        }
        const needW = this.neighbourhoodAllocated(this.model.water, t.tx, t.ty);
        if (needW !== t.hasOwnWater) {
          rebuild = true;
          t.hasOwnWater = needW;
          if (needW) t.own.water = this.makeTexture('r8unorm', true, this.Sw);
          else {
            if (t.own.water) retired.push(t.own.water);
            delete t.own.water;
          }
        }
        const needL = this.neighbourhoodAllocated(this.model.lake, t.tx, t.ty);
        if (needL !== t.hasOwnLake) {
          rebuild = true;
          t.hasOwnLake = needL;
          (this.tileUniforms.get(key)!.uniforms as Record<string, unknown>).uLakeOn = needL ? 1 : 0;
          if (needL) t.own.lake = this.makeTexture('r32float', false);
          else {
            if (t.own.lake) retired.push(t.own.lake);
            delete t.own.lake;
          }
        }
        if (t.own.lake) this.gpu.put([t.own.lake], ([out]) => this.fill(this.model.lake, t.tx, t.ty, [{ out, chFrom: 0, chCount: 1 }]));
        if (t.own.height) this.gpu.put([t.own.height], ([out]) => this.fill(this.model.height, t.tx, t.ty, [{ out, chFrom: 0, chCount: 1 }]));
        if (t.own.water) this.gpu.put([t.own.water], ([out]) => this.fill(this.model.water, t.tx, t.ty, [{ out, chFrom: 0, chCount: 1 }]));
        if (t.own.biomeA && t.own.biomeB)
          this.gpu.put([t.own.biomeA, t.own.biomeB], ([a, b]) =>
            this.fill(this.model.biome, t.tx, t.ty, [
              { out: a, chFrom: 0, chCount: 4 },
              { out: b, chFrom: 4, chCount: 4 },
            ]),
          );
      } else {
        const fog = this.model.fog;
        const needF = this.neighbourhoodAllocated(fog, t.tx, t.ty);
        if (needF !== t.hasOwnFog) {
          rebuild = true;
          t.hasOwnFog = needF;
          if (needF) t.own.fog = this.makeTexture('r8unorm', true);
          else {
            if (t.own.fog) retired.push(t.own.fog);
            delete t.own.fog;
          }
        }
        if (t.own.fog) this.gpu.put([t.own.fog], ([out]) => this.fill(fog, t.tx, t.ty, [{ out, chFrom: 0, chCount: 1 }]));
      }
      if (rebuild) {
        const old = t.mesh.shader;
        t.mesh.shader = this.buildShader(key, t.own);
        old?.destroy(false);
      }
    }
    for (const s of retired) s.destroy();
    if (more) this.anyDirty = true;
    return more;
  }

  private hasContent(t: TileEntry): boolean {
    if (this.sparse) return t.ready && this.wanted.has(t.ty * this.model.height.NX + t.tx);
    if (this.kind === 'terrain') return true;
    return t.hasOwnFog || this.model.fog.defaultValue > 0;
  }

  /** Show only tiles intersecting the world rect (already offset for the current wrap copy). */
  cull(x0: number, y0: number, x1: number, y1: number) {
    const TS = this.model.TS;
    for (const t of this.tiles.values()) {
      const tx0 = t.tx * TS;
      const ty0 = t.ty * TS;
      t.mesh.visible = this.hasContent(t) && tx0 < x1 && tx0 + TS > x0 && ty0 < y1 && ty0 + TS > y0;
    }
  }

  destroy() {
    this.stopLost();
    // shaders first, so no bind group still references a texture being destroyed
    for (const t of this.tiles.values()) {
      detailCache.release(t);
      t.mesh.shader?.destroy(false);
      dropMesh(t.mesh);
      for (const s of Object.values(t.own)) s?.destroy();
    }
    for (const s of Object.values(this.defaults)) s?.destroy();
    this.container.destroy();
  }
}
