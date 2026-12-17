import { biomeOf, SOFTNESS } from '../../model/drawn/biomes';
import { strokeBox } from '../../model/drawn/fields';
import { lineBox } from '../../model/drawn/lines';
import { meets, type DrawnDoc, type DrawnPlace, type Settled } from '../../model/drawn/types';
import type { Planner } from './planner';

/** Send only the neighbourhood to the planner. A continental sheet can have
 * thousands of unrelated places and streets, sometimes already built. */
export function neighbourhood(doc: DrawnDoc, p: DrawnPlace): DrawnDoc {
  const pad = 1800;
  const box = { x0: p.x - pad, y0: p.y - pad, x1: p.x + p.w + pad, y1: p.y + p.h + pad };
  const places = Object.fromEntries(Object.entries(doc.places).filter(([, q]) => meets(box, { x0: q.x, y0: q.y, x1: q.x + q.w, y1: q.y + q.h })));
  const lines = Object.fromEntries(Object.entries(doc.lines).filter(([, l]) => meets(box, lineBox(l))));
  const ground = p.villages ? doc.ground : doc.ground.filter((s) => meets(box, strokeBox(s)));
  const cover = p.villages ? doc.cover : doc.cover.filter((s) => {
    const edge = s.biome ? SOFTNESS[biomeOf(doc, s.biome)?.edge ?? 'soft'] : 0.2;
    const r = s.r * edge;
    return meets({ x0: box.x0 - r, y0: box.y0 - r, x1: box.x1 + r, y1: box.y1 + r }, strokeBox(s));
  });
  return { ...doc, places, lines, ground, cover, stamps: {}, labels: {}, fog: undefined };
}

/** Exact planner inputs, including their order. Bump when the layout rules change. */
export function planKey(local: DrawnDoc, p: DrawnPlace) {
  const { id, kind, w, h, seed, base, ground, cover, biomes, lines, places } = local;
  return JSON.stringify([1, id, kind, w, h, seed, base, ground, cover, biomes, lines, places, p.id, p.villages && local.wish?.vocabulary]);
}

export function planOne(plan: Planner, doc: DrawnDoc, p: DrawnPlace, fallbackSeed: number) {
  return planLocal(plan, neighbourhood(doc, p), p, fallbackSeed);
}

export async function planLocal(plan: Planner, local: DrawnDoc, p: DrawnPlace, fallbackSeed: number) {
  const { what, size, form, walls, farms, villages, culture, faith, id } = p;
  const one: Settled = { what, size, form, walls, farms, villages, culture, faith, id, seed: p.settlement?.seed ?? fallbackSeed, at: [p.x + p.w / 2, p.y + p.h / 2] };
  const ask: Planner = async (...args) => {
    const answer = await plan(...args);
    if (answer.error) throw new Error(answer.error);
    return answer;
  };
  let { plan: made } = await ask(local, p, one);
  if (!made) for (const { at } of (await ask(local, p, one, 'sites')).sites ?? []) {
    made = (await ask(local, p, { ...one, at })).plan;
    if (made) break;
  }
  for (let t = 1; !made && t < 4; t++) made = (await ask(local, p, { ...one, seed: one.seed + 1000 * t })).plan;
  if (!made) return null;
  const settlement = p.settlement && { ...p.settlement, pending: false };
  return { ...made, place: { ...made.place, name: p.name, settlement } };
}
