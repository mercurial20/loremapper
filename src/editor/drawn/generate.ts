import { mulberry32 } from '../../core/math';
import { say } from '../../i18n/drawn';
import { emptyDrawn, PLAIN_WISH, type DrawnDoc, type DrawnPlace, type LabelLook } from '../../model/drawn/types';
import { saveFresh } from '../../persistence/drawnMaps';
import { useDrawn, withPlan } from '../../store/drawn';
import type { Nameable, Sketch } from '../../terrain/drawn/sketch';
import type { SketchWish } from '../../terrain/drawn/wish';
import { makeName } from '../generation/placeNames';
import { signed } from '../../terrain/drawn/signature';
import { languageOf } from '../../terrain/drawn/names';
import { planOne } from './buildGenerated';
import { countGenerated } from './counted';
import { session } from './session';
import { placeSide } from './settle';
import type { Redraw } from '../../terrain/drawn/layers';
import type { RedrawAnswer, RedrawAsk } from './redraw.worker';
import type { SketchAnswer, SketchAsk } from './sketch.worker';

/*
 * A drawn map generated: thought out by a worker, given its names here, and, if that is wanted,
 * with every town and village laid out house by house, so that one may come nearer anywhere.
 */

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { done(s: Sketch): void; fail(e: Error): void }>();

export function sketch(wish: SketchWish, signal?: AbortSignal): Promise<Sketch> {
  if (!worker) {
    worker = new Worker(new URL('./sketch.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.fail(new Error(e.message));
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
    worker.onmessage = (e: MessageEvent<SketchAnswer>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if ('error' in e.data) w?.fail(new Error(e.data.error));
      else w?.done(e.data.sketch);
    };
  }
  const ask: SketchAsk = { id: ++asked, wish };
  signal?.addEventListener('abort', () => {
    const w = waiting.get(ask.id);
    if (!w) return;
    waiting.delete(ask.id);
    w.fail(new DOMException('Aborted', 'AbortError'));
    if (!waiting.size) {
      worker?.terminate();
      worker = null;
    }
  }, { once: true });
  worker.postMessage(ask);
  return new Promise((done, fail) => waiting.set(ask.id, { done, fail }));
}

const LOOKS: Record<Nameable['what'], LabelLook> = { ocean: 'water', sea: 'water', bay: 'water', lake: 'water', land: 'land', isle: 'land', realm: 'land', range: 'note' };

/** The map of a sketch: the same wish and name give the same map, but for its id. */
export function mapOf(name: string, wish: SketchWish, s: Sketch): DrawnDoc {
  const r = mulberry32(wish.seed + 5);
  const used = new Set<string>();
  const fresh = (kind: string): string => {
    for (let t = 0; ; t++) {
      const n = makeName(kind, r);
      if (used.has(n) && t < 30) continue;
      used.add(n);
      return n;
    }
  };
  const called = (what: Nameable['what']): string =>
    what === 'ocean'
      ? say('{name} Ocean', { name: fresh('realm') })
      : what === 'sea'
        ? say('{name} Sea', { name: fresh('realm') })
        : what === 'bay'
          ? say('{name} Bay', { name: fresh('realm') })
          : what === 'lake'
            ? say('Lake {name}', { name: fresh('realm') })
            : what === 'range' ? say('{name} Mountains', { name: fresh('castle').replace(/ .*/, '') }) : fresh('realm');
  const byId = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((t) => [t.id, t]));
  const word = languageOf(wish.vocabulary, wish.naming);
  const places = s.places.map(({ wish: w, at, info }, i): DrawnPlace => {
    const name = wish.names ? word(w.culture && w.culture !== 'auto' ? w.culture : 'west', info) : '';
    const settlement = { ...info, pending: wish.detail === 'near', original: name };
    const side = placeSide(w);
    return { ...PLAIN_WISH, ...w, id: `p${i}`, name, settlement, x: at[0] - side / 2, y: at[1] - side / 2, w: side, h: side, settled: [], buildings: [], plots: [] };
  });
  const labels = s.names.map((n, i) => {
    const capital = n.polity && places.find((p) => p.settlement?.polity === n.polity && p.settlement?.role === 'capital');
    const text = capital && capital.settlement ? word(capital.culture === 'auto' ? 'west' : capital.culture, capital.settlement, true) : called(n.what);
    return { id: `n${i}`, text, original: text, polity: n.polity, x: n.at[0], y: n.at[1], look: LOOKS[n.what], size: n.size, rot: n.rot, arc: n.arc };
  });
  return {
    ...emptyDrawn(name, wish.w, wish.h, s.base),
    ...(wish.round ? { kind: 'planet' as const } : {}),
    seed: wish.seed,
    wish: askedOf(wish),
    ground: s.ground,
    cover: s.cover,
    stamps: byId(s.stamps),
    lines: byId(s.lines.map(signed)),
    labels: byId(labels),
    places: byId(places),
  };
}

/** What a map was asked to be, without its sides: kept with it, so that the next one may be asked for from there. */
function askedOf({ w: _w, h: _h, round: _round, ...asked }: SketchWish): DrawnDoc['wish'] {
  return asked;
}

/** Every place of a map that has nothing in it yet laid out and built; one that its ground has no room for stays a frame with a name. */
export async function builtUp(doc: DrawnDoc, onProgress?: (done: number, of: number) => void, stopped?: () => boolean): Promise<DrawnDoc> {
  let out = doc;
  const places = Object.values(doc.places).filter((p) => !p.settled.length);
  for (const [i, p] of places.entries()) {
    onProgress?.(i, places.length);
    if (stopped?.()) break;
    const plan = await planOne(session.plan.bind(session), doc, p, doc.seed + i);
    if (plan) out = withPlan(out, plan);
  }
  onProgress?.(places.length, places.length);
  return out;
}

/** A map generated and kept; its id. */
export async function generateDrawn(o: { name: string; wish: SketchWish; build: boolean; made?: Sketch; onProgress?: (done: number, of: number) => void }): Promise<string> {
  let doc = mapOf(o.name, o.wish, o.made ?? (await sketch(o.wish)));
  if (o.build && (o.wish.detail ?? 'all') === 'all') doc = await builtUp(doc, o.onProgress);
  await saveFresh(doc, 'generate');
  return doc.id;
}

/** The open map made anew by a wish: its name, biomes, looks and the picture under it stay. One step, that can be undone. */
export async function regenerate(o: { wish: SketchWish; build: boolean; made?: Sketch; onProgress?: (done: number, of: number) => void }): Promise<void> {
  const open = useDrawn.getState().doc!;
  let doc = mapOf(open.name, o.wish, o.made ?? (await sketch(o.wish)));
  if (o.build && (o.wish.detail ?? 'all') === 'all') doc = await builtUp(doc, o.onProgress);
  // (the map may have been closed or changed meanwhile)
  if (useDrawn.getState().doc?.id !== open.id) return;
  const { seed, wish, base, ground, cover, stamps, lines, labels, places } = doc;
  useDrawn.getState().apply(say('Generation'), (d) => ({ ...d, seed, wish, base, ground, cover, stamps, lines, labels, places, fog: undefined }));
  countGenerated(useDrawn.getState().doc!, true);
}

/** Work on a light copy. Buildings, plots and streets never enter the worker. */
export async function redrawLayer(layer: Redraw, wish: SketchWish) {
  const open = useDrawn.getState().doc!;
  const places = Object.fromEntries(Object.values(open.places).map((p) => [p.id, { ...p, buildings: [], plots: [], settled: [] }]));
  const doc: DrawnDoc = { ...open, places, cover: [], stamps: {}, fog: undefined, lines: Object.fromEntries(Object.entries(open.lines).filter(([, l]) => !l.place)) };
  const worker = new Worker(new URL('./redraw.worker.ts', import.meta.url), { type: 'module' });
  try {
    const reply = await new Promise<RedrawAnswer>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<RedrawAnswer>) => resolve(event.data);
      worker.onerror = (event) => reject(new Error(event.message));
      worker.postMessage({ doc, layer, wish } satisfies RedrawAsk);
    });
    if ('error' in reply) throw new Error(reply.error);
    if (useDrawn.getState().doc !== open) return;
    const patch = reply.patch;
    for (const p of Object.values(open.places)) {
      const { settlement, name, form, walls } = patch.places[p.id];
      patch.places[p.id] = p.settlement && !p.locked ? { ...p, name, settlement, form, walls } : p;
    }
    if (layer === 'names') patch.lines = open.lines;
    else for (const l of Object.values(open.lines)) if (l.place) patch.lines[l.id] = l;
    useDrawn.getState().apply(say('Generation'), (d) => ({ ...d, ...patch }));
  } finally {
    worker.terminate();
  }
}
