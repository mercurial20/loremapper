import { applyPatch, type DrawnPatch } from '../../model/drawn/changes';
import type { DrawnDoc } from '../../model/drawn/types';
import type { Art, ArtRole, Texture } from './art';
import { paintWindow, type Window } from './paint';
import { DRAWN_STYLES } from './styles';

/** Paints pieces of the drawn map off the page's own thread. It keeps a copy of the map, told of each change, and of the pack's drawings. */

export type ToTiles =
  | { type: 'art'; roles: [string, ArtRole][]; textures: [string, Texture][]; fresh: boolean }
  | { type: 'mip'; role: string; variant: number; h: number; img: ImageBitmap }
  | { type: 'doc'; patch: DrawnPatch }
  | { type: 'tile'; key: string; win: Window; bare?: boolean };

export type FromTiles = { type: 'tile'; key: string; img: ImageBitmap; ms: number; wanted: string[] } | { type: 'failed'; key: string; error: string };

const art: Art = { roles: new Map(), textures: new Map(), wanted: new Set() };
let doc: DrawnDoc | null = null;
const post = (m: FromTiles, pass: Transferable[] = []) => (self as unknown as Worker).postMessage(m, pass);

self.onmessage = (e: MessageEvent<ToTiles>) => {
  const m = e.data;
  if (m.type === 'art') {
    if (m.fresh) {
      for (const r of art.roles.values()) for (const v of r.variants) for (const q of v.mips) q.img.close();
      art.roles.clear();
    }
    for (const [id, r] of m.roles) art.roles.set(id, r);
    for (const [id, t] of m.textures) art.textures.set(id, t);
  } else if (m.type === 'mip') {
    const v = art.roles.get(m.role)?.variants[m.variant];
    if (v && !v.mips.some((q) => q.h === m.h)) {
      v.mips.push({ h: m.h, img: m.img });
      v.mips.sort((a, b) => a.h - b.h);
    }
  } else if (m.type === 'doc') doc = applyPatch(doc, m.patch);
  else if (doc) {
    const t0 = performance.now();
    try {
      const canvas = new OffscreenCanvas(m.win.w, m.win.h);
      const ctx = canvas.getContext('2d', { alpha: false })!;
      art.wanted.clear();
      paintWindow(ctx, m.win, { doc, art, style: DRAWN_STYLES[doc.view.style], bare: m.bare });
      const img = canvas.transferToImageBitmap();
      post({ type: 'tile', key: m.key, img, ms: performance.now() - t0, wanted: [...art.wanted] }, [img]);
    } catch (err) {
      post({ type: 'failed', key: m.key, error: err instanceof Error ? (err.stack ?? err.message) : String(err) });
    }
  }
};
