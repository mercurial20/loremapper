import type { Box, DrawnDoc, DrawnLine, Pt } from '../../model/drawn/types';
import { wayOf } from '../../model/drawn/lines';
import { useDrawn } from '../../store/drawn';
import { labelSize, paintNames, signAt, signHeight } from './names';
import { planShows } from './paint';
import type { Pack } from './pack';
import { DRAWN_STYLES } from './styles';
import { Tiles, type Camera } from './Tiles';

/*
 * The drawn map on the screen: the view over it and how it moves, the painted pieces, the trace
 * picture, names and signs, and the marks of the hand (the brush's ring, what is picked, the
 * line being laid). It draws only when something has changed.
 */

/** The nearest one may come: metres to a css pixel. */
const NEAREST = 0.02;

/** A settlement's frame sizes, metres, when it is set by a click. */
export const placeSide = (what: string, size: string) => (what === 'town' ? (size === 'metropolis' ? 5200 : size === 'city' ? 3400 : 2200) : what === 'village' ? 1300 : 420);

export class Stage {
  readonly cam: Camera = { x: 0, y: 0, mpp: 1 };
  readonly tiles: Tiles;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  /** Where the scale is going, and the point of the screen that stays where it is. */
  private goal: { mpp: number; sx: number; sy: number } | null = null;
  private off: (() => void)[] = [];
  private size = { w: 1, h: 1, dpr: 1 };
  private lastDoc: DrawnDoc | null = null;
  /** The whole map was asked for, and the view was not moved since. */
  private whole = false;
  /** The pointer on the screen, css pixels; null: away. */
  pointer: Pt | null = null;
  underlay: ImageBitmap | null = null;
  /** Milliseconds the last frame took to draw. */
  frameMs = 0;

  readonly canvas: HTMLCanvasElement;
  readonly pack: Pack;

  constructor(canvas: HTMLCanvasElement, pack: Pack) {
    this.canvas = canvas;
    this.pack = pack;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.tiles = new Tiles(pack, () => this.invalidate());
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas.parentElement!);
    this.off.push(() => ro.disconnect());
    this.off.push(useDrawn.subscribe(() => this.invalidate()));
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.tiles.destroy();
  }

  private resize() {
    const r = this.canvas.parentElement!.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (!r.width || !r.height) return;
    this.size = { w: r.width, h: r.height, dpr };
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
    // (the whole map stays in view while nothing was moved: a panel opened beside it)
    if (this.whole) this.fit();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.frame();
  }

  get width() {
    return this.size.w;
  }
  get height() {
    return this.size.h;
  }

  // ---------------------------------------------------------------- the view

  toMap(sx: number, sy: number): Pt {
    return [this.cam.x + (sx - this.size.w / 2) * this.cam.mpp, this.cam.y + (sy - this.size.h / 2) * this.cam.mpp];
  }
  toScreen(x: number, y: number): Pt {
    return [(x - this.cam.x) / this.cam.mpp + this.size.w / 2, (y - this.cam.y) / this.cam.mpp + this.size.h / 2];
  }

  /** The scale at which the whole map is in view. */
  get fitMpp() {
    const d = useDrawn.getState().doc;
    return d ? Math.max(d.w / Math.max(80, this.size.w - 48), d.h / Math.max(80, this.size.h - 48)) : 1;
  }

  fit(box?: Box) {
    const d = useDrawn.getState().doc;
    if (!d) return;
    const b = box ?? { x0: 0, y0: 0, x1: d.w, y1: d.h };
    this.goal = null;
    this.cam.x = (b.x0 + b.x1) / 2;
    this.cam.y = (b.y0 + b.y1) / 2;
    this.cam.mpp = box ? Math.max(NEAREST, Math.max((b.x1 - b.x0) / (this.size.w - 80), (b.y1 - b.y0) / (this.size.h - 80))) : this.fitMpp;
    this.moved();
    this.whole = !box;
  }

  pan(dx: number, dy: number) {
    this.goal = null;
    this.cam.x -= dx * this.cam.mpp;
    this.cam.y -= dy * this.cam.mpp;
    this.moved();
  }

  /** Nearer (`k` below 1) or farther about a point of the screen; `soft`: over a few frames. */
  zoom(k: number, sx = this.size.w / 2, sy = this.size.h / 2, soft = true) {
    const from = this.goal?.mpp ?? this.cam.mpp;
    const to = Math.max(NEAREST, Math.min(this.fitMpp * 2, from * k));
    if (soft) this.goal = { mpp: to, sx, sy };
    else {
      this.goal = null;
      this.scaleTo(to, sx, sy);
    }
    this.invalidate();
  }

  private scaleTo(mpp: number, sx: number, sy: number) {
    const [x, y] = this.toMap(sx, sy);
    this.cam.mpp = mpp;
    this.cam.x = x - (sx - this.size.w / 2) * mpp;
    this.cam.y = y - (sy - this.size.h / 2) * mpp;
    this.moved();
  }

  private moved() {
    this.whole = false;
    const d = useDrawn.getState().doc;
    if (d) {
      // (the map may be moved aside, but not lost)
      this.cam.x = Math.max(0, Math.min(d.w, this.cam.x));
      this.cam.y = Math.max(0, Math.min(d.h, this.cam.y));
    }
    if (useDrawn.getState().mpp !== this.cam.mpp) useDrawn.setState({ mpp: this.cam.mpp });
    this.invalidate();
  }

  // ---------------------------------------------------------------- drawing

  invalidate() {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
  }

  private frame() {
    this.raf = 0;
    const t0 = performance.now();
    const s = useDrawn.getState();
    const { doc } = s;
    const { dpr } = this.size;
    const { ctx, cam } = this;
    if (this.goal) {
      const g = this.goal;
      const k = Math.log(g.mpp / cam.mpp);
      const done = Math.abs(k) < 0.004;
      this.scaleTo(done ? g.mpp : cam.mpp * Math.exp(k * 0.28), g.sx, g.sy);
      if (done) this.goal = null;
    }
    const style = DRAWN_STYLES[doc?.view.style ?? 'chronicle'];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = style.desk;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!doc || !this.tiles.ready) return;
    if (doc !== this.lastDoc) {
      this.lastDoc = doc;
      this.tiles.show(doc);
    }
    const W = this.canvas.width;
    const H = this.canvas.height;
    const px = cam.mpp / dpr;
    const x0 = cam.x - (W / 2) * px;
    const y0 = cam.y - (H / 2) * px;
    const at = (x: number, y: number): Pt => [(x - x0) / px, (y - y0) / px];
    const [ax, ay] = at(0, 0);
    const [bx, by] = at(doc.w, doc.h);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 24 * dpr;
    ctx.fillStyle = doc.base === 'water' ? `rgb(${style.water.color})` : `rgb(${style.land.color})`;
    ctx.fillRect(ax, ay, bx - ax, by - ay);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax, ay, bx - ax, by - ay);
    ctx.clip();
    const soft = this.tiles.draw(ctx, cam, W, H, dpr, t0);
    const lay = doc.underlay;
    if (lay?.visible && this.underlay) {
      const [ux, uy] = at(lay.x, lay.y);
      ctx.globalAlpha = lay.opacity;
      ctx.drawImage(this.underlay, ux, uy, lay.w / px, lay.h / px);
      ctx.globalAlpha = 1;
    }
    paintNames({ ctx, x0, y0, mpp: px, u: dpr, w: W, h: H }, doc, this.pack.art, style);
    ctx.restore();
    // the sheet's edge: a double line of the pen
    ctx.strokeStyle = style.ink;
    ctx.lineWidth = 2.4 * dpr;
    ctx.strokeRect(ax, ay, bx - ax, by - ay);
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = dpr;
    ctx.strokeRect(ax + 5 * dpr, ay + 5 * dpr, bx - ax - 10 * dpr, by - ay - 10 * dpr);
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.marks(doc);
    this.frameMs = performance.now() - t0;
    if (soft || this.goal) this.invalidate();
  }

  /** The marks of the hand, in css pixels. */
  private marks(doc: DrawnDoc) {
    const { ctx } = this;
    const s = useDrawn.getState();
    const accent = '#e2b65c';
    const both = (width: number, dash: number[] = []) => {
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(20,14,8,.65)';
      ctx.lineWidth = width + 2;
      ctx.stroke();
      ctx.setLineDash(dash);
      ctx.strokeStyle = accent;
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const dot = (x: number, y: number, r = 4.5, fill = '#fff6dd') => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      both(1.4);
    };
    const path = (pts: Pt[]) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(...this.toScreen(...p)) : ctx.moveTo(...this.toScreen(...p))));
    };
    const rect = (b: Box) => {
      const [x, y] = this.toScreen(b.x0, b.y0);
      ctx.beginPath();
      ctx.rect(x, y, (b.x1 - b.x0) / this.cam.mpp, (b.y1 - b.y0) / this.cam.mpp);
    };
    const pick = s.pick;
    if (pick) {
      const outline = this.outline(doc, pick.kind, pick.id);
      if (pick.kind === 'line') {
        const l = doc.lines[pick.id];
        if (l) {
          this.trace(l);
          both(1.6, [6, 4]);
          if (l.pts.length < 400) for (const p of l.pts) dot(...this.toScreen(...p), 4);
        }
      } else if (outline) {
        ctx.beginPath();
        outline.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
        ctx.closePath();
        both(1.4, [5, 4]);
      }
      if (pick.kind === 'place') {
        const p = doc.places[pick.id];
        if (p) {
          rect({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
          both(1.4, [9, 5]);
        }
      }
    }
    if (s.frame) {
      rect(s.frame);
      ctx.fillStyle = 'rgba(226,182,92,.14)';
      ctx.fill();
      both(1.6, [9, 5]);
    }
    if (s.line?.length) {
      path(s.line);
      if (this.pointer && s.line.length < 4000) ctx.lineTo(...this.pointer);
      both(1.8);
      if (s.line.length < 200) for (const p of s.line) dot(...this.toScreen(...p), 3.5);
    }
    if (s.measure?.length) {
      path(s.measure);
      both(1.8, [7, 5]);
      for (const p of s.measure) dot(...this.toScreen(...p));
    }
    // the brush
    if (this.pointer && !s.frame) {
      const { tool, hand } = s;
      const [x, y] = this.pointer;
      const ring = tool === 'land' || tool === 'water' || tool === 'biome' || tool === 'erase' || tool === 'mountains' ? hand.brushPx : 0;
      if (ring) {
        ctx.beginPath();
        ctx.arc(x, y, ring, 0, Math.PI * 2);
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(20,14,8,.55)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = '#fff6dd';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
      if (tool === 'stamp') {
        const r = this.pack.art.roles.get(hand.stamp);
        const v = r?.variants[0];
        const m = v?.mips[v.mips.length - 1];
        if (r && v && m) {
          const h = hand.stampPx;
          ctx.globalAlpha = 0.55;
          ctx.drawImage(m.img, x - (h * v.aspect) / 2, y - h * r.foot, h * v.aspect, h);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  private trace(l: DrawnLine) {
    const { ctx } = this;
    const [x0, y0] = this.toMap(0, 0);
    const [x1, y1] = this.toMap(this.size.w, this.size.h);
    ctx.beginPath();
    for (const r of wayOf(l, { x0, y0, x1, y1 }, 5 * this.cam.mpp) ?? []) r.pts.forEach((p, i) => (i ? ctx.lineTo(...this.toScreen(...p)) : ctx.moveTo(...this.toScreen(...p))));
  }

  /** The outline of a thing on the screen, css pixels: for picking it and for showing that it is picked. */
  outline(doc: DrawnDoc, kind: 'stamp' | 'line' | 'label' | 'place', id: string): Pt[] | null {
    const turned = (x: number, y: number, x0: number, y0: number, x1: number, y1: number, rot: number): Pt[] => {
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      return ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Pt[]).map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]);
    };
    if (kind === 'stamp') {
      const t = doc.stamps[id];
      const r = t && this.pack.art.roles.get(t.art);
      if (!r) return null;
      const h = t.size / this.cam.mpp;
      const w = h * r.variants[t.variant % r.variants.length].aspect;
      return turned(...this.toScreen(t.x, t.y), -w / 2, -h * r.foot, w / 2, h * (1 - r.foot), t.rot ?? 0);
    }
    if (kind === 'label') {
      const l = doc.labels[id];
      if (!l) return null;
      const b = labelSize(this.ctx, l);
      const w = b.w / this.cam.mpp / 2 + 5;
      const h = b.h / this.cam.mpp / 2 + 4;
      return turned(...this.toScreen(l.x, l.y), -w, -h, w, h, l.rot);
    }
    if (kind === 'place') {
      const p = doc.places[id];
      if (!p) return null;
      if (planShows(p, this.cam.mpp, 1)) {
        const [x, y] = this.toScreen(p.x, p.y);
        return turned(x, y, 0, 0, p.w / this.cam.mpp, p.h / this.cam.mpp, 0);
      }
      const h = signHeight(p);
      return turned(...this.toScreen(...signAt(p)), -h * 0.65, -h * 0.75, h * 0.65, h * 0.28 + 1, 0);
    }
    return null;
  }
}
