import { Container, Sprite, Texture, type UniformGroup } from 'pixi.js';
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
}

let edgeTexture: Texture | null = null;
/**
 * A mask that fades an area out over the outer part of its frame, so its fine relief meets the
 * world's smooth relief without a hard edge (on display only: the area's data runs to its edge).
 */
function edge(): Texture {
  if (edgeTexture) return edgeTexture;
  const n = 128;
  const band = 4;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  const s = (d: number) => {
    const t = Math.min(1, Math.max(0, d / band));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = s(Math.min(x + 0.5, n - x - 0.5)) * s(Math.min(y + 0.5, n - y - 0.5));
      const i = (y * n + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  ctx.putImageData(img, 0, 0);
  return (edgeTexture = Texture.from(c));
}

/**
 * The relief of the detail areas that are open, each drawn by the terrain shader on its own grid,
 * laid over the world's terrain in its frame. Each has its own copy of the style's uniforms: its
 * cells, its zoom and its hillshade are its own scale's.
 */
export class AreaTerrainLayer implements WorldLayer {
  readonly container = new Container();
  private entries = new Map<string, Entry>();
  private renderer: MapRenderer;

  constructor(renderer: MapRenderer) {
    this.renderer = renderer;
  }

  has(id: string) {
    return this.entries.has(id);
  }

  add(land: AreaLand) {
    if (this.entries.has(land.id)) return;
    const { layer, uniforms } = this.renderer.createAreaTerrain(land.model);
    const holder = new Container();
    holder.addChild(layer.container);
    const mask = new Sprite(edge());
    mask.width = land.nx;
    mask.height = land.ny;
    holder.addChild(mask);
    holder.mask = mask;
    holder.position.set(land.rect.x, land.rect.y);
    holder.scale.set(1 / land.sx, 1 / land.sy);
    layer.setRivers(land.rivers.grid);
    land.rivers.onDrawn = (rect) => {
      layer.riversChanged(rect);
      this.renderer.requestRender();
    };
    const unsub = land.model.subscribe((l, rect) => {
      layer.onChange(l, rect);
      this.renderer.requestRender();
    });
    this.container.addChild(holder);
    this.entries.set(land.id, { land, layer, uniforms, holder, unsub });
    this.renderer.requestRender();
  }

  remove(id: string) {
    const e = this.entries.get(id);
    if (!e) return;
    e.unsub();
    e.land.rivers.onDrawn = null;
    this.container.removeChild(e.holder);
    e.layer.destroy();
    e.holder.destroy({ children: true });
    this.entries.delete(id);
    this.renderer.requestRender();
  }

  prepare(zoom: number, _zoomChanged: boolean, _view: ViewRect) {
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
      u.uLakeSelLevel = -30000;
      u.uDetailOn = 0;
      e.layer.sync();
    }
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
    for (const id of [...this.entries.keys()]) this.remove(id);
    this.container.destroy();
  }
}
