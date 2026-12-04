import { BufferImageSource, Container, type UniformGroup } from 'pixi.js';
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
  /** The picked land's mask as the area itself draws that land (see terrain/areaPicked.ts), over its frame; none: the world's cells' mask. */
  picked: BufferImageSource | null;
}

/** The flow picture's side, points. */
const FLOW_SIZE = 512;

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
    this.entries.set(land.id, { land, layer, uniforms, holder, unsub, wide: null, flow: null, picked: null });
    this.renderer.requestRender();
  }

  remove(id: string) {
    const e = this.entries.get(id);
    if (!e) return;
    e.unsub();
    e.land.rivers.onDrawn = null;
    this.container.removeChild(e.holder);
    e.layer.destroy();
    e.flow?.destroy();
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
      // its frame: the shader fades it out over the frame's outer part (a mask laid over it would be
      // a surface as great as the area on the screen, which close up no graphics card holds)
      u.uFrame = new Float32Array([land.nx, land.ny]);
      // (the selected lake glows on the area's grid as on the world's: its level and its bounds, in
      // the world's cells, are the map's own)
      u.uDetailOn = 0;
      // (its broad rivers stand in their beds as water: the shader is told which way that water runs,
      // made again when the rivers change)
      const wide = land.wideRivers;
      if (wide !== e.wide) {
        e.wide = wide;
        const data = land.flowField(FLOW_SIZE);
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
      u.uFlowOn = e.flow ? 1 : 0;
      // (its own mask of the picked land lies over its frame, told in the world's cells)
      if (e.picked) {
        const r = land.rect;
        u.uPickedRect = new Float32Array([r.x, r.y, r.x + r.w, r.y + r.h]);
        u.uPickedLocal = 1;
      }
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
