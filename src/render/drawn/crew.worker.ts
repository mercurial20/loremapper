import { applyPatch, type DrawnPatch } from '../../model/drawn/changes';
import type { Box, DrawnDoc } from '../../model/drawn/types';
import type { Art, ArtRole, Texture } from './art';
import { paintBuilt, type Window } from './built';
import { fieldPiece, type FieldMade } from './field';
import { ribbons, type LinesMade } from './ribbons';
import { sowPiece, type GrownMade } from './sow';
import { DRAWN_STYLES } from './styles';

/** Makes the pieces of the drawn map's picture off the page's own thread. It keeps a copy of the map, told of each change, and of the pack's drawings. */

export type Asked =
  | { kind: 'field'; level: number; i: number; j: number }
  | { kind: 'built'; win: Window }
  | { kind: 'grown'; sort: number; level: number; i: number; j: number }
  | { kind: 'lines'; level: number; box: Box; ink: { border: string; road: string } };

/** What is built in a piece, and the greater drawings it would have been better with. */
export interface BuiltMade {
  kind: 'built';
  img: ImageBitmap | null;
  wanted: string[];
}

export type Made = FieldMade | BuiltMade | GrownMade | LinesMade;

export type ToCrew =
  | { type: 'art'; roles: [string, ArtRole][]; textures: [string, Texture][]; fresh: boolean }
  | { type: 'mip'; role: string; variant: number; h: number; img: ImageBitmap }
  | { type: 'doc'; patch: DrawnPatch }
  | { type: 'make'; id: number; ask: Asked };

export interface FromCrew {
  id: number;
  made: Made | null;
  ms: number;
  error?: string;
}

const art: Art = { roles: new Map(), textures: new Map(), wanted: new Set() };
let doc: DrawnDoc | null = null;

function make(d: DrawnDoc, q: Asked): [Made, Transferable[]] {
  switch (q.kind) {
    case 'field': {
      const made = fieldPiece(d, q.level, q.i, q.j);
      return [made, [made.deep.buffer, ...made.share.map((s) => s.buffer)]];
    }
    case 'built': {
      art.wanted.clear();
      const img = paintBuilt(q.win, { doc: d, art, style: DRAWN_STYLES[d.view.style] })?.transferToImageBitmap() ?? null;
      return [{ kind: 'built', img, wanted: [...art.wanted] }, img ? [img] : []];
    }
    case 'grown': {
      const made = sowPiece(d, q.sort, q.level, q.i, q.j);
      return [made, [made.things.buffer]];
    }
    case 'lines': {
      const made = ribbons(d, q.level, q.box, q.ink);
      return [made, [made.corners.buffer, made.order.buffer]];
    }
  }
}

self.onmessage = (e: MessageEvent<ToCrew>) => {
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
  else {
    const t0 = performance.now();
    const post = (a: Omit<FromCrew, 'id' | 'ms'>, pass: Transferable[] = []) => (self as unknown as Worker).postMessage({ id: m.id, ms: performance.now() - t0, ...a } satisfies FromCrew, pass);
    try {
      if (!doc) throw new Error('no map yet');
      const [made, pass] = make(doc, m.ask);
      post({ made }, pass);
    } catch (err) {
      post({ made: null, error: err instanceof Error ? (err.stack ?? err.message) : String(err) });
    }
  }
};
