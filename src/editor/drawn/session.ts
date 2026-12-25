import { track } from '../../analytics';
import { t } from '../../i18n';
import { say } from '../../i18n/drawn';
import { getSetting, outOfRoom, setSetting } from '../../persistence/db';
import { deleteDrawn, loadDrawn, noLongerFresh, putDrawnAsset, saveDrawn, type DrawnAsset } from '../../persistence/drawnMaps';
import type { Box, DrawnDoc, Underlay } from '../../model/drawn/types';
import { aroundDoc } from '../../model/drawn/around';
import { seenDoc } from '../../model/drawn/seen';
import { asLit } from '../../render/drawn/asLit';
import { HOUSES_FROM } from '../../render/drawn/mass';
import { Pack } from '../../render/drawn/pack';
import type { View } from '../../render/drawn/scene/gl';
import { paintNames } from '../../render/drawn/names';
import { Stage } from '../../render/drawn/Stage';
import { DRAWN_STYLES } from '../../render/drawn/styles';
import { useDrawn } from '../../store/drawn';
import { nearbyPlans } from './nearbyPlans';
import { countOpened } from './counted';
import { planner } from './planner';

/*
 * The open drawn map: it is read from the browser, shown, kept as it changes, and let go. One map
 * is open at a time; the interface and the tools reach it and its stage through here.
 */

const SAVE_DELAY = 700;

export interface PictureWish {
  /** Its width, pixels. */
  w: number;
  box?: Box;
  /** Pixels to a css pixel: how large the pen and the letters are. */
  u?: number;
  names?: boolean;
  /** With the fog of war, as the map has it shown. */
  fog?: boolean;
  /** For whom it is: the players' has fog over it and nothing secret on it, the master's has all and no fog. None: as the map is looked at now. */
  reader?: 'players' | 'master';
  /** As it is on the screen, with what the New Year lights put on it: for the small picture in the list of maps, made while the map is worked on. */
  lights?: boolean;
  onProgress?: (f: number) => void;
}

/** Where a map was left, kept in the settings under its id: the middle of the view and its scale, and whether a planet was seen as the planet. */
const VIEW_KEY = 'drawn-view:';
interface LeftView {
  x: number;
  y: number;
  mpp: number;
  planet?: boolean;
}

class DrawnSession {
  readonly pack = new Pack();
  stage: Stage | null = null;
  /** The map's own pictures. */
  assets = new Map<string, DrawnAsset>();
  private timer = 0;
  private viewTimer = 0;
  private thumbAt = 0;
  private manual = planner();
  readonly plan = this.manual.plan;
  private urls = new Map<string, string>();

  /** Opens a map on a canvas, where it was left. False: there is no such map. */
  async open(id: string, canvas: HTMLCanvasElement): Promise<boolean> {
    const had = await loadDrawn(id);
    if (!had) return false;
    const stage = new Stage(canvas, this.pack);
    this.stage = stage;
    useDrawn.getState().open(had.doc);
    countOpened(had.doc, had.fresh);
    if (had.fresh) await noLongerFresh(id);
    await this.pack.load(had.doc.view.style);
    for (const a of had.assets) await this.take(a);
    if (this.stage !== stage) return true;
    stage.scene.dress();
    const detail = nearbyPlans(stage);
    // (it opens where it was left, as a world's map does; the first time, the whole of it, a planet's as the planet)
    const left = await getSetting<LeftView | null>(VIEW_KEY + id, null);
    if (this.stage !== stage) return true;
    let view = left && [left.x, left.y, left.mpp].every(Number.isFinite) ? left : null;
    const remember = () => {
      clearTimeout(this.viewTimer);
      this.viewTimer = window.setTimeout(() => view && void setSetting(VIEW_KEY + id, { ...view, planet: useDrawn.getState().planet }), 600);
    };
    stage.onView = (goal) => {
      detail.view(goal);
      view = { x: goal.x, y: goal.y, mpp: goal.mpp };
      remember();
    };
    if (view) stage.look(view);
    else stage.fit();
    useDrawn.setState((s) => ({ packs: s.packs + 1, planet: had.doc.kind === 'planet' && (left ? !!left.planet : true) }));
    let last = had.doc;
    const unsubscribe = useDrawn.subscribe((s, prev) => {
      detail.changed(s, prev);
      if (s.planet !== prev.planet) remember();
      if (!s.doc || s.doc === last) return;
      const before = last;
      last = s.doc;
      if (before.view.style !== s.doc.view.style) void this.pack.dress(s.doc.view.style).then(() => this.stage?.scene.dress());
      if (before.underlay?.asset !== s.doc.underlay?.asset) void this.readUnderlay();
      if (before.view.style !== s.doc.view.style) track('style_changed', { style: s.doc.view.style });
      if (s.before) return;
      track('first_edit');
      this.schedule();
    });
    this.off = () => { unsubscribe(); detail.stop(); };
    window.addEventListener('beforeunload', this.leaving);
    document.addEventListener('visibilitychange', this.leaving);
    return true;
  }
  private off: (() => void) | null = null;

  close() {
    this.off?.();
    this.manual.stop();
    this.off = null;
    void this.save();
    window.removeEventListener('beforeunload', this.leaving);
    document.removeEventListener('visibilitychange', this.leaving);
    this.stage?.destroy();
    this.stage = null;
  }

  private leaving = () => {
    if (document.visibilityState === 'hidden' || !useDrawn.getState().saved) void this.save();
  };

  // ---------------------------------------------------------------- keeping it

  private schedule() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.save(), SAVE_DELAY);
  }

  async save(withThumb = false) {
    clearTimeout(this.timer);
    const { doc, saved } = useDrawn.getState();
    if (!doc || (saved && !withThumb)) return;
    try {
      let thumb: Blob | undefined;
      if (withThumb || Date.now() - this.thumbAt > 15000) {
        this.thumbAt = Date.now();
        thumb = (await this.picture({ w: 480, lights: true }).catch(() => null)) ?? undefined;
      }
      await saveDrawn(doc, thumb, !saved);
      if (useDrawn.getState().doc === doc) useDrawn.setState({ saved: true });
    } catch (e) {
      console.error(e);
      useDrawn.getState().notify(outOfRoom(e) ? t('The browser has no room left to save this map. Export it to a file now, then delete maps you no longer need.') : say('Saving failed: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error');
    }
  }

  /** The map as a ball, asked for by hand. */
  showPlanet() {
    useDrawn.setState({ planet: true });
    track('projection_viewed', { projection: 'orthographic' });
  }

  async remove(id: string) {
    if (useDrawn.getState().doc?.id === id) {
      clearTimeout(this.timer);
      this.off?.();
      this.manual.stop();
      this.off = null;
      useDrawn.setState({ doc: null, saved: true });
    }
    await deleteDrawn(id);
  }

  // ---------------------------------------------------------------- its pictures

  private async take(a: DrawnAsset) {
    this.assets.set(a.id, a);
    if (a.kind === 'underlay') {
      if (useDrawn.getState().doc?.underlay?.asset === a.id) await this.readUnderlay();
    } else await this.pack.own({ ...a, kind: a.kind });
  }

  private async readUnderlay() {
    const id = useDrawn.getState().doc?.underlay?.asset;
    const a = id ? this.assets.get(id) : undefined;
    const img = a ? await createImageBitmap(a.blob).catch(() => null) : null;
    if (!this.stage) return;
    this.stage.underlay?.close();
    this.stage.underlay = img;
    this.stage.invalidate();
  }

  /** Brings a picture into the map: a drawing to set down, a ground's texture, or one to trace from. */
  async bring(file: Blob, kind: DrawnAsset['kind'], name: string, flat = false): Promise<DrawnAsset> {
    const { doc } = useDrawn.getState();
    if (!doc) throw new Error('no map');
    const blob = kind === 'texture' ? await shrunk(file, 1024, 'image/jpeg') : kind === 'drawing' && file.type !== 'image/svg+xml' ? await shrunk(file, 1024, 'image/png') : file;
    const size = await sizeOf(blob);
    const a: DrawnAsset = { id: crypto.randomUUID(), map: doc.id, kind, name, blob, aspect: size.w / size.h, flat };
    await putDrawnAsset(a);
    await this.take(a);
    if (kind === 'underlay') track('reference_image_added');
    else track('picture_added', { as: kind });
    if (kind !== 'underlay') {
      this.stage?.scene.dress([`user:${a.id}`]);
      useDrawn.setState((s) => ({ packs: s.packs + 1 }));
    }
    return a;
  }

  /** The address of one of the map's own pictures. */
  assetUrl(id: string): string | null {
    const a = this.assets.get(id);
    if (!a) return null;
    let u = this.urls.get(id);
    if (!u) this.urls.set(id, (u = URL.createObjectURL(a.blob)));
    return u;
  }

  /** The address of any drawing or texture, the pack's or the user's, for the interface. */
  artUrl(art: string, variant = 0): string | null {
    return art.startsWith('user:') ? this.assetUrl(art.slice(5)) : this.pack.url(art, variant);
  }
  textureUrl(id: string): string | null {
    return id.startsWith('user:') ? this.assetUrl(id.slice(5)) : this.pack.textureUrl(id);
  }

  /** Lays a picture under the hand, over the whole map and in its own proportions. */
  async setUnderlay(file: Blob, name: string) {
    const a = await this.bring(file, 'underlay', name);
    const doc = useDrawn.getState().doc!;
    const k = Math.min(doc.w, doc.h * a.aspect);
    const lay: Underlay = { asset: a.id, w: k, h: k / a.aspect, x: (doc.w - k) / 2, y: (doc.h - k / a.aspect) / 2, opacity: 0.5, visible: true, locked: true, inExport: false };
    useDrawn.getState().apply(say('Picture to trace from'), (d) => ({ ...d, underlay: lay }));
    await this.readUnderlay();
  }

  // ---------------------------------------------------------------- pictures of it

  /** The map, or a part of it, as a picture `w` pixels wide. */
  async picture(o: PictureWish & { type?: string }): Promise<Blob | null> {
    const canvas = await this.painted(o);
    return canvas && new Promise((r) => canvas.toBlob(r, o.type ?? 'image/jpeg', 0.88));
  }

  /** The same as a canvas, to be drawn on or with. */
  async painted(o: PictureWish): Promise<HTMLCanvasElement | null> {
    const { doc: open } = useDrawn.getState();
    const stage = this.stage;
    if (!open || !stage) return null;
    const doc: DrawnDoc = o.reader ? { ...open, view: { ...open.view, players: o.reader === 'players', fog: true } } : open;
    const seen = aroundDoc(seenDoc(doc));
    const b = o.box ?? { x0: 0, y0: 0, x1: doc.w, y1: doc.h };
    const mpp = (b.x1 - b.x0) / o.w;
    const h = Math.max(1, Math.round((b.y1 - b.y0) / mpp));
    const u = o.u ?? Math.max(0.5, o.w / 1600);
    const canvas = document.createElement('canvas');
    canvas.width = o.w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const side = 1024;
    const parts: [number, number][] = [];
    for (let y = 0; y < h; y += side) for (let x = 0; x < o.w; x += side) parts.push([x, y]);
    const windows = parts.map(([x, y]): View => ({ x0: b.x0 + x * mpp, y0: b.y0 + y * mpp, mpp, w: Math.min(side, o.w - x), h: Math.min(side, h - y), u }));
    // (the New Year lights are no part of the map, nor is the dress they put on its walls: a picture near enough to show its houses is without it)
    const laid = !o.lights && 1 / (mpp * u) >= HOUSES_FROM ? seen : asLit(seen);
    // (the screen's own map is laid again after, if this one is another)
    const other = laid !== asLit(aroundDoc(seenDoc(open)));
    if (other) stage.scene.show(laid);
    try {
      for (const [k, [x, y]] of parts.entries()) {
        ctx.putImageData(await stage.scene.picture(windows[k]), x, y);
        o.onProgress?.((k + 1) / parts.length);
      }
    } finally {
      if (other && this.stage === stage) stage.scene.show(asLit(aroundDoc(seenDoc(open))));
    }
    const lay = doc.underlay;
    if (lay?.visible && lay.inExport && stage.underlay) {
      ctx.globalAlpha = lay.opacity;
      ctx.drawImage(stage.underlay, (lay.x - b.x0) / mpp, (lay.y - b.y0) / mpp, lay.w / mpp, lay.h / mpp);
      ctx.globalAlpha = 1;
    }
    if (o.names !== false) for (const by of doc.kind === 'planet' ? [-1, 0, 1] : [0]) paintNames({ ctx, x0: b.x0 - by * doc.w, y0: b.y0, mpp, u, w: o.w, h }, seen, this.pack.art, DRAWN_STYLES[doc.view.style]);
    if (o.reader ? o.reader === 'players' : o.fog)
      for (const [k, [x, y]] of parts.entries()) {
        const fog = stage.fog(windows[k], doc, doc.kind === 'planet' ? [b.x0, b.x1] : undefined);
        if (fog) ctx.drawImage(fog, x, y);
      }
    return canvas;
  }
}

async function sizeOf(blob: Blob): Promise<{ w: number; h: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { w: img.naturalWidth || 512, h: img.naturalHeight || 512 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A picture no larger than it need be. */
async function shrunk(blob: Blob, most: number, type: string): Promise<Blob> {
  const img = await createImageBitmap(blob);
  const k = Math.min(1, most / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('picture'))), type, 0.9));
}

export const session = new DrawnSession();
