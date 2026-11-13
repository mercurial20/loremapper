import { clamp } from '../core/math';

/**
 * How far in the view may come: the map's long side in cells times the zoom stays under this. The
 * shaders and vertex buffers hold positions as 32-bit floats; past it a far corner of the map
 * starts to shift by more than a quarter of a pixel (measured: 0.24 px for 2048 cells at zoom 2000).
 */
const PRECISE_SPAN = 4_000_000;
/** The zoom limit of small maps, as before (pixels per cell). */
const MIN_MAX_ZOOM = 96;

const maxZoomFor = (w: number, h: number) => Math.max(MIN_MAX_ZOOM, PRECISE_SPAN / Math.max(w, h, 1));

/** 2D camera in world cell units. `zoom` = screen CSS pixels per cell. */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  viewW = 1;
  viewH = 1;
  minZoom = 0.05;
  maxZoom = 96;
  private targetZoom: number | null = null;
  private anchor: [number, number] = [0, 0];

  private worldW: number;
  private worldH: number;
  /** Show the world repeating east–west; otherwise x is kept on the map like y. */
  wrap = true;
  /** While working inside a detail area: its frame (world cells), which the view's centre stays in. */
  private bounds: { x: number; y: number; w: number; h: number } | null = null;

  constructor(worldW: number, worldH: number) {
    this.worldW = worldW;
    this.worldH = worldH;
    this.maxZoom = maxZoomFor(worldW, worldH);
  }

  setWorld(w: number, h: number) {
    this.worldW = w;
    this.worldH = h;
    this.maxZoom = maxZoomFor(w, h);
  }

  resize(w: number, h: number) {
    this.viewW = Math.max(1, w);
    this.viewH = Math.max(1, h);
    this.minZoom = Math.min(this.viewW / this.worldW, this.viewH / this.worldH) * 0.6;
    this.zoom = clamp(this.zoom, this.minZoom, this.maxZoom);
    this.clampY();
  }

  fitWorld() {
    this.zoom = Math.min(this.viewW / this.worldW, this.viewH / this.worldH) * 0.95;
    this.x = this.worldW / 2;
    this.y = this.worldH / 2;
    this.targetZoom = null;
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    return [this.x + (sx - this.viewW / 2) / this.zoom, this.y + (sy - this.viewH / 2) / this.zoom];
  }

  worldToScreen(wx: number, wy: number): [number, number] {
    // nearest wrapped copy to the camera
    let dx = wx - this.x;
    if (this.wrap) {
      dx %= this.worldW;
      if (dx > this.worldW / 2) dx -= this.worldW;
      if (dx < -this.worldW / 2) dx += this.worldW;
    }
    return [dx * this.zoom + this.viewW / 2, (wy - this.y) * this.zoom + this.viewH / 2];
  }

  pan(dxScreen: number, dyScreen: number) {
    this.x -= dxScreen / this.zoom;
    this.y -= dyScreen / this.zoom;
    this.normalize();
  }

  /** Begin a smooth zoom toward `factor` × current target, anchored at a screen point. */
  zoomAt(sx: number, sy: number, factor: number, animate = true) {
    const base = this.targetZoom ?? this.zoom;
    const next = clamp(base * factor, this.floorZoom, this.maxZoom);
    this.anchor = [sx, sy];
    if (!animate) {
      this.applyZoom(next);
      this.targetZoom = null;
      return;
    }
    this.targetZoom = next;
  }

  private applyZoom(z: number) {
    const [ax, ay] = this.anchor;
    const [wx, wy] = this.screenToWorld(ax, ay);
    this.zoom = z;
    this.x = wx - (ax - this.viewW / 2) / this.zoom;
    this.y = wy - (ay - this.viewH / 2) / this.zoom;
    this.normalize();
  }

  /** Advance animations; returns true if the camera moved. */
  tick(dt: number): boolean {
    if (this.targetZoom === null) return false;
    const k = 1 - Math.exp(-dt * 18);
    const lz = Math.log(this.zoom);
    const lt = Math.log(this.targetZoom);
    const nz = Math.exp(lz + (lt - lz) * k);
    if (Math.abs(lt - lz) < 0.002) {
      this.applyZoom(this.targetZoom);
      this.targetZoom = null;
    } else this.applyZoom(nz);
    return true;
  }

  get animating() {
    return this.targetZoom !== null;
  }

  centerOn(x: number, y: number, zoom?: number) {
    this.x = x;
    this.y = y;
    if (zoom) this.zoom = clamp(zoom, this.floorZoom, this.maxZoom);
    this.targetZoom = null;
    this.normalize();
  }

  /** Keep the view to a detail area's frame (null: the whole map again). */
  setBounds(b: { x: number; y: number; w: number; h: number } | null) {
    this.bounds = b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null;
    this.normalize();
  }

  /** The least zoom: the map's, or inside an area, its frame at about half the view. */
  private get floorZoom(): number {
    const b = this.bounds;
    return b ? Math.max(this.minZoom, Math.min(this.viewW / b.w, this.viewH / b.h) * 0.5) : this.minZoom;
  }

  private normalize() {
    const b = this.bounds;
    if (b) {
      if (this.zoom < this.floorZoom) this.zoom = this.floorZoom;
      // the centre stays in the frame (on a planet, in the copy of it nearest the view)
      const cx = b.x + b.w / 2;
      let dx = this.x - cx;
      if (this.wrap) dx -= this.worldW * Math.round(dx / this.worldW);
      this.x = cx + clamp(dx, -b.w / 2, b.w / 2);
      this.y = clamp(this.y, b.y, b.y + b.h);
    }
    if (this.wrap) this.x = ((this.x % this.worldW) + this.worldW) % this.worldW;
    else {
      const half = this.viewW / 2 / this.zoom;
      if (half * 2 >= this.worldW) this.x = this.worldW / 2;
      else this.x = clamp(this.x, half * 0.3, this.worldW - half * 0.3);
    }
    this.clampY();
  }

  setWrap(wrap: boolean) {
    this.wrap = wrap;
    this.normalize();
  }

  private clampY() {
    const half = this.viewH / 2 / this.zoom;
    if (half * 2 >= this.worldH) this.y = this.worldH / 2;
    else this.y = clamp(this.y, half * 0.3, this.worldH - half * 0.3);
  }

  /** World-space visible rectangle (x unwrapped around camera). */
  get visible() {
    const hw = this.viewW / 2 / this.zoom;
    const hh = this.viewH / 2 / this.zoom;
    return { x0: this.x - hw, x1: this.x + hw, y0: this.y - hh, y1: this.y + hh };
  }
}
