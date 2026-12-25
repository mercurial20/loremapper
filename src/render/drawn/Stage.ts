import type { Box, DrawnDoc, DrawnLine, DrawnPlace, Pt, StreetPlan } from '../../model/drawn/types';
import { broadWay } from '../../model/drawn/lines';
import { aroundDoc, goesRound, nearestTurn } from '../../model/drawn/around';
import { hasFog } from '../../model/drawn/fog';
import { paintGrid } from './grid';
import { measured } from '../../model/drawn/measure';
import { formatLength } from '../../core/units';
import { say } from '../../i18n/drawn';
import { useEditor } from '../../store/editorStore';
import { seenDoc } from '../../model/drawn/seen';
import type { Territory } from '../../model/territory';
import { isFence, outline, toWorld, type Building } from '../../model/buildings';
import { FLAT } from '../../model/drawn/places';
import { planOf } from '../../model/plots';
import { sizeNow } from '../../store/drawnSizes';
import { useHoliday } from '../../store/holiday';
import { picksOf, shownDoc, useDrawn, type Builder, type Pick } from '../../store/drawn';
import { asLit } from './asLit';
import { drawFence } from './fence';
import { drawBuilding } from './house';
import { labelSize, paintNames, signAt, signHeight } from './names';
import { coreBox, markOf, signShows } from './mass';
import type { Pack } from './pack';
import type { View } from './scene/gl';
import { signHalf } from './signs';
import { streetPlan } from './streetPlan';
import { DRAWN_STYLES } from './styles';
import { FogLayer } from './scene/FogLayer';
import { Scene, turnsIn } from './scene/Scene';

/** A handle of a thing that is picked, css pixels: `heart` is what it is grown and turned about. */
export interface Grip {
  of: Pick;
  what: 'size' | 'turn' | 'nw' | 'ne' | 'se' | 'sw';
  at: Pt;
  heart: Pt;
  from?: Pt;
}

/*
 * The drawn map on the screen: the view over it and how it moves, its picture (scene/Scene.ts),
 * and over that the trace picture, names and signs, and the marks of the hand (the brush's ring,
 * what is picked, the line being laid). It draws only when something has changed.
 */

export interface Camera {
  /** The middle of the view, metres. */
  x: number;
  y: number;
  /** Metres to a css pixel. */
  mpp: number;
}

/** The nearest one may come: metres to a css pixel. */
const NEAREST = 0.02;

/** How long the view flies to a place it is sent to, milliseconds. */
const FLIGHT_MS = 520;
/** The colours of a settlement's ground while it is drawn by hand: the same its buttons bear (styles/app.css). */
const GROUND = { built: '#e0562b', fields: '#f2cf45', wall: '#9a8f80', centre: '#d9324a', citadel: '#8a5cc7', harbour: '#2f86c9' };

/** Destination of a wheel zoom or a flight, and the camera actually on screen. */
export interface ViewGoal extends Camera {
  w: number;
  h: number;
  focus?: Pt;
  now: Camera;
}

export class Stage {
  onView?: (goal: ViewGoal) => void;
  private draft: ReturnType<typeof streetPlan> | null = null;

  preview(place?: DrawnPlace, plan?: StreetPlan) {
    if (!place && !this.draft) return;
    this.draft = place && plan ? streetPlan(place, plan) : null;
    this.scene.buildFirst = place?.settled[0]?.at;
    this.invalidate();
  }
  readonly cam: Camera = { x: 0, y: 0, mpp: 1 };
  readonly scene: Scene;
  /** Made when a map first has fog on it. */
  private mist: FogLayer | null = null;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  /** Where the scale is going, and the point of the screen that stays where it is. */
  private goal: { mpp: number; sx: number; sy: number } | null = null;
  private flight: { from: Camera; to: Camera; since: number } | null = null;
  private off: (() => void)[] = [];
  private size = { w: 1, h: 1, dpr: 1 };
  private lastDoc: DrawnDoc | null = null;
  /** The whole map was asked for, and the view was not moved since. */
  private whole = false;
  /** How far round a planet the view has gone in whole turns, metres. */
  private gone = 0;
  /** Whether the sheet was shown going round at the last frame. */
  private round = false;
  /** Which turn of a planet the marks are being drawn on; null: none is. */
  private turn: number | null = null;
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
    this.ctx = canvas.getContext('2d')!;
    // (the picture lies under the canvas the names and marks are drawn on, which takes the pointer)
    const under = document.createElement('canvas');
    under.className = 'dm-sheet';
    canvas.parentElement!.insertBefore(under, canvas);
    this.scene = new Scene(under, pack, () => this.invalidate());
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas.parentElement!);
    this.off.push(() => ro.disconnect());
    this.off.push(useDrawn.subscribe(() => this.invalidate()));
    // (its walls are dressed while the New Year lights are up)
    this.off.push(useHoliday.subscribe(() => this.invalidate()));
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.scene.destroy();
    this.mist?.destroy();
    this.scene.canvas.remove();
  }

  private resize() {
    const r = this.canvas.parentElement!.getBoundingClientRect();
    // (no finer than two pixels to one, as a world's map is drawn: a phone's three to one is nine times the pixels for nothing the eye tells)
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!r.width || !r.height) return;
    this.size = { w: r.width, h: r.height, dpr };
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    for (const c of [this.canvas, this.scene.canvas]) {
      c.style.width = `${r.width}px`;
      c.style.height = `${r.height}px`;
    }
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
  /** Where a point of the map is on the screen; a planet's, at the turn of it that is nearest to the view's middle, or at the one that is being drawn. */
  toScreen(x: number, y: number): Pt {
    const d = useDrawn.getState().doc;
    if (d && goesRound(d)) x = this.turn === null ? nearestTurn(d, x, this.cam.x) : x + this.turn * d.w;
    return [(x - this.cam.x) / this.cam.mpp + this.size.w / 2, (y - this.cam.y) / this.cam.mpp + this.size.h / 2];
  }

  /** The scale at which the whole map is in view. */
  get fitMpp() {
    const d = useDrawn.getState().doc;
    return d ? Math.max(d.w / Math.max(80, this.size.w - 48), d.h / Math.max(80, this.size.h - 48)) : 1;
  }

  /** The farthest one may go: some way past the whole map, or just to the whole of a planet's sheet. */
  private get farthest() {
    return this.fitMpp * (useDrawn.getState().doc?.kind === 'planet' ? 1 : 2);
  }

  fit(box?: Box) {
    const d = useDrawn.getState().doc;
    if (!d) return;
    this.goal = null;
    this.flight = null;
    Object.assign(this.cam, this.over(box ?? { x0: 0, y0: 0, x1: d.w, y1: d.h }));
    if (!box) this.cam.mpp = this.fitMpp;
    this.moved();
    this.whole = !box;
  }

  /** The view put where it was left: its middle and scale. */
  look(v: { x: number; y: number; mpp: number }) {
    this.goal = null;
    this.flight = null;
    Object.assign(this.cam, { x: v.x, y: v.y, mpp: Math.max(NEAREST, Math.min(this.farthest, v.mpp)) });
    this.moved();
  }

  /** The view that holds a box. */
  private over(b: Box): Camera {
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, mpp: Math.max(NEAREST, (b.x1 - b.x0) / Math.max(80, this.size.w - 80), (b.y1 - b.y0) / Math.max(80, this.size.h - 80)) };
  }

  /** The same, over some frames. */
  fly(box: Box) {
    this.goal = null;
    const to = this.over(box);
    const d = useDrawn.getState().doc;
    if (d && goesRound(d)) to.x = nearestTurn(d, to.x, this.cam.x);
    this.flight = { from: { ...this.cam }, to, since: performance.now() };
    this.tellView();
    this.invalidate();
  }

  /** The view on its way: the scale goes evenly by its doublings, and the place by the scale, so both are there at once. */
  private onward() {
    const f = this.flight!;
    const k = Math.min(1, (performance.now() - f.since) / FLIGHT_MS);
    const e = k * k * (3 - 2 * k);
    const mpp = f.from.mpp * (f.to.mpp / f.from.mpp) ** e;
    const across = Math.abs(f.to.mpp - f.from.mpp) > f.from.mpp * 0.05 ? (mpp - f.from.mpp) / (f.to.mpp - f.from.mpp) : e;
    Object.assign(this.cam, k === 1 ? f.to : { mpp, x: f.from.x + (f.to.x - f.from.x) * across, y: f.from.y + (f.to.y - f.from.y) * across });
    if (k === 1) this.flight = null;
    this.moved();
  }

  pan(dx: number, dy: number) {
    this.goal = null;
    this.flight = null;
    this.cam.x -= dx * this.cam.mpp;
    this.cam.y -= dy * this.cam.mpp;
    this.moved();
  }

  /** Nearer (`k` below 1) or farther about a point of the screen; `soft`: over a few frames. */
  zoom(k: number, sx = this.size.w / 2, sy = this.size.h / 2, soft = true) {
    this.flight = null;
    const from = this.goal?.mpp ?? this.cam.mpp;
    // (farther yet than all of a planet's sheet: the planet itself)
    if (k > 1 && from >= this.fitMpp * 0.999 && useDrawn.getState().doc?.kind === 'planet') return useDrawn.setState({ planet: true });
    const to = Math.max(NEAREST, Math.min(this.farthest, from * k));
    if (soft) {
      this.goal = { mpp: to, sx, sy };
      this.tellView();
    } else {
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

  private tellView() {
    if (!this.onView) return;
    const { w, h } = this.size;
    const now = { ...this.cam };
    if (this.goal) {
      const { sx, sy, mpp } = this.goal;
      const focus = this.toMap(sx, sy);
      this.onView({ x: focus[0] - (sx - w / 2) * mpp, y: focus[1] - (sy - h / 2) * mpp, mpp, w, h, focus, now });
    } else this.onView({ ...(this.flight?.to ?? now), w, h, now });
  }

  private moved() {
    this.whole = false;
    const d = useDrawn.getState().doc;
    if (d) {
      // (the map may be moved aside, but not lost)
      if (goesRound(d)) {
        // (it goes round and round; a flight goes with it)
        const by = -d.w * Math.floor(this.cam.x / d.w);
        this.cam.x += by;
        this.gone -= by;
        if (this.flight && by) for (const c of [this.flight.from, this.flight.to]) c.x += by;
      } else {
        // (a planet's sheet shown once lies where it is told, as a flat map's does)
        this.cam.x = Math.max(0, Math.min(d.w, this.cam.x));
        this.gone = 0;
      }
      this.cam.y = Math.max(0, Math.min(d.h, this.cam.y));
    }
    const viewPx = Math.min(this.size.w, this.size.h);
    const told = useDrawn.getState();
    this.tellView();
    if (told.mpp !== this.cam.mpp || told.viewPx !== viewPx) useDrawn.setState({ mpp: this.cam.mpp, viewPx });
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
    const whole = shownDoc(s);
    const doc = whole && aroundDoc(seenDoc(whole));
    // (shown going round, or once: the view is held to the sheet the other way)
    if (whole && goesRound(whole) !== this.round) {
      this.round = goesRound(whole);
      const all = this.whole;
      this.moved();
      this.whole = all;
    }
    const { dpr } = this.size;
    const { ctx, cam } = this;
    if (this.flight) this.onward();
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
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const W = this.canvas.width;
    const H = this.canvas.height;
    const px = cam.mpp / dpr;
    const x0 = cam.x - (W / 2) * px;
    const y0 = cam.y - (H / 2) * px;
    const lit = doc && asLit(doc);
    if (lit && lit !== this.lastDoc) {
      this.lastDoc = lit;
      this.scene.show(lit);
    }
    if (whole) this.scene.pick(s.region, whole, { x0, y0, x1: x0 + W * px, y1: y0 + H * px }, cam.mpp);
    const soft = this.scene.draw({ x0, y0, mpp: px, w: W, h: H, u: dpr, east: this.gone }, t0);
    if (!doc || !this.scene.ready) return;
    const going = this.naming(t0);
    const turns = this.turns(doc);
    // (what is written over a planet's seam is written whole: only past one whole turn is it cut)
    const shown = [Math.min(...turns.map((q) => q.from + q.by * doc.w)), Math.max(...turns.map((q) => q.to + q.by * doc.w))];
    for (const turn of turns) {
      const east = turn.by * doc.w;
      const at = (x: number, y: number): Pt => [(x + east - x0) / px, (y - y0) / px];
      const [ax, ay] = at(shown[0] - east, 0);
      const [bx, by] = at(shown[1] - east, doc.h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(ax, ay, bx - ax, by - ay);
      ctx.clip();
      const lay = doc.underlay;
      if (lay?.visible && this.underlay) {
        const [ux, uy] = at(lay.x, lay.y);
        ctx.globalAlpha = lay.opacity;
        ctx.drawImage(this.underlay, ux, uy, lay.w / px, lay.h / px);
        ctx.globalAlpha = 1;
      }
      const draft = this.draft;
      if (draft && doc.view.places && !doc.view.players && doc.places[draft.place.id] === draft.place) {
        const at = draft.place.settled[0]?.at;
        if (at && this.scene.builtAt(turn.by, at)) this.preview();
        else draft.paint(ctx, style, x0 - east, y0, px);
      }
      if (doc.view.grid) paintGrid(ctx, doc, { x0: x0 - east, y0, mpp: px, w: W, h: H, u: dpr }, style);
      paintNames({ ctx, x0: x0 - east, y0, mpp: px, u: dpr, w: W, h: H }, doc, this.pack.art, style, going.fade);
      ctx.restore();
    }
    const fog = this.fog({ x0, y0, mpp: px, w: W, h: H, u: dpr }, doc, [shown[0], shown[1]]);
    if (fog) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(fog, 0, 0);
    }
    // the sheet's edge: a double line of the pen; a planet's that goes round has only its poles
    const [ax, ay] = [(0 - x0) / px, (0 - y0) / px];
    const [bx, by] = [(doc.w - x0) / px, (doc.h - y0) / px];
    ctx.strokeStyle = style.ink;
    const frame = (width: number, off: number) => {
      ctx.lineWidth = width;
      if (!goesRound(doc)) return ctx.strokeRect(ax + off, ay + off, bx - ax - 2 * off, by - ay - 2 * off);
      ctx.beginPath();
      for (const y of [ay + off, by - off]) {
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      }
      ctx.stroke();
    };
    frame(2.4 * dpr, 0);
    ctx.globalAlpha = 0.6;
    frame(dpr, 5 * dpr);
    ctx.globalAlpha = 1;
    for (const turn of turns) {
      this.turn = turn.by;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      if (goesRound(doc)) {
        ctx.beginPath();
        ctx.rect((shown[0] - cam.x) / cam.mpp + this.size.w / 2, 0, (shown[1] - shown[0]) / cam.mpp, this.size.h);
        ctx.clip();
      }
      this.marks(doc);
      ctx.restore();
    }
    this.turn = null;
    this.inHand();
    this.frameMs = performance.now() - t0;
    if (soft || going.on || this.goal || this.flight) this.invalidate();
  }

  /** The fog of war over a view, as the map has it shown: seen through by the map maker, and not by the players. Null: there is none. */
  fog(v: View, doc: DrawnDoc, part?: [number, number]): HTMLCanvasElement | null {
    if (!doc.view.fog || !hasFog(doc.fog)) return null;
    this.mist ??= new FogLayer(() => this.invalidate());
    return this.mist.draw(v, doc, DRAWN_STYLES[doc.view.style], !doc.view.players, part);
  }

  /** The turns of a planet that are in view and what of each is shown, metres; a flat map has one. */
  private turns(doc: DrawnDoc): { by: number; from: number; to: number }[] {
    if (!goesRound(doc)) return [{ by: 0, from: 0, to: doc.w }];
    return turnsIn(doc.w, this.cam.x, this.size.w * this.cam.mpp);
  }

  /** How plainly each name is seen now, 0 … 1. */
  private plain = new Map<string, number>();
  private namedAt = 0;
  /** Names that make room for one another come and go over some frames. */
  private naming(now: number) {
    const step = Math.min(0.5, (now - this.namedAt) / 180);
    this.namedAt = now;
    const twice = !!useDrawn.getState().doc && goesRound(useDrawn.getState().doc!) && this.size.w * this.cam.mpp > useDrawn.getState().doc!.w * 0.4;
    const told = new Map<string, number>();
    const going = {
      on: false,
      fade: (id: string, shown: boolean) => {
        // (a planet may be seen at two turns at once: a name goes one step a frame all the same)
        if (told.has(id)) return told.get(id)!;
        const had = this.plain.get(id) ?? (shown ? 1 : 0);
        const v = shown ? Math.min(1, had + step) : Math.max(0, had - step);
        this.plain.set(id, v);
        if (v > 0 && v < 1) going.on = true;
        if (twice) told.set(id, v);
        return v;
      },
    };
    return going;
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
    const picked = picksOf(s);
    if (s.over) {
      if (s.over.kind === 'line') {
        if (doc.lines[s.over.id]) this.trace(doc.lines[s.over.id]);
      } else {
        ctx.beginPath();
        this.outline(doc, s.over.kind, s.over.id)?.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
        ctx.closePath();
      }
      ctx.globalAlpha = 0.75;
      both(1.2);
      ctx.globalAlpha = 1;
    }
    // (of very many only those in view are marked, and no more than can be told apart)
    let told = 0;
    for (const pick of picked) {
      if (told > 600) break;
      const outline = this.outline(doc, pick.kind, pick.id);
      if (pick.kind === 'line') {
        const l = doc.lines[pick.id];
        if (l) {
          this.trace(l);
          both(1.6, [6, 4]);
          if (picked.length === 1 && !l.locked && l.pts.length < 400) for (const p of l.pts) dot(...this.toScreen(...p), 4);
        }
      } else if (outline && outline.some(([x, y]) => x > -50 && y > -50 && x < this.size.w + 50 && y < this.size.h + 50)) {
        told++;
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
    if (picked.length === 1 && s.tool === 'select' && !this.lockedOne(doc, picked[0])) {
      for (const g of this.grips(doc, picked[0])) {
        if (g.what === 'turn') {
          ctx.beginPath();
          ctx.moveTo(...g.from!);
          ctx.lineTo(...g.at);
          both(1.2);
          dot(...g.at, 5.5, accent);
        } else {
          ctx.beginPath();
          ctx.rect(g.at[0] - 4.5, g.at[1] - 4.5, 9, 9);
          ctx.fillStyle = '#fff6dd';
          ctx.fill();
          both(1.4);
        }
      }
    }
    const plan = s.trial?.plans[s.trial.at]?.place;
    const inside = plan ?? (s.inside ? doc.places[s.inside] : undefined);
    if (inside) {
      // (the place one is in: what lies outside it is dimmed)
      rect({ x0: inside.x, y0: inside.y, x1: inside.x + inside.w, y1: inside.y + inside.h });
      ctx.save();
      ctx.rect(0, 0, this.size.w, this.size.h);
      ctx.fillStyle = 'rgba(16,12,8,.2)';
      ctx.fill('evenodd');
      ctx.restore();
      rect({ x0: inside.x, y0: inside.y, x1: inside.x + inside.w, y1: inside.y + inside.h });
      both(1.6, [9, 5]);
    }
    s.sites?.forEach((o, i) => {
      const [x, y] = this.toScreen(...o.at);
      dot(x, y, 13, i ? '#fff6dd' : accent);
      ctx.fillStyle = '#2a1c0e';
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), x, y + 0.5);
    });
    const asked = s.asking ?? (s.tool === 'place' && this.pointer && !s.frame ? this.about(this.pointer, s.hand.placeM) : null);
    if (asked) {
      rect(asked);
      ctx.fillStyle = 'rgba(226,182,92,.14)';
      ctx.fill();
      both(1.6, [9, 5]);
      // (from afar a place is smaller than a point: where it is to be is shown all the same)
      if ((asked.x1 - asked.x0) / this.cam.mpp < 14) dot(...this.toScreen((asked.x0 + asked.x1) / 2, (asked.y0 + asked.y1) / 2), 7, accent);
    }
    const drawn = s.sketch ?? s.trial?.plans[s.trial.at]?.one.ground;
    if (drawn) this.ground(drawn, s.sketch ? 1 : 0.45);
    this.built(doc, s.build, accent);
    if (s.build.net) {
      rect(s.build.net);
      both(1.4, [6, 4]);
    }
    if (s.frame) {
      rect(s.frame);
      ctx.fillStyle = 'rgba(226,182,92,.14)';
      ctx.fill();
      both(1.6, [9, 5]);
    }
    if (s.line?.length) {
      path(s.line);
      if (this.pointer && s.line.length < 4000) {
        const [x, y] = s.magnet ?? this.toMap(...this.pointer);
        ctx.lineTo(...this.toScreen(goesRound(doc) ? nearestTurn(doc, x, s.line[s.line.length - 1][0]) : x, y));
      }
      both(1.8);
      if (s.line.length < 200) for (const p of s.line) dot(...this.toScreen(...p), 3.5);
    }
    if (s.magnet) {
      dot(...this.toScreen(...s.magnet), 7, 'rgba(226,182,92,.45)');
    }
    if (s.measure?.length) this.measuring(doc, s.measure, s.measureDone, both, dot);
  }

  /** The Distance tool's line, as on a world's map: while it is laid it runs on to the pointer; each piece's length is written at its middle (when there are two or more), and the whole at its end. */
  private measuring(doc: DrawnDoc, laid: Pt[], done: boolean, both: (w: number, dash?: number[]) => void, dot: (x: number, y: number) => void) {
    const { ctx } = this;
    const pts = !done && this.pointer ? [...laid, ((p: Pt): Pt => [goesRound(doc) ? nearestTurn(doc, p[0], laid[laid.length - 1][0]) : p[0], p[1]])(this.toMap(...this.pointer))] : laid;
    const { pieces, total } = measured(doc, pts);
    const units = useEditor.getState().units;
    const words: { at: Pt; text: string; strong?: boolean }[] = [];
    for (const p of pieces) {
      ctx.beginPath();
      p.way.forEach((q, i) => (i ? ctx.lineTo(...this.toScreen(...q)) : ctx.moveTo(...this.toScreen(...q))));
      both(1.8, [7, 5]);
      if (pieces.length > 1) {
        const [m, n] = [p.way[Math.floor((p.way.length - 1) / 2)], p.way[Math.ceil((p.way.length - 1) / 2)]];
        words.push({ at: this.toScreen((m[0] + n[0]) / 2, (m[1] + n[1]) / 2), text: formatLength(p.len / 1000, units) });
      }
    }
    for (const p of laid) dot(...this.toScreen(...p));
    if (pieces.length) {
      const [x, y] = this.toScreen(...pts[pts.length - 1]);
      words.push({ at: [x, y - 12], text: pieces.length > 1 ? say('Total {len}', { len: formatLength(total / 1000, units) }) : formatLength(total / 1000, units), strong: true });
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    for (const w of words) {
      ctx.font = `${w.strong ? 700 : 600} 12px system-ui, sans-serif`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(20,14,8,.8)';
      ctx.strokeText(w.text, ...w.at);
      ctx.fillStyle = '#fff6dd';
      ctx.fillText(w.text, ...w.at);
    }
  }

  /** What is under the pointer itself: the brush's ring, or the drawing about to be set down. */
  private inHand() {
    const { ctx } = this;
    const s = useDrawn.getState();
    if (this.pointer && !s.frame) {
      const { tool, hand } = s;
      const [x, y] = this.pointer;
      const ring = tool === 'land' || tool === 'water' || tool === 'lake' || tool === 'biome' || tool === 'fog' || tool === 'erase' || tool === 'mountains' ? sizeNow(s, 'brushM') / this.cam.mpp : 0;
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
          const h = sizeNow(s, 'stampM') / this.cam.mpp;
          ctx.globalAlpha = 0.55;
          ctx.drawImage(m.img, x - (h * v.aspect) / 2, y - h * r.foot, h * v.aspect, h);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  private lockedOne = (d: DrawnDoc, p: Pick) => !!{ stamp: d.stamps, line: d.lines, label: d.labels, place: d.places }[p.kind][p.id]?.locked;

  /** The handles of a thing that is picked: a drawing's and a name's size and turn, the corners of a place's frame. None where it is too small to hold them. */
  grips(doc: DrawnDoc, p: Pick): Grip[] {
    if (p.kind === 'line') return [];
    if (p.kind === 'place') {
      const v = doc.places[p.id];
      if (!v || Math.min(v.w, v.h) / this.cam.mpp < 48) return [];
      const heart = this.toScreen(v.x + v.w / 2, v.y + v.h / 2);
      return (['nw', 'ne', 'se', 'sw'] as const).map((what) => ({ of: p, what, heart, at: this.toScreen(what === 'ne' || what === 'se' ? v.x + v.w : v.x, what === 'sw' || what === 'se' ? v.y + v.h : v.y) }));
    }
    const o = this.outline(doc, p.kind, p.id);
    const v = p.kind === 'stamp' ? doc.stamps[p.id] : doc.labels[p.id];
    if (!o || !v || Math.hypot(o[1][0] - o[0][0], o[1][1] - o[0][1]) < 22) return [];
    const heart = this.toScreen(v.x, v.y);
    const top: Pt = [(o[0][0] + o[1][0]) / 2, (o[0][1] + o[1][1]) / 2];
    const rot = v.rot ?? 0;
    return [
      { of: p, what: 'size', heart, at: o[1] },
      { of: p, what: 'size', heart, at: o[2] },
      { of: p, what: 'turn', heart, from: top, at: [top[0] + Math.sin(rot) * 24, top[1] - Math.cos(rot) * 24] },
    ];
  }

  private about([sx, sy]: Pt, side: number): Box {
    const [x, y] = this.toMap(sx, sy);
    return { x0: x - side / 2, y0: y - side / 2, x1: x + side / 2, y1: y + side / 2 };
  }

  /** The houses and the plot that are picked, and those the next click would set down: green where they may stand, red where not. */
  private built(doc: DrawnDoc, h: Builder, accent: string) {
    const { ctx } = this;
    const ring = (b: Building, pad = 0) => {
      ctx.beginPath();
      outline(b, pad).forEach(([u, v], i) => {
        const p = this.toScreen(...toWorld(b, FLAT, u, v));
        if (i) ctx.lineTo(...p);
        else ctx.moveTo(...p);
      });
      ctx.closePath();
    };
    const line = (color: string, width: number) => {
      ctx.strokeStyle = 'rgba(20,14,8,.6)';
      ctx.lineWidth = width + 2;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    const want = new Set(h.picked.map((r) => r.id));
    for (const id of new Set(h.picked.map((r) => r.place)))
      for (const b of doc.places[id]?.buildings ?? [])
        if (want.has(b.id)) {
          ring(b, 1.5 * this.cam.mpp);
          ctx.fillStyle = 'rgba(226,182,92,.3)';
          ctx.fill();
          line(accent, 2);
        }
    const plot = h.plot && doc.places[h.plot.place]?.plots.find((q) => q.id === h.plot!.id);
    if (plot) {
      ring(planOf(plot));
      line(accent, 2);
    }
    if (!h.ghost) return;
    const [x0, y0] = this.toMap(0, 0);
    const view = { x0, y0, ppm: 1 / this.cam.mpp, u: 1, rise: 0.25 + 0.75 * doc.view.tilt, style: DRAWN_STYLES[doc.view.style] };
    for (const b of h.ghost.list.slice().sort((a, c) => a.y - c.y)) {
      if (h.mode === 'houses') (isFence(b) ? drawFence : drawBuilding)(ctx, b, view);
      ring(b);
      ctx.fillStyle = h.ghost.ok ? 'rgba(120,190,90,.28)' : 'rgba(214,60,40,.4)';
      ctx.fill();
      line(h.ghost.ok ? '#a9d27c' : '#ff7b62', 1.6);
    }
  }

  /** A settlement's ground as it is drawn by hand: each part in its colour. */
  private ground(g: Territory, alpha: number) {
    const { ctx } = this;
    const ring = (pts: Pt[], color: string, fill: number, width: number) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(...this.toScreen(...p)) : ctx.moveTo(...this.toScreen(...p))));
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.globalAlpha = fill * alpha;
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    for (const r of g.fields) ring(r, GROUND.fields, 0.16, 2);
    for (const r of g.built) ring(r, GROUND.built, 0.18, 2);
    if (g.wall) ring(g.wall, GROUND.wall, 0, 4);
    for (const k of ['centre', 'citadel', 'harbour'] as const) {
      const at = g[k];
      if (!at) continue;
      const [x, y] = this.toScreen(...at);
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = GROUND[k];
      ctx.fill();
      ctx.strokeStyle = '#fff6dd';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private trace(l: DrawnLine) {
    const { ctx } = this;
    const [x0, y0] = this.toMap(0, 0);
    const [x1, y1] = this.toMap(this.size.w, this.size.h);
    ctx.beginPath();
    for (const r of broadWay(l, { x0, y0, x1, y1 }, 5 * this.cam.mpp) ?? []) r.pts.forEach((p, i) => (i ? ctx.lineTo(...this.toScreen(...p)) : ctx.moveTo(...this.toScreen(...p))));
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
      if (!p || (p.settlement && !p.mark && p.settlement.showAt < this.cam.mpp)) return null;
      const mark = markOf(doc, p);
      if (!signShows(p, 1 / this.cam.mpp, mark)) {
        const b = coreBox(p);
        const [x, y] = this.toScreen(b.x0, b.y0);
        return turned(x, y, 0, 0, (b.x1 - b.x0) / this.cam.mpp, (b.y1 - b.y0) / this.cam.mpp, 0);
      }
      if (mark !== 'drawing') {
        const r = Math.max(9, signHalf(p) + 4);
        return turned(...this.toScreen(...signAt(p)), -r, -r, r, r, 0);
      }
      const h = signHeight(p);
      return turned(...this.toScreen(...signAt(p)), -h * 0.65, -h * 0.75, h * 0.65, h * 0.28 + 1, 0);
    }
    return null;
  }
}
