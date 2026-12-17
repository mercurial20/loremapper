import { clamp } from '../core/math';
import { flowAt, riverNet, riverShape, sectionStep, widthForFlow, type RiverNet, type RiverShape } from '../model/rivers';
import type { PathFeature } from '../model/types';
import { bedDepthM } from './detail/v1';
import { sampleWater, type WaterSurface } from './flowGrid';
import { isOpenWater } from './lakes';
import { isLake, type TerrainModel } from './TerrainModel';

type Paths = Record<string, PathFeature>;
interface Reach extends RiverShape {
  level: Float32Array;
  depth: Float32Array;
  speed: Float32Array;
}

/** A sill holds the water upstream at least at the spill level. Walk from the
 * outlet, so neither a hill nor a rise into a lake can make the current climb.
 * The whole profile is independent of zoom and of the visible stretch. */
export function riverProfile(model: TerrainModel, path: PathFeature, paths: Paths, net: RiverNet): Reach | null {
  const shape = riverShape(path, paths, net, sectionStep(path), path.outlet?.kind === 'water', (x, y) => isOpenWater(model, x, y));
  if (!shape) return null;
  const { hw, pts, end } = shape;
  const level = new Float32Array(hw.length), depth = new Float32Array(hw.length), speed = new Float32Array(hw.length);
  const km = model.geo.kmPerCellY;
  let spill = -Infinity;
  for (let i = hw.length - 1; i >= 0; i--) {
    const x = model.geo.wrapX(pts[i * 2]), y = pts[i * 2 + 1];
    const ground = model.drawnHeightAt(x, y);
    const lake = model.lake.get(Math.floor(x), Math.floor(y));
    const width = 2 * hw[i] * km * 1000;
    const bed = bedDepthM(width);
    const bank = isLake(lake) && lake > ground ? lake : model.seaAt(Math.floor(x), Math.floor(y)) ? model.seaLevel : ground - 0.1 * bed;
    spill = Math.max(spill, bank);
    level[i] = spill;
    depth[i] = Math.max(0, spill - ground + bed);
    const q = path.flow?.length === path.points.length ? flowAt(path, Math.min(i / end, 1)) : (2 * hw[i] / widthForFlow(1, km)) ** 2;
    // Mean velocity from the parabolic section. No streaks over a backed-up pool.
    if (!path.oxbow && bank === spill && depth[i] > 0) speed[i] = q / (width * depth[i] * 2 / 3);
  }
  return { ...shape, level, depth, speed };
}

interface Window extends WaterSurface {
  x: number;
  y: number;
  scale: number;
}

/** Rasterise one short stretch in local coordinates. Clip each scan line before
 * sampling it, even when its ends are kilometres off screen. */
function draw(win: Window, reach: Reach, model: TerrainModel) {
  const { x, y, w, h, scale, data } = win;
  const { pts, hw, depth, speed, level } = reach;
  for (let i = 1; i < hw.length; i++) {
    const j = i - 1;
    const ax = model.geo.deltaX(x, pts[2 * j]) * scale - 0.5;
    const ay = (pts[2 * j + 1] - y) * scale - 0.5;
    const dx = model.geo.deltaX(pts[2 * j], pts[2 * i]) * scale;
    const dy = (pts[2 * i + 1] - pts[2 * j + 1]) * scale;
    const len = Math.hypot(dx, dy);
    const radius = Math.max(0.8, Math.max(hw[i], hw[j]) * scale);
    if (!len || ax + Math.min(0, dx) - radius >= w || ax + Math.max(0, dx) + radius < 0) continue;
    const y0 = Math.max(0, Math.ceil(ay + Math.min(0, dy) - radius));
    const y1 = Math.min(h - 1, Math.floor(ay + Math.max(0, dy) + radius));
    const x0 = Math.max(0, Math.ceil(ax + Math.min(0, dx) - radius));
    const x1 = Math.min(w - 1, Math.floor(ax + Math.max(0, dx) + radius));
    const across = dy ? radius * len / Math.abs(dy) : Infinity;
    for (let v = y0; v <= y1; v++) {
      const cy = v - ay;
      const mid = ax + (dy ? cy * dx / dy : 0);
      const last = Math.min(x1, Math.floor(mid + across));
      for (let u = Math.max(x0, Math.ceil(mid - across)); u <= last; u++) {
        const cx = u - ax;
        const t = clamp((cx * dx + cy * dy) / (len * len), 0, 1);
        const half = (hw[j] + (hw[i] - hw[j]) * t) * scale;
        const d2 = (cx - dx * t) ** 2 + (cy - dy * t) ** 2;
        const section = 1 - d2 / Math.max(0.64, half * half);
        if (section <= 0 || half <= 0) continue;
        const column = section * (depth[j] + (depth[i] - depth[j]) * t);
        const k = (v * w + u) * 4;
        if (data[k + 1] >= column) continue;
        const velocity = (speed[j] + (speed[i] - speed[j]) * t) / len;
        data[k] = level[j] + (level[i] - level[j]) * t;
        data[k + 1] = column;
        data[k + 2] = dx * velocity;
        data[k + 3] = dy * velocity;
      }
    }
  }
}

/** At overview scale the packed river field suffices. Close up a screen-sized
 * window takes its sections straight from the physical widths. Panning only
 * reprojects the profile, and a stationary view does no work. */
export class RiverWindow {
  private model: TerrainModel;
  private paths: Paths = {};
  private net: RiverNet | null = null;
  private reaches = new Map<PathFeature, Reach | null>();
  private bounds: { path: PathFeature; x: number; y: number; rx: number; ry: number }[] = [];
  private win: Window | null = null;
  private key = '';
  private revision = '';

  constructor(model: TerrainModel) {
    this.model = model;
  }

  sync(paths: Paths) {
    if (this.paths === paths) return;
    this.paths = paths;
    this.net = null;
    this.bounds = [];
    for (const path of Object.values(paths)) {
      if (path.kind !== 'river' || path.hidden || path.points.length < 2) continue;
      let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
      for (const [x, y] of path.points) {
        l = Math.min(l, x); r = Math.max(r, x);
        t = Math.min(t, y); b = Math.max(b, y);
      }
      const pad = path.width + (path.outlet?.kind === 'water' ? 2 : 0);
      this.bounds.push({ path, x: (r + l) / 2, y: (b + t) / 2, rx: (r - l) * 0.65 + pad, ry: (b - t) * 0.65 + pad });
    }
    this.key = '';
    this.reaches.clear();
  }

  view(cx: number, cy: number, zoom: number, vw: number, vh: number): Window | null {
    if (zoom < 128 || !this.bounds.length) {
      this.key = '';
      this.reaches.clear();
      return this.win = null;
    }
    const { model } = this;
    const rev = [model.revision.height, model.revision.lake, model.seaLevel, model.geo.kmPerCellY].join('/');
    if (this.revision !== rev) {
      this.revision = rev;
      this.reaches.clear();
      this.key = '';
    }
    // Include a margin for short pans. Bound the single RGBA32F allocation,
    // including on a retina screen or when exporting a very large image.
    const scale = 2 ** Math.floor(Math.log2(zoom * Math.min(1.5, 1536 / Math.max(vw, vh))));
    const w = 128 * (Math.ceil(vw * scale / zoom / 128) + 1);
    const h = 128 * (Math.ceil(vh * scale / zoom / 128) + 1);
    const x = (Math.round(cx * scale / 128) * 128 - w / 2) / scale;
    const y = (Math.round(cy * scale / 128) * 128 - h / 2) / scale;
    const key = [scale, x, y, w, h].join('/');
    if (this.key === key) return this.win;
    this.key = key;
    const next = new Map<PathFeature, Reach | null>();
    let win: Window | null = null;
    for (const { path, x: px, y: py, rx, ry } of this.bounds) {
      if (Math.abs(model.geo.deltaX(x + w / scale / 2, px)) > rx + w / scale / 2 || Math.abs(y + h / scale / 2 - py) > ry + h / scale / 2) continue;
      const reach = this.reaches.has(path) ? this.reaches.get(path)! : riverProfile(model, path, this.paths, this.net ??= riverNet(this.paths));
      next.set(path, reach);
      if (!reach) continue;
      if (!win) {
        const data = this.win?.data.length === w * h * 4 ? this.win.data.fill(0) : new Float32Array(w * h * 4);
        win = { x, y, scale, w, h, data };
      }
      draw(win, reach, model);
    }
    this.reaches = next;
    return this.win = win;
  }

  sample(x: number, y: number) {
    const win = this.win;
    if (!win) return null;
    const u = this.model.geo.deltaX(win.x, x) * win.scale / win.w;
    const v = (y - win.y) * win.scale / win.h;
    return u < 0 || u > 1 || v < 0 || v > 1 ? null : sampleWater(win, u, v, null);
  }
}
