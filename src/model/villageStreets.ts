import type { TownHistory } from './townHistory';
import type { Style } from './styles';
import type { Building, Scale } from './buildings';
import { nearestOnRoad, pointAlong, roadLength, type RoadLine } from './buildingRules';
import { sampleSpline } from './curves';
import type { Economy } from './economy';
import type { Plot } from './plots';
import type { Surroundings } from './site';
import type { Part, TownMarks } from './territory';

/*
 * The streets of a village, laid out by its form. Villages are not all one street with lanes:
 * how a village lies follows from its ground and from what it lives by, and nine in ten of the
 * world's villages are of a handful of forms (settlement geography names them from the German
 * lands, where they were first told apart):
 *
 *   street     a street village (Strassendorf): houses in two rows along one street; on open
 *              level ground, and along a road that is there already.
 *   cluster    a clustered village (Haufendorf): short streets running out of a middle every
 *              way, grown and not planned; the old ploughlands.
 *   green      a green village (Angerdorf): two rows facing each other across a long green
 *              with the church on it; planned villages of ploughland.
 *   row        a forest row village (Waldhufendorf): farms strung far apart along one long
 *              street through cleared forest, each with its own long strip of land behind it
 *              running back to the wood.
 *   waterside  a row along water (a lake's or the sea's shore, a river's bank): the street
 *              follows the shore at a little distance, keeping to the bank's line.
 *   banks      a village on both banks of a river, a bridge between: where one bank has not
 *              room for it, or by chance.
 *   hamlets    farmsteads apart from one another along tracks, a chapel in the midst: herding
 *              country and uplands, where each farm stands on its own ground.
 *   terraces   a mountain people's village on a hillside (the auls of Dagestan, Svaneti, the hill
 *              villages of the Himalaya): street above street along the slope, each on its own
 *              level a house's depth or two above the last, the houses close in rows so that one
 *              row looks over the roofs of the next, and a steep stepped lane up through them
 *              all. The level ground below is kept for the fields.
 *
 * (A village of another people on a hillside needs no form of its own: any street here keeps to
 * the level, running along the slope and not up it.)
 *
 * A village whose ground was drawn by hand (see model/territory.ts) takes the shape drawn, and
 * none of these forms is chosen for it: the main street of each part of its ground goes by the
 * part's middle line, from end to end, a street runs into each lobe the line passes by, lanes
 * run off them to the outline's edges where the part is broad, and a street joins each further
 * part to the chief one (see drawnStreets).
 */
export type VillageForm = 'street' | 'cluster' | 'green' | 'row' | 'waterside' | 'banks' | 'hamlets' | 'terraces';

/**
 * The forms of a town (see model/town.ts):
 *
 *   market   a market town grown about its square: four streets out of the square to the roads,
 *            lanes off them every way. Open ground.
 *   street   a market street town: the market is the high street itself, long and broad, and
 *            the town two rows along it with lanes behind. Along a road.
 *   grid     a planned town: straight streets crossing at right angles about a square, laid
 *            out by a line. Level ground.
 *   bridge   a town about a bridge: the town on one bank, a street over the river and a suburb
 *            on the other. A river that can be bridged.
 *   harbour  a harbour town: a street along the shore with warehouses on it, the town behind.
 *            A lake, the sea or a broad river.
 */
export type TownForm = 'market' | 'street' | 'grid' | 'bridge' | 'harbour';
const VILLAGE_FORMS: readonly string[] = ['street', 'cluster', 'green', 'row', 'waterside', 'banks', 'hamlets', 'terraces'];

export interface CampOptions {
  density: 'loose' | 'usual' | 'close';
  pens: boolean;
  market: boolean;
}
export const CAMP_DEFAULTS: CampOptions = { density: 'usual', pens: true, market: true };

export interface VillageEnv {
  camp?: CampOptions;
  outskirts?: boolean;
  /** Where the village is to be, in the world's cells. */
  centre: [number, number];
  scale: Scale;
  /** What the plan's chances are drawn by: the same village for the same seed. */
  seed: string;
  /** The height of the ground at a point of the world, metres. */
  groundAt(x: number, y: number): number;
  /** Whether a point of the world is water. */
  wetAt(x: number, y: number): boolean;
  /** A farm's: where its way out looks, where no road passes near it (the street of the town it belongs to). Not given: down the slope. */
  toward?: [number, number];
  /** Whether a point of the world is ground that high water covers, too low by the sea or a lake for a house (a pier, a boathouse, a quay's warehouses stand there). Not given: none is. */
  floodAt?(x: number, y: number): boolean;
  /** Whether a point of the world may be built on: it lies in the place the village is planned for. */
  inPlace(x: number, y: number): boolean;
  /** The roads and the buildings that are there already. */
  roads: RoadLine[];
  buildings: Building[];
  /** The field strips that lie there already, other settlements': a new field does not lie on them. Without it none are known. */
  fields?: Plot[];
  newId(): string;
  /** What lies about the village's site (see model/site.ts): what it lives by follows from it. Not given: a village of mixed farming. */
  about?: Surroundings;
  /** Which biome a point of the world is of, by its id: a hunter's lodge stands in the forest, a paddock on grass. Not given: anywhere will do. */
  biomeAt?(x: number, y: number): string | undefined;
  /** A town: whether it has a wall about it; not given: by chance, six towns in ten. */
  walls?: boolean;
  /** Whether a walled town has a new town, a suburb with a wall of its own joined to the town's (see model/town.ts); by chance, more often the larger the town, where it is not told. */
  newTown?: boolean;
  /** A town: how large it is (see model/town.ts); not given: a market town. */
  size?: 'town' | 'city' | 'metropolis';
  /** A town's history given it before it is built (a world's generator plans its towns with theirs, see model/worldTowns.ts): it grows by it, if it is of its size. */
  history?: TownHistory;
  /** False: a town is built alone, with no fields about it, no farmsteads, hamlets or granges (the gardens behind its houses it keeps). Not given: with them. */
  country?: boolean;
  /** The form the settlement is to have; not given: the form its ground and its living ask for. */
  form?: VillageForm | TownForm;
  /** Whose settlement it is: the people that builds it and the faith it keeps (see model/styles.ts). Not given: the common pack, as the planners lay it out. */
  style?: Style;
  /**
   * Its ground as drawn by hand (see model/territory.ts). Not given: it is laid out where the lie
   * of the land suits it, a round of fields about it. `parts`: the parts of its built ground,
   * the chief first (none: no built ground was drawn); `inPlace` already holds what is built to
   * them, and the main street of each goes by its middle line. `fields`: the outlines of its
   * fields (none: a round about it, as ever); the fields fill them, however far from the houses,
   * and lie nowhere else. `fieldsAt`: whether a point may be a field's: within the place and,
   * where outlines of fields were drawn, within one of them. A town's parts marked by hand (see
   * TownMarks): its middle is `centre`, and the town keeps its citadel, harbour and wall to the marks;
   * `place`: the place's own ground, built ground or not, where a citadel marked apart from the town stands.
   */
  drawn?: TownMarks & { parts: Part[]; fields: [number, number][][]; fieldsAt(x: number, y: number): boolean; place?(x: number, y: number): boolean };
}

/** A street of the plan: the points its line is drawn through (the world's cells), and how broad it is, metres. */
export interface PlannedStreet {
  id: string;
  points: [number, number][];
  widthM: number;
  main: boolean;
}

/** The streets of a village as laid out: its form, the street its middle is on and the stretch of it that is built along, and how far apart its houses stand. */
export interface Laid {
  form: VillageForm;
  streets: PlannedStreet[];
  main: RoadLine;
  from: number;
  to: number;
  /** How far apart a village's houses stand at most beyond the least gap, metres: each has its yard. */
  loose: number;
  /** A green village's green. */
  green?: Plot;
}

/** The main street's length each way from the middle, metres (the least, and how much more by chance); a lane's. */
const STREET_HALF_M = 110;
const STREET_MORE_M = 50;
const LANE_M = 80;
const LANE_MORE_M = 40;
/** How far apart a village's houses stand at most beyond the least gap, metres, by its form. */
const LOOSE_M: Record<VillageForm, number> = { street: 16, cluster: 12, green: 10, row: 38, waterside: 16, banks: 14, hamlets: 130, terraces: 6 };
/** A hillside steep enough for a mountain people to build in terraces: metres up per metre along. */
const TERRACED_FROM = 0.05;
/** A street is laid out in steps of this many metres; a slope steeper than this along it stops it. */
const STEP_M = 20;
const STEEP_ALONG = 0.14;
/** An existing road this near the village's middle, metres, is its main street: no other is laid. */
const ROAD_NEAR_M = 120;
/** How broad the main street and a lane are, metres. */
const MAIN_M = 5;
const LANE_WIDTH_M = 3;
/** Water this near the village's middle, metres, shapes the village; a street along water keeps this far from it. */
const WATER_NEAR_M = 260;
const WATER_KEEP_M = 62;
/** A fishing village's street keeps this far from the shore, metres: room for a row of houses and the boats' ground. */
const FISHER_KEEP_M = 42;
/** A river no broader than this, metres, may be bridged: a village may lie on both its banks. */
const BRIDGE_MOST_M = 110;

/** Which way the ground rises at a point: metres up per metre east and south (over a span of 60 m). */
export function slopeAt(env: VillageEnv, x: number, y: number): [number, number] {
  const dx = 30 / env.scale.mx;
  const dy = 30 / env.scale.my;
  return [(env.groundAt(x + dx, y) - env.groundAt(x - dx, y)) / 60, (env.groundAt(x, y + dy) - env.groundAt(x, y - dy)) / 60];
}

/** The nearest water to a point within `reach` metres: which way it lies (an angle, east and south) and how far; null: none so near. */
export function nearestWater(env: VillageEnv, x: number, y: number, reach: number): { a: number; d: number } | null {
  let best: { a: number; d: number } | null = null;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * 2 * Math.PI;
    const wet = (d: number) => env.wetAt(x + (Math.cos(a) * d) / env.scale.mx, y + (Math.sin(a) * d) / env.scale.my);
    for (let d = 8; d <= (best ? best.d + 8 : reach); d += 8)
      if (wet(d)) {
        // (to the metre: the shore lies within the last step. Told by the step, the way to water near at hand is out by
        // a twelfth of a turn, and a street laid along the shore by it walks into the water)
        let near = d;
        while (near > 1 && wet(near - 1)) near--;
        if (!best || near < best.d) best = { a, d: near };
        break;
      }
  }
  return best;
}

/** Dry ground narrower than this, metres, is not the far shore of water: a rock or an islet off the shore (the shore's fretting stands such off every coast). */
const ISLET_M = 24;

/** How broad the water is, metres, that begins `d` metres from a point the way of `a`: to where the ground is dry again, for more than an islet (`most`: or broader). */
export function breadth(env: VillageEnv, x: number, y: number, a: number, d: number, most: number): number {
  let dry = 0;
  for (let w = 8; w <= most + ISLET_M; w += 8) {
    if (env.wetAt(x + (Math.cos(a) * (d + w)) / env.scale.mx, y + (Math.sin(a) * (d + w)) / env.scale.my)) dry = 0;
    else if ((dry += 8) >= ISLET_M || w > most) return w - dry + 8;
  }
  return Infinity;
}

/**
 * A street laid out from a point in a direction (a unit vector, east and south), `length` metres
 * at most, in steps: it bends a little by chance, turns to run along the slope where the ground
 * is not level, and stops before water, before the place's edge, and before ground too steep to
 * go on along. `keep`: it follows water that is near, keeping this many metres off it. `stop`:
 * whether it ends at a point it has come to, having gone so many metres (it has met another
 * street there: the point is its last). `straight`: it neither bends by chance nor turns along
 * the slope (a planned town's street, laid out by a line). Returns the points passed (the first:
 * the start).
 */
export function layOut(env: VillageEnv, from: [number, number], dir: [number, number], length: number, rnd: () => number, keep = 0, stop?: (x: number, y: number, gone: number) => boolean, straight = false): [number, number][] {
  const pts: [number, number][] = [from];
  let [x, y] = from;
  let heading = Math.atan2(dir[1], dir[0]);
  const towards = (want: number, share: number) => {
    if (Math.cos(want - heading) < 0) want += Math.PI;
    heading += Math.atan2(Math.sin(want - heading), Math.cos(want - heading)) * share;
  };
  for (let gone = 0; gone < length; gone += STEP_M) {
    if (!straight) heading += (rnd() - 0.5) * 0.3;
    const water = keep ? nearestWater(env, x, y, keep + 140) : null;
    if (water) {
      // (along the shore: across the way the water lies, of the two ways the one nearer the way it is going; and turned
      // towards the water or from it by as much as it is farther off or nearer than it is to keep)
      let along = water.a + Math.PI / 2;
      if (Math.cos(along - heading) < 0) along += Math.PI;
      const toWater = Math.sign(Math.atan2(Math.sin(water.a - along), Math.cos(water.a - along)));
      const want = along + toWater * Math.atan2(water.d - keep, 40);
      heading += Math.atan2(Math.sin(want - heading), Math.cos(want - heading)) * 0.8;
    } else if (!straight) {
      // (along the slope: the way across the rise nearest the way it is going)
      const [gx, gy] = slopeAt(env, x, y);
      const g = Math.hypot(gx, gy);
      if (g > 0.03) towards(Math.atan2(gx, -gy), Math.min(1, g / 0.12) * 0.6);
    }
    const nx = x + (Math.cos(heading) * STEP_M) / env.scale.mx;
    const ny = y + (Math.sin(heading) * STEP_M) / env.scale.my;
    if (!env.inPlace(nx, ny) || env.wetAt(nx, ny)) break;
    if (Math.abs(env.groundAt(nx, ny) - env.groundAt(x, y)) / STEP_M > STEEP_ALONG) break;
    x = nx;
    y = ny;
    pts.push([x, y]);
    if (stop?.(x, y, gone + STEP_M)) break;
  }
  return pts;
}

/** A straight street's line has a point every so far along it, metres. */
const STRAIGHT_STEP_M = 4;

/**
 * A street's line as buildings see it: the smooth curve through its points, half its breadth. A street of two points,
 * laid by a line, has its points all along it as a curved one has (the curve of two points is its two ends): what asks
 * which street runs by a point, or where a street goes through a wall, asks of its points.
 */
export function lineOf(st: PlannedStreet, s: Scale): RoadLine {
  if (st.points.length === 2) {
    const [a, b] = st.points;
    const steps = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * s.mx, (b[1] - a[1]) * s.my) / STRAIGHT_STEP_M));
    const pts = Array.from({ length: steps + 1 }, (_, i): [number, number] => [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
    return { id: st.id, pts, halfM: st.widthM / 2 };
  }
  return { id: st.id, pts: sampleSpline(st.points, 2.5 * s.my) as [number, number][], halfM: st.widthM / 2 };
}

/** Every other point of a walk: the line through them is smooth. */
export const thin = (walk: [number, number][]): [number, number][] => walk.filter((_, i) => i % 2 === 0 || i === walk.length - 1);

/** A street laid out both ways from a point, `half` metres each way; null: there was no room for it. */
function through(env: VillageEnv, at: [number, number], dir: [number, number], half: number, rnd: () => number, main: boolean, keep = 0): PlannedStreet | null {
  const one = layOut(env, at, dir, half, rnd, keep);
  const other = layOut(env, at, [-dir[0], -dir[1]], half, rnd, keep);
  const walk = [...other.slice(1).reverse(), ...one];
  if (walk.length < 4) return null;
  return { id: env.newId(), points: thin(walk), widthM: main ? MAIN_M : LANE_WIDTH_M, main };
}

/** Lanes off a street's built stretch: so many, to this side and that by turns (`side`: or to one side alone), each of some length. */
function lanesOff(env: VillageEnv, main: RoadLine, from: number, to: number, count: number, length: () => number, rnd: () => number, side?: (at: { x: number; y: number; tx: number; ty: number }) => 1 | -1): PlannedStreet[] {
  const out: PlannedStreet[] = [];
  for (let i = 0; i < count; i++) {
    const at = pointAlong(main, env.scale, from + ((to - from) * (i + 0.6 + 0.3 * rnd())) / (count + 0.5));
    if (!at) continue;
    const to1 = side ? side(at) : i % 2 === 0 ? 1 : -1;
    // (across the street, leaning a little)
    const across = Math.atan2(at.tx * to1, -at.ty * to1) + (rnd() - 0.5) * 0.5;
    const pts = layOut(env, [at.x, at.y], [Math.cos(across), Math.sin(across)], length(), rnd);
    if (pts.length < 3) continue;
    out.push({ id: env.newId(), points: thin(pts), widthM: LANE_WIDTH_M, main: false });
  }
  return out;
}

/** A lane of a drawn village leaves its street every so many metres; a part narrower than this from its middle line to its edge, metres, has no lanes: a row of houses each side fills it. */
const DRAWN_LANE_EVERY_M = 85;
const DRAWN_LANES_FROM_M = 58;
/** A further part of a drawn village is joined to the chief one by a street where they lie no farther apart than this, metres. */
const DRAWN_JOIN_M = 450;

/**
 * The streets of a village whose ground was drawn (see the file's head): for each part its
 * street along the middle line (a part too small to have such a line: a street through its
 * heart, as long as it has room for), lanes off it to the edges of a broad part, and a street
 * from each further part to the nearest street of the chief one, over water by a bridge.
 * `main`: the chief part's street. Null: the chief part has no room for a street.
 */
function drawnStreets(env: VillageEnv, parts: Part[], half: number, rnd: () => number): { streets: PlannedStreet[]; main: RoadLine } | null {
  const s = env.scale;
  const streets: PlannedStreet[] = [];
  let main: RoadLine | null = null;
  /** The points of the chief part's streets: a further part is joined to the nearest of them. */
  const chief: [number, number][] = [];
  for (const [k, part] of parts.entries()) {
    const any = rnd() * Math.PI;
    const street: PlannedStreet | null = part.spine.length > 2 && part.lengthM >= 60 ? { id: env.newId(), points: part.spine, widthM: k ? LANE_WIDTH_M + 1 : MAIN_M, main: true } : through(env, part.heart, [Math.cos(any), Math.sin(any)], half, rnd, true);
    if (!street) {
      if (!k) return null;
      continue;
    }
    const line = lineOf(street, s);
    const own = [street];
    // (a street into each lobe of the outline the first passes by: along the lobe's own middle line)
    const lobes = part.spine.length > 2 ? part.branches.map((points): PlannedStreet => ({ id: env.newId(), points, widthM: LANE_WIDTH_M + 1, main: false })) : [];
    own.push(...lobes);
    // (lanes to the edges, off each of them: each as long as the part is broad, and it ends where the outline does)
    if (part.halfM >= DRAWN_LANES_FROM_M)
      for (const st of [street, ...lobes]) {
        const of = st === street ? line : lineOf(st, s);
        const span = roadLength(of, s);
        own.push(...lanesOff(env, of, 0, span, Math.max(1, Math.min(40, Math.round(span / DRAWN_LANE_EVERY_M))), () => part.halfM * 2.2, rnd));
      }
    if (!k) {
      main = line;
      for (const st of own) chief.push(...lineOf(st, s).pts);
    } else {
      // ---- joined to the chief part: by the shortest way from its street to a street there
      let join: { from: [number, number]; to: [number, number]; d: number } | null = null;
      for (const p of line.pts)
        for (const q of chief) {
          const d = Math.hypot((p[0] - q[0]) * s.mx, (p[1] - q[1]) * s.my);
          if (d <= DRAWN_JOIN_M && (!join || d < join.d)) join = { from: q, to: p, d };
        }
      if (join && join.d > 8) own.push({ id: env.newId(), points: [join.from, [(join.from[0] + join.to[0]) / 2, (join.from[1] + join.to[1]) / 2], join.to], widthM: LANE_WIDTH_M + 1, main: true });
    }
    streets.push(...own);
  }
  return main && { streets, main };
}

/** The form a village's ground and its living ask for (see the file's head). */
function formFor(env: VillageEnv, eco: Economy, rnd: () => number, water: { a: number; d: number; broad: number } | null, byRoad: boolean): VillageForm {
  const chance = rnd();
  if (byRoad) return 'street';
  // (highlanders build up the hillside, street above street)
  if (env.style?.culture === 'highland' && Math.hypot(...slopeAt(env, ...env.centre)) >= TERRACED_FROM) return 'terraces';
  if (water) {
    if (water.broad <= BRIDGE_MOST_M) {
      // (how much room this bank has, going back from the water: little, and the village takes both)
      const [cx, cy] = env.centre;
      let room = 0;
      for (let d = 20; d <= 300; d += 20) {
        const x = cx - (Math.cos(water.a) * d) / env.scale.mx;
        const y = cy - (Math.sin(water.a) * d) / env.scale.my;
        if (!env.inPlace(x, y) || env.wetAt(x, y) || Math.abs(env.groundAt(x, y) - env.groundAt(cx, cy)) / d > 0.14) break;
        room = d;
      }
      if (room + water.d < 190 || chance < 0.3) return 'banks';
    }
    return 'waterside';
  }
  if (eco.forest >= 0.6) return chance < 0.7 ? 'row' : 'street';
  if (eco.herds >= 0.7) return chance < 0.6 ? 'hamlets' : 'street';
  if (eco.arable >= 0.5 && (env.about?.slope ?? 0) < 0.04 && chance < 0.3) return 'green';
  return chance < 0.6 ? 'street' : 'cluster';
}

/** A village's streets laid out about its middle, by its form (see the file's head). Null: there is no room for a street there. */
export function layStreets(env: VillageEnv, eco: Economy, rnd: () => number): Laid | null {
  const s = env.scale;
  const [cx, cy] = env.centre;
  const half = STREET_HALF_M + rnd() * STREET_MORE_M;
  // ---- a road that is there already, near the middle, is the main street
  let nearest: { road: RoadLine; d: number; along: number } | null = null;
  for (const road of env.roads) {
    const n = nearestOnRoad(road, s, cx, cy, ROAD_NEAR_M);
    if (n && n.d <= ROAD_NEAR_M && (!nearest || n.d < nearest.d)) nearest = { road, d: n.d, along: n.along };
  }
  const w = nearestWater(env, cx, cy, WATER_NEAR_M);
  const water = w ? { ...w, broad: breadth(env, cx, cy, w.a, w.d, 240) } : null;
  let form: VillageForm = (env.form && VILLAGE_FORMS.includes(env.form) ? (env.form as VillageForm) : null) ?? formFor(env, eco, rnd, water, !!nearest);
  if ((form === 'waterside' || form === 'banks') && !water) form = 'street';
  const lane = () => LANE_M + rnd() * LANE_MORE_M;
  const done = (streets: PlannedStreet[], main: RoadLine, from: number, to: number, green?: Plot): Laid | null => (to - from < 80 ? null : { form, streets, main, from, to, loose: LOOSE_M[form], green });
  // ---- its ground was drawn: the streets go by the drawn outlines, whatever form the land would ask for
  if (env.drawn?.parts.length) {
    form = 'street';
    const drawn = drawnStreets(env, env.drawn.parts, half, rnd);
    return drawn && done(drawn.streets, drawn.main, 0, roadLength(drawn.main, s));
  }
  if (nearest && form === 'street') {
    const main = nearest.road;
    const from = Math.max(0, nearest.along - half);
    const to = Math.min(roadLength(main, s), nearest.along + half);
    if (to - from < 80) return null;
    return done(lanesOff(env, main, from, to, to - from > 270 ? 3 : 2, lane, rnd), main, from, to);
  }
  // (along the slope where the ground is not level; any way where it is)
  const [gx, gy] = slopeAt(env, cx, cy);
  const any = rnd() * Math.PI;
  const level: [number, number] = Math.hypot(gx, gy) > 0.02 ? [-gy / Math.hypot(gx, gy), gx / Math.hypot(gx, gy)] : [Math.cos(any), Math.sin(any)];

  if ((form === 'waterside' || form === 'banks') && water) {
    // ---- along the water: the street begins a little back from the bank, down from the middle if the middle is far, and follows the shore
    // (a village that lives by still water at its door stands close on it, its houses' backs to the shore)
    const keep = eco.fishing >= 1 && water.broad > BRIDGE_MOST_M ? FISHER_KEEP_M : WATER_KEEP_M;
    let at: [number, number] = [cx, cy];
    for (let d = STEP_M; water.d - d >= keep; d += STEP_M) {
      const x = cx + (Math.cos(water.a) * d) / s.mx;
      const y = cy + (Math.sin(water.a) * d) / s.my;
      if (!env.inPlace(x, y) || env.wetAt(x, y) || Math.abs(env.groundAt(x, y) - env.groundAt(...at)) / STEP_M > STEEP_ALONG) break;
      at = [x, y];
    }
    const along: [number, number] = [-Math.sin(water.a), Math.cos(water.a)];
    const street = through(env, at, along, half, rnd, true, keep);
    if (!street) return null;
    const main = lineOf(street, s);
    const to = roadLength(main, s);
    const streets = [street];
    // (lanes go inland: away from the water)
    const inland = (p: { x: number; y: number; tx: number; ty: number }): 1 | -1 => (p.tx * Math.cos(water.a) * -1 + -p.ty * Math.sin(water.a) * -1 > 0 ? 1 : -1);
    if (form === 'banks') {
      // ---- over the river: a street from this bank's to the far bank and on, the bridge in its midst, and a street along the far bank
      const here = nearestWater(env, at[0], at[1], WATER_NEAR_M) ?? { a: water.a, d: Math.max(8, water.d) };
      const broad = breadth(env, at[0], at[1], here.a, here.d, 240);
      const far = here.d + broad + WATER_KEEP_M;
      const over: [number, number] = [at[0] + (Math.cos(here.a) * far) / s.mx, at[1] + (Math.sin(here.a) * far) / s.my];
      if (broad <= BRIDGE_MOST_M && env.inPlace(...over) && !env.wetAt(...over)) {
        const beyond = through(env, over, [-Math.sin(here.a), Math.cos(here.a)], half * 0.75, rnd, true, WATER_KEEP_M);
        if (beyond) {
          const mid: [number, number] = [(at[0] + over[0]) / 2, (at[1] + over[1]) / 2];
          streets.push({ id: env.newId(), points: [at, mid, over], widthM: MAIN_M, main: true }, beyond);
          streets.push(...lanesOff(env, lineOf(beyond, s), 0, roadLength(lineOf(beyond, s), s), 1, lane, rnd, (p) => (inland(p) === 1 ? -1 : 1)));
        }
      }
      if (streets.length === 1) form = 'waterside';
    }
    streets.push(...lanesOff(env, main, 0, to, form === 'banks' ? 1 : 2, lane, rnd, inland));
    return done(streets, main, 0, to);
  }

  if (form === 'green') {
    // ---- two rows across a long green: a street down each side of it, meeting at its ends
    const axis = through(env, [cx, cy], level, half, rnd, true);
    if (!axis) return null;
    const line = lineOf(axis, s);
    const len = roadLength(line, s);
    const sides: [number, number][][] = [[], []];
    for (let d = 0; d <= len; d += 16) {
      const p = pointAlong(line, s, d);
      if (!p) continue;
      // (apart by the green's breadth in the middle, together at the ends)
      const off = 4 + 20 * Math.sin((Math.PI * d) / len);
      sides[0].push([p.x - (p.ty * off) / s.mx, p.y + (p.tx * off) / s.my]);
      sides[1].push([p.x + (p.ty * off) / s.mx, p.y - (p.tx * off) / s.my]);
    }
    if (sides[0].length < 4) return null;
    const streets = sides.map((points, i): PlannedStreet => ({ id: env.newId(), points, widthM: i ? LANE_WIDTH_M + 1 : MAIN_M, main: i === 0 }));
    const at = pointAlong(line, s, len / 2)!;
    const green: Plot = { id: env.newId(), x: at.x, y: at.y, w: len * 0.66, d: 30, rot: Math.atan2(at.ty, at.tx), use: 'green' };
    const main = lineOf(streets[0], s);
    return done(streets, main, 0, roadLength(main, s), green);
  }

  if (form === 'terraces') {
    // ---- street above street along the slope, the middle one the main; a stepped lane straight up through them
    const street = through(env, [cx, cy], level, half * 0.9, rnd, true);
    if (!street) return null;
    const main = lineOf(street, s);
    const streets = [street];
    // (up the slope: across the level way)
    const up: [number, number] = [-level[1], level[0]];
    const ends: [number, number][] = [[cx, cy], [cx, cy]];
    for (const [side, hand] of [1, -1].entries()) {
      const levels = 1 + Math.floor(rnd() * 2);
      let off = 0;
      for (let k = 1; k <= levels; k++) {
        off += 25 + rnd() * 8;
        const at: [number, number] = [cx + (hand * up[0] * off) / s.mx, cy + (hand * up[1] * off) / s.my];
        if (!env.inPlace(...at) || env.wetAt(...at)) break;
        const terrace = through(env, at, level, half * (0.85 - 0.14 * k), rnd, false);
        if (!terrace) break;
        streets.push(terrace);
        ends[side] = at;
      }
    }
    if (streets.length > 1) streets.push({ id: env.newId(), points: [ends[1], [cx, cy], ends[0]], widthM: 2, main: false });
    return done(streets, main, 0, roadLength(main, s));
  }

  // ---- one street through the middle; lanes off it by the form
  const reach = form === 'row' ? half * 1.7 : form === 'cluster' ? half * 0.6 : form === 'hamlets' ? half * 0.45 : half;
  const street = through(env, [cx, cy], level, reach, rnd, true);
  if (!street) return null;
  const main = lineOf(street, s);
  const to = roadLength(main, s);
  const streets = [street];
  if (form === 'cluster') streets.push(...lanesOff(env, main, 0, to, 4 + Math.floor(rnd() * 2), () => 70 + rnd() * 70, rnd));
  else if (form === 'hamlets') streets.push(...lanesOff(env, main, 0, to, 4, () => 170 + rnd() * 130, rnd));
  else if (form === 'street') streets.push(...lanesOff(env, main, 0, to, to > 270 ? 3 : 2, lane, rnd));
  return done(streets, main, 0, to);
}
