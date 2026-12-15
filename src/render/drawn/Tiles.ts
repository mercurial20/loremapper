import { changeOf } from '../../model/drawn/changes';
import { meets, type Box, type DrawnDoc } from '../../model/drawn/types';
import type { Pack } from './pack';
import type { Window } from './paint';
import type { FromTiles, ToTiles } from './tile.worker';

/*
 * The pieces the drawn map's picture is made of, painted off the page's thread and kept. A piece
 * is a square of the map at one of the scales a power of two apart; what is in view is painted
 * first, nearest the middle first, and until a piece is ready a coarser or finer one that is at
 * hand is shown in its place. The whole map at its coarsest is painted before anything else and
 * never let go of, and above what is in view the coarser pieces are painted one scale after
 * another while the hand rests: however fast one steps back, there is land to be seen at once and
 * never the bare sheet. A change of the map makes stale only the pieces it touches, and those are
 * shown as they were until their new picture comes.
 */

export const TILE = 512;

/** Finer pieces stand in for a missing one down to so many scales below it. */
const FINER = 5;

interface Tile {
  key: string;
  level: number;
  i: number;
  j: number;
  img: ImageBitmap | null;
  /** Counts the changes that touched it; `done`: the count its picture was painted at. */
  rev: number;
  done: number;
  busy: boolean;
  shownAt: number;
  used: number;
}

export interface Camera {
  /** The middle of the view, metres. */
  x: number;
  y: number;
  /** Metres to a css pixel. */
  mpp: number;
}

interface Painter {
  worker: Worker;
  /** The piece it is painting. */
  job: { key: string; rev: number } | null;
}

export class Tiles {
  private painters: Painter[] = [];
  private tiles = new Map<string, Tile>();
  private doc: DrawnDoc | null = null;
  private clock = 0;
  private extra = new Map<string, (img: ImageBitmap | null) => void>();
  private extraQueue: { key: string; win: Window; bare: boolean }[] = [];
  /** The pieces wanted now, the most wanted first. */
  private queue: string[] = [];
  /** Milliseconds a piece takes, about. */
  ms = 0;
  ready = false;
  private pack: Pack;
  private changed: () => void;

  constructor(pack: Pack, changed: () => void) {
    this.pack = pack;
    this.changed = changed;
    const n = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < n; i++) {
      const p: Painter = { worker: new Worker(new URL('./tile.worker.ts', import.meta.url), { type: 'module' }), job: null };
      p.worker.onmessage = (e: MessageEvent<FromTiles>) => this.take(p, e.data);
      this.painters.push(p);
    }
  }

  destroy() {
    for (const p of this.painters) p.worker.terminate();
    for (const t of this.tiles.values()) t.img?.close();
    this.tiles.clear();
    for (const f of this.extra.values()) f(null);
    this.extra.clear();
  }

  private tell(m: ToTiles) {
    for (const p of this.painters) p.worker.postMessage(m);
  }

  /** Gives the painters the pack's drawings (`only`: these roles and textures, beside what they have). */
  dress(only?: string[]) {
    const { roles, textures } = this.pack.art;
    this.tell({ type: 'art', fresh: !only, roles: [...roles].filter(([id]) => !only || only.includes(id)), textures: [...textures].filter(([id]) => !only || only.includes(id)) });
    this.ready = true;
    this.stale(null);
  }

  /** The map as it is now; pieces its change touches are painted anew. */
  show(doc: DrawnDoc) {
    if (doc === this.doc) return;
    if (!this.doc || this.doc.id !== doc.id) {
      this.tell({ type: 'doc', patch: { whole: doc } });
      this.stale(null);
    } else {
      const c = changeOf(this.doc, doc);
      this.tell({ type: 'doc', patch: c.patch });
      if (c.all) this.stale(null);
      else if (c.boxes.length) this.stale(c.boxes);
    }
    this.doc = doc;
  }

  private stale(boxes: Box[] | null) {
    const dpr = window.devicePixelRatio || 1;
    for (const t of this.tiles.values()) {
      const mpp = 2 ** t.level;
      const side = TILE * mpp;
      // (how far a change is seen past its own ground: ripples off a shore, trees that lean over)
      const pad = 92 * dpr * mpp;
      const b: Box = { x0: t.i * side - pad, y0: t.j * side - pad, x1: (t.i + 1) * side + pad, y1: (t.j + 1) * side + pad };
      if (!boxes || boxes.some((q) => meets(b, q))) t.rev++;
    }
    this.changed();
  }

  /** The scale its pieces are shown at for a camera. */
  static levelOf(mpp: number, dpr: number): number {
    return Math.round(Math.log2(mpp / dpr) - 0.1);
  }

  /** The scale at which the whole map is a piece or a few. */
  private topOf(doc: DrawnDoc): number {
    return Math.ceil(Math.log2(Math.max(doc.w, doc.h) / (TILE * 2)));
  }

  /** Draws what is in view, and asks for what is missing. `goal`: the scale the view is on its way to. True while something is still coming in softly. */
  draw(ctx: CanvasRenderingContext2D, cam: Camera, w: number, h: number, dpr: number, now: number, goal = cam.mpp): boolean {
    const doc = this.doc;
    if (!doc) return false;
    this.clock++;
    const px = cam.mpp / dpr;
    const x0 = cam.x - (w / 2) * px;
    const y0 = cam.y - (h / 2) * px;
    const level = Tiles.levelOf(cam.mpp, dpr);
    const side = TILE * 2 ** level;
    const i0 = Math.floor(Math.max(0, x0) / side);
    const j0 = Math.floor(Math.max(0, y0) / side);
    const i1 = Math.floor((Math.min(doc.w, x0 + w * px) - 1e-6) / side);
    const j1 = Math.floor((Math.min(doc.h, y0 + h * px) - 1e-6) / side);
    const top = Math.max(level, this.topOf(doc));
    let soft = false;
    let bare = false;
    const wanted: { key: string; far: number }[] = [];
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    const put = (t: Tile, alpha: number) => {
      const s = TILE * 2 ** t.level;
      // (edges on whole pixels, so no seam shows between neighbours)
      const a = Math.round((t.i * s - x0) / px);
      const b = Math.round((t.j * s - y0) / px);
      const c = Math.round(((t.i + 1) * s - x0) / px);
      const d = Math.round(((t.j + 1) * s - y0) / px);
      ctx.globalAlpha = alpha;
      ctx.drawImage(t.img!, a, b, c - a, d - b);
    };
    const under = new Set<Tile>();
    const over: Tile[] = [];
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const t = this.at(level, i, j);
        t.used = this.clock;
        if (t.done !== t.rev && !t.busy) {
          const dx = ((i + 0.5) * side - cam.x) / side;
          const dy = ((j + 0.5) * side - cam.y) / side;
          wanted.push({ key: t.key, far: Math.hypot(dx, dy) + (t.img ? 0 : 0.5) });
        }
        if (t.img) over.push(t);
        if (t.img && now - t.shownAt > 160) continue;
        soft ||= !!t.img;
        // a coarser one under it while it comes
        bare ||= !t.img;
        for (let k = level + 1; k <= top; k++) {
          const p = this.tiles.get(keyOf(k, i >> (k - level), j >> (k - level)));
          if (p?.img) {
            p.used = this.clock;
            under.add(p);
            break;
          }
        }
      }
    // (and over that what finer ones there are: stepping back, the middle of the view is as it was)
    if (bare)
      for (const t of this.tiles.values()) {
        if (!t.img || t.level >= level || t.level < level - FINER) continue;
        const s = TILE * 2 ** t.level;
        if ((t.i + 1) * s < x0 || t.i * s > x0 + w * px || (t.j + 1) * s < y0 || t.j * s > y0 + h * px) continue;
        t.used = this.clock;
        under.add(t);
      }
    for (const t of [...under].sort((a, b) => b.level - a.level)) put(t, 1);
    for (const t of over) put(t, Math.min(1, Math.max(0.05, (now - t.shownAt) / 150)));
    ctx.globalAlpha = 1;
    wanted.sort((a, b) => a.far - b.far);
    this.queue = wanted.map((v) => v.key);
    const ask = (at: number, pad = 0, first = false) => {
      const s = TILE * 2 ** at;
      const iN = Math.floor((doc.w - 1e-6) / s);
      const jN = Math.floor((doc.h - 1e-6) / s);
      const keys: string[] = [];
      for (let j = Math.max(0, Math.floor(y0 / s - pad)); j <= Math.min(jN, Math.floor((y0 + h * px) / s + pad)); j++)
        for (let i = Math.max(0, Math.floor(x0 / s - pad)); i <= Math.min(iN, Math.floor((x0 + w * px) / s + pad)); i++) {
          const t = this.at(at, i, j);
          t.used = this.clock;
          if (t.done !== t.rev && !t.busy) keys.push(t.key);
        }
      if (first) this.queue.unshift(...keys);
      else this.queue.push(...keys);
    };
    // (on its way to another scale the view needs that scale's pieces, not those it passes by)
    const to = Tiles.levelOf(goal, dpr);
    if (to > level) {
      this.queue = [];
      ask(Math.min(to, top), 0.5 * (goal / cam.mpp - 1) * ((w * px) / (TILE * 2 ** to)));
    }
    // the whole map at its coarsest: once before anything else, and after a change when there is time
    const iN = Math.floor((doc.w - 1e-6) / (TILE * 2 ** top));
    const jN = Math.floor((doc.h - 1e-6) / (TILE * 2 ** top));
    for (let j = 0; j <= jN; j++)
      for (let i = 0; i <= iN; i++) {
        const t = this.at(top, i, j);
        t.used = this.clock;
        if (!t.img && !t.busy) this.queue.unshift(t.key);
      }
    // when all in view is ready: the coarser pieces above it, scale after scale
    for (let k = level + 1; k <= top && !this.queue.length; k++) ask(k, 0.5);
    this.feed();
    this.drop((i1 - i0 + 1) * (j1 - j0 + 1));
    return soft;
  }

  /** Whether all in view is painted as the map is now. */
  get settled() {
    return this.ready && !this.queue.length && this.painters.every((p) => !p.job);
  }

  private at(level: number, i: number, j: number): Tile {
    const key = keyOf(level, i, j);
    let t = this.tiles.get(key);
    if (!t) this.tiles.set(key, (t = { key, level, i, j, img: null, rev: 1, done: 0, busy: false, shownAt: 0, used: this.clock }));
    return t;
  }

  /** Paints any window of the map once (for a picture to save); `bare`: the sheet and the biomes only. */
  paint(win: Window, bare = false): Promise<ImageBitmap | null> {
    const key = `x${this.clock}-${Math.random()}`;
    this.extraQueue.push({ key, win, bare });
    const made = new Promise<ImageBitmap | null>((done) => this.extra.set(key, done));
    this.feed();
    return made;
  }

  private feed() {
    if (!this.ready) return;
    const dpr = window.devicePixelRatio || 1;
    for (const p of this.painters) {
      if (p.job) continue;
      const own = this.extraQueue.shift();
      if (own) {
        p.job = { key: own.key, rev: 0 };
        p.worker.postMessage({ type: 'tile', key: own.key, win: own.win, bare: own.bare } satisfies ToTiles);
        continue;
      }
      let t: Tile | undefined;
      while (this.queue.length && (!t || t.busy || t.done === t.rev)) t = this.tiles.get(this.queue.shift()!);
      if (!t || t.busy || t.done === t.rev) return;
      t.busy = true;
      p.job = { key: t.key, rev: t.rev };
      const mpp = 2 ** t.level;
      p.worker.postMessage({ type: 'tile', key: t.key, win: { x0: t.i * TILE * mpp, y0: t.j * TILE * mpp, mpp, w: TILE, h: TILE, u: dpr } } satisfies ToTiles);
    }
  }

  private take(p: Painter, m: FromTiles) {
    const job = p.job;
    p.job = null;
    const own = this.extra.get(m.key);
    if (own) {
      this.extra.delete(m.key);
      own(m.type === 'tile' ? m.img : null);
    }
    const t = own ? undefined : this.tiles.get(m.key);
    if (t) t.busy = false;
    if (m.type === 'failed') {
      console.error('drawn tile', m.key, m.error);
      if (t && job) t.done = job.rev;
    } else if (t && job) {
      const had = t.img;
      t.img?.close();
      t.img = m.img;
      t.done = job.rev;
      if (!had) t.shownAt = performance.now();
      this.ms = this.ms ? this.ms * 0.9 + m.ms * 0.1 : m.ms;
      for (const w of m.wanted) void this.greater(w);
    } else if (!own) m.img.close();
    this.feed();
    this.changed();
  }

  private async greater(want: string) {
    const made = await this.pack.greater(want);
    if (!made) return;
    this.tell({ type: 'mip', ...made });
    // (what was painted with the smaller one is painted again)
    this.stale(null);
  }

  /** Lets go of what was not shown for longest. */
  private drop(inView: number) {
    const most = Math.max(190, inView * 2 + 60);
    if (this.tiles.size <= most) return;
    const old = [...this.tiles.values()].filter((t) => !t.busy && t.used < this.clock).sort((a, b) => a.used - b.used);
    for (const t of old.slice(0, this.tiles.size - most)) {
      t.img?.close();
      this.tiles.delete(t.key);
    }
  }
}

const keyOf = (level: number, i: number, j: number) => `${level}/${i}/${j}`;
