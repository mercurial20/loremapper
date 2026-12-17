import { runOf } from './buildingRules';
import { COVER_TONES, isWall } from './buildings';
import type { Economy } from './economy';
import { workOf } from './steads';
import { kindIn, styleOf } from './styles';
import type { VillagePlan } from './village';
import { CAMP_DEFAULTS, lineOf, type VillageEnv } from './villageStreets';

/*
 * A herding people's camp: felt tents and no streets, no fields, nothing that cannot be struck
 * and carried off on a wagon. Laid out as the camps of the steppe were:
 *
 *  - A tent's door looks south, to the sun (the Mongols'; the old Turks' looked east), so a
 *    camp looks south as a whole: nothing is pitched before the door of the one above it.
 *  - Kin camp together, each family's tents in a ring open to the south (the Mongol khot ail,
 *    the Kazakh aul): the eldest's tent, the largest, at the north where the place of honour
 *    is, the others round to either hand, a pen for the night outside the ring, a wagon or two.
 *  - A camp of a few such rings about an open middle is a village's worth of people: an aul.
 *  - A lord's camp is a ring of rings (the kuren, whence Urga's old name, Ikh Khuree, the great
 *    ring): his own great white tent in the middle, its door on an open ground kept clear to
 *    the south (William of Rubruck, 1253, of Batu's camp: no one pitches before the court);
 *    his wives' tents in a line east and west beside it; his guard in a ring about; then the
 *    clans, ring upon ring, each a ring of its own; the traders' tents and wagons at the south
 *    end, where the way comes in; horse lines and wagon parks at the edge. Such a camp was a
 *    town in all but its houses: Rubruck took Batu's for a great city as he came upon it.
 *  - Their faith has no house: a cairn on the nearest height (the ovoo), where the sky and the
 *    spirits of the place are given their due. A herding people of another faith keeps a small
 *    house of it by the open ground.
 */

const HERDING: Economy = { arable: 0, herds: 1, forest: 0, fishing: 0 };
/** How many rings of clans a lord's camp has, by its size (see model/town.ts for a town's sizes). */
const RINGS = { town: 2, city: 3, metropolis: 4 } as const;
/** The way a camp looks: south (the world's y grows southward). */
const SOUTH = Math.PI / 2;
/** No tent is pitched within this of due south of the camp's middle, radians: the way in, kept open. */
const OPEN = 0.5;

/** A camp planned about a point: a lord's (`great`) or a few kin's. Null: there is no room for one there. */
export function planNomads(env: VillageEnv, great: boolean): VillagePlan | null {
  const rnd = runOf(env.seed + '-nomads');
  const w = workOf(env, rnd);
  const { density, pens, market } = env.camp ?? CAMP_DEFAULTS;
  const space = { loose: 1.19, usual: 1, close: 0.87 }[density];
  const furnishings = runOf(env.seed + '-camp-life');
  const choose = (ids: string[]) => ids[Math.floor(furnishings() * ids.length)];
  const [cx, cy] = env.centre;
  // (it looks south, give or take: a camp is pitched by eye)
  const f = w.frame([cx, cy], SOUTH + (rnd() - 0.5) * 0.3);
  // (the felt of a camp is of a few tones: new felt is white, old felt grey and brown with smoke)
  const tones = [0, 1, 2].map(() => Math.floor(rnd() * COVER_TONES));
  const tone = () => {
    const r = rnd();
    return tones[r < 0.55 ? 0 : r < 0.85 ? 1 : 2];
  };
  const yurt = (u: number, v: number, side = 5.2 + rnd() * 1.2, felt = tone()) => f.put('yurt', u, v, 'u', { w: side, d: side, tone: felt });
  /**
   * A family's ring about a point of the frame: the eldest's tent at the north, the rest round to either hand, the
   * south open; a wagon behind, a pen outside (on the side away from the camp's middle). Returns how many tents stand.
   */
  const kin = (u0: number, v0: number, tents: number, r: number): number => {
    let stand = 0;
    for (let k = 0; k < tents; k++) {
      // (from the north round by turns to east and west, as far as the south's opening)
      const step = (Math.PI * 2 - 1.5) / Math.max(tents - 1, 1);
      const a = -Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step + (rnd() - 0.5) * 0.12;
      const rr = r * space + (rnd() - 0.5) * 2;
      const u = u0 + Math.cos(a) * rr;
      const v = v0 + Math.sin(a) * rr;
      const special = k === 0 ? (furnishings() < 0.4 ? 'yurt-pair' : 'yurt-guest') : furnishings() < 0.2 ? 'yurt-small' : null;
      if ((special && f.put(special, u, v, 'u', { tone: k === 0 ? tones[0] : tone() })) || yurt(u, v)) stand++;
    }
    if (!stand) return 0;
    const out = Math.hypot(u0, v0) || 1;
    const [ou, ov] = [u0 / out, v0 / out];
    f.put('camp-hearth', u0, v0);
    f.put(choose(['camp-kumys', 'camp-kurt', 'camp-saddler', 'yurt-workshop']), u0 - r * 0.48, v0 + 2);
    if (pens) f.put('fold-rails', u0 + ou * (r + 9), v0 + ov * (r + 9));
    if (pens) f.plot('pen', u0 + ou * (r + 26), v0 + ov * (r + 26), 13 + rnd() * 6, 10 + rnd() * 4);
    for (let k = 0; k < 1 + Math.floor(rnd() * 2); k++) f.put(furnishings() < 0.25 ? 'yurt-wagon' : 'cart', u0 + (rnd() - 0.5) * 2 * r + ou * 4, v0 - r - 6 - k * 3.4, 'u', { tone: tones[1], rot: f.turn + Math.PI / 2 + (rnd() - 0.5) * 0.8 });
    return stand;
  };
  /** The faith's place: a cairn on the highest ground at hand for those who pray to the sky, else the faith's small house at this point of the frame. */
  const hallow = (u: number, v: number, fromM: number, toM: number) => {
    const own = kindIn(env.style ?? styleOf(env.about, 'nomad'), 'chapel');
    if (own !== 'ovoo') return f.put(own, u, v, 'v');
    let best: [number, number, number] | null = null;
    for (let r = fromM; r <= toM; r += 30)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * 2 * Math.PI;
        const p = f.at(Math.cos(a) * r, Math.sin(a) * r);
        if (!env.inPlace(...p) || env.wetAt(...p)) continue;
        // (of heights alike, the one to the north, behind the camp)
        const h = env.groundAt(...p) - Math.sin(a) * 0.5;
        if (!best || h > best[2]) best = [Math.cos(a) * r, Math.sin(a) * r, h];
      }
    return best ? f.put('ovoo', best[0], best[1]) : null;
  };
  const gates: [number, number][] = [];
  const wayOut = (u: number, v: number, length: number, widthM: number, main: boolean) => {
    const line = f.track(u, v, length, widthM, main);
    if (line) gates.push(line.pts[line.pts.length - 1]);
  };

  if (!great) {
    // ---- an aul: a few families' rings about an open middle, the first family's at the north
    const rings = { town: 2, city: 4, metropolis: 6 }[env.size ?? 'town'];
    const far = 46 + rings * 6 + rnd() * 10;
    let tents = 0;
    for (let k = 0; k < rings; k++) {
      const a = -Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * ((Math.PI * 2 - 2 * OPEN - 0.9) / Math.max(rings - 1, 1)) + (rnd() - 0.5) * 0.2;
      tents += kin(Math.cos(a) * far, Math.sin(a) * far, 4 + Math.floor(rnd() * 4), 13 + rnd() * 4);
    }
    if (tents < 6) return null;
    // (the horses' ground to one side, the hitching line by the middle)
    const hand = rnd() < 0.5 ? 1 : -1;
    f.put('horse-line', hand * 20, 2);
    if (market) {
      f.put('council-tent', -12, -10);
      f.put('camp-saddler', 12, -10);
      f.put('stalls', 10, 10, 'v', { cover: 'canvas' });
    }
    if (pens) f.plot('paddock', hand * (far + 52), 24, 34 + rnd() * 12, 24 + rnd() * 8);
    hallow(-hand * 24, 6, far + 60, far + 180);
    wayOut(0, far * 0.5, 150 + rnd() * 80, 2.5, false);
    const rM = far + 70;
    return { streets: w.streets, buildings: w.made, plots: w.plots, economy: HERDING, form: 'cluster', fields: { x: cx, y: cy, rM, turn: f.turn, innerM: rM }, gates: gates.length ? gates : undefined };
  }

  // ---- a lord's camp: his tent in the middle, the open ground before its door
  const court = f.put('yurt-great', 0, -12, 'u', { tone: 0 });
  if (!court) return null;
  f.put('tent-audience', 0, -33);
  f.put('council-tent', -24, -32);
  f.put('horse-line', 24, -32);
  f.plot('square', 0, 30, 46, 52);
  // (his wives' tents in a line east and west of his own, the first wife's nearest: each a household)
  for (const hand of [-1, 1]) for (let k = 0; k < 3; k++) yurt(hand * (15 + k * 10.5), -12 + (rnd() - 0.5) * 1.5, 8 - k * 0.5, 0);
  // (his guard: a ring about the court, open to the south)
  const GUARD = 62;
  for (let a = SOUTH + OPEN; a < SOUTH + 2 * Math.PI - OPEN; a += 10.5 / GUARD) {
    f.put('tent-guard', Math.cos(a) * GUARD, -12 + Math.sin(a) * GUARD, 'u', { rot: a - SOUTH, tone: tones[0] });
  }
  // ---- the clans: ring upon ring about the guard, each clan a ring of its own
  const rings = RINGS[env.size ?? 'town'];
  let outer = GUARD;
  let tents = 0;
  for (let k = 0; k < rings; k++) {
    const R = 112 + k * 54;
    const n = Math.floor((2 * Math.PI - 2 * OPEN * (62 / R + 0.35)) * R / (50 * space));
    const open = OPEN * (62 / R + 0.35);
    for (let j = 0; j < n; j++) {
      const a = SOUTH + open + ((j + 0.5) / n) * (2 * Math.PI - 2 * open) + (rnd() - 0.5) * 0.06;
      const rr = R + (rnd() - 0.5) * 10;
      tents += kin(Math.cos(a) * rr, -12 + Math.sin(a) * rr, 6 + Math.floor(rnd() * 4), 15 + rnd() * 3);
    }
    outer = R + 34;
  }
  if (tents < 50) return null;
  // ---- the way in from the south, and the traders by it: stalls, tents and wagons either side
  wayOut(0, 58, outer + 120, 5, true);
  if (market) for (let v = 74; v < outer - 6; v += 8.5)
    for (const hand of [-1, 1]) {
      const r = rnd();
      const u = hand * (9 + rnd() * 2);
      if (r < 0.4) f.put('stalls', u, v, 'v', { cover: 'canvas', tone: Math.floor(rnd() * 4) });
      else if (r < 0.75) f.put(r < 0.49 ? 'yurt-workshop' : r < 0.54 ? 'council-tent' : 'tent', u, v, 'v', { tone: Math.floor(rnd() * 4) });
      else f.put('cart', u, v, 'u', { tone: tones[1] });
      if (rnd() < 0.5) f.put(rnd() < 0.6 ? 'tent' : 'cart', hand * (19 + rnd() * 3), v + (rnd() - 0.5) * 3, 'v', { tone: Math.floor(rnd() * 4) });
    }
  // ---- at the edge: horse lines east and west, the wagons parked behind
  if (pens) for (const hand of [-1, 1]) f.plot('paddock', hand * (outer + 30), -12, 40, 70);
  for (let k = 0; k < 8 + rings * 4; k++) f.put('cart', (k - (8 + rings * 4) / 2) * 6 + (rnd() - 0.5) * 2, -12 - outer - 10 - (k % 2) * 4, 'u', { tone: tones[1], rot: f.turn + (rnd() - 0.5) * 0.4 });
  // (ways out east and west, between the rings)
  f.way([GUARD + 8, -12], [outer + 8, -12], 3, false);
  f.way([-GUARD - 8, -12], [-outer - 8, -12], 3, false);
  // ---- the faith's place, by the open ground or on the height
  hallow(45, 48, outer + 40, outer + 220);
  const rM = outer + 60;
  return { streets: w.streets, buildings: w.made, plots: w.plots, economy: HERDING, form: 'cluster', fields: { x: cx, y: cy, rM, turn: f.turn, innerM: rM }, gates: gates.length ? gates : undefined };
}

/** A small seasonal camp beyond the town. Its tents must avoid the existing
 * buildings, plots, water and the roads already laid out by the town planner. */
export function campOutside(env: VillageEnv, plan: VillagePlan) {
  const rnd = runOf(env.seed + '-outskirts');
  const work = workOf({ ...env, buildings: [...env.buildings, ...plan.buildings], roads: [...env.roads, ...plan.streets.map((s) => lineOf(s, env.scale))] }, rnd);
  work.plots.push(...plan.plots);
  // A second ward or drawn fortifications may reach past the town's usual radius.
  let edge = plan.fields.innerM ?? plan.fields.rM;
  for (const b of plan.buildings) {
    if (!isWall(b)) continue;
    const r = Math.hypot((b.x - env.centre[0]) * env.scale.mx, (b.y - env.centre[1]) * env.scale.my);
    edge = Math.max(edge, r + b.w / 2);
  }
  const distance = edge + 42;
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const centre = work.frame(env.centre, angle).at(0, distance);
    const f = work.frame(centre, SOUTH);
    for (let k = -2; k <= 2; k++) f.put(k === 0 ? 'yurt-guest' : 'yurt', 15 * Math.sin(k * 0.84), -15 * Math.cos(k * 0.84));
    if (work.made.length >= 3) {
      f.put('camp-hearth', 0, 0);
      f.put('cart', 11, 10);
      plan.buildings.push(...work.made);
      return;
    }
    work.made.length = 0;
  }
}
