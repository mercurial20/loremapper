import { mulberry32 } from '../../core/math';
import { say } from '../../i18n/drawn';
import { emptyDrawn, PLAIN_WISH, type DrawnDoc, type DrawnPlace, type LabelLook } from '../../model/drawn/types';
import { saveFresh } from '../../persistence/drawnMaps';
import { useDrawn, withPlan } from '../../store/drawn';
import type { Nameable, Sketch } from '../../terrain/drawn/sketch';
import type { SketchWish } from '../../terrain/drawn/wish';
import { makeName } from '../generation/placeNames';
import { countGenerated } from './counted';
import { session } from './session';
import { placeSide } from './settle';
import type { SketchAnswer, SketchAsk } from './sketch.worker';

/*
 * A drawn map generated: thought out by a worker, given its names here, and, if that is wanted,
 * with every town and village laid out house by house, so that one may come nearer anywhere.
 */

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { done(s: Sketch): void; fail(e: Error): void }>();

export function sketch(wish: SketchWish): Promise<Sketch> {
  if (!worker) {
    worker = new Worker(new URL('./sketch.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<SketchAnswer>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if ('error' in e.data) w?.fail(new Error(e.data.error));
      else w?.done(e.data.sketch);
    };
  }
  const ask: SketchAsk = { id: ++asked, wish };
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
          ? say('{name} Bay', { name: fresh('town') })
          : what === 'lake'
            ? say('Lake {name}', { name: fresh('town') })
            : what === 'range' ? say('{name} Mountains', { name: fresh('castle').replace(/ .*/, '') }) : fresh(what === 'isle' ? 'town' : 'realm');
  const byId = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((t) => [t.id, t]));
  const places = s.places.map(({ wish: w, at }, i): DrawnPlace => {
    const side = placeSide(w);
    return { ...PLAIN_WISH, ...w, id: `p${i}`, name: fresh(w.what === 'castle' || w.what === 'fort' ? 'castle' : 'town'), x: at[0] - side / 2, y: at[1] - side / 2, w: side, h: side, settled: [], buildings: [], plots: [] };
  });
  return {
    ...emptyDrawn(name, wish.w, wish.h, s.base),
    ...(wish.round ? { kind: 'planet' as const } : {}),
    seed: wish.seed,
    wish: askedOf(wish),
    ground: s.ground,
    cover: s.cover,
    stamps: byId(s.stamps),
    lines: byId(s.lines),
    labels: byId(s.names.map((n, i) => ({ id: `n${i}`, text: called(n.what), x: n.at[0], y: n.at[1], look: LOOKS[n.what], size: n.size, rot: n.rot, arc: n.arc }))),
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
    const { what, size, form, walls, farms, villages, culture, faith } = p;
    const one = { what, size, form, walls, farms, villages, culture, faith, id: p.id, seed: doc.seed + i, at: [p.x + p.w / 2, p.y + p.h / 2] as [number, number] };
    // (a farmstead wants no fields told of twice: the map without the towns built before is enough for each)
    let { plan } = await session.plan(doc, p, one);
    // (no room where it was set: other ground in its frame, then other chances)
    if (!plan) for (const { at } of (await session.plan(doc, p, one, 'sites')).sites ?? []) if ((plan ??= (await session.plan(doc, p, { ...one, at })).plan)) break;
    for (let t = 1; !plan && t < 4; t++) ({ plan } = await session.plan(doc, p, { ...one, seed: one.seed + 1000 * t }));
    if (plan) out = withPlan(out, { ...plan, place: { ...plan.place, name: p.name } });
  }
  onProgress?.(places.length, places.length);
  return out;
}

/** A map generated and kept; its id. */
export async function generateDrawn(o: { name: string; wish: SketchWish; build: boolean; made?: Sketch; onProgress?: (done: number, of: number) => void }): Promise<string> {
  let doc = mapOf(o.name, o.wish, o.made ?? (await sketch(o.wish)));
  if (o.build) doc = await builtUp(doc, o.onProgress);
  await saveFresh(doc, 'generate');
  return doc.id;
}

/** The open map made anew by a wish: its name, biomes, looks and the picture under it stay. One step, that can be undone. */
export async function regenerate(o: { wish: SketchWish; build: boolean; made?: Sketch; onProgress?: (done: number, of: number) => void }): Promise<void> {
  const open = useDrawn.getState().doc!;
  let doc = mapOf(open.name, o.wish, o.made ?? (await sketch(o.wish)));
  if (o.build) doc = await builtUp(doc, o.onProgress);
  // (the map may have been closed or changed meanwhile)
  if (useDrawn.getState().doc?.id !== open.id) return;
  const { seed, wish, base, ground, cover, stamps, lines, labels, places } = doc;
  useDrawn.getState().apply(say('Generation'), (d) => ({ ...d, seed, wish, base, ground, cover, stamps, lines, labels, places, fog: undefined }));
  countGenerated(useDrawn.getState().doc!, true);
}
