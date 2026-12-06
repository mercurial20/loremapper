import { kindOf, type Building, type BuildingShape, type RoofCover, type Scale } from './buildings';
import { inWater, nearestOnRoad, overlaps, type RoadLine } from './buildingRules';
import { pick, type Economy } from './economy';
import { planOf, type Plot } from './plots';
import type { VillageEnv } from './villageStreets';

/*
 * What villages and towns are made of alike: the ground behind a house, where its plot lies; and
 * what a settlement lives by, built about it where each thing belongs (hunters' lodges at the
 * forest's edge, paddocks on the open ground, a windmill on the height, boathouses on the shore).
 */

/**
 * The ground behind a house: which street it stands by, which way is away from that street (a
 * vector of `len` metres, east and south), the street's turn there, how much of the street the
 * house takes with a little to each side, and how far back the house itself reaches. Null: there
 * is no street by it.
 */
export function behind(b: Building, roads: RoadLine[], s: Scale): { line: RoadLine; ox: number; oy: number; len: number; rot: number; front: number; back: number } | null {
  let near: { line: RoadLine; n: NonNullable<ReturnType<typeof nearestOnRoad>> } | null = null;
  for (const line of roads) {
    // (only a street nearer than the nearest found is of use)
    const n = nearestOnRoad(line, s, b.x, b.y, near?.n.d);
    if (n && (!near || n.d < near.n.d)) near = { line, n };
  }
  if (!near) return null;
  // (away from the street: from the nearest point of its line to the house)
  const ox = (b.x - near.n.x) * s.mx;
  const oy = (b.y - near.n.y) * s.my;
  const len = Math.hypot(ox, oy) || 1;
  const rot = Math.atan2(near.n.ty, near.n.tx);
  // (how much of the street the house takes, and how far back it reaches: by which way it is turned)
  const along = Math.abs(Math.cos(b.rot - rot)) > 0.7;
  return { line: near.line, ox, oy, len, rot, front: (along ? b.w : b.d) + 4, back: (along ? b.d : b.w) / 2 };
}

/** What `trades` builds for and with: the settlement as planned so far (its buildings and plots are added to), what it lives by, and how far its houses reach from its middle, metres. */
export interface TradesOf {
  env: VillageEnv;
  eco: Economy;
  rnd: () => number;
  made: Building[];
  plots: Plot[];
  /** Whether a building may stand as it is. */
  free(b: Building): boolean;
  /** The settlement's roofing and its chief tone: what its trades' buildings are roofed with. */
  cover: RoofCover;
  tone: number;
  reach: number;
}

/** What a settlement lives by, beside its houses: built about it where each belongs (see model/economy.ts). */
export function trades(ctx: TradesOf): void {
  const { env, eco, rnd, made, plots, free, cover, tone } = ctx;
  const s = env.scale;
  const [cx, cy] = env.centre;
  const reachOut = ctx.reach;
  const clearOf = (b: Building, gap = 3) => free(b) && !plots.some((o) => overlaps(b, planOf(o), s, gap));
  /** A place for a building about the village: between two distances of its middle, where `where` says, the nearest ring first and round each ring from a turn of its own. */
  const about = (shape: BuildingShape, r0: number, r1: number, where: (x: number, y: number) => boolean, face?: (a: number) => number): Building | null => {
    const turn = rnd() * 2 * Math.PI;
    for (let r = r0; r <= r1; r += 18)
      for (let k = 0; k < 20; k++) {
        const a = turn + (k / 20) * 2 * Math.PI;
        const x = cx + (Math.cos(a) * r) / s.mx;
        const y = cy + (Math.sin(a) * r) / s.my;
        if (!where(x, y)) continue;
        const b: Building = { id: env.newId(), x, y, ...shape, rot: face ? face(a) : rnd() * Math.PI };
        if (clearOf(b)) return b;
      }
    return null;
  };
  const inBiome = (...ids: string[]) => (x: number, y: number) => !env.biomeAt || ids.includes(env.biomeAt(x, y) ?? '');
  const kind = (id: string): BuildingShape => ({ ...kindOf(id)!.shape, kind: id, cover, tone: tone });
  if (eco.forest >= 0.3) {
    // (hunters' lodges at the forest's edge, each with its smokehouse; charcoal burnt out in the wood)
    for (let i = 0; i < 1 + Math.round(2 * eco.forest); i++) {
      const lodge = about(kind('lodge'), reachOut + 25, reachOut + 150, inBiome('forest'));
      if (!lodge) break;
      made.push(lodge);
      const smoke: Building = { id: env.newId(), ...kind('smokehouse'), x: lodge.x + (11 * Math.cos(lodge.rot)) / s.mx, y: lodge.y + (11 * Math.sin(lodge.rot)) / s.my, rot: lodge.rot };
      if (i === 0 && clearOf(smoke)) made.push(smoke);
    }
    for (let i = 0; i < Math.round(2 * eco.forest); i++) {
      const kiln = about({ ...kind('kiln'), cover: 'turf' }, reachOut + 110, reachOut + 330, inBiome('forest'));
      if (kiln) made.push(kiln);
    }
  }
  if (eco.herds >= 0.45) {
    // (paddocks for the herds on the open ground by the village, a byre beside each)
    for (let i = 0; i < 1 + Math.round(2 * eco.herds); i++) {
      const lot = about({ w: 46, d: 32, rot: 0, storeys: 1, roof: 'flat', cover: 'turf' }, reachOut + 30, reachOut + 140, inBiome('steppe', 'grass', 'farm'));
      if (!lot) break;
      plots.push({ id: lot.id, x: lot.x, y: lot.y, w: lot.w, d: lot.d, rot: lot.rot, use: 'paddock' });
      const byre: Building = { id: env.newId(), ...kind('byre'), x: lot.x - (21 * Math.sin(lot.rot)) / s.mx, y: lot.y + (21 * Math.cos(lot.rot)) / s.my, rot: lot.rot };
      if (clearOf(byre, 1)) made.push(byre);
    }
  }
  if (eco.arable >= 0.6) {
    const granary = about(kind('granary'), 25, 90, () => true);
    if (granary) made.push(granary);
  }
  // (a well in the middle of the village, by its church)
  const well = about(kind('well'), 8, 60, () => true);
  if (well) made.push(well);
  if (eco.arable >= 0.5 && !made.some((b) => b.kind === 'mill')) {
    // (no water to turn a wheel: a windmill, on the highest ground by the village)
    let best: Building | null = null;
    for (let i = 0; i < 6; i++) {
      const b = about(kind('windmill'), reachOut + 30, reachOut + 240, () => true);
      if (b && (!best || env.groundAt(b.x, b.y) > env.groundAt(best.x, best.y))) best = b;
    }
    if (best) made.push(best);
  }
  if (eco.fishing > 0) {
    // (by the water: boathouses end on to the shore, a jetty out from each, the nets on racks beside)
    let placed = 0;
    // (the shore is looked for closely, every few metres out and every five degrees round: by a town the shore at hand is
    // built up, and a boathouse stands where there is still room, which a coarser search stepped over)
    shore: for (let r = 30; r <= 720 && placed < 1 + Math.round(3 * eco.fishing); r += 8)
      for (let k = 0; k < 72; k++) {
        const a = (k / 72) * 2 * Math.PI;
        const at = (m: number): [number, number] => [cx + (Math.cos(a) * m) / s.mx, cy + (Math.sin(a) * m) / s.my];
        if (env.wetAt(...at(r)) || !env.wetAt(...at(r + 9)) || !env.wetAt(...at(r + 24))) continue;
        const boat: Building = { id: env.newId(), ...kind('boathouse'), x: at(r - 2)[0], y: at(r - 2)[1], rot: a };
        if (!clearOf(boat) || made.some((o) => o.kind === 'boathouse' && Math.hypot((o.x - boat.x) * s.mx, (o.y - boat.y) * s.my) < 28)) continue;
        made.push(boat);
        // (the water begins somewhere within those nine metres: the jetty starts on the land and runs out)
        plots.push({ id: env.newId(), x: at(r + 13)[0], y: at(r + 13)[1], w: 20, d: 2.6, rot: a, use: 'jetty' });
        const racks: Plot = { id: env.newId(), x: at(r - 2)[0] - (10 * Math.sin(a)) / s.mx, y: at(r - 2)[1] + (10 * Math.cos(a)) / s.my, w: 12, d: 9, rot: a, use: 'racks' };
        if (!inWater(planOf(racks), s, env.wetAt) && !made.some((o) => overlaps(planOf(racks), o, s, 1)) && !plots.some((o) => overlaps(planOf(racks), planOf(o), s, 1))) plots.push(racks);
        if (++placed >= 1 + Math.round(3 * eco.fishing)) break shore;
      }
  }
}

/** A settlement's plain houses are not one house many times: each takes one of several plans, by its size and by chance, and some plain ones a hipped roof. */
export function varyHouses(made: Building[], rnd: () => number): void {
  for (const b of made) {
    if (b.kind) continue;
    const long = Math.max(b.w, b.d);
    const plan = pick<string | null>([[null, 0.38], ['house-wing', 0.16], ['house-outshot', 0.16], ['house-porch', 0.1], ['house-two', long >= 9.4 ? 0.14 : 0], ['house-cross', long >= 10.4 ? 0.1 : 0]], rnd());
    // (the plans are drawn along the building's length: a house standing gable to the road keeps its own)
    if (plan && b.w >= b.d) b.kind = plan;
    else {
      if (rnd() < 0.3) b.roof = 'hip';
      // (an old house here and there stands out of true)
      if (rnd() < 0.1) b.figure = 'skew';
    }
  }
}
