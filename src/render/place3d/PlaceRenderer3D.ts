import type { Building } from '../../model/buildings';
import type { Plot } from '../../model/plots';
import type { PathFeature } from '../../model/types';
import { hexToRgb } from '../styles';
import { buildBeyond, buildRoadDraft, tendBeyond } from './beyond';
import { buildBuildings3D, buildBuildings3DList, raycastBuildings3D, STRUCT_STRIDE, type StructureMesh } from './buildings3d';
import { FACADE_PPM, FACADE_SIDE, FacadeAtlas } from './facadeAtlas';
import { Camera3D, computeVisibilityRangeM, SUN_PRESETS, type CameraMode, type SunPreset } from './camera3d';
import { FlightGround, flightIndices, type FlightSheet } from './flightGround';
import { LampGlow, LAMP_SHADERS } from './lampGlow';
import { shadowMatrix, unproject, type Mat4 } from './math3d';
import { buildRoadsAndPlots3D, DRAPED_STRIDE, type OrchardTree } from './roadsAndPlots3d';
import { ROAD_UNIT, type BeyondUnit, type Place3DData } from './sceneData';
import {
  DRAPED_FS,
  DRAPED_VS,
  GHOST_FS,
  GHOST_VS,
  BIRD_FS,
  BIRD_VS,
  COVER_VS,
  PROP_FS,
  PROP_VS,
  SHADOW_FS,
  SHADOW_PROP_VS,
  SHADOW_STRUCT_VS,
  SHADOW_TERRAIN_VS,
  SKY_FS,
  SKY_VS,
  STRUCT_FS,
  STRUCT_VS,
  SURROUND_FS,
  SURROUND_VS,
  TERRAIN_FS,
  TERRAIN_VS,
  WATER_FS,
  WATER_VS,
} from './shaders3d';
import { SURROUND_STRIDE } from './surroundMesh';
import { buildTerrainGeometry, buildWaterGeometry } from './terrainMesh';
import { buildVegetation3D, clearings, PROP_INST_STRIDE, PROP_VERT_STRIDE, type PropKind, type RoadSegment3D } from './vegetation3d';
import { COVER_INST_STRIDE, COVER_KINDS, COVER_REACH, COVER_VERT_STRIDE, coverPrototypes, GroundCover, type CoverKind } from './groundCover';
import { BIRD_INST_STRIDE, BIRD_WINGS, Birds } from './birds';

/*
 * Self-contained WebGL2 3D renderer for a detail place.
 * Owns all GPU resources (programs, VAOs, VBOs, textures, shadow map) and
 * disposes them cleanly on unmount.
 */

/** How much farther one sees in a flight than from the place: the air of a flight is clear, so that the land it goes over can be told from afar. */
const FLIGHT_CLARITY = 1.8;

const SHADOW_SIZE = 2048;

interface ProgramHandle {
  prog: WebGLProgram;
  u: Map<string, WebGLUniformLocation | null>;
}

const NO_LAMPS = new Float32Array(0);

interface Drawable {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  count: number;
}

interface InstancedDrawable {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  instVbo: WebGLBuffer;
  indexCount: number;
  instCount: number;
}

export interface Place3DStats {
  buildings: number;
  plots: number;
  roads: number;
  trees: number;
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`3D shader compile failed: ${info}`);
  }
  return sh;
}

function createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): ProgramHandle {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`3D shader link failed: ${info}`);
  }
  return { prog, u: new Map() };
}

function loc(gl: WebGL2RenderingContext, p: ProgramHandle, name: string): WebGLUniformLocation | null {
  if (!p.u.has(name)) p.u.set(name, gl.getUniformLocation(p.prog, name));
  return p.u.get(name)!;
}

export class PlaceRenderer3D {
  readonly canvas: HTMLCanvasElement;
  readonly camera: Camera3D;
  readonly scene: Place3DData;
  readonly stats: Place3DStats;

  private gl: WebGL2RenderingContext;
  private programs: Record<string, ProgramHandle> = {};
  private buffers: WebGLBuffer[] = [];
  private vaos: WebGLVertexArrayObject[] = [];
  private textures: WebGLTexture[] = [];
  private fbos: WebGLFramebuffer[] = [];

  private terrain!: Drawable;
  private surround!: Drawable;
  private surroundWater!: Drawable;
  private draped!: Drawable;
  private buildings!: Drawable;
  private extras!: Drawable;
  private water!: Drawable;
  private ghost!: Drawable;
  private picked!: Drawable;
  /** A road being laid in the view (see setRoadDraft). */
  private roadDraft!: Drawable;
  private ghostOk = true;
  private props: InstancedDrawable[] = [];
  private propsByKind = new Map<PropKind, InstancedDrawable>();
  private orchardTrees: OrchardTree[] = [];
  private roadSegments: RoadSegment3D[] = [];
  /** What grows on the ground about the camera (groundCover.ts), and what of it is drawn, by kind. */
  private cover!: GroundCover;
  /** Where in the place nothing grows: what is built and laid there. */
  private placeTaken: (x: number, z: number) => boolean = () => false;
  private coverByKind = new Map<CoverKind, InstancedDrawable>();
  /** The birds over the land (birds.ts). */
  private birds!: Birds;
  private birdsDraw!: InstancedDrawable;
  private vegTimer = 0;
  private skyVao!: WebGLVertexArrayObject;
  private albedoTex!: WebGLTexture;
  private shadowTex!: WebGLTexture;
  /** The fronts of walls: the sheets they are drawn on, the texture that holds them (a sheet to a layer) and how many layers it has room for. */
  private fronts = FacadeAtlas.make();
  private frontsTex: WebGLTexture | null = null;
  private frontsRoom = 0;
  /** How much of the shadows is cast, 0 to 1 (see where it is set). */
  private shadowStrength = 1;
  private frames = 0;
  private frameSeconds = 0;
  private farthestM = 0;
  /** The time the clouds go by, seconds (see cloudShade in the shaders). */
  private cloudTime = 0;
  /** The light about the lamps of dressed walls. */
  private lampGlow!: LampGlow;
  private shadowFbo!: WebGLFramebuffer;

  private sunPreset: SunPreset = 'day';
  private reliefScale = 1.0;
  private visRangeM = 50_000;
  private shallowWater: [number, number, number] = [0.22, 0.56, 0.64];
  private deepWater: [number, number, number] = [0.1, 0.28, 0.44];

  private viewW = 1;
  private viewH = 1;
  private dpr = 1;
  private raf = 0;
  private lastT = 0;
  private startT = 0;
  private destroyed = false;
  private keys = new Set<string>();
  private onCameraTick: ((yaw: number, mode: CameraMode, visKm: number) => void) | null = null;

  /** A flight's ground (made at the first flight), what of it is on the card (a sheet's ground and water, by the sheet's number), and the triangles all its sheets share. */
  private flight: FlightGround | null = null;
  private flightDrawn = new Map<number, { sheet: FlightSheet | null; version: number; ground: Drawable; water: Drawable }>();
  /** What is built of the world beyond the place (see beyond.ts), by the unit's id. */
  private beyond = new Map<string, { bytes: number; buildings: Drawable; structures: Drawable; draped: Drawable; taken: (x: number, z: number) => boolean }>();
  /** How clear the air is now: 1 about the place, FLIGHT_CLARITY in a flight, eased between the two. */
  private clarity = 1;
  private flightIbo: WebGLBuffer | null = null;
  private flightIndexCount = 0;

  constructor(canvas: HTMLCanvasElement, scene: Place3DData, initialFocus?: { x: number; z: number; spanM?: number }) {
    this.canvas = canvas;
    this.scene = scene;
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;

    // Derive water palette from active map style.
    const sw = scene.style.water;
    const shallowHex = sw[Math.min(1, sw.length - 1)]?.[1] ?? '#6cc3dd';
    const deepHex = sw[sw.length - 1]?.[1] ?? '#1f5d92';
    const sRgb = hexToRgb(shallowHex);
    const dRgb = hexToRgb(deepHex);
    this.shallowWater = [sRgb[0] / 255, sRgb[1] / 255, sRgb[2] / 255];
    this.deepWater = [dRgb[0] / 255, dRgb[1] / 255, dRgb[2] / 255];

    this.camera = new Camera3D(
      {
        halfW: scene.halfW,
        halfD: scene.halfD,
        minY: scene.minY,
        maxY: scene.maxY,
        seaY: scene.seaY,
      },
      (x, z) => scene.worldSurfaceAt(x, z),
      scene.inv2Reff,
    );
    if (initialFocus) {
      this.camera.reset(true, initialFocus.x, initialFocus.z, initialFocus.spanM);
    }

    // Build all 3D geometry on CPU.
    const terrainGeo = buildTerrainGeometry(scene);
    const waterGeo = buildWaterGeometry(scene);
    const buildingsGeo = buildBuildings3D(scene, this.fronts);
    const roadsPlots = buildRoadsAndPlots3D(scene);
    this.orchardTrees = roadsPlots.orchardTrees;
    this.roadSegments = roadsPlots.roadSegments;
    const veg = buildVegetation3D(scene, this.orchardTrees, this.roadSegments);

    let treeTotal = 0;
    for (const k of Object.keys(veg.counts) as PropKind[]) treeTotal += veg.counts[k];
    this.stats = {
      buildings: scene.buildings.length,
      plots: scene.plots.length,
      roads: scene.roads.length,
      trees: treeTotal,
    };

    // Compile programs & upload GPU resources.
    this.initPrograms();
    this.initShadowMap();
    this.initAlbedoTexture(scene.albedoTex, scene.gridW, scene.gridH);
    this.skyVao = this.makeVao();

    this.terrain = this.uploadMesh(terrainGeo.vertices, terrainGeo.indices, [
      { loc: 0, size: 3, stride: 8, offset: 0 },
      { loc: 1, size: 3, stride: 8, offset: 3 },
      { loc: 2, size: 2, stride: 8, offset: 6 },
    ]);
    this.surround = this.uploadMesh(scene.surround.vertices, scene.surround.indices, [
      { loc: 0, size: 3, stride: SURROUND_STRIDE, offset: 0 },
      { loc: 1, size: 3, stride: SURROUND_STRIDE, offset: 3 },
      { loc: 2, size: 3, stride: SURROUND_STRIDE, offset: 6 },
      { loc: 3, size: 2, stride: SURROUND_STRIDE, offset: 9 },
    ]);
    this.surroundWater = this.uploadMesh(scene.surround.waterVertices, scene.surround.waterIndices, [
      { loc: 0, size: 3, stride: 6, offset: 0 },
      { loc: 1, size: 1, stride: 6, offset: 3 },
      { loc: 2, size: 2, stride: 6, offset: 4 },
    ]);
    this.draped = this.uploadStructMesh(roadsPlots.draped, DRAPED_STRIDE);
    this.buildings = this.uploadStructMesh(buildingsGeo, STRUCT_STRIDE);
    this.lampGlow = new LampGlow(gl);
    this.lampGlow.set('', buildingsGeo.lamps);
    this.extras = this.uploadStructMesh(roadsPlots.structures, STRUCT_STRIDE);
    this.ghost = this.uploadStructMesh({ vertices: new Float32Array(0), indices: new Uint32Array(0) }, STRUCT_STRIDE);
    this.picked = this.uploadStructMesh({ vertices: new Float32Array(0), indices: new Uint32Array(0) }, STRUCT_STRIDE);
    this.roadDraft = this.uploadStructMesh({ vertices: new Float32Array(0), indices: new Uint32Array(0) }, DRAPED_STRIDE);
    this.water = this.uploadMesh(waterGeo.vertices, waterGeo.indices, [
      { loc: 0, size: 3, stride: 6, offset: 0 },
      { loc: 1, size: 1, stride: 6, offset: 3 },
      { loc: 2, size: 2, stride: 6, offset: 4 },
    ]);

    for (const kind of Object.keys(veg.prototypes) as PropKind[]) {
      const proto = veg.prototypes[kind];
      const d = this.uploadInstanced(proto.vertices, proto.indices, veg.instances[kind], veg.counts[kind]);
      this.props.push(d);
      this.propsByKind.set(kind, d);
    }

    this.placeTaken = clearings(scene, this.roadSegments, 0.6);
    this.cover = new GroundCover(scene, (x, z) => {
      if (Math.abs(x) <= scene.halfW && Math.abs(z) <= scene.halfD) return this.placeTaken(x, z);
      for (const u of this.beyond.values()) if (u.taken(x, z)) return true;
      return false;
    });
    const shapes = coverPrototypes();
    for (const kind of COVER_KINDS) {
      this.coverByKind.set(kind, this.uploadInstancedOf(shapes[kind].vertices, shapes[kind].indices, new Float32Array(0), 0, [
        [3, 3, 3],
        COVER_VERT_STRIDE,
        [3, 2, 3],
        COVER_INST_STRIDE,
      ]));
    }
    this.birds = new Birds(scene);
    this.birdsDraw = this.uploadInstancedOf(BIRD_WINGS.vertices, BIRD_WINGS.indices, this.birds.instances, 0, [[3], 3, [3, 3], BIRD_INST_STRIDE]);

    this.startT = performance.now();
    this.lastT = this.startT;
    this.loop();
  }

  /** Of the view so far: how many frames a second it was drawn at (null: too few to tell), and how far out of the place the camera has been, metres (0: not out of it). */
  visit(): { fps: number | null; farthestM: number } {
    return { fps: this.frames >= 30 && this.frameSeconds > 0 ? this.frames / this.frameSeconds : null, farthestM: Math.max(0, this.farthestM) };
  }

  setSun(preset: SunPreset) {
    this.sunPreset = preset;
  }

  setReliefScale(scale: number) {
    this.reliefScale = scale;
    this.camera.setReliefScale(scale);
  }

  setMode(mode: CameraMode) {
    this.camera.setMode(mode);
  }

  /** How high the camera is above the ground under it and, in a flight, how fast it goes (metres, metres a second; as drawn). */
  flightState(): { heightM: number; speedM: number } {
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    return { heightM: this.camera.heightAboveGround, speedM: this.camera.flightSpeed(fast) };
  }

  /** Update the live 3D placement ghost preview (null hides it). */
  setGhost(buildings: Building[] | null, ok: boolean) {
    if (this.destroyed) return;
    this.ghostOk = ok;
    if (!buildings || !buildings.length) {
      this.ghost.count = 0;
      return;
    }
    const mesh = buildBuildings3DList(this.scene, buildings);
    this.updateDrawable(this.ghost, mesh.vertices, mesh.indices, true);
  }

  /** Update the 3D golden selection highlight overlay on picked building(s). */
  setPicked(buildings: Building[]) {
    if (this.destroyed) return;
    if (!buildings.length) {
      this.picked.count = 0;
      return;
    }
    const mesh = buildBuildings3DList(this.scene, buildings);
    this.updateDrawable(this.picked, mesh.vertices, mesh.indices, true);
  }

  /**
   * Incrementally rebuild ONLY the 3D buildings buffer (and optionally plots & tree clearance)
   * after live 3D placement, editing, deletion, or undo/redo — zero terrain/horizon reload!
   */
  syncBuildings(buildings: Building[], plots?: Plot[], immediateTrees = false): Place3DStats {
    if (this.destroyed) return this.stats;
    this.scene.buildings = buildings;
    const bMesh = buildBuildings3D(this.scene, this.fronts);
    this.updateDrawable(this.buildings, bMesh.vertices, bMesh.indices, false);
    this.lampGlow.set('', bMesh.lamps);
    this.stats.buildings = buildings.length;

    if (plots && plots !== this.scene.plots) {
      this.scene.plots = plots;
      this.relay();
    }

    // Re-cull trees under new building footprints (immediately on add/delete, gently debounced during slider drags).
    this.regrow(immediateTrees);
    return { ...this.stats };
  }

  /**
   * The roads changed (one drawn in the view, or undone): those of the place are laid anew with
   * what stands by them, and those beyond it are built again when next wanted. `roads`, `squares`:
   * see sceneRoads.
   */
  syncRoads(roads: PathFeature[], squares: BeyondUnit[]): Place3DStats {
    if (this.destroyed) return this.stats;
    this.scene.roads = roads;
    this.scene.beyond = [...this.scene.beyond.filter((u) => !u.id.startsWith(ROAD_UNIT)), ...squares];
    for (const id of [...this.beyond.keys()]) if (id.startsWith(ROAD_UNIT)) this.letGo(id);
    this.relay();
    this.regrow(true);
    return { ...this.stats };
  }

  /** A road being laid in the view, shown as it will lie (null: none). */
  setRoadDraft(road: PathFeature | null) {
    if (this.destroyed) return;
    if (!road) {
      this.roadDraft.count = 0;
      return;
    }
    const mesh = buildRoadDraft(this.scene, road);
    this.updateDrawable(this.roadDraft, mesh.vertices, mesh.indices, true);
  }

  /** The place's plots and roads laid anew, with what stands on them. */
  private relay() {
    const rp = buildRoadsAndPlots3D(this.scene);
    this.orchardTrees = rp.orchardTrees;
    this.roadSegments = rp.roadSegments;
    this.updateDrawable(this.draped, rp.draped.vertices, rp.draped.indices, false);
    this.updateDrawable(this.extras, rp.structures.vertices, rp.structures.indices, false);
    this.stats.plots = this.scene.plots.length;
    this.stats.roads = this.scene.roads.length;
  }

  /** The trees set anew, clear of what has been built or laid: at once, or a moment after the last change (while a slider is dragged). */
  private regrow(atOnce: boolean) {
    if (this.vegTimer) {
      window.clearTimeout(this.vegTimer);
      this.vegTimer = 0;
    }
    if (atOnce) {
      this.rebuildVegetation();
    } else {
      this.vegTimer = window.setTimeout(() => {
        this.vegTimer = 0;
        if (!this.destroyed) this.rebuildVegetation();
      }, 180);
    }
  }

  private rebuildVegetation() {
    const gl = this.gl;
    const veg = buildVegetation3D(this.scene, this.orchardTrees, this.roadSegments);
    let treeTotal = 0;
    for (const kind of Object.keys(veg.counts) as PropKind[]) {
      const d = this.propsByKind.get(kind);
      const cnt = veg.counts[kind];
      treeTotal += cnt;
      if (!d) continue;
      d.instCount = cnt;
      gl.bindBuffer(gl.ARRAY_BUFFER, d.instVbo);
      gl.bufferData(gl.ARRAY_BUFFER, veg.instances[kind], gl.STATIC_DRAW);
    }
    this.stats.trees = treeTotal;
    // (and the grass, which keeps off what is built and laid as the trees do)
    this.placeTaken = clearings(this.scene, this.roadSegments, 0.6);
    this.cover.retake();
  }

  private updateDrawable(d: Drawable, verts: Float32Array, indices: Uint32Array, dynamic: boolean) {
    const gl = this.gl;
    const usage = dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW;
    gl.bindBuffer(gl.ARRAY_BUFFER, d.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, usage);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, d.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, usage);
    d.count = indices.length;
  }

  /** Cast a 3D perspective ray from canvas CSS coords `(sx, sy)` onto 3D building volumes (OBBs). */
  raycastBuilding(sx: number, sy: number, viewW: number, viewH: number, excludeIds?: ReadonlySet<string>): Building | null {
    const ndcX = (sx / Math.max(1, viewW)) * 2 - 1;
    const ndcY = 1 - (sy / Math.max(1, viewH)) * 2;
    const p0 = unproject(this.camera.invVP, ndcX, ndcY, -1);
    const p1 = unproject(this.camera.invVP, ndcX, ndcY, 1);
    let dx = p1[0] - p0[0];
    let dy = p1[1] - p0[1];
    let dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return null;
    dx /= len;
    dy /= len;
    dz /= len;
    const hit = raycastBuildings3D(this.scene, p0, [dx, dy, dz], this.reliefScale, this.scene.inv2Reff, excludeIds);
    return hit ? hit.building : null;
  }

  setKey(code: string, down: boolean) {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  clearKeys() {
    this.keys.clear();
  }

  onCamera(fn: (yaw: number, mode: CameraMode, visKm: number) => void) {
    this.onCameraTick = fn;
  }

  resize(cssW: number, cssH: number) {
    this.viewW = Math.max(1, cssW);
    this.viewH = Math.max(1, cssH);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(this.viewW * this.dpr);
    const ph = Math.round(this.viewH * this.dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.camera.resize(this.viewW, this.viewH);
  }

  private initPrograms() {
    const gl = this.gl;
    this.programs = {
      sky: createProgram(gl, SKY_VS, SKY_FS),
      shadowTerrain: createProgram(gl, SHADOW_TERRAIN_VS, SHADOW_FS),
      shadowStruct: createProgram(gl, SHADOW_STRUCT_VS, SHADOW_FS),
      shadowProp: createProgram(gl, SHADOW_PROP_VS, SHADOW_FS),
      terrain: createProgram(gl, TERRAIN_VS, TERRAIN_FS),
      surround: createProgram(gl, SURROUND_VS, SURROUND_FS),
      draped: createProgram(gl, DRAPED_VS, DRAPED_FS),
      struct: createProgram(gl, STRUCT_VS, STRUCT_FS),
      prop: createProgram(gl, PROP_VS, PROP_FS),
      cover: createProgram(gl, COVER_VS, PROP_FS),
      bird: createProgram(gl, BIRD_VS, BIRD_FS),
      water: createProgram(gl, WATER_VS, WATER_FS),
      ghost: createProgram(gl, GHOST_VS, GHOST_FS),
      lamp: createProgram(gl, LAMP_SHADERS.vs, LAMP_SHADERS.fs),
    };
  }

  private initShadowMap() {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    this.textures.push(tex);
    this.shadowTex = tex;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);

    const fbo = gl.createFramebuffer()!;
    this.fbos.push(fbo);
    this.shadowFbo = fbo;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private initAlbedoTexture(rgba: Uint8Array, w: number, h: number) {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    this.textures.push(tex);
    this.albedoTex = tex;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private makeVao(): WebGLVertexArrayObject {
    const vao = this.gl.createVertexArray()!;
    this.vaos.push(vao);
    return vao;
  }

  private makeBuffer(target: number, data: ArrayBufferView): WebGLBuffer {
    const gl = this.gl;
    const buf = gl.createBuffer()!;
    this.buffers.push(buf);
    gl.bindBuffer(target, buf);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return buf;
  }

  private uploadMesh(
    verts: Float32Array,
    indices: Uint32Array,
    attrs: { loc: number; size: number; stride: number; offset: number }[],
  ): Drawable {
    const gl = this.gl;
    const vao = this.makeVao();
    gl.bindVertexArray(vao);
    const vbo = this.makeBuffer(gl.ARRAY_BUFFER, verts);
    const ibo = this.makeBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    for (const a of attrs) {
      gl.enableVertexAttribArray(a.loc);
      gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, a.stride * 4, a.offset * 4);
    }
    gl.bindVertexArray(null);
    return { vao, vbo, ibo, count: indices.length };
  }

  private uploadStructMesh(mesh: StructureMesh, stride: number): Drawable {
    return this.uploadMesh(mesh.vertices, mesh.indices, [
      { loc: 0, size: 3, stride, offset: 0 },
      { loc: 1, size: 1, stride, offset: 3 },
      { loc: 2, size: 3, stride, offset: 4 },
      { loc: 3, size: 3, stride, offset: 7 },
      { loc: 4, size: 2, stride, offset: 10 },
      { loc: 5, size: 2, stride, offset: 12 },
    ]);
  }

  private uploadInstanced(protoVerts: Float32Array, protoIdx: Uint32Array, instData: Float32Array, instCount: number): InstancedDrawable {
    const gl = this.gl;
    const vao = this.makeVao();
    gl.bindVertexArray(vao);
    const vbo = this.makeBuffer(gl.ARRAY_BUFFER, protoVerts);
    const ibo = this.makeBuffer(gl.ELEMENT_ARRAY_BUFFER, protoIdx);
    const pStride = PROP_VERT_STRIDE * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, pStride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, pStride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, pStride, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, pStride, 36);

    const instVbo = this.makeBuffer(gl.ARRAY_BUFFER, instData);
    const iStride = PROP_INST_STRIDE * 4;
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 3, gl.FLOAT, false, iStride, 0);
    gl.vertexAttribDivisor(4, 1);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 3, gl.FLOAT, false, iStride, 12);
    gl.vertexAttribDivisor(5, 1);

    gl.bindVertexArray(null);
    return { vao, vbo, ibo, instVbo, indexCount: protoIdx.length, instCount };
  }

  /**
   * A shape drawn many times over. `layout`: the sizes of a vertex's attributes and its stride, then those of an
   * instance's and its stride, in floats; the attributes are numbered in that order.
   */
  private uploadInstancedOf(
    protoVerts: Float32Array,
    protoIdx: Uint32Array,
    instData: Float32Array,
    instCount: number,
    layout: [number[], number, number[], number],
  ): InstancedDrawable {
    const gl = this.gl;
    const vao = this.makeVao();
    gl.bindVertexArray(vao);
    const vbo = this.makeBuffer(gl.ARRAY_BUFFER, protoVerts);
    const ibo = this.makeBuffer(gl.ELEMENT_ARRAY_BUFFER, protoIdx);
    let at = 0;
    let off = 0;
    for (const size of layout[0]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at++, size, gl.FLOAT, false, layout[1] * 4, off);
      off += size * 4;
    }
    const instVbo = this.makeBuffer(gl.ARRAY_BUFFER, instData);
    off = 0;
    for (const size of layout[2]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, layout[3] * 4, off);
      gl.vertexAttribDivisor(at++, 1);
      off += size * 4;
    }
    gl.bindVertexArray(null);
    return { vao, vbo, ibo, instVbo, indexCount: protoIdx.length, instCount };
  }

  private loop = () => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const gap = (now - this.lastT) / 1000;
    const dt = Math.min(0.05, gap);
    this.lastT = now;
    // (how smoothly the view is drawn: the frames that followed one another, not those after the tab was away)
    if (gap < 0.25) {
      this.frames++;
      this.frameSeconds += gap;
    }
    // (how far out of the place a flight has been; the camera that goes round the place stands out of it by itself)
    if (this.camera.mode === 'fly') {
      const eye = this.camera.eye;
      this.farthestM = Math.max(this.farthestM, Math.abs(eye[0]) - this.scene.halfW, Math.abs(eye[2]) - this.scene.halfD);
    }

    // Continuous WASD / Arrow camera motion
    let fwd = 0;
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    if (this.camera.mode === 'fly') {
      // (a flight: forward is along the look; E and Space rise, Q and C sink)
      let rise = 0;
      if (this.keys.has('KeyE') || this.keys.has('Space')) rise += 1;
      if (this.keys.has('KeyQ') || this.keys.has('KeyC')) rise -= 1;
      this.camera.moveFlight(fwd, strafe, rise, dt, fast);
    } else {
      if (fwd || strafe) this.camera.moveHorizontal(fwd, strafe, dt, fast);
      if (this.keys.has('KeyQ')) this.camera.zoom(Math.exp(dt * 1.1));
      if (this.keys.has('KeyE')) this.camera.zoom(Math.exp(-dt * 1.1));
    }

    this.camera.tick(dt);
    this.render((now - this.startT) / 1000);
    this.onCameraTick?.(this.camera.yaw, this.camera.mode, Math.round(this.visRangeM / 1000));
  };

  /**
   * The fronts of walls given to the buildings' program, on the third texture unit. The texture holds the atlas's
   * sheets, a sheet to a layer: it is made anew with more room when there are more sheets than it holds, and a sheet
   * drawn on since the last frame (a building of a new kind was placed, a place beyond came near) is sent again.
   */
  private bindFronts(p: ProgramHandle) {
    const gl = this.gl;
    const atlas = this.fronts;
    const sheets = atlas?.sheets ?? [];
    gl.activeTexture(gl.TEXTURE2);
    let fresh = false;
    if (!this.frontsTex || sheets.length > this.frontsRoom) {
      if (this.frontsTex) {
        gl.deleteTexture(this.frontsTex);
        this.textures = this.textures.filter((t) => t !== this.frontsTex);
      }
      this.frontsRoom = Math.max(1, sheets.length > 1 ? sheets.length + 2 : 1);
      const side = atlas ? FACADE_SIDE : 1;
      const tex = gl.createTexture()!;
      this.textures.push(tex);
      this.frontsTex = tex;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, atlas ? 5 : 1, gl.RGBA8, side, side, this.frontsRoom);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, atlas ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, atlas ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      if (aniso && atlas) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
      fresh = true;
    } else {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.frontsTex);
    }
    if (atlas) {
      const changed = atlas.taken();
      const send = fresh ? sheets.map((_, i) => i) : changed;
      if (send.length) {
        // (a sheet's colours are sent already multiplied by their cover, so that its clear parts do not darken the smaller levels)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        for (const i of send) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, FACADE_SIDE, FACADE_SIDE, 1, gl.RGBA, gl.UNSIGNED_BYTE, sheets[i]);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      }
    }
    gl.uniform1i(loc(gl, p, 'uFronts'), 2);
    gl.uniform1f(loc(gl, p, 'uFrontSpan'), FACADE_SIDE / FACADE_PPM);
    gl.activeTexture(gl.TEXTURE0);
  }

  private setCommonLighting(p: ProgramHandle, lightVP: Mat4 | null) {
    const gl = this.gl;
    const sun = SUN_PRESETS[this.sunPreset];
    const cam = this.camera;
    const uVP = loc(gl, p, 'uVP');
    if (uVP) gl.uniformMatrix4fv(uVP, false, cam.vp);
    const uLVP = loc(gl, p, 'uLightVP');
    if (uLVP && lightVP) gl.uniformMatrix4fv(uLVP, false, lightVP);
    const uRel = loc(gl, p, 'uReliefScale');
    if (uRel) gl.uniform1f(uRel, this.reliefScale);
    const uCurv = loc(gl, p, 'uInv2Reff');
    if (uCurv) gl.uniform1f(uCurv, this.scene.inv2Reff);
    const uEye = loc(gl, p, 'uEyePos');
    if (uEye) gl.uniform3fv(uEye, cam.eye);
    const uSunD = loc(gl, p, 'uSunDir');
    if (uSunD) gl.uniform3fv(uSunD, sun.dir);
    const uSunC = loc(gl, p, 'uSunColor');
    if (uSunC) gl.uniform3fv(uSunC, sun.sunColor);
    const uSkyT = loc(gl, p, 'uSkyTop');
    if (uSkyT) gl.uniform3fv(uSkyT, sun.skyTop);
    const uSkyH = loc(gl, p, 'uSkyHorizon');
    if (uSkyH) gl.uniform3fv(uSkyH, sun.skyHorizon);
    const uGnd = loc(gl, p, 'uGroundBounce');
    if (uGnd) gl.uniform3fv(uGnd, sun.groundBounce);
    const uFogC = loc(gl, p, 'uFogColor');
    if (uFogC) gl.uniform3fv(uFogC, sun.fogColor);
    const uVis = loc(gl, p, 'uVisRange');
    if (uVis) gl.uniform1f(uVis, this.visRangeM);
    const uAmb = loc(gl, p, 'uAmbient');
    if (uAmb) gl.uniform1f(uAmb, sun.ambient);
    const uExp = loc(gl, p, 'uExposure');
    if (uExp) gl.uniform1f(uExp, sun.exposure);
    const uGlow = loc(gl, p, 'uWindowGlow');
    if (uGlow) gl.uniform1f(uGlow, sun.windowGlow);
    const uShad = loc(gl, p, 'uShadowMap');
    if (uShad) gl.uniform1i(uShad, 1);
    const uCloud = loc(gl, p, 'uCloudTime');
    if (uCloud) gl.uniform1f(uCloud, this.cloudTime);
    const uStrength = loc(gl, p, 'uShadowStrength');
    if (uStrength) gl.uniform1f(uStrength, this.shadowStrength);
    const uTexel = loc(gl, p, 'uShadowTexel');
    if (uTexel) gl.uniform1f(uTexel, 1.35 / SHADOW_SIZE);
  }

  /** What of a ground or its water is left out (see CUT_GLSL): a square, the place with the ground about it, all beyond the world's rectangle. None given: nothing. */
  private setCuts(p: ProgramHandle, rect: readonly number[] | null, place: readonly number[] | null, keep: readonly number[] | null) {
    const gl = this.gl;
    const none = [0, 0, 0, 0];
    gl.uniform4fv(loc(gl, p, 'uCutRect'), rect ?? none);
    gl.uniform4fv(loc(gl, p, 'uCutPlace'), place ?? none);
    gl.uniform4fv(loc(gl, p, 'uKeepRect'), keep ?? none);
  }

  /** The sheets of the land beyond the place to draw this frame, the coarsest first, each on the card as it now is. None: they are not ready yet. */
  private flightSheets(): FlightSheet[] {
    const cam = this.camera;
    const scene = this.scene;
    if (!this.flight) {
      // (no finer than the world's own land can tell; as far as is ever seen)
      let reach = 0;
      for (const s of Object.values(SUN_PRESETS)) reach = Math.max(reach, s.visMaxM);
      reach = Math.min(reach, Math.max(25_000, scene.planetRadiusM * 0.21)) * FLIGHT_CLARITY * 1.1;
      this.flight = new FlightGround(scene.groundSample, Math.min(24, Math.max(2, scene.worldCellM / 16)), reach);
    }
    const sheets = this.flight.update(cam.eye[0], cam.eye[2], cam.heightAboveGround, 5);
    const gl = this.gl;
    for (const sheet of sheets) {
      let on = this.flightDrawn.get(sheet.k);
      if (!on) {
        if (!this.flightIbo) {
          const indices = flightIndices();
          this.flightIbo = this.makeBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
          this.flightIndexCount = indices.length;
        }
        const vao = this.makeVao();
        gl.bindVertexArray(vao);
        const vbo = this.makeBuffer(gl.ARRAY_BUFFER, new Float32Array(0));
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.flightIbo);
        const at = [0, 3, 6, 9];
        const size = [3, 3, 3, 2];
        for (let a = 0; a < 4; a++) {
          gl.enableVertexAttribArray(a);
          gl.vertexAttribPointer(a, size[a], gl.FLOAT, false, SURROUND_STRIDE * 4, at[a] * 4);
        }
        gl.bindVertexArray(null);
        const water = this.uploadMesh(new Float32Array(0), new Uint32Array(0), [
          { loc: 0, size: 3, stride: 6, offset: 0 },
          { loc: 1, size: 1, stride: 6, offset: 3 },
          { loc: 2, size: 2, stride: 6, offset: 4 },
        ]);
        on = { sheet: null, version: 0, ground: { vao, vbo, ibo: this.flightIbo, count: this.flightIndexCount }, water };
        this.flightDrawn.set(sheet.k, on);
      }
      if (on.sheet !== sheet || on.version !== sheet.version) {
        gl.bindBuffer(gl.ARRAY_BUFFER, on.ground.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, sheet.vertices, gl.DYNAMIC_DRAW);
        gl.bindVertexArray(null);
        this.updateDrawable(on.water, sheet.waterVertices, sheet.waterIndices, true);
        on.sheet = sheet;
        on.version = sheet.version;
      }
    }
    return sheets;
  }

  /** A mesh no longer wanted is taken off the card. */
  private free(d: Drawable) {
    const gl = this.gl;
    gl.deleteVertexArray(d.vao);
    gl.deleteBuffer(d.vbo);
    gl.deleteBuffer(d.ibo);
    this.vaos = this.vaos.filter((v) => v !== d.vao);
    this.buffers = this.buffers.filter((b) => b !== d.vbo && b !== d.ibo);
  }

  /** The walls put in their holiday dress, all of them, or out of it: the place's at once, those beyond it when they are next built. */
  setFestive(on: boolean) {
    if (this.destroyed || on === !!this.scene.festive) return;
    this.scene.festive = on;
    this.syncBuildings(this.scene.buildings);
    for (const u of this.scene.beyond) if (u.buildings.length) this.letGo(u.id);
  }

  /** A unit of the world beyond the place taken off the card. */
  private letGo(id: string) {
    const u = this.beyond.get(id);
    if (!u) return;
    this.free(u.buildings);
    this.free(u.structures);
    this.free(u.draped);
    this.lampGlow.set(id, NO_LAMPS);
    this.beyond.delete(id);
    this.cover?.retake();
  }

  /** The world beyond the place kept about the camera: the nearest unit not built is built (one a frame), the far ones let go when room is wanted. */
  private tendBeyond() {
    const units = this.scene.beyond;
    if (!units.length) return;
    const eye = this.camera.eye;
    const { build, drop } = tendBeyond(units, this.beyond, eye[0], eye[2]);
    for (const id of drop) this.letGo(id);
    if (build) {
      const mesh = buildBeyond(this.scene, build, this.fronts);
      this.beyond.set(build.id, {
        bytes: mesh.bytes,
        taken: mesh.taken,
        buildings: this.uploadStructMesh(mesh.buildings, STRUCT_STRIDE),
        structures: this.uploadStructMesh(mesh.structures, STRUCT_STRIDE),
        draped: this.uploadStructMesh(mesh.draped, DRAPED_STRIDE),
      });
      this.lampGlow.set(build.id, mesh.buildings.lamps);
      this.cover.retake();
    }
  }

  private render(time: number) {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    this.cloudTime = time;
    const sun = SUN_PRESETS[this.sunPreset];
    const cam = this.camera;

    // Update altitude-dependent human visibility range and curved horizon dip before matrix projection.
    const eyeAboveSeaPhys = cam.eye[1] / this.reliefScale + this.scene.refY - this.scene.seaLevel;
    this.clarity += ((cam.mode === 'fly' ? FLIGHT_CLARITY : 1) - this.clarity) * 0.06;
    this.visRangeM = computeVisibilityRangeM(eyeAboveSeaPhys, sun, this.scene.planetRadiusM) * this.clarity;
    cam.setVisibilityRange(this.visRangeM);
    const eyeAboveSeaRend = Math.max(0, cam.eye[1] - this.scene.seaY * this.reliefScale);
    const horizonDip = Math.sqrt(4 * eyeAboveSeaRend * this.scene.inv2Reff);

    this.tendBeyond();

    // Fit shadow frustum tightly around the camera's focus point for crisp building & tree shadows up close
    // and full diorama coverage when zoomed out.
    const placeRadius = Math.hypot(this.scene.halfW, this.scene.halfD) * 1.06;
    let focusRadius = cam.mode === 'walk' ? Math.min(placeRadius, 260) : Math.min(placeRadius, Math.max(140, cam.dist * 1.15));
    let focus: [number, number, number] = [cam.tx, cam.ty, cam.tz];
    if (cam.mode === 'fly') {
      // (a flight: the shadows are gathered about the ground a little ahead of the camera, wider the higher it flies;
      // over the place's own ground while nothing else is built, and wherever the camera is once the world's other places are)
      const ahead = Math.min(cam.heightAboveGround * 1.2, 4000);
      let fx = cam.eye[0] - Math.sin(cam.yaw) * ahead;
      let fz = cam.eye[2] - Math.cos(cam.yaw) * ahead;
      if (!this.beyond.size) {
        fx = Math.min(this.scene.halfW, Math.max(-this.scene.halfW, fx));
        fz = Math.min(this.scene.halfD, Math.max(-this.scene.halfD, fz));
      }
      focus = [fx, this.scene.worldSurfaceAt(fx, fz) * this.reliefScale, fz];
      focusRadius = Math.min(Math.max(placeRadius, 3000), Math.max(140, cam.heightAboveGround * 1.4));
    }
    const lightVP = shadowMatrix(sun.dir, focus[0], focus[1], focus[2], focusRadius, SHADOW_SIZE);
    // Shadows are cast only as finely as the shadow map can tell them: looked at from afar, a cell of it is wider than
    // a house, and a town lay under blots of false shade. They fade as its cell grows from one metre to two and a half.
    const shadowCellM = (2 * focusRadius) / SHADOW_SIZE;
    this.shadowStrength = 1 - Math.min(1, Math.max(0, (shadowCellM - 1) / 1.5));

    // The land beyond the place: sheets about the camera (see flightGround.ts), in every camera, right up to the
    // place's edge. Until they are ready (the first moments of the view) it is the rings made with the scene.
    const sheets = this.flightSheets();
    const ready = sheets.length > 0;
    // (the sheets go a little way in under the place's edge, and its water right up to it)
    const lapM = (this.scene.widthM / (this.scene.gridW - 1)) * 0.5;
    const underPlace = [this.scene.halfW, this.scene.halfD, -lapM, 0];
    const toPlace = [this.scene.halfW, this.scene.halfD, 0, 0];
    const keep = this.scene.worldRect;
    const cutFor = (i: number): number[] | null => {
      const finer = sheets[i + 1];
      if (!finer) return null;
      // (a hair within the finer sheet's edge, so that no pixel between the two is left out)
      const r = finer.rect;
      const m = finer.cell * 0.1;
      return [r[0] + m, r[1] + m, r[2] - m, r[3] - m];
    };

    // ---- 1. Shadow Map Pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2.0, 4.0);

    // Terrain into shadow map
    const shTerr = this.programs.shadowTerrain;
    gl.useProgram(shTerr.prog);
    gl.uniformMatrix4fv(loc(gl, shTerr, 'uLightVP'), false, lightVP);
    gl.uniform1f(loc(gl, shTerr, 'uReliefScale'), this.reliefScale);
    this.draw(this.terrain);

    // Buildings & bridges/fences into shadow map
    const shStruct = this.programs.shadowStruct;
    gl.useProgram(shStruct.prog);
    gl.uniformMatrix4fv(loc(gl, shStruct, 'uLightVP'), false, lightVP);
    gl.uniform1f(loc(gl, shStruct, 'uReliefScale'), this.reliefScale);
    this.draw(this.buildings);
    this.draw(this.extras);
    for (const u of this.beyond.values()) {
      this.draw(u.buildings);
      this.draw(u.structures);
    }

    // Instanced trees & rocks into shadow map
    if (this.props.length) {
      const shProp = this.programs.shadowProp;
      gl.useProgram(shProp.prog);
      gl.uniformMatrix4fv(loc(gl, shProp, 'uLightVP'), false, lightVP);
      gl.uniform1f(loc(gl, shProp, 'uReliefScale'), this.reliefScale);
      gl.uniform1f(loc(gl, shProp, 'uTime'), time);
      for (const p of this.props) {
        if (!p.instCount) continue;
        gl.bindVertexArray(p.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, p.indexCount, gl.UNSIGNED_INT, 0, p.instCount);
      }
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // ---- 2. Main Viewport Pass
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    // Bind shadow map on texture unit 1, terrain albedo on unit 0
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.albedoTex);

    // 2a. Sky Dome (no depth write)
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    const sky = this.programs.sky;
    gl.useProgram(sky.prog);
    gl.uniformMatrix4fv(loc(gl, sky, 'uInvVP'), false, cam.invVP);
    gl.uniform3fv(loc(gl, sky, 'uEyePos'), cam.eye);
    gl.uniform3fv(loc(gl, sky, 'uSunDir'), sun.dir);
    gl.uniform3fv(loc(gl, sky, 'uSunColor'), sun.sunColor);
    gl.uniform3fv(loc(gl, sky, 'uSkyTop'), sun.skyTop);
    gl.uniform3fv(loc(gl, sky, 'uSkyHorizon'), sun.skyHorizon);
    gl.uniform3fv(loc(gl, sky, 'uGroundBounce'), sun.groundBounce);
    gl.uniform1f(loc(gl, sky, 'uHorizonDip'), horizonDip);
    gl.uniform1f(loc(gl, sky, 'uExposure'), sun.exposure);
    gl.uniform1f(loc(gl, sky, 'uCloudTime'), time);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2b. Opaque Inner Terrain + Surrounding World Terrain to Horizon
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    const terr = this.programs.terrain;
    gl.useProgram(terr.prog);
    this.setCommonLighting(terr, lightVP);
    gl.uniform1i(loc(gl, terr, 'uAlbedo'), 0);
    this.draw(this.terrain);

    if (this.surround.count > 0) {
      const sur = this.programs.surround;
      gl.useProgram(sur.prog);
      this.setCommonLighting(sur, lightVP);
      this.setCuts(sur, null, null, null);
      if (ready) {
        // (the sheets lie a little behind the place's ground where they go in under its edge, so the place's is what shows there)
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.0, 2.0);
        sheets.forEach((sheet, i) => {
          this.setCuts(sur, cutFor(i), underPlace, keep);
          this.draw(this.flightDrawn.get(sheet.k)!.ground);
        });
        gl.disable(gl.POLYGON_OFFSET_FILL);
      } else {
        this.draw(this.surround);
      }
    }

    // 2c. Draped Plots & Roads (polygon offset prevents any z-fighting against hillsides)
    if (this.draped.count > 0 || this.beyond.size || this.roadDraft.count > 0) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1.5, -2.5);
      const dr = this.programs.draped;
      gl.useProgram(dr.prog);
      this.setCommonLighting(dr, lightVP);
      this.setCuts(dr, null, null, null);
      gl.uniform1f(loc(gl, dr, 'uFarLift'), 0);
      this.draw(this.draped);
      if (this.beyond.size) {
        // (beyond the place: cut at its edge, where a road is the place's own, and raised a little with distance)
        const s = this.scene;
        this.setCuts(dr, [-s.halfW, -s.halfD, s.halfW, s.halfD], null, null);
        gl.uniform1f(loc(gl, dr, 'uFarLift'), 0.0012);
        for (const u of this.beyond.values()) this.draw(u.draped);
      }
      if (this.roadDraft.count > 0) {
        // (a road being laid: over the roads that are there)
        this.setCuts(dr, null, null, null);
        gl.uniform1f(loc(gl, dr, 'uFarLift'), 0.0012);
        gl.polygonOffset(-3.0, -5.0);
        this.draw(this.roadDraft);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // 2d. 3D Buildings, Bridges, Fences, Jetties, Haystacks
    if (this.buildings.count > 0 || this.extras.count > 0 || this.beyond.size) {
      const st = this.programs.struct;
      gl.useProgram(st.prog);
      this.setCommonLighting(st, lightVP);
      this.bindFronts(st);
      this.draw(this.buildings);
      this.draw(this.extras);
      for (const u of this.beyond.values()) {
        this.draw(u.buildings);
        this.draw(u.structures);
      }
    }

    // 2e. Instanced Trees, Bushes, Boulders
    if (this.props.length) {
      const pr = this.programs.prop;
      gl.useProgram(pr.prog);
      this.setCommonLighting(pr, lightVP);
      gl.uniform1f(loc(gl, pr, 'uTime'), time);
      for (const p of this.props) {
        if (!p.instCount) continue;
        gl.bindVertexArray(p.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, p.indexCount, gl.UNSIGNED_INT, 0, p.instCount);
      }
    }

    // 2e'. What grows on the ground about the camera: kept up as the camera goes, a few squares a frame.
    if (this.cover.tend(cam.eye[0], cam.eye[2], cam.heightAboveGround)) {
      for (const kind of COVER_KINDS) {
        const d = this.coverByKind.get(kind)!;
        const data = this.cover.gather(kind);
        d.instCount = data.length / COVER_INST_STRIDE;
        gl.bindBuffer(gl.ARRAY_BUFFER, d.instVbo);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      }
    }
    {
      const cv = this.programs.cover;
      gl.useProgram(cv.prog);
      this.setCommonLighting(cv, lightVP);
      gl.uniform1f(loc(gl, cv, 'uTime'), time);
      // (a blade is a leaf with two sides)
      gl.disable(gl.CULL_FACE);
      for (const kind of COVER_KINDS) {
        const d = this.coverByKind.get(kind)!;
        if (!d.instCount) continue;
        gl.uniform2fv(loc(gl, cv, 'uReach'), COVER_REACH[kind]);
        gl.bindVertexArray(d.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, d.indexCount, gl.UNSIGNED_INT, 0, d.instCount);
      }

      // 2e''. Birds
      const n = this.birds.fly(time, cam.eye[0], cam.eye[2], this.reliefScale);
      if (n) {
        const bd = this.programs.bird;
        gl.useProgram(bd.prog);
        this.setCommonLighting(bd, null);
        gl.uniform1f(loc(gl, bd, 'uTime'), time);
        gl.bindVertexArray(this.birdsDraw.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.birdsDraw.instVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.birds.instances, gl.DYNAMIC_DRAW);
        gl.drawElementsInstanced(gl.TRIANGLES, this.birdsDraw.indexCount, gl.UNSIGNED_INT, 0, n);
      }
      gl.enable(gl.CULL_FACE);
    }

    // 2f. Transparent Animated Water (place sea/lakes/rivers + surrounding sea/lakes to curved horizon)
    if (this.water.count > 0 || this.surroundWater.count > 0 || ready) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1.0, -2.0);
      const wt = this.programs.water;
      gl.useProgram(wt.prog);
      this.setCommonLighting(wt, lightVP);
      gl.uniform3fv(loc(gl, wt, 'uShallowWater'), this.shallowWater);
      gl.uniform3fv(loc(gl, wt, 'uDeepWater'), this.deepWater);
      gl.uniform1f(loc(gl, wt, 'uTime'), time);
      this.setCuts(wt, null, null, null);
      if (ready) {
        sheets.forEach((sheet, i) => {
          this.setCuts(wt, cutFor(i), toPlace, keep);
          this.draw(this.flightDrawn.get(sheet.k)!.water);
        });
        this.setCuts(wt, null, null, null);
      } else {
        this.draw(this.surroundWater);
      }
      this.draw(this.water);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // 2f'. The light about the lamps of dressed walls
    if (this.lampGlow.any) {
      const lp = this.programs.lamp;
      gl.useProgram(lp.prog);
      this.setCommonLighting(lp, null);
      gl.uniform1f(loc(gl, lp, 'uPixels'), this.canvas.height / (2 * Math.tan(cam.fovY / 2)));
      this.lampGlow.draw();
    }

    // 2g. Picked Building Highlight (warm amber-gold volumetric aura)
    if (this.picked.count > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2.0, -4.0);
      const gh = this.programs.ghost;
      gl.useProgram(gh.prog);
      this.setCommonLighting(gh, null);
      gl.uniform1f(loc(gl, gh, 'uPush'), 0.08);
      gl.uniform3f(loc(gl, gh, 'uGhostColor'), 1.0, 0.78, 0.28);
      gl.uniform1f(loc(gl, gh, 'uGhostAlpha'), 0.36);
      gl.uniform1f(loc(gl, gh, 'uTime'), time);
      this.draw(this.picked);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // 2h. 3D Building Placement Ghost (2-pass depth-sorted hologram: zero muddy interior overdraw)
    if (this.ghost.count > 0) {
      const gh = this.programs.ghost;
      gl.useProgram(gh.prog);
      this.setCommonLighting(gh, null);
      gl.uniform1f(loc(gl, gh, 'uPush'), 0.02);
      if (this.ghostOk) {
        gl.uniform3f(loc(gl, gh, 'uGhostColor'), 0.22, 0.90, 0.56);
        gl.uniform1f(loc(gl, gh, 'uGhostAlpha'), 0.66);
      } else {
        gl.uniform3f(loc(gl, gh, 'uGhostColor'), 0.96, 0.24, 0.24);
        gl.uniform1f(loc(gl, gh, 'uGhostAlpha'), 0.60);
      }
      gl.uniform1f(loc(gl, gh, 'uTime'), time);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);

      // Depth prepass so only the nearest front faces of the ghost blend cleanly over the world
      gl.colorMask(false, false, false, false);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      this.draw(this.ghost);

      // Translucent color pass
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.draw(this.ghost);

      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    gl.bindVertexArray(null);
  }

  private draw(d: Drawable) {
    if (!d.count) return;
    const gl = this.gl;
    gl.bindVertexArray(d.vao);
    gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, 0);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    if (this.vegTimer) {
      window.clearTimeout(this.vegTimer);
      this.vegTimer = 0;
    }
    const gl = this.gl;
    this.lampGlow.destroy();
    for (const p of Object.values(this.programs)) gl.deleteProgram(p.prog);
    for (const v of this.vaos) gl.deleteVertexArray(v);
    for (const b of this.buffers) gl.deleteBuffer(b);
    for (const t of this.textures) gl.deleteTexture(t);
    for (const f of this.fbos) gl.deleteFramebuffer(f);
    this.programs = {};
    this.vaos = [];
    this.buffers = [];
    this.textures = [];
    this.fbos = [];
  }
}
