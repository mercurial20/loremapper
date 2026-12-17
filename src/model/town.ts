import { COVER_TONES, groundUnder, kindOf, type Building, type BuildingShape, type RoofCover } from './buildings';
import { flooded, inWater, Near, nearestOnRoad, onRoad, overlaps, pointAlong, roadLength, roadsNear, rowAlong, runOf, settleBeside, type RoadLine } from './buildingRules';
import { WALL_PIECE_M, WALL_SHORTEST_M } from './walls';
import { economyOf, fieldsReach, MIXED, pick, plotChances } from './economy';
import { planOf, type Plot, type PlotUse } from './plots';
import { behind, trades, varyHouses } from './settlementParts';
import { headOf, isTemple, kindIn } from './styles';
import { TOWN_TILLED, VILLAGE_HOUSE, type VillagePlan } from './village';
import { breadth, layOut, lineOf, nearestWater, slopeAt, thin, type PlannedStreet, type TownForm, type VillageEnv } from './villageStreets';
import { DRAWN_ACROSS_M, type Part } from './territory';
import { historyOf, withoutHarbour, type Growers } from './townHistory';

/*
 * A town, planned: a small market town of a few hundred buildings, the kind there was every ten
 * kilometres or so, a day's walk there and back for the villages about it. In its middle a
 * market square, paved, with the market hall and the well on it, and by it the church, the town
 * hall and the inns; out of the square the streets that lead to the roads, lanes off them and
 * lanes off the lanes, each ending where it meets another. About the square the houses stand
 * wall to wall, two and three storeys, on narrow plots with a yard behind; farther out they are
 * lower and stand a little apart; at the town's edge they are a village's, each in its garden.
 * What the town lives by is built about it as about a village (settlementParts.ts), and its
 * fields lie round it. A plan only, as a village's is (model/village.ts): what is made of it is
 * the editor's.
 *
 * A town whose ground was drawn by hand (see model/territory.ts) keeps to the outlines drawn and
 * is as large as they are: its high street goes by the middle line of the chief part of its
 * ground, both ways from the square, so a town drawn long by a winding river lies along it; each
 * further part has a street by its own middle line, joined to the chief part's streets; a lobe
 * of a part that its middle line passes by has a street of its own; and
 * lanes, houses and the wall end at the outline as they end at water.
 *
 * Sizes are a real small town's: a square of a quarter of a hectare, plots some 7 m broad on the
 * street and 20 to 35 m deep in the middle, 30 to 50 houses to the hectare there.
 */

/**
 * How large a town is. A market town of some 400 buildings, a quarter of a kilometre from its
 * middle to its wall; a city of about a thousand, with parish churches of its own beside the
 * great one, six streets out of its square; a great city of two thousand and more, eight streets
 * out and half a dozen parishes. Each: how far from the middle the houses stand wall to wall
 * and how far they are a town's at all, metres (beyond, a village's: its suburbs); how many
 * streets leave its square; how many parishes it has beside the middle one; how many of each of
 * its great buildings (barracks, stables, a monastery, a hospital); how far its fields may
 * reach, metres; how many walls it has (a great city two: the old town's within the city's);
 * how many of its houses have the backs of their plots built on (a workshop, a store, a back
 * house, a paved yard between: the share in its middle, farther out, and in its suburbs: the
 * larger the town the dearer its ground, and what was garden is built over, as towns were
 * through the centuries, which Conzen called the burgage cycle); and how many of the rest, out
 * of the middle, keep a garden and not a yard; and how far from its middle streets run round
 * it, from one street out of the square to the next, as shares of its reach.
 */
export type TownSize = 'town' | 'city' | 'metropolis';
const SIZES: Record<TownSize, { core: number; town: number; arms: number; parishes: number; great: number; square: number; fieldsM: number; filled: [number, number, number]; gardens: number; rounds: number[] }> = {
  town: { core: 105, town: 215, arms: 4, parishes: 0, great: 1, square: 1, fieldsM: 1100, filled: [0.4, 0.12, 0], gardens: 0.45, rounds: [0.64] },
  city: { core: 155, town: 335, arms: 6, parishes: 3, great: 2, square: 1.3, fieldsM: 1450, filled: [0.8, 0.45, 0.05], gardens: 0.15, rounds: [0.42, 0.76] },
  metropolis: { core: 210, town: 470, arms: 8, parishes: 6, great: 4, square: 1.6, fieldsM: 2000, filled: [0.95, 0.65, 0.12], gardens: 0.05, rounds: [0.3, 0.5, 0.8] },
};
/** How deep the plot behind a house is where its back is built on, metres, by how far out it stands: short, for the ground is dear. */
const FILLED_DEPTHS = [[20, 14, 10], [26, 18, 12], [34, 24]];
/** How broad a street out of the square and a lane are, metres. */
const STREET_M = 6;
const LANE_M = 3.5;
/** A road that is there already this near the middle, metres, sets the way the town lies: its high street runs along it. */
const ROAD_NEAR_M = 220;
/** Water this near the middle, metres, shapes the town; a river no broader than the second may be bridged; a street along the shore keeps this far from it. */
const WATER_NEAR_M = 420;
/** How many of a walled town's gates have a suburb before them; and how far a town's suburb reaches past the wall, metres, the least and the most (a larger town's: farther, as it is larger). */
/** A water mill stands by water no broader than this, metres (as a village's: see village.ts). */
const MILL_WATER_MOST_M = 120;
/**
 * How likely a walled town is to have a new town, a suburb walled in its turn, by its size; how far past the old wall
 * the new town's street goes, metres, the least and the most (a larger town's: farther); and no nearer its middle than
 * this may its wall stand.
 */
const NEW_TOWN_CHANCE: Record<TownSize, number> = { town: 0.35, city: 0.6, metropolis: 0.7 };
const NEW_TOWN_M: [number, number] = [210, 300];
const NEW_TOWN_LEAST_M = 55;
/** The new town's street goes on this far past the new town's own wall, metres: through a gate. */
const NEW_TOWN_GATE_M = 45;
const SUBURB_CHANCE = 0.6;
/** A town that grew fast into its stage walled this much of the way from its old core to its edge before it outgrew its wall; and how likely each of its gates then has a suburb before it. */
const OUTGROWN = 0.45;
const OUTGROWN_SUBURB_CHANCE = 0.9;
const SUBURB_M: [number, number] = [110, 280];
/** A suburb of so many houses has a chapel of its own; and its inn stands within so many metres of the gate. */
const SUBURB_CHAPEL_FROM = 22;
const SUBURB_INN_M = 90;
const BRIDGE_MOST_M = 110;
/**
 * A city bridged broader water, and a great city broader still, metres, and lay on both its banks: the bridges of a
 * city's river were its pride, built over a lifetime (Prague's Charles Bridge over the Vltava, 300 m of it at the river,
 * Old London Bridge's 270 m, Regensburg's Stone Bridge, Florence's four), and the town across the bridge was a quarter of
 * its own (Prague's Lesser Town, Cologne's Deutz, Buda and Pest, Florence's Oltrarno). How likely a city by such water
 * spans it, rather than keeping to its own bank with a harbour.
 */
const BRIDGE_GREAT_M: Record<TownSize, number> = { town: BRIDGE_MOST_M, city: 260, metropolis: 360 };
const SPAN_CHANCE = 0.65;
const QUAY_KEEP_M = 22;
/** A town whose ground was drawn is by the water where its ground comes within this of broad water, metres, wherever its middle is. */
const DRAWN_SHORE_M = 60;
/**
 * A harbour as large as its town: how much more of its quays is harbour than a market town's (its wharf, piers and warehouses),
 * how many shipwrights' yards it has, and how many moles: a long pier of stone out into the water, sheltering the harbour from
 * the sea (Genoa's Molo Vecchio, the moles of Marseille and of Constantinople's harbours). A market town by the sea had a quay and
 * a few piers; a great port a waterfront of a kilometre and more, its ships moored along it by the score.
 */
const PORT: Record<TownSize, { stretch: number; yards: number; moles: number }> = { town: { stretch: 1, yards: 1, moles: 0 }, city: { stretch: 1.7, yards: 2, moles: 1 }, metropolis: { stretch: 2.8, yards: 2, moles: 2 } };
/** A mole is so long, metres, the least and the most, and so broad; it is built only where the water is broader than the last. */
const MOLE_M: [number, number] = [90, 160];
const MOLE_BROAD_M = 9;
const MOLE_WATER_M = 300;
/** A harbour town's square stands this far back from the shore, metres (times the square's size): a block of houses between it and the quay. */
const HARBOUR_BACK_M = 80;
const TOWN_FORMS: readonly string[] = ['market', 'street', 'grid', 'bridge', 'harbour'];
/** A city's quarters, round its middle by turns: where its merchants live, where its crafts are worked, where its poor are housed. */
const QUARTERS = ['merchant', 'craft', 'poor', 'craft', 'merchant'] as const;
/** A town's wall: how far from the middle it runs, metres, on open ground (nearer where water or a cliff is nearer); how many corners it has; and how near the middle it may come before the town is left unwalled. */
const WALL_OUT_M = 26;
const WALL_STEP_M = 54;
/** How far the wall may stand is asked every so far round the town, metres; and water this broad is a waterfront the wall leaves open (narrower, a stream the wall stands behind). */
/** What a town builds for itself stands no farther from a street than this, metres. */
const STREET_BY_M = 75;
const WALL_RAY_M = 12;
const WALL_WATER_M = 40;
/** A harbour marked by hand is the water within this of the mark, metres; a wall marked by hand is laid along its outline in steps of this, metres. */
const HARBOUR_MARK_M = 250;
const WALL_MARK_STEP_M = 12;
/** A citadel marked by hand stands at the mark or, where there is no room for it there, as near it as it can, no farther than this, metres. */
const CITADEL_MARK_M = 60;
/** Its lane goes straight from its gate to the nearest street of the town where that is no farther than this, metres. */
const CITADEL_LANE_M = 400;
/** The wall of a town whose ground was drawn stands this far within the ground's edge, metres; and a further part of the town is walled if it is of so much ground or more, m². */
const WALL_IN_M = 18;
const WALLED_PART_M2 = 12000;
const WALL_LEAST_M = 95;
/** A height within the wall is the castle's where it stands so far above the square, metres. */
const CASTLE_RISE_M = 8;
/** On level ground the castle stands by a corner of the wall, so far within it, metres: the nearest of these where it has room. */
const CASTLE_BACK_M = [34, 46, 58, 72];
/** A lane that ends blind is led on to a street that lies before it no farther off than this, metres. */
const LANE_JOIN_M = 85;
/** A lane's end this near another street, metres between their middle lines, meets it; one a little farther off, no farther than the second, is led on to it whichever way it was going. */
const LANE_TOUCH_M = 2;
const LANE_GAP_M = 22;
/** A lane that ends blind within so much of the town's reach is led to the nearest street within so many metres, whichever way (see leadOn). */
const INNER_SHARE = 0.7;
const INNER_JOIN_M = 100;
/** Two streets meet where a point of one lies this near a point of the other, metres; and a piece of the streets that meets none of the rest is joined to them by a lane no longer than this. */
const PIECE_TOUCH_M = 3.5;
const PIECE_JOIN_M = 120;
/** A walled town's street within its wall runs this far from the wall's line, metres: a house's depth and less, so the houses stand on its inner side; and a stretch of it shorter than this is not laid. */
const WALL_STREET_M = 10;
const WALL_STREET_LEAST_M = 60;
/** A street led by the town's own hand (one within the wall, a lane led on to a street) keeps this far from the wall's line, metres: its half breadth and the wall's, and a step. */
const STREET_KEEP_M = 5;
/** A town on ground falling this steeply and more (metres to the metre) is built in terraces, one street above the next so far apart, metres (a house and its yard on either side); and stairs go up between them every so far along them, metres. */
const TERRACE_SLOPE = 0.12;
const TERRACE_M = 44;
const STAIR_EVERY_M = 90;
/** A town by water that its street down to it could not reach (the shore too steep) has a stepped street down to it from that street's end, when the water is no farther, metres. */
const STAIR_DOWN_M = 320;
/** How far the ground may fall under a terraced town's house, to its length: its lower side stands on a storey of stone. */
const TERRACE_HOUSE_FALL = 0.5;
/** The street within the wall goes no steeper than this, metres up to the metre along it: where the ground behind the wall is steeper it ends. */
const WALL_STREET_STEEP = 0.14;
/** A merchant's great house is this deep, metres: a front range and wings behind it about a court. */
const GREAT_HOUSE_M = 15;
/** Ground within the walls left unbuilt is a garden where houses stand within so many metres of it on three sides and a street no farther: a gap among the houses (see the gardens within the walls). */
const ENCLOSED_M = 45;
/** How many of the townhouses of a city's merchant quarter have a family's tower over them: none in a market town, which has no quarters. */
const TOWER_HOUSES: Record<TownSize, number> = { town: 0, city: 0.03, metropolis: 0.06 };
/** What a town roofs its houses with, and how likely each is. */
const TOWN_COVERS: [RoofCover, number][] = [['tile', 0.55], ['slate', 0.2], ['shingle', 0.25]];

/** The houses of a town by how far from its middle they stand: their shape, how close they stand, and how deep their plots are, metres. */
const ZONES: { shape: BuildingShape; loose: number; least: number; gap: number; turned: number; depths: number[] }[] = [
  { shape: { w: 6.6, d: 10.5, rot: 0, storeys: 2, roof: 'gable', cover: 'tile', kind: 'townhouse' }, loose: 0.5, least: 0.3, gap: 0.2, turned: 0.08, depths: [24, 16, 10] },
  { shape: { w: 8, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' }, loose: 3.5, least: 1, gap: 0.8, turned: 0.25, depths: [36, 26, 16] },
  { shape: VILLAGE_HOUSE, loose: 17, least: 3, gap: 1, turned: 0.18, depths: [60, 42, 26] },
];

/** A town whose ground was drawn reaches no less and no more than this from its middle, metres, as its streets, wall and quarters are reckoned; and a further part of it is joined to the chief one by a street where they lie no farther apart than this. */
const DRAWN_LEAST_M = 140;
/** (by its size: half as far as its ground may be drawn across, see model/territory.ts DRAWN_ACROSS_M) */
const DRAWN_MOST_M = { town: DRAWN_ACROSS_M.town / 2, city: DRAWN_ACROSS_M.city / 2, metropolis: DRAWN_ACROSS_M.metropolis / 2 };
const DRAWN_JOIN_M = 450;

/** A town planned about a point (see the file's head). Null: there is no room for one there. */
export function planTown(env: VillageEnv, progress?: (streets: PlannedStreet[], buildings: Building[]) => void): VillagePlan | null {
  const rnd = runOf(env.seed + '-town');
  /** The chances of what varies a town and does not change its plan: which house is of which kind, what is on its plot (drawn apart from `rnd`, so a town's streets and houses stand where they stood). */
  const vary = runOf(env.seed + '-town-vary');
  const s = env.scale;
  let [cx, cy] = env.centre;
  if (env.wetAt(cx, cy) || !env.inPlace(cx, cy)) return null;
  const eco = env.about ? economyOf(env.about) : MIXED;
  const size = SIZES[env.size ?? 'town'];
  // (a town whose ground was drawn, see model/territory.ts, is as large as its outline: its size then says how grand it is,
  // how many ways out, parishes and great houses it has, and the outline how far it reaches)
  const chief = env.drawn?.parts[0];
  // (as far as its ground reaches from its middle: from the heart of its chief part, or from where its middle was marked)
  const offHeart = chief && env.drawn?.centre ? Math.hypot((chief.heart[0] - cx) * s.mx, (chief.heart[1] - cy) * s.my) : 0;
  let TOWN_M = chief ? Math.min(DRAWN_MOST_M[env.size ?? 'town'], Math.max(DRAWN_LEAST_M, chief.reachM + offHeart)) : size.town;
  let CORE_M = size.core * (chief ? Math.min(2, Math.max(0.65, TOWN_M / size.town)) : 1);
  let WALL_M = TOWN_M + WALL_OUT_M;
  /** How much larger than a market town it is: its streets are as much longer. */
  let grown = TOWN_M / SIZES.town.town;
  const mOf = (x: number, y: number): [number, number] => [(x - cx) * s.mx, (y - cy) * s.my];
  const farM = (x: number, y: number) => Math.hypot(...mOf(x, y));

  // ---- which way the town lies: along a road that is there; else along the slope, or any way on level ground
  let rot = rnd() * Math.PI;
  let by: { d: number; tx: number; ty: number } | null = null;
  for (const road of env.roads) {
    const n = nearestOnRoad(road, s, cx, cy);
    if (n && n.d <= ROAD_NEAR_M && (!by || n.d < by.d)) by = n;
  }
  const [gx, gy] = slopeAt(env, cx, cy);
  /** Whether the town stands on a hillside steep enough to be built in terraces (see TERRACE_SLOPE). */
  const terraced = Math.hypot(gx, gy) >= TERRACE_SLOPE && env.form !== 'grid';
  const found = nearestWater(env, cx, cy, WATER_NEAR_M);
  let water = found ? { ...found, broad: breadth(env, cx, cy, found.a, found.d, 400) } : null;
  // (a town whose ground was drawn is by the water where its ground is, not only where its middle is: by the shore of its
  // ground nearest its middle where broad water is, a harbour town, its harbour there; a river is left to its middle)
  let shore: { at: [number, number]; d: number; broad: number } | null = null;
  if (chief) {
    // (looked for along rays from its middle, over its ground: the first water each comes to, the nearest of them where the water is broad)
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * 2 * Math.PI;
      let last: [number, number] | null = null;
      for (let d = 10; d < (shore ? shore.d : chief.reachM + DRAWN_SHORE_M); d += 10) {
        const p: [number, number] = [cx + (Math.cos(a) * d) / s.mx, cy + (Math.sin(a) * d) / s.my];
        if (env.wetAt(...p)) {
          if (last && breadth(env, last[0], last[1], a, 10, 240) > BRIDGE_MOST_M) shore = { at: last, d, broad: breadth(env, last[0], last[1], a, 10, 240) };
          break;
        }
        if (chief.holds(...p)) last = p;
        else if (last && d - farM(...last) > DRAWN_SHORE_M) break;
      }
    }
    if (shore && (!water || water.broad <= BRIDGE_MOST_M)) {
      const [u, v] = mOf(...shore.at);
      water = { a: Math.atan2(v, u), d: shore.d, broad: shore.broad };
    }
  }
  // (a harbour marked by hand: the water nearest the mark is the town's, its quays there, whatever water is nearer its middle)
  const marks = env.drawn;
  if (marks?.harbour) {
    const [hx, hy] = marks.harbour;
    const to = nearestWater(env, hx, hy, HARBOUR_MARK_M);
    if (to) {
      const [u, v] = mOf(hx + (Math.cos(to.a) * (to.d + 2)) / s.mx, hy + (Math.sin(to.a) * (to.d + 2)) / s.my);
      const a = Math.atan2(v, u);
      // (the shore as the ray from the middle meets it: where its first water is that way)
      let d = 10;
      while (d < Math.hypot(u, v) + 40 && !env.wetAt(cx + (Math.cos(a) * d) / s.mx, cy + (Math.sin(a) * d) / s.my)) d += 5;
      water = { a, d, broad: breadth(env, cx, cy, a, d, 400) };
    }
  }
  // ---- how it grew to its size (see model/townHistory.ts): what it lives by draws its history, by chances of its own
  const grow: Growers = {
    road: by ? 1 - (by.d / ROAD_NEAR_M) * 0.5 : 0,
    harbour: water ? (water.broad > BRIDGE_MOST_M ? 1 : 0.4) : 0,
    fields: eco.arable,
    mines: Math.min(1, (env.about?.land.rock ?? 0) * 2 + Math.max(0, ((env.about?.reliefM ?? 0) - 80) / 300)),
  };
  // (a town planned before it was built, as a world's generator plans its towns, grows by the history it was given, if it is of its size)
  const given = env.history && env.history.steps[env.history.steps.length - 1]?.to === (env.size ?? 'town') ? env.history : null;
  let history = given ?? historyOf(env.size ?? 'town', grow, runOf(env.seed + '-town-history'));
  // ---- its form: by the water that is near, the road that is there, and by chance (see TownForm)
  const chance = rnd();
  let form: TownForm =
    env.form && TOWN_FORMS.includes(env.form)
      ? (env.form as TownForm)
      : water
        ? water.broad <= BRIDGE_MOST_M
          ? chance < 0.7
            ? 'bridge'
            : 'market'
          : water.broad <= BRIDGE_GREAT_M[env.size ?? 'town'] && chance < SPAN_CHANCE
            ? 'bridge'
            : 'harbour'
        : by
          ? chance < 0.6
            ? 'street'
            : 'market'
          : Math.hypot(gx, gy) < 0.03 && chance < (history.founded === 'planted' ? 0.5 : 0.25)
            ? 'grid'
            : chance < 0.65
              ? 'market'
              : 'street';
  // (a harbour marked: the town lives by it, a harbour town on broad water, a bridge town with its landings on a river)
  if (marks?.harbour && water && !env.form) form = water.broad > BRIDGE_MOST_M ? 'harbour' : 'bridge';
  if ((form === 'bridge' || form === 'harbour') && !water) form = 'market';
  // ---- a harbour town stands on its harbour: its square a block back from the quay, the town in a half round about it
  // along the shore, and not a round town some way inland with one street down to the water (the towns of a coast: the
  // waterfront is where they began and what they live by). The middle asked for is moved to the shore; having half the
  // ground of a round town, it reaches as much farther along the shore. A town whose ground was drawn stays where it was drawn.
  let movedToShore = false;
  if (form === 'harbour' && water && !chief && !marks?.centre && water.d > HARBOUR_BACK_M * size.square + 16) {
    const go = water.d - HARBOUR_BACK_M * size.square;
    const x = cx + (Math.cos(water.a) * go) / s.mx;
    const y = cy + (Math.sin(water.a) * go) / s.my;
    const to = nearestWater(env, x, y, WATER_NEAR_M);
    if (to && to.d >= 40 && !env.wetAt(x, y) && env.inPlace(x, y) && Math.abs(env.groundAt(x, y) - env.groundAt(cx, cy)) / go < 0.14) {
      cx = x;
      cy = y;
      water = { ...to, broad: breadth(env, cx, cy, to.a, to.d, 240) };
      movedToShore = true;
    }
  }
  const seaside = movedToShore || (form === 'harbour' && !!water && !chief && !marks?.centre && water.d <= HARBOUR_BACK_M * size.square + 16);
  if (seaside) {
    TOWN_M *= 1.2;
    CORE_M *= 1.1;
    WALL_M = TOWN_M + WALL_OUT_M;
    grown = TOWN_M / SIZES.town.town;
  }
  // (a town whose ground was drawn is not a planned one by chance: a grid laid by a line has no way of following an outline)
  if (chief && !env.form && form === 'grid') form = 'market';
  // (along the road; else along the water's edge; else along the slope)
  if (seaside && water) rot = water.a + Math.PI / 2;
  else if (by) rot = Math.atan2(by.ty, by.tx);
  else if (water) rot = water.a + Math.PI / 2;
  else if (Math.hypot(gx, gy) > 0.02) rot = Math.atan2(gx, -gy);
  // (a town whose ground was drawn lies along its ground's middle line: its high street goes by it. Which of the line's points the town's middle is at)
  let spineAt = -1;
  if (chief && chief.spine.length > 2) {
    let least = 40;
    chief.spine.forEach((p, i) => {
      if (farM(...p) >= least) return;
      least = farM(...p);
      spineAt = i;
    });
    if (spineAt >= 0) {
      const a = chief.spine[Math.max(0, spineAt - 1)];
      const b = chief.spine[Math.min(chief.spine.length - 1, spineAt + 1)];
      rot = Math.atan2((b[1] - a[1]) * s.my, (b[0] - a[0]) * s.mx);
    } else if (marks?.centre) {
      // (a middle marked off the line: its high street goes to the line, along which the rest of the town lies)
      const near = chief.spine.reduce((p, q) => (farM(...q) < farM(...p) ? q : p));
      rot = Math.atan2(...(mOf(...near).reverse() as [number, number]));
    }
  }
  const c = Math.cos(rot);
  const n = Math.sin(rot);
  /** A point of the town's own frame, metres along its high street and across, in the world. */
  const at = (u: number, v: number): [number, number] => [cx + (u * c - v * n) / s.mx, cy + (u * n + v * c) / s.my];

  // ---- the market square, in the middle: a market street town's is its high street itself, long and broad
  const square: Plot =
    form === 'street'
      ? { id: env.newId(), x: cx, y: cy, w: (150 + rnd() * 40) * size.square, d: 22 + rnd() * 6 + 6 * (size.square - 1), rot, use: 'square' }
      : form === 'grid'
        ? { id: env.newId(), x: cx, y: cy, w: 58 * size.square, d: 58 * size.square, rot, use: 'square' }
        : { id: env.newId(), x: cx, y: cy, w: (54 + rnd() * 20) * size.square, d: (34 + rnd() * 10) * size.square, rot, use: 'square' };
  const hw = square.w / 2;
  const hd = square.d / 2;
  const lot = planOf(square);

  // ---- the streets: four out of the square, lanes off them, lanes off the lanes; each ends where it meets another
  const streets: PlannedStreet[] = [];
  const laid: [number, number][] = [];
  for (const road of env.roads)
    for (const p of road.pts) {
      const [u, v] = mOf(...p);
      if (Math.hypot(u, v) < 900) laid.push([u, v]);
    }
  // (the points laid, by the cell of a lattice of LAID_M they lie in: a street is laid point by point, and each asks of them)
  const laidAt = new Map<number, [number, number][]>();
  const LAID_M = 16;
  const toLaid = (p: [number, number]) => {
    const k = Math.floor(p[0] / LAID_M) * 2097152 + Math.floor(p[1] / LAID_M);
    const list = laidAt.get(k);
    if (list) list.push(p);
    else laidAt.set(k, [p]);
  };
  for (const p of laid) toLaid(p);
  const met = (x: number, y: number, within: number): boolean => {
    const [u, v] = mOf(x, y);
    for (let gv = Math.floor((v - within) / LAID_M); gv <= Math.floor((v + within) / LAID_M); gv++)
      for (let gu = Math.floor((u - within) / LAID_M); gu <= Math.floor((u + within) / LAID_M); gu++)
        for (const [pu, pv] of laidAt.get(gu * 2097152 + gv) ?? []) if (Math.abs(pu - u) < within && Math.abs(pv - v) < within && Math.hypot(pu - u, pv - v) < within) return true;
    return false;
  };
  const push = (street: PlannedStreet): RoadLine => {
    streets.push(street);
    const line = lineOf(street, s);
    for (const p of line.pts) toLaid(mOf(...p));
    return line;
  };
  /** A street laid from a point the way of an angle. `ruled`: by a line, and across the streets it meets (a planned town's); `keep`: along the water, so far from it; `through`: on past the streets it meets (a quay along the waterfront: the lanes come down to it), to the town's outer wall. */
  const lay = (from: [number, number], a: number, length: number, main: boolean, ruled: 'no' | 'straight' | 'across' = 'no', keep = 0, through = false): RoadLine | null => {
    // (a lane does not go through the wall: it ends at it; a street out of the square does, by a gate)
    const within = withinWall(...from);
    const atWall = (x: number, y: number) => withinWall(x, y) !== within || byWall(x, y, 9);
    // (it stops where it meets a street, but not one it would see over the wall: near the wall it goes on to the wall)
    const pts = layOut(env, from, [Math.cos(a), Math.sin(a)], length, rnd, keep, (x, y, gone) => (through ? within > 0 && withinWall(x, y) === 0 : ruled !== 'across' && gone > 40 && met(x, y, 12) && !byWall(x, y, 14)) || (!main && atWall(x, y)), ruled !== 'no');
    // (a suburb's lane that runs back to the wall is not laid: it would end blind under the wall, where the town kept its ditch)
    if (!main && !within && rings.length && (atWall(...pts[pts.length - 1]) || byWall(...pts[pts.length - 1], 16))) return null;
    while (!main && pts.length > 1 && atWall(...pts[pts.length - 1])) pts.pop();
    if (pts.length < 3) return null;
    return push({ id: env.newId(), points: ruled === 'no' ? thin(pts) : [pts[0], pts[pts.length - 1]], widthM: main ? STREET_M : LANE_M, main });
  };
  /** The walls' corners, metres about the middle, the innermost wall first (none: the town has no wall); whether a point lies within one of them; and how many of them it lies within. */
  let rings: [number, number][][] = [];
  const insideOf = (ring: [number, number][], x: number, y: number): boolean => insideM(ring, ...mOf(x, y));
  const insideM = (ring: [number, number][], u: number, v: number): boolean => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i][1] > v !== ring[j][1] > v && u < ((ring[j][0] - ring[i][0]) * (v - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) inside = !inside;
    return inside;
  };
  const withinWall = (x: number, y: number): number => rings.reduce((n, ring) => n + (insideOf(ring, x, y) ? 1 : 0), 0);
  /** A wall's stretches (each by the corner it ends at) by the cells of a lattice of WALL_CELL_M they pass through: a wall laid along ground drawn kilometres long has thousands of corners, and every street and house asks how near it is. Made anew when a corner is added or moved (see wallMoved). */
  const WALL_CELL_M = 32;
  const wallCellsOf = new WeakMap<[number, number][], Map<number, number[]>>();
  const wallMoved = (ring: [number, number][]) => wallCellsOf.delete(ring);
  const wallCells = (ring: [number, number][]): Map<number, number[]> => {
    let cells = wallCellsOf.get(ring);
    if (cells) return cells;
    cells = new Map();
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      for (let gv = Math.floor(Math.min(ring[i][1], ring[j][1]) / WALL_CELL_M); gv <= Math.floor(Math.max(ring[i][1], ring[j][1]) / WALL_CELL_M); gv++)
        for (let gu = Math.floor(Math.min(ring[i][0], ring[j][0]) / WALL_CELL_M); gu <= Math.floor(Math.max(ring[i][0], ring[j][0]) / WALL_CELL_M); gu++) {
          const list = cells.get(gu * 2097152 + gv);
          if (list) list.push(i);
          else cells.set(gu * 2097152 + gv, [i]);
        }
    wallCellsOf.set(ring, cells);
    return cells;
  };
  // ---- the wall, about the town's middle: a ring on open ground, drawn in where water or a cliff is near (laid out now,
  // built when the streets out of the square are laid: they go through it, each by a gate, and so reach past it)
  const bend = [rnd() * 6.28, rnd() * 6.28];
  /**
   * The line of a wall on level ground, about a round of 1 (its area that of the round). No town's wall is a round, and
   * hardly one an even oval: a wall went round what the town was when it was built, and a town grew out along its roads
   * and its water, more on one side than the other. Its market, where it began, seldom stands in the middle of its wall
   * (Nördlingen and the bastides are the few rounds; Cologne's is a half round on the Rhine, York's, Chester's and
   * Carcassonne's are lopsided, many a town's an egg or a D). So: an oval, longer along the way the town lies, by as
   * much as half again; its middle off the market, by a fifth or so, any way; and a lump here and a flat there. Drawn by
   * chances of its own, so the rest of the plan stands as it stood.
   */
  const shapeRnd = runOf(env.seed + '-town-wall');
  const long = 1 + 0.5 * shapeRnd();
  const offAt = shapeRnd() * 2 * Math.PI;
  const offCentre = 0.06 + 0.16 * shapeRnd();
  const lumps = [shapeRnd() * 6.28, shapeRnd() * 6.28, shapeRnd() * 6.28];
  const wallShape = (a: number): number => {
    const c = Math.cos(a - rot);
    const n = Math.sin(a - rot);
    const oval = Math.sqrt(long) / Math.sqrt(c * c + long * long * n * n);
    return oval * (1 + offCentre * Math.cos(a - offAt)) * (1 + 0.07 * Math.sin(2 * a + bend[0]) + 0.06 * Math.sin(3 * a + bend[1]) + 0.04 * Math.sin(5 * a + lumps[0]));
  };
  /** How far the ground falls below a wall's middle before the wall stands there, metres, the least the brow is looked for at, and more. */
  const BROW_DROPS = [3, 5, 8, 12, 17, 24, 33, 45];
  /**
   * Where a wall of about `far` metres goes round a height: on each of `count` rays about its middle, how far out the
   * ground has fallen so far below the middle that the wall stands at the brow, the fall chosen so the wall holds as
   * much as a wall of `far` would (no more than half again so far out, no nearer than half). Null: the middle is on no
   * height (the ground falls away on less than half its sides), and the wall goes by its shape on level ground.
   */
  const browOf = (far: number, [ou, ov]: [number, number], count: number): number[] | null => {
    const g0 = env.groundAt(cx + ou / s.mx, cy + ov / s.my);
    const top = far * 1.5;
    const reach: number[][] = [];
    for (let k = 0; k < count; k++) {
      const a = (k / count) * 2 * Math.PI;
      const row = BROW_DROPS.map(() => Infinity);
      let j = 0;
      for (let r = 30; r <= top && j < BROW_DROPS.length; r += 6) {
        const x = cx + (ou + Math.cos(a) * r) / s.mx;
        const y = cy + (ov + Math.sin(a) * r) / s.my;
        if (env.wetAt(x, y) || !env.inPlace(x, y)) break;
        const fall = g0 - env.groundAt(x, y);
        while (j < BROW_DROPS.length && fall >= BROW_DROPS[j]) row[j++] = r;
      }
      reach.push(row);
    }
    // (the least fall at which the wall holds as much as it would on level ground)
    let pick = -1;
    for (let j = 0; j < BROW_DROPS.length && pick < 0; j++) {
      const rs = reach.map((row) => Math.min(row[j], top)).sort((p, q) => p - q);
      if (rs[Math.floor(rs.length / 2)] >= far * 0.85) pick = j;
    }
    if (pick < 0) pick = BROW_DROPS.length - 1;
    const falls = reach.filter((row) => row[pick] < top).length;
    if (falls < count * 0.5) return null;
    // (the brow, a little within it, smoothed over the neighbouring rays: the wall goes round the hill's shoulder, not into every gully)
    const raw = reach.map((row) => Math.max(far * 0.5, Math.min(top, row[pick] - 8)));
    return raw.map((_, k) => {
      let sum = 0;
      for (let d = -3; d <= 3; d++) sum += raw[(k + d + count) % count];
      return sum / 7;
    });
  };
  /** The corners of a wall that stand on the shore of broad water: between two of them no wall is built (see layRing). */
  const onShore = new Set<[number, number]>();
  /**
   * A wall laid out some way from the middle: its corners; null: there is no room for it (a cliff or a stream too near
   * the middle, or water all round). How far out it may stand is asked by rays about the middle, close set, and its
   * corners are then set along the line the rays give, one every so far of its length: so the towers stand evenly, on a
   * stretch that runs towards the middle as on one that runs round it. Where the town comes down to broad water the wall
   * ends at the shore and the waterfront is left open: the water is the town's defence there, and the bank with its boats
   * and its quay is the town's own, not shut out behind the wall. The line goes on along the shore, corner by corner, to
   * tell what lies within.
   */
  const layRing = (far: number, [ou, ov]: [number, number] = [0, 0], shape?: (a: number) => number): [number, number][] | null => {
    const count = Math.max(48, Math.round((2 * Math.PI * far) / WALL_RAY_M));
    const line: [number, number][] = [];
    const shore: boolean[] = [];
    // (a town on a height walls the height: its wall goes round by the brow, where the ground begins to fall away)
    const brow = shape ? null : browOf(far, [ou, ov], count);
    for (let k = 0; k < count; k++) {
      const a = (k / count) * 2 * Math.PI;
      const at = (r: number): [number, number] => [cx + (ou + Math.cos(a) * r) / s.mx, cy + (ov + Math.sin(a) * r) / s.my];
      // (no town's wall is a round: it runs farther out here and nearer there, as the town grew, see wallShape)
      const most = brow ? brow[k] : far * (shape ? shape(a) : wallShape(a));
      let r = 60;
      let water = false;
      for (; r < most; r += 4) {
        const [x, y] = at(r + 24);
        water = env.wetAt(x, y);
        if (water || !env.inPlace(x, y) || Math.abs(env.groundAt(x, y) - env.groundAt(...at(r + 4))) / 20 > 0.3) break;
      }
      let open = false;
      if (water) {
        // (the shore itself: the last dry ground this way; and whether the water is broad)
        let e = r;
        if (env.wetAt(...at(e))) while (e > 10 && env.wetAt(...at(e))) e -= 2;
        else while (e < r + 26 && !env.wetAt(...at(e + 2))) e += 2;
        open = [0.25, 0.5, 0.75, 1].every((f) => env.wetAt(...at(e + 2 + WALL_WATER_M * f)));
        if (open) r = e;
      }
      line.push([ou + Math.cos(a) * r, ov + Math.sin(a) * r]);
      shore.push(open);
    }
    if (line.some((p, k) => !shore[k] && Math.hypot(p[0] - ou, p[1] - ov) < (shape ? NEW_TOWN_LEAST_M : WALL_LEAST_M))) return null;
    return cornersOf(line, shore);
  };
  /**
   * A wall's corners set along its line: the line's points in order round, metres about the middle, and which of them
   * stand on the shore of broad water. A corner every so far of the line's length; between two points of the shore the
   * line is the open waterfront, and a stretch of wall ends at the water's edge. Null: water all round, no wall.
   */
  const cornersOf = (line: [number, number][], shore: boolean[]): [number, number][] | null => {
    const count = line.length;
    /** A run of the line's points as corners: so many lengths of wall, each as long as the next. */
    const spaced = (run: [number, number][], lengths: number): [number, number][] => {
      const before = [0];
      for (let i = 1; i < run.length; i++) before.push(before[i - 1] + Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]));
      const out: [number, number][] = [];
      for (let n = 0, i = 1; n <= lengths; n++) {
        const d = (before[before.length - 1] * n) / lengths;
        while (i < run.length - 1 && before[i] < d) i++;
        const f = (d - before[i - 1]) / (before[i] - before[i - 1] || 1);
        out.push([run[i - 1][0] + (run[i][0] - run[i - 1][0]) * f, run[i - 1][1] + (run[i][1] - run[i - 1][1]) * f]);
      }
      return out;
    };
    const lengthOf = (run: [number, number][]) => run.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]) : 0), 0);
    // (between two points of the shore the line is the waterfront; any other stretch of it is wall)
    const front = (k: number) => shore[k % count] && shore[(k + 1) % count];
    let start = -1;
    for (let k = 0; k < count && start < 0; k++) if (front(k + count - 1) && !front(k)) start = k;
    if (start < 0) {
      // (no waterfront: the wall goes all round; or water all round: no wall)
      if (shore[0]) return null;
      const round = spaced([...line, line[0]], Math.max(3, Math.round(lengthOf([...line, line[0]]) / WALL_STEP_M)));
      return round.slice(0, -1);
    }
    const corners: [number, number][] = [];
    for (let k = start; k < start + count; ) {
      // (a stretch of wall, from the shore to the shore: its ends stand at the water's edge)
      let e = k;
      while (!front(e)) e++;
      const run = Array.from({ length: e - k + 1 }, (_, i) => line[(k + i) % count]);
      const len = lengthOf(run);
      const wall = len >= WALL_STEP_M * 0.75 ? spaced(run, Math.max(2, Math.round(len / WALL_STEP_M))) : [run[0], run[run.length - 1]];
      onShore.add(wall[0]);
      onShore.add(wall[wall.length - 1]);
      corners.push(...wall);
      // (the waterfront on from it: a corner every so far along the shore, none of them built)
      let gone = 0;
      for (k = e + 1; front(k) && k < start + count; k++) {
        gone += Math.hypot(line[k % count][0] - line[(k - 1) % count][0], line[k % count][1] - line[(k - 1) % count][1]);
        if (gone < 30) continue;
        gone = 0;
        const p: [number, number] = [...line[k % count]];
        onShore.add(p);
        corners.push(p);
      }
    }
    return corners.some((p) => !onShore.has(p)) ? corners : null;
  };
  /**
   * A wall laid out along the edge of ground drawn by hand: a part of a drawn town. It goes by the ground as it was
   * drawn, so far within its edge, round its bends where rays about a middle would not see; where the ground ends at
   * broad water the wall ends at the shore, as any wall. Null: the ground is too narrow for a wall, or water all round.
   */
  const layAlong = (part: Part): [number, number][] | null => {
    const edge = part.edge(WALL_IN_M);
    return edge.length < 8 ? null : layBy(edge);
  };
  /** A wall laid along an outline drawn by hand for it (see TownMarks.wall): its points some metres apart, open along broad water. */
  const layMarked = (outline: [number, number][]): [number, number][] | null => {
    const dense: [number, number][] = [];
    for (let i = 0; i < outline.length; i++) {
      const p = outline[i];
      const q = outline[(i + 1) % outline.length];
      const steps = Math.max(1, Math.ceil(Math.hypot((q[0] - p[0]) * s.mx, (q[1] - p[1]) * s.my) / WALL_MARK_STEP_M));
      for (let k = 0; k < steps; k++) dense.push([p[0] + ((q[0] - p[0]) * k) / steps, p[1] + ((q[1] - p[1]) * k) / steps]);
    }
    return dense.length < 8 ? null : layBy(dense);
  };
  /** A wall's corners along a line round the town, the world's cells: smoothed, and open where broad water is at hand. */
  const layBy = (edge: [number, number][]): [number, number][] | null => {
    // (the lattice's steps smoothed out of it: each point the mean of those about it)
    const n = edge.length;
    const smooth = edge.map((_, i): [number, number] => {
      let x = 0;
      let y = 0;
      for (let k = -2; k <= 2; k++) {
        x += edge[(i + k + n) % n][0];
        y += edge[(i + k + n) % n][1];
      }
      return [x / 5, y / 5];
    });
    const line: [number, number][] = [];
    const shore: boolean[] = [];
    for (const [x, y] of smooth) {
      // (broad water at hand: the wall's line is the shore there, and open)
      const to = nearestWater(env, x, y, WALL_IN_M + 30);
      const open = !!to && [0.25, 0.5, 0.75, 1].every((f) => env.wetAt(x + (Math.cos(to.a) * (to.d + 2 + WALL_WATER_M * f)) / s.mx, y + (Math.sin(to.a) * (to.d + 2 + WALL_WATER_M * f)) / s.my));
      line.push(open ? mOf(x + (Math.cos(to!.a) * Math.max(0, to!.d - 2)) / s.mx, y + (Math.sin(to!.a) * Math.max(0, to!.d - 2)) / s.my) : mOf(x, y));
      shore.push(open);
    }
    return cornersOf(line, shore);
  };
  // (the walls of the stages it outgrew, within its own, see townHistory: the land between them was built up when the town
  // outgrew the one within; a wall pulled down left a ring street where it stood, and its gates standing in the street)
  const walled: [number, number][][] = [];
  const razed: [number, number][][] = [];
  const isWalled = !!marks?.wall || (env.walls ?? rnd() < 0.6);
  // (a stage's wall stood where a town of that size has it, and well within the town's own)
  // (a town that grew fast into its stage outgrew its wall before it could build a new one: the wall goes round the town
  // it was, and the rest of it lies outside, along the roads out of its gates)
  const ownFar = history.boomed ? CORE_M + (TOWN_M - CORE_M) * OUTGROWN + WALL_OUT_M : WALL_M;
  const stageRing = (stage: TownSize, within: [number, number][] | null): [number, number][] | null => {
    const far = Math.min(SIZES[stage].town + WALL_OUT_M, ownFar * 0.78);
    if (far < CORE_M * 0.8) return null;
    const ring = layRing(far);
    return ring && (!within || ring.filter((p) => insideM(within, ...p)).length > ring.length * 0.9) ? ring : null;
  };
  const ownWall = isWalled ? ((marks?.wall && layMarked(marks.wall)) ?? (chief && layAlong(chief)) ?? layRing(ownFar)) : null;
  // (a wall marked by hand reaches as far as it was drawn: the streets out of the square go to it and through its gates)
  if (ownWall && marks?.wall) WALL_M = Math.max(WALL_M, ...ownWall.map(([u, v]) => Math.hypot(u, v)));
  for (const old of history.walls) {
    const ring = old.wall === 'standing' && !ownWall ? null : stageRing(old.stage, ownWall);
    if (ring) (old.wall === 'standing' ? walled : razed).push(ring);
  }
  if (ownWall) walled.push(ownWall);
  /** The walls a town outgrew that stand within its own (none: it has one wall, or none). */
  const oldWalls = new Set(walled.slice(0, -1));
  /**
   * How far from the middle a street out of the square reaches. A walled town's goes through the wall by a gate and on:
   * a few houses' length past it, or, more often than not, as a suburb. A town that has outgrown its wall grows along
   * the roads out of its gates (the faubourgs of French towns, the Vorstädte of German ones): a street of houses
   * before the gate, lanes off it, an inn for those who come after the gates are shut, and, where it is large, a chapel
   * of its own. Each gate's suburb is of its own length, and some gates have none.
   */
  /**
   * A new town. A suburb that has grown large is walled in its turn: not by a second wall round the whole town, but by a
   * wall of its own that springs from the old one to either side of the gate and goes round the suburb, so that the town's
   * walls are two rounds grown together, the old gate now within the town (the Neustadt beside the Altstadt, each with its
   * wall; the faubourgs taken into a town's enceinte one by one). Which street out of the square it lies on, -1 none; and
   * how far past the old wall that street then goes.
   */
  const newTownArm = walled.length && !chief && !marks?.wall && (env.newTown ?? rnd() < NEW_TOWN_CHANCE[env.size ?? 'town'] + (history.boomed ? 0.2 : -0.15)) ? Math.floor(rnd() * 4) : -1;
  const newTownM = newTownArm < 0 ? 0 : (NEW_TOWN_M[0] + rnd() * (NEW_TOWN_M[1] - NEW_TOWN_M[0])) * Math.sqrt(grown);
  const beyond = (arm = -2): number => (!walled.length ? 0 : arm === newTownArm ? WALL_M + newTownM : WALL_M + (rnd() < (history.boomed ? OUTGROWN_SUBURB_CHANCE : SUBURB_CHANCE) ? (SUBURB_M[0] + rnd() * (SUBURB_M[1] - SUBURB_M[0])) * Math.sqrt(grown) : 45));
  /** Whether a point of the world lies within so many metres of the wall's line. */
  const byWall = (x: number, y: number, within: number): boolean => {
    const [u, v] = mOf(x, y);
    for (const ring of rings) {
      const cells = wallCells(ring);
      const seen = new Set<number>();
      for (let gv = Math.floor((v - within) / WALL_CELL_M); gv <= Math.floor((v + within) / WALL_CELL_M); gv++)
        for (let gu = Math.floor((u - within) / WALL_CELL_M); gu <= Math.floor((u + within) / WALL_CELL_M); gu++)
          for (const i of cells.get(gu * 2097152 + gv) ?? []) {
            if (seen.has(i)) continue;
            seen.add(i);
            const j = i ? i - 1 : ring.length - 1;
            // (the waterfront is no wall)
            if (onShore.has(ring[i]) && onShore.has(ring[j])) continue;
            const du = ring[i][0] - ring[j][0];
            const dv = ring[i][1] - ring[j][1];
            const t = Math.max(0, Math.min(1, ((u - ring[j][0]) * du + (v - ring[j][1]) * dv) / (du * du + dv * dv || 1)));
            if (Math.hypot(u - ring[j][0] - du * t, v - ring[j][1] - dv * t) < within) return true;
          }
    }
    return false;
  };
  const ruled = form === 'grid' ? 'straight' : 'no';
  const across = form === 'street' ? 0.7 : 1;
  /**
   * How loosely the town is laid, 0.2 … 1 (a planned town: 0). Towns differ in this as much as in size: one is a web,
   * its streets out of the square at even turns and its lanes square to them, ring within ring (Nördlingen); another
   * grew street by street, each leaving the square for its own road at its own turn, its lanes off at any slant and
   * no two alike (most towns). The looser, the more its streets turn from the square's sides, the more its lanes
   * slant and the less evenly they are set, and the more of its cross streets are wanting.
   */
  // (a town founded as one was laid out at once, its streets the straighter; one grown out of a village kept its crooked ways)
  const loose = form === 'grid' ? 0 : history.founded === 'planted' ? 0.05 + 0.3 * rnd() : 0.35 + 0.65 * rnd();
  /**
   * A dry land's town is built close (see model/styles.ts): a medina's blocks are solid, a house's ground all built
   * over about its court and no garden behind it; gardens lie outside, by the water.
   */
  const medina = env.style?.culture === 'desert';
  const turned = () => (rnd() - 0.5) * 0.7 * loose;
  // (by the water the street that goes down to it is as long as the way there)
  const down = water && Math.cos(rot + Math.PI / 2 - water.a) > 0 ? 2 : 3;
  // (a town whose ground was drawn has its street down to the harbour laid to the shore of its ground, see the quays)
  const reachDown = water && !shore && (form === 'bridge' || form === 'harbour') ? water.d + 30 : 0;
  /** The high street of a town whose ground was drawn, one way from the square: the ground's middle line from the square's end to the line's; null: the ground was not drawn, the town is a planned one, or the line ends by the square. */
  const byLine = (from: [number, number], rest: [number, number][]): RoadLine | null => {
    if (spineAt < 0 || form === 'grid') return null;
    const first = rest.findIndex((p) => farM(...p) > hw + 14);
    const points = first < 0 ? [] : [from, ...rest.slice(first)];
    return points.length > 1 && farM(...points[points.length - 1]) > hw + 50 ? push({ id: env.newId(), points, widthM: STREET_M, main: true }) : null;
  };
  const arms = [
    byLine(at(hw, 0), chief?.spine.slice(spineAt + 1) ?? []) ?? lay(at(hw, 0), rot + turned(), Math.max(beyond(0) - hw, (form === 'grid' ? 215 : 200 + rnd() * 80) * grown), true, ruled),
    byLine(at(-hw, 0), chief?.spine.slice(0, Math.max(0, spineAt)).reverse() ?? []) ?? lay(at(-hw, 0), rot + Math.PI + turned(), Math.max(beyond(1) - hw, (form === 'grid' ? 215 : 200 + rnd() * 80) * grown), true, ruled),
    // (the street down to the water goes straight to it: any other keeps to the level, and would turn along the bank)
    lay(at(0, hd), rot + Math.PI / 2 + (reachDown && down === 2 ? 0 : turned()), Math.max(beyond(2) - hd, form === 'grid' ? 190 * grown : Math.max(down === 2 ? reachDown : 0, (150 + rnd() * 70) * across * grown)), true, reachDown && down === 2 ? 'straight' : ruled),
    lay(at(0, -hd), rot - Math.PI / 2 + (reachDown && down === 3 ? 0 : turned()), Math.max(beyond(3) - hd, form === 'grid' ? 190 * grown : Math.max(down === 3 ? reachDown : 0, (150 + rnd() * 70) * across * grown)), true, reachDown && down === 3 ? 'straight' : ruled),
  ];
  if (arms.filter(Boolean).length < 2) return null;
  // (a city has more ways out: streets from the square's corners, between the first four)
  for (let k = 0; k < size.arms - 4 && form !== 'grid'; k++) {
    const corner = [at(hw, hd), at(-hw, hd), at(-hw, -hd), at(hw, -hd)][k % 4];
    arms.push(lay(corner, rot + Math.PI / 4 + (k * Math.PI) / 2 + (rnd() - 0.5) * (0.3 + 0.5 * loose), Math.max(beyond() - Math.hypot(hw, hd), (190 + rnd() * 80) * grown), true));
  }
  // ---- the further parts of a town whose ground was drawn: a street along each part's middle line (a part too small for
  // such a line: a street through its heart), and a street from it to the nearest street of the chief part, over water by a
  // bridge. Laid before the wall stands, so that they go through it by gates as the streets out of the square do.
  const further: RoadLine[] = [];
  // (and a street into each lobe of the chief part that its middle line passes by, along the lobe's own middle line)
  if (spineAt >= 0 && form !== 'grid') for (const points of chief!.branches) further.push(push({ id: env.newId(), points, widthM: STREET_M, main: true }));
  // (a middle marked off the chief part's middle line: the line is a street of its own as a further part's is, joined to the square's)
  for (const part of (env.drawn?.parts ?? []).slice(spineAt < 0 && marks?.centre && chief && chief.spine.length > 2 ? 0 : 1)) {
    const chiefAt = streets.flatMap((st) => lineOf(st, s).pts);
    const own: RoadLine[] = [];
    if (part.spine.length > 2 && part.lengthM >= 60) {
      own.push(push({ id: env.newId(), points: part.spine, widthM: STREET_M, main: true }));
      for (const points of part.branches) own.push(push({ id: env.newId(), points, widthM: STREET_M, main: true }));
    } else {
      const any = rnd() * Math.PI;
      for (const a of [any, any + Math.PI]) {
        const line = lay(part.heart, a, 120, true);
        if (line) own.push(line);
      }
    }
    let join: { from: [number, number]; to: [number, number]; d: number } | null = null;
    for (const line of own)
      for (const p of line.pts)
        for (const q of chiefAt) {
          const d = Math.hypot((p[0] - q[0]) * s.mx, (p[1] - q[1]) * s.my);
          if (d <= DRAWN_JOIN_M && (!join || d < join.d)) join = { from: q, to: p, d };
        }
    if (join && join.d > 8) own.push(push({ id: env.newId(), points: [join.from, [(join.from[0] + join.to[0]) / 2, (join.from[1] + join.to[1]) / 2], join.to], widthM: STREET_M, main: true }));
    further.push(...own);
  }
  // (the wall is there from now on: lanes end at it. Where a street out of the square goes through it there is a gate: the
  // corner nearest the crossing is moved to it, before any lane is laid, for a lane ends at the wall as it will stand)
  rings = walled;
  // (a street out of the square that ends within the wall, or at it, where the wall runs farther out than the street was
  // laid (an oval's long side, an egg's broad end), goes on straight through it, a gate, and on past it: no gate opens on nothing)
  if (rings.length && !chief)
    for (const arm of arms) {
      if (!arm) continue;
      const st = streets.find((o) => o.id === arm.id);
      if (!st || st.points.length < 2) continue;
      const end = st.points[st.points.length - 1];
      const before = st.points[st.points.length - 2];
      if (withinWall(...end) === 0 && !byWall(end[0], end[1], 20)) continue;
      const [eu, ev] = mOf(...end);
      const [bu, bv] = mOf(...before);
      const way = Math.atan2(ev - bv, eu - bu);
      let go = 0;
      for (let d = 4; d < 600; d += 4) {
        const x = cx + (eu + Math.cos(way) * d) / s.mx;
        const y = cy + (ev + Math.sin(way) * d) / s.my;
        if (env.wetAt(x, y) || !env.inPlace(x, y)) break;
        if (withinWall(x, y) === 0 && !byWall(x, y, 20)) {
          go = d + NEW_TOWN_GATE_M;
          break;
        }
      }
      if (!go) continue;
      const to: [number, number] = [cx + (eu + Math.cos(way) * go) / s.mx, cy + (ev + Math.sin(way) * go) / s.my];
      if (!env.inPlace(...to) || env.wetAt(...to)) continue;
      st.points = [...st.points, to];
      arm.pts = lineOf(st, s).pts;
      for (const q of arm.pts) toLaid(mOf(...q));
    }
  /** The corners of a new town's wall that are the old wall's own: between two of them the wall is the old one, built with it (see the new town, below). */
  const shared = new Set<[number, number]>();
  /** Which of a wall's corners are gates, and which way the street goes through each: found for a wall, its corners moved to the crossings or new ones set in (see within). */
  const gatesOf = (ring: [number, number][]): (number | undefined)[] => {
    const gates = ring.map((): number | undefined => undefined);
    // (the town's streets out of the square, each where it first goes through; and a road that was there before the town,
    // wherever it goes through: the wall was built across it, and has a gate there too)
    const through: { pts: [number, number][]; all: boolean }[] = [...streets.filter((st) => st.main).map((st) => ({ pts: lineOf(st, s).pts, all: false })), ...env.roads.map((road) => ({ pts: road.pts, all: true }))];
    for (const { pts, all } of through) {
      for (let k = 1; k < pts.length; k++) {
        if (all && farM(...pts[k]) > WALL_M + 400) continue;
        if (insideOf(ring, ...pts[k - 1]) === insideOf(ring, ...pts[k])) continue;
        // (the crossing is a corner of the wall and its gate: a corner that is there, if one is at hand; else a new one, set
        // into the length of wall the street crosses, so the wall keeps its line)
        // (a road's points lie farther apart than a street's: where it crosses is found between the two)
        let cross = pts[k];
        if (all) {
          let lo = pts[k - 1];
          for (let i = 0; i < 6; i++) {
            const mid: [number, number] = [(lo[0] + cross[0]) / 2, (lo[1] + cross[1]) / 2];
            if (insideOf(ring, ...mid) === insideOf(ring, ...lo)) lo = mid;
            else cross = mid;
          }
        }
        const [u, v] = mOf(...cross);
        const way = Math.atan2((pts[k][1] - pts[k - 1][1]) * s.my, (pts[k][0] - pts[k - 1][0]) * s.mx);
        let seg = 0;
        let least = Infinity;
        for (let j = 0; j < ring.length; j++) {
          const p = ring[j];
          const q = ring[(j + 1) % ring.length];
          const t = Math.max(0, Math.min(1, ((u - p[0]) * (q[0] - p[0]) + (v - p[1]) * (q[1] - p[1])) / ((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 || 1)));
          const d = Math.hypot(u - p[0] - (q[0] - p[0]) * t, v - p[1] - (q[1] - p[1]) * t);
          if (d < least) {
            least = d;
            seg = j;
          }
        }
        const next = (seg + 1) % ring.length;
        // (a street that leaves the town over its waterfront, by a bridge, goes through no wall)
        if (onShore.has(ring[seg]) && onShore.has(ring[next])) {
          if (all) continue;
          break;
        }
        // (where a new town's wall is the old town's, the gate is the old wall's: the street's next crossing is looked for)
        if (shared.has(ring[seg]) && shared.has(ring[next])) continue;
        // (a corner at hand is one within a few metres; a plain corner of the wall is moved farther than that, for a gate
        // set into the wall a few steps from a tower is two towers side by side)
        const off = (j: number) => Math.hypot(ring[j][0] - u, ring[j][1] - v);
        // (a corner of a new town's wall that is the old wall's own is not moved: it is the old wall's)
        const atHand = (j: number) => !shared.has(ring[j]) && (off(j) < 16 || (off(j) < 30 && gates[j] === undefined && !onShore.has(ring[j])));
        const at = atHand(seg) && (!atHand(next) || off(seg) <= off(next)) ? seg : atHand(next) ? next : -1;
        if (at < 0) {
          ring.splice(seg + 1, 0, [u, v]);
          wallMoved(ring);
          gates.splice(seg + 1, 0, way);
        } else if (gates[at] === undefined) {
          const gate: [number, number] = [u, v];
          if (onShore.has(ring[at])) onShore.add(gate);
          ring[at] = gate;
          wallMoved(ring);
          gates[at] = way;
        }
        if (!all) break;
      }
    }
    return gates;
  };
  const allGates = rings.map(gatesOf);
  // (and where they went through the walls pulled down: the gates left standing in the ring street)
  const razedGates = razed.map(gatesOf);
  /** The town's own wall, the outermost about its middle: which of the walls it is (a new town's wall comes after it). */
  const mainRing = rings.length - 1;
  // ---- the new town: the wall round the suburb of one street, sprung from the old wall to either side of that street's gate
  let newTown: [number, number][] | null = null;
  const newArm = newTownArm < 0 ? null : arms[newTownArm];
  if (newArm && mainRing >= 0) {
    const old = rings[mainRing];
    // (where the street goes through the old wall, and where it ends: the new town lies along it between the two)
    const k = newArm.pts.findIndex((p, i) => i > 0 && insideOf(old, ...newArm.pts[i - 1]) && !insideOf(old, ...p));
    const gate = k < 0 ? null : mOf(...newArm.pts[k]);
    const end = mOf(...newArm.pts[newArm.pts.length - 1]);
    const length = gate ? Math.hypot(end[0] - gate[0], end[1] - gate[1]) : 0;
    if (gate && length >= NEW_TOWN_M[0] * 0.6) {
      // (an egg of ground about the street: as long as the street past the gate less its last stretch, three quarters as broad,
      // its near end within the old wall; running farther out here and nearer there as any wall does)
      const way = Math.atan2(end[1] - gate[1], end[0] - gate[0]);
      // (the street goes through the new wall a little before its end: the new town has a gate of its own there)
      const half = (length - NEW_TOWN_GATE_M + 35) / 2;
      const broad = Math.min(half, Math.max(95, half * (0.7 + rnd() * 0.2)));
      const mid: [number, number] = [gate[0] + Math.cos(way) * (half - 35), gate[1] + Math.sin(way) * (half - 35)];
      const egg = (a: number) => (broad / Math.hypot(broad * Math.cos(a - way), half * Math.sin(a - way))) * (1 + 0.07 * Math.sin(3 * a + bend[1]));
      const lobe = layRing(half, mid, egg);
      // (its corners past the old wall, in one run; the run's ends are joined to the old wall's corners nearest them, and the
      // old wall between those two, with the street's gate in it, is the new town's fourth side)
      const out = lobe?.map((p) => !insideM(old, ...p)) ?? [];
      const first = out.findIndex((o, i) => o && !out[(i + out.length - 1) % out.length]);
      if (lobe && first >= 0) {
        let run: [number, number][] = [];
        for (let i = 0; i < lobe.length && out[(first + i) % lobe.length]; i++) run.push(lobe[(first + i) % lobe.length]);
        const nearest = (p: [number, number]) => old.reduce((best, o, j) => (Math.hypot(o[0] - p[0], o[1] - p[1]) < Math.hypot(old[best][0] - p[0], old[best][1] - p[1]) ? j : best), 0);
        const ia = nearest(run[0]);
        const ib = nearest(run[run.length - 1]);
        // (a corner of the new wall a few steps from the old one's is left out: the wall goes straight to the old tower)
        const offOld = (p: [number, number], j: number) => Math.hypot(old[j][0] - p[0], old[j][1] - p[1]);
        while (run.length > 3 && offOld(run[0], ia) < 26) run = run.slice(1);
        while (run.length > 3 && offOld(run[run.length - 1], ib) < 26) run = run.slice(0, -1);
        const ig = nearest(gate);
        if (ia !== ib && run.length >= 3) {
          // (the old wall's corners from the one the run ends at back to the one it began at, by the way of the gate)
          const walk = (from: number, to: number, step: 1 | -1): number[] => {
            const got = [from];
            for (let j = from; j !== to; ) got.push((j = (j + step + old.length) % old.length));
            return got;
          };
          const forth = walk(ib, ia, 1);
          const back = walk(ib, ia, -1);
          const side = forth.includes(ig) === back.includes(ig) ? (forth.length <= back.length ? forth : back) : forth.includes(ig) ? forth : back;
          if (side.length <= old.length / 2 + 1) {
            for (const j of side) shared.add(old[j]);
            newTown = [...run, ...side.map((j) => old[j])];
            rings.push(newTown);
            allGates.push(gatesOf(newTown));
          }
        }
      }
    }
  }
  // ---- the further parts of a walled town whose ground was drawn: each large enough has a wall of its own, by its own
  // ground (the town's part on the far bank of its river, walled as the town is; the two walls end at the water, facing
  // one another over it). A part whose ground runs into the chief part's wall has none of its own
  if (mainRing >= 0 && chief) {
    for (const part of env.drawn!.parts.slice(1)) {
      if (part.areaM2 < WALLED_PART_M2) continue;
      const ring = layAlong(part);
      if (!ring || ring.filter((p) => insideM(rings[mainRing], ...p)).length > ring.length * 0.15) continue;
      rings.push(ring);
      allGates.push(gatesOf(ring));
    }
  }
  /** Lanes off a street: one every so often, to this side and that by turns. */
  const lanesOff = (line: RoadLine, first: number, every: () => number, length: () => number): RoadLine[] => {
    const out: RoadLine[] = [];
    const len = roadLength(line, s);
    let side = rnd() < 0.5 ? 1 : -1;
    for (let d = first; d < len - 25; d += every()) {
      const p = pointAlong(line, s, d);
      // (not where a street round the town leaves this one: that is the lane there)
      if (!p || roundEnds.some(([u, v]) => Math.hypot((p.x - cx) * s.mx - u, (p.y - cy) * s.my - v) < 26)) continue;
      const lane = lay([p.x, p.y], Math.atan2(p.tx * side, -p.ty * side) + (rnd() - 0.5) * (0.4 + 0.9 * loose), length(), false);
      if (lane) out.push(lane);
      side = -side;
    }
    return out;
  };
  const lines: RoadLine[] = arms.filter((l): l is RoadLine => !!l);
  /** Whether a street may be led straight from one point of the world to another: over dry ground of the place, on one side of every wall and clear of it, and not over the square. */
  const clearWay = (from: [number, number], to: [number, number], toSquare = false): boolean => {
    const zone = withinWall(...from);
    const steps = Math.max(1, Math.ceil(Math.hypot(...mOf(...to).map((v, i) => v - mOf(...from)[i])) / 6));
    for (let i = 1; i <= steps; i++) {
      const x = from[0] + ((to[0] - from[0]) * i) / steps;
      const y = from[1] + ((to[1] - from[1]) * i) / steps;
      if (!env.inPlace(x, y) || env.wetAt(x, y) || withinWall(x, y) !== zone || byWall(x, y, STREET_KEEP_M) || (!toSquare && overlaps({ id: '', x, y, w: 4, d: 4, rot: 0, storeys: 1, roof: 'flat', cover: 'tile' }, lot, s, 2))) return false;
    }
    return true;
  };
  /** The point of the square's edge nearest a point of the world, and how far off it is, metres (0 within the square). */
  const squareNear = (p: [number, number]): { at: [number, number]; d: number } => {
    const [X, Y] = mOf(...p);
    const u = X * c + Y * n;
    const v = -X * n + Y * c;
    const eu = Math.max(-hw, Math.min(hw, u));
    const ev = Math.max(-hd, Math.min(hd, v));
    return { at: at(eu, ev), d: Math.hypot(u - eu, v - ev) };
  };
  /** A street's points, metres about the middle: kept by its points, which are others once the street is changed. */
  const metres = new WeakMap<[number, number][], [number, number][]>();
  const metresOf = (line: RoadLine): [number, number][] => {
    let got = metres.get(line.pts);
    if (!got) metres.set(line.pts, (got = line.pts.map((p) => mOf(...p))));
    return got;
  };
  /** The point of a street nearest a point of the world, and how far off it is, metres; null: none nearer than `within`. */
  const nearOn = (p: [number, number], within: number, line: RoadLine): { at: [number, number]; d: number } | null => {
    const [u, v] = mOf(...p);
    const pts = metresOf(line);
    let best: { at: [number, number]; d: number } | null = null;
    let [au, av] = pts[0];
    for (let k = 1; k < pts.length; k++) {
      const [bu, bv] = pts[k];
      const reach = best ? best.d : within;
      if (!(Math.min(au, bu) - reach > u || Math.max(au, bu) + reach < u || Math.min(av, bv) - reach > v || Math.max(av, bv) + reach < v)) {
        const du = bu - au;
        const dv = bv - av;
        const t = Math.max(0, Math.min(1, ((u - au) * du + (v - av) * dv) / (du * du + dv * dv || 1)));
        const d = Math.hypot(u - au - du * t, v - av - dv * t);
        if (d < reach) {
          const [a, b] = [line.pts[k - 1], line.pts[k]];
          best = { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d };
        }
      }
      au = bu;
      av = bv;
    }
    return best;
  };
  /** The point of the town's streets nearest a point of the world, of those `of` tells (by their place among the streets), and how far off; null: none nearer than `within`. */
  const streetNear = (p: [number, number], within: number, of: (i: number) => boolean): { at: [number, number]; d: number } | null => {
    let best: { at: [number, number]; d: number } | null = null;
    for (const i of roadsNear(lines, s, p[0], p[1], within)) if (of(i)) best = nearOn(p, best ? best.d : within, lines[i]) ?? best;
    return best;
  };
  /**
   * A lane's ends led on to the streets before them. A lane laid off a street stops where it comes near another street, a
   * few metres short of it, or at the wall, or blind in the open: where a street is that near it is led on to it, whichever
   * way it was going (a lane that stopped short of a street, as if the townsfolk had not trodden the last steps); where one
   * lies a little farther before it, it is led on to that (a lane went through where a street was at hand: the blind ones are
   * those with nothing before them).
   */
  const leadOn = (line: RoadLine): void => {
    const st = streets.find((o) => o.id === line.id);
    if (!st || st.points.length < 2) return;
    // (a street that goes all round, as one within a wall may, ends where it began)
    const [first, end] = [st.points[0], st.points[st.points.length - 1]];
    if (Math.hypot((first[0] - end[0]) * s.mx, (first[1] - end[1]) * s.my) <= LANE_TOUCH_M) return;
    for (const last of [true, false]) {
      // (a street out of the square begins at the square, and its far end is where the roads out of the town begin: only
      // where that end has stopped a few metres short of a street is it led on to it)
      if (st.main && !last) continue;
      const end = last ? st.points[st.points.length - 1] : st.points[0];
      const before = last ? st.points[st.points.length - 2] : st.points[1];
      // (the square is a street's as much as any street: a lane that ends at it meets it, and one that ends short of it is led on to its edge)
      const bySquare = squareNear(end);
      const byStreet = streetNear(end, LANE_GAP_M, (i) => lines[i] !== line);
      const near = byStreet && byStreet.d < bySquare.d ? byStreet : bySquare.d < LANE_GAP_M ? bySquare : byStreet;
      if (near && near.d <= LANE_TOUCH_M) continue;
      // (where to: the street just before it; else one ahead of it, the nearest the way it was going; else, for a lane that
      // ends blind well within the town, the street nearest it whichever way it lies, if not back the way it came: a town's
      // lanes run through its blocks, and a blind alley is left at its edge. The first that it may be led to straight)
      const [eu, ev] = mOf(...end);
      const heading = Math.atan2((end[1] - before[1]) * s.my, (end[0] - before[0]) * s.mx);
      const ahead = (): [number, number] | null => {
        let to: [number, number] | null = null;
        let least = LANE_JOIN_M;
        for (const i of roadsNear(lines, s, end[0], end[1], LANE_JOIN_M)) {
          const other = lines[i];
          if (other === line) continue;
          metresOf(other).forEach(([u, v], k) => {
            const d = Math.hypot(u - eu, v - ev);
            if (d >= least || Math.cos(Math.atan2(v - ev, u - eu) - heading) < 0.45) return;
            least = d;
            to = other.pts[k];
          });
        }
        return to;
      };
      const aside = (): [number, number] | null => {
        const got = streetNear(end, INNER_JOIN_M, (i) => lines[i] !== line);
        if (!got) return null;
        const [au, av] = mOf(...got.at);
        return Math.cos(Math.atan2(av - ev, au - eu) - heading) > -0.3 ? got.at : null;
      };
      let to: [number, number] | null = null;
      // (of the street and the square at hand, the nearer that may be led to straight)
      if (near) {
        for (const one of [near, near === bySquare ? byStreet : bySquare.d < LANE_GAP_M ? bySquare : null]) if (!to && one && clearWay(end, one.at, one === bySquare)) to = one.at;
      } else if (!st.main || withinWall(...end) > 0) {
        // (a street out of the square that stopped within the walls, short of the gate, is as blind as a lane: led on the same way)
        const one = ahead();
        to = one && clearWay(end, one) ? one : null;
        if (!to && farM(...end) < TOWN_M * INNER_SHARE) {
          const two = aside();
          to = two && clearWay(end, two) ? two : null;
        }
      }
      if (!to) continue;
      // (a lane that went a few metres past a street it crossed, as a planned town's last lanes past its last cross street, is
      // cut back to it: the street lies behind its end, on its own way)
      const [tu, tv] = mOf(...to);
      const back = Math.hypot(tu - eu, tv - ev) > 0.5 && Math.cos(Math.atan2(tv - ev, tu - eu) - heading) < -0.9 && st.points.length > 2;
      if (back) st.points = last ? [...st.points.slice(0, -1), to] : [to, ...st.points.slice(1)];
      else st.points = last ? [...st.points, to] : [to, ...st.points];
      line.pts = lineOf(st, s).pts;
      for (const q of line.pts) toLaid(mOf(...q));
    }
  };
  /**
   * The streets made one net: a piece of them that meets none of the rest (a lane laid where the streets about it had
   * stopped short, a row of a planned town's streets cut off by a wall) is joined to the nearest street of the rest by a
   * lane, where one may be led there straight. Pieces are told by the streets' points: two streets meet where a point of
   * one lies within a few metres of a point of the other (their points are a few metres apart along them).
   */
  const joinPieces = (): void => {
    const CELL = 8;
    const owner = new Map<number, number[]>();
    const key = (u: number, v: number) => Math.floor(u / CELL) * 65536 + Math.floor(v / CELL);
    const up = lines.map((_, i) => i);
    const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
    const at = lines.map(metresOf);
    at.forEach((pts, i) =>
      pts.forEach(([u, v]) => {
        const list = owner.get(key(u, v));
        if (list) list.push(i);
        else owner.set(key(u, v), [i]);
      }),
    );
    at.forEach((pts, i) => {
      for (const [u, v] of pts)
        for (let du = -1; du <= 1; du++)
          for (let dv = -1; dv <= 1; dv++)
            for (const j of owner.get(key(u + du * CELL, v + dv * CELL)) ?? []) {
              if (root(j) === root(i)) continue;
              if (at[j].some(([qu, qv]) => Math.abs(qu - u) < PIECE_TOUCH_M && Math.abs(qv - v) < PIECE_TOUCH_M && Math.hypot(qu - u, qv - v) < PIECE_TOUCH_M)) up[root(j)] = root(i);
            }
    });
    // (the rest is the piece the high street is of; each other piece, nearest first, joined to it where it may be)
    for (;;) {
      const chiefPiece = root(0);
      let best: { i: number; from: [number, number]; to: [number, number]; d: number } | null = null;
      for (let i = 0; i < lines.length; i++) {
        if (root(i) === chiefPiece) continue;
        for (const p of lines[i].pts) {
          const near = streetNear(p, best ? best.d : PIECE_JOIN_M, (j) => root(j) === chiefPiece);
          if (near && clearWay(p, near.at)) best = { i, from: p, to: near.at, d: near.d };
        }
      }
      if (!best) return;
      const line = push({ id: env.newId(), points: [best.from, best.to], widthM: LANE_M, main: false });
      lines.push(line);
      up.push(chiefPiece);
      up[root(best.i)] = chiefPiece;
    }
  };
  // ---- a street within each wall, along it: the lanes that come to the wall end at it, and not blind against the wall (the
  // Wallgasse, the pomerium street: a town kept the ground behind its wall open, for the watch to go round and to come to any
  // stretch of it). It runs a house's depth within the wall, and the houses stand on its inner side; it is not laid where the
  // wall is the waterfront, and it ends where the ground behind the wall is wet, steep or outside the place. A new town's runs
  // round it, along the old wall too, on the new town's side of it (the old town's runs on the old side). Laid now, before the streets round the town and the lanes,
  // so that they come to it; lanes are laid off it inward as off any street.
  const inside: RoadLine[] = [];
  for (const ring of rings) {
    const n = ring.length;
    if (n < 3) continue;
    // (which way round the ring runs: its inner side is to the left of a run that goes round anticlockwise)
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    const turn = area > 0 ? 1 : -1;
    const inward = (a: [number, number], b: [number, number]): [number, number] => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(-(b[1] - a[1]) / l) * turn, ((b[0] - a[0]) / l) * turn];
    };
    /** Whether a length of the wall, from a corner to the next, is no wall at all here: the waterfront. */
    const open = (j: number) => onShore.has(ring[j]) && onShore.has(ring[(j + 1) % n]);
    // (an old wall within the town's has a street on its outer side too: the ground before it, its ditch filled in,
    // was the first ground the city outgrew it on, and the lanes of the new quarters come to it)
    for (const side of oldWalls.has(ring) ? [1, -1] : [1]) {
      // (the line within the wall: each corner moved inward along the mean of its two lengths' inward ways, as far as keeps it so far from both)
      const within = ring.map((p, j): [number, number] => {
        const a = inward(ring[(j + n - 1) % n], p);
        const b = inward(p, ring[(j + 1) % n]);
        const mu = a[0] + b[0];
        const mv = a[1] + b[1];
        const l = Math.hypot(mu, mv) || 1;
        const far = (side * WALL_STREET_M) / Math.max(0.5, (mu * b[0] + mv * b[1]) / l);
        return [p[0] + (mu / l) * far, p[1] + (mv / l) * far];
      });
      /** A point of the line may be a street's: on dry and level ground of the place, within this wall and its own side of any other, clear of the walls and of the square. */
      const zone = (u: number, v: number) => withinWall(cx + u / s.mx, cy + v / s.my);
      const fits = (u: number, v: number, was: [number, number] | null): boolean => {
        const x = cx + u / s.mx;
        const y = cy + v / s.my;
        if (!env.inPlace(x, y) || env.wetAt(x, y) || insideM(ring, u, v) !== side > 0 || byWall(x, y, STREET_KEEP_M)) return false;
        if (overlaps({ id: '', x, y, w: 4, d: 4, rot: 0, storeys: 1, roof: 'flat', cover: 'tile' }, lot, s, 2)) return false;
        if (was && (zone(u, v) !== zone(...was) || Math.abs(env.groundAt(x, y) - env.groundAt(cx + was[0] / s.mx, cy + was[1] / s.my)) / Math.max(1, Math.hypot(u - was[0], v - was[1])) > WALL_STREET_STEEP)) return false;
        return true;
      };
      // (the line walked round, a point every few metres, from a corner where it is broken if there is one; the runs of points
      // that may be a street's are its stretches)
      const startAt = Math.max(0, Array.from({ length: n }, (_, j) => j).findIndex((j) => open(j)));
      const runs: [number, number][][] = [];
      let run: [number, number][] = [];
      let last: [number, number] | null = null;
      const close = () => {
        if (run.length > 1 && run.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]) : 0), 0) >= WALL_STREET_LEAST_M) runs.push(run);
        run = [];
        last = null;
      };
      for (let k = 0; k < n; k++) {
        const j = (startAt + k) % n;
        if (open(j)) {
          close();
          continue;
        }
        const a = within[j];
        const b = within[(j + 1) % n];
        const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
        for (let i = k === 0 || run.length === 0 ? 0 : 1; i <= steps; i++) {
          const p: [number, number] = [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps];
          if (fits(...p, last)) {
            run.push(p);
            last = p;
          } else close();
        }
      }
      // (a line not broken anywhere goes all round: its end is its beginning)
      if (runs.length === 0 && run.length === 0) continue;
      if (!ring.some((_, j) => open(j)) && runs.length && run.length && Math.hypot(run[run.length - 1][0] - runs[0][0][0], run[run.length - 1][1] - runs[0][0][1]) < 7) runs[0] = [...run, ...runs[0]];
      else close();
      for (const r of runs) inside.push(push({ id: env.newId(), points: thin(r.map(([u, v]): [number, number] => [cx + u / s.mx, cy + v / s.my])), widthM: LANE_M + 1, main: false }));
    }
  }
  // (where a wall the town outgrew was pulled down, a broad ring street where it stood, its ditch filled in: the Ring of Vienna,
  // the boulevards of Paris and of Moscow. It is broken where the ground is wet, steep or outside the place, as the wall was)
  for (const ring of razed) {
    const n = ring.length;
    const runs: [number, number][][] = [];
    let run: [number, number][] = [];
    const close = () => {
      if (run.length > 1 && (run.length - 1) * 6 >= WALL_STREET_LEAST_M) runs.push(run);
      run = [];
    };
    const startAt = Math.max(0, ring.findIndex((p, j) => onShore.has(p) && onShore.has(ring[(j + 1) % n])));
    for (let k = 0; k < n; k++) {
      const a = ring[(startAt + k) % n];
      const b = ring[(startAt + k + 1) % n];
      if (onShore.has(a) && onShore.has(b)) {
        close();
        continue;
      }
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
      for (let i = run.length ? 1 : 0; i <= steps; i++) {
        const p: [number, number] = [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps];
        const x = cx + p[0] / s.mx;
        const y = cy + p[1] / s.my;
        const fits = env.inPlace(x, y) && !env.wetAt(x, y) && !byWall(x, y, STREET_KEEP_M) && !overlaps({ id: '', x, y, w: 4, d: 4, rot: 0, storeys: 1, roof: 'flat', cover: 'tile' }, lot, s, 2) && (!run.length || Math.abs(env.groundAt(x, y) - env.groundAt(cx + run[run.length - 1][0] / s.mx, cy + run[run.length - 1][1] / s.my)) / 6 <= WALL_STREET_STEEP);
        if (fits) run.push(p);
        else close();
      }
    }
    if (!ring.some((p, j) => onShore.has(p) && onShore.has(ring[(j + 1) % n])) && runs.length && run.length > 1 && Math.hypot(run[run.length - 1][0] - runs[0][0][0], run[run.length - 1][1] - runs[0][0][1]) < 7) runs[0] = [...run, ...runs[0]];
    else close();
    for (const r of runs) inside.push(push({ id: env.newId(), points: thin(r.map(([u, v]): [number, number] => [cx + u / s.mx, cy + v / s.my])), widthM: STREET_M + 2, main: true }));
  }
  // ---- streets round the town, from one street out of the square to the next: with them the town is of blocks, each built
  // round its edge, and a lane ends at a street and not blind (a planned town has its own, by a line). No town is an
  // onion, ring within ring: its cross streets were made one at a time, each between two streets and where it was wanted.
  // So between each two streets out of the square a cross street lies at its own distance from the middle and does not
  // meet the next one across the street (they meet it a house or five apart, as cross streets do); here and there one is
  // wanting, and the block is a large one; and each runs nearer the straight way from street to street than the round one.
  /** Where streets round the town leave the streets out of the square, metres about the middle: no lane is laid off a street there. */
  const roundEnds: [number, number][] = [];
  if (form !== 'grid') {
    const armsNow = lines.slice();
    const spokes = armsNow.map((arm) => arm.pts[Math.min(arm.pts.length - 1, 12)]).map((p) => Math.atan2((p[1] - cy) * s.my, (p[0] - cx) * s.mx));
    const order = armsNow.map((_, k) => k).sort((p, q) => spokes[p] - spokes[q]);
    for (const share of size.rounds) {
      for (let k = 0; k < order.length && order.length > 1; k++) {
        const a = armsNow[order[k]];
        const b = armsNow[order[(k + 1) % order.length]];
        // (some are wanting, the more the looser the town is laid; fewer of the innermost: the middle of a town is of small blocks)
        if (rnd() < (share === size.rounds[0] ? 0.2 + 0.35 * loose : 0.25 + 0.4 * loose)) continue;
        // (each at its own distance, and at one street nearer the middle than at the other: it slants across its block)
        const far = TOWN_M * share * (0.7 + rnd() * 0.6);
        const from = a.pts.find((p) => farM(...p) >= far);
        const to = b.pts.find((p) => farM(...p) >= far * (0.8 + rnd() * 0.4));
        if (!from || !to) continue;
        const a0 = Math.atan2((from[1] - cy) * s.my, (from[0] - cx) * s.mx);
        const a1 = Math.atan2((to[1] - cy) * s.my, (to[0] - cx) * s.mx);
        const turn = (a1 - a0 + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
        if (turn > 2.6) continue;
        const r0 = farM(...from);
        const r1 = farM(...to);
        const steps = Math.max(2, Math.ceil((far * turn) / 24));
        // (how round it runs: 0 the straight way from street to street, 1 the round one; and a little to this side or that)
        // (the straight way between two streets far apart would cut through the middle of the town: the farther apart, the rounder)
        const round = Math.min(1, Math.max(rnd() * 0.5, 1 - 0.2 / (1 - Math.cos(turn / 2) + 1e-6)));
        const sway = (rnd() - 0.5) * 0.12;
        const [u0, v0] = mOf(...from);
        const [u1, v1] = mOf(...to);
        const pts: [number, number][] = [];
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const r = (r0 + (r1 - r0) * f) * (1 + sway * Math.sin(Math.PI * f));
          const u = (u0 + (u1 - u0) * f) * (1 - round) + Math.cos(a0 + turn * f) * r * round;
          const v = (v0 + (v1 - v0) * f) * (1 - round) + Math.sin(a0 + turn * f) * r * round;
          pts.push([cx + u / s.mx, cy + v / s.my]);
        }
        const zone = withinWall(...pts[0]);
        if (pts.some((p) => !env.inPlace(...p) || env.wetAt(...p) || withinWall(...p) !== zone || byWall(...p, 10) || overlaps({ id: '', x: p[0], y: p[1], w: 4, d: 4, rot: 0, storeys: 1, roof: 'flat', cover: 'tile' }, lot, s, 2))) continue;
        // (not through a cross street that is there: of two that would cross, the first stands)
        if (pts.slice(2, -2).some((p) => met(...p, 9))) continue;
        lines.push(push({ id: env.newId(), points: thin(pts), widthM: LANE_M + 1, main: false }));
        roundEnds.push([u0, v0], [u1, v1]);
      }
    }
  }
  // (the streets of a drawn town's further parts, and those within its walls: built along and lanes laid off them, as with any street)
  lines.push(...further, ...inside);
  if (form === 'grid') {
    // (a planned town: streets off the high street every 72 m, both ways, by a line; then the cross streets, through them all)
    for (const [k, how] of [[0, 'straight'], [1, 'straight'], [2, 'across'], [3, 'across']] as const) {
      const arm = arms[k];
      if (!arm) continue;
      for (let d = 72 - (k < 2 ? hw : hd) + 29; d < roadLength(arm, s) - 20; d += 72) {
        const p = pointAlong(arm, s, d);
        // (the town was planned within its wall: past the gate its street is a suburb's, built along and no more)
        if (!p || (walled.length && !withinWall(p.x, p.y))) continue;
        for (const side of [1, -1]) {
          const lane = lay([p.x, p.y], Math.atan2(p.tx * side, -p.ty * side), (k < 2 ? 190 : 215) * grown, false, how);
          if (lane) lines.push(lane);
        }
      }
    }
  } else {
    // (lanes off the streets, alleys off the lanes; in a city the lanes are longer and have an alley every so often, and the alleys their own)
    const lanes = lines.flatMap((arm) => lanesOff(arm, 50 + rnd() * (25 + 60 * loose), () => 78 + rnd() * (36 + 40 * loose), () => (90 + rnd() * 75) * Math.sqrt(grown)));
    const alleys = lanes.flatMap((lane) => (roadLength(lane, s) < 125 ? [] : lanesOff(lane, roadLength(lane, s) * (grown > 1 ? 0.3 : 0.45 + 0.2 * rnd()), () => (grown > 1 ? 80 + rnd() * 40 : 1e6), () => (60 + rnd() * 50) * Math.sqrt(grown))));
    const courts = grown > 1 ? alleys.flatMap((alley) => (roadLength(alley, s) < 110 ? [] : lanesOff(alley, roadLength(alley, s) * (0.4 + 0.2 * rnd()), () => 1e6, () => 55 + rnd() * 45))) : [];
    lines.push(...lanes, ...alleys, ...courts);
  }
  // ---- a town on a steep hillside: terraces. Streets cannot climb the slope, so they run along it, one above the other,
  // each with a row of houses on its upper side and its lower, the houses' backs against the rise (the towns of the Alps
  // and of the Ligurian coast, Amalfi's, Lauterbrunnen's and Gruyères' rows); and between them stairs and steep lanes go
  // straight up from one terrace to the next.
  if (terraced && form !== 'grid') {
    const up = Math.atan2(gy, gx) + Math.PI;
    const terraces: RoadLine[] = [];
    for (let k = 1; k * TERRACE_M < TOWN_M * 0.95; k++)
      for (const side of [1, -1]) {
        const off = k * TERRACE_M * side;
        const from: [number, number] = [cx + (Math.cos(up) * off) / s.mx, cy + (Math.sin(up) * off) / s.my];
        if (!env.inPlace(...from) || env.wetAt(...from) || met(...from, TERRACE_M * 0.4)) continue;
        const reach = Math.sqrt(Math.max(0, TOWN_M * TOWN_M - off * off));
        for (const turn of [Math.PI / 2, -Math.PI / 2]) {
          const terrace = lay(from, up + turn, reach, false);
          if (terrace) terraces.push(terrace);
        }
      }
    // (the stairs: every so far along a terrace, straight up the slope to the next one above, where it is near)
    for (const t of terraces) {
      const len = roadLength(t, s);
      for (let d = 30 + rnd() * 40; d < len - 15; d += STAIR_EVERY_M * (0.8 + rnd() * 0.4)) {
        const p = pointAlong(t, s, d);
        if (!p) continue;
        const pts: [number, number][] = [[p.x, p.y]];
        let reached = false;
        for (let r = 4; r <= TERRACE_M * 1.6; r += 4) {
          const q: [number, number] = [p.x + (Math.cos(up) * r) / s.mx, p.y + (Math.sin(up) * r) / s.my];
          if (!env.inPlace(...q) || env.wetAt(...q) || byWall(q[0], q[1], 6)) break;
          pts.push(q);
          if (r > 10 && met(...q, 3)) {
            reached = true;
            break;
          }
        }
        if (reached && pts.length > 3) lines.push(push({ id: env.newId(), points: [pts[0], pts[pts.length - 1]], widthM: LANE_M, main: false }));
      }
    }
    lines.push(...terraces);
  }
  // ---- by the water: the street that goes down to it ends at the bank; a bridge and a suburb beyond, or a street along the shore
  const quays: RoadLine[] = [];
  if (water && (form === 'bridge' || form === 'harbour')) {
    const street = arms[down];
    let end = street?.pts[street.pts.length - 1];
    // (a town whose ground was drawn: a street from the nearest of its streets down to the shore of its ground, where its harbour is)
    if (shore && form === 'harbour') {
      const near = streetNear(shore.at, TOWN_M * 2, () => true);
      end = near ? shore.at : undefined;
      if (near && near.d > 12) lines.push(push({ id: env.newId(), points: [near.at, [(near.at[0] + shore.at[0]) / 2, (near.at[1] + shore.at[1]) / 2], shore.at], widthM: STREET_M, main: true }));
    }
    // (a town on a steep shore: the street down to the water stopped where the ground fell too steeply for carts. A
    // stepped street goes on from it straight down to the water, as the stair-streets of Amalfi, Positano and Dubrovnik
    // come down to their harbours, and the quay is laid at its foot)
    if (!shore && !arms[down]) end = at(0, down === 2 ? hd : -hd);
    if (end && !shore && !nearestWater(env, end[0], end[1], 130)) {
      const far = nearestWater(env, end[0], end[1], STAIR_DOWN_M);
      if (far) {
        const steps: [number, number][] = [end];
        for (let d = 4; d <= far.d + 4; d += 4) {
          const q: [number, number] = [end[0] + (Math.cos(far.a) * d) / s.mx, end[1] + (Math.sin(far.a) * d) / s.my];
          if (!env.inPlace(...q) || env.wetAt(...q)) break;
          steps.push(q);
        }
        const foot = steps[steps.length - 1];
        if (steps.length > 3 && nearestWater(env, foot[0], foot[1], 20)) {
          const stair = push({ id: env.newId(), points: [end, foot], widthM: STREET_M, main: true });
          lines.push(stair);
          end = foot;
        }
      }
    }
    const here = end ? nearestWater(env, end[0], end[1], 130) : null;
    if (!end || !here) form = 'market';
    else if (form === 'bridge') {
      const broad = breadth(env, end[0], end[1], here.a, here.d, 400);
      const far = here.d + broad + 46;
      const over: [number, number] = [end[0] + (Math.cos(here.a) * far) / s.mx, end[1] + (Math.sin(here.a) * far) / s.my];
      if (broad > BRIDGE_GREAT_M[env.size ?? 'town'] || !env.inPlace(...over) || env.wetAt(...over)) form = water.broad > BRIDGE_MOST_M ? 'harbour' : 'market';
      else {
        // (the street over the river, the bridge in its midst; beyond it a suburb: a street along the far bank and one on from
        // the bridge. A city's is a quarter of its own, as far along the bank as the city's own streets reach, its lanes off them)
        lines.push(push({ id: env.newId(), points: [end, [(end[0] + over[0]) / 2, (end[1] + over[1]) / 2], over], widthM: STREET_M, main: true }));
        const across = Math.pow(grown, 0.8);
        const beyond = [lay(over, here.a + Math.PI / 2, (140 + rnd() * 50) * across, true, 'no', 46), lay(over, here.a - Math.PI / 2, (140 + rnd() * 50) * across, true, 'no', 46), lay(over, here.a, (130 + rnd() * 60) * across, true)].filter((l): l is RoadLine => !!l);
        lines.push(...beyond, ...beyond.flatMap((l) => lanesOff(l, 60 + rnd() * 20, () => (90 + rnd() * 30) * Math.min(1.6, across), () => 70 + rnd() * 50)));
        // (a river town's landing: a quay along its own bank, one way from the bridge's foot; a city's both ways, and on the far bank too)
        const both = grown > 1.3;
        const ways = both ? [1, -1] : [rnd() < 0.5 ? 1 : -1];
        for (const [from, a] of [[end, here.a], ...(both ? [[over, here.a + Math.PI]] : [])] as [[number, number], number][])
          for (const w of ways) {
            const landing = lay(from, a + w * (Math.PI / 2), (90 + rnd() * 50) * across, true, 'no', QUAY_KEEP_M);
            if (landing) {
              quays.push(landing);
              lines.push(landing);
            }
          }
      }
    } else {
      // (the quay: a street along the shore both ways from where the town's street comes down to it)
      // (the street may end at the water's very edge: the quay leaves it where the quay is to run, some way back)
      const back = Math.max(0, QUAY_KEEP_M - here.d);
      const start: [number, number] = [end[0] - (Math.cos(here.a) * back) / s.mx, end[1] - (Math.sin(here.a) * back) / s.my];
      for (const turn of [Math.PI / 2, -Math.PI / 2]) {
        // (the quay goes on past the lanes that come down to the water, to the wall; a town whose ground was drawn has it along all its shore)
        const length = seaside ? TOWN_M * (0.8 + rnd() * 0.25) : (150 + rnd() * 60) * grown;
        const quay = lay(start, here.a + turn, shore ? TOWN_M * 2 : length, true, 'no', QUAY_KEEP_M, true);
        if (quay) quays.push(quay);
      }
      lines.push(...quays);
    }
  }
  // (no quay laid, by the sea or at a bridge's foot: it did not live by a harbour, whatever water is beyond its fields)
  if (!quays.length) history = withoutHarbour(history, grow);
  // ---- the streets made one net: every lane ends at a street, and no streets stand apart from the rest
  for (const line of lines) leadOn(line);
  // (a street out of the square that ended blind may have had a lane led on to near its end since: it is led on to it now)
  const mains = new Set(streets.filter((st) => st.main).map((st) => st.id));
  for (const line of lines.filter((l) => mains.has(l.id))) leadOn(line);
  joinPieces();
  progress?.(streets, []);
  // (the square's four sides: houses stand along them as along streets, facing the square)
  const corners = [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)];
  const edges: RoadLine[] = corners.map((from, k) => {
    const to = corners[(k + 1) % 4];
    const steps = Math.ceil(Math.hypot(...mOf(to[0], to[1]).map((v, i) => v - mOf(from[0], from[1])[i])) / 4);
    return { id: `${square.id}-side-${k}`, pts: Array.from({ length: steps + 1 }, (_, i): [number, number] => [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]), halfM: 0.5 };
  });

  // ---- where a building may stand
  const roads = [...env.roads.filter((r) => r.pts.some((p) => farM(...p) < 900)), ...lines];
  const made: Building[] = [];
  /** The small squares of a city's parishes: kept clear as the market square is. */
  const parishes: Plot[] = [];
  /** The open ground that goes with a building or with the town, kept clear as the squares are: a churchyard, a cloister's garden, a great house's garden, the fairground (see groundOf). */
  const grounds: Plot[] = [];
  const near = new Near(s);
  for (const b of env.buildings) if (farM(b.x, b.y) < 1200) near.add(b);
  /** The harbour's open ground, kept clear as the squares are: the lengths of its wharf, the shipwright's timber yard; and its piers. */
  const wharf: Plot[] = [];
  const piers: Plot[] = [];
  /** Whether a building or a plot lies too far from a plot to meet it: farther apart, either way, than both their half diagonals and a gap (asked first, for to ask whether two meet is dear and a town asks it of thousands). */
  const apart = (b: { x: number; y: number; w: number; d: number }, o: { x: number; y: number; w: number; d: number }, gap: number): boolean => {
    const reach = (Math.hypot(b.w, b.d) + Math.hypot(o.w, o.d)) / 2 + gap;
    return Math.abs(o.x - b.x) * s.mx > reach || Math.abs(o.y - b.y) * s.my > reach;
  };
  /** Whether a building or a plot meets any of these plots. */
  const meets = (b: Building, list: Plot[], gap: number): boolean => list.some((o) => !apart(b, o, gap) && overlaps(b, planOf(o), s, gap));
  /** What stands on a quay by the water, on ground high water covers: the quay was raised under them (see VillageEnv.floodAt). */
  const QUAYSIDE = new Set(['crane', 'customs', 'warehouse', 'shipyard', 'stalls'].map((id) => kindIn(env.style, id)));
  /** Whether a building may stand: on the town's ground (`ground`: on other ground, a citadel marked apart from it), clear of what stands and of the streets, on dry land. */
  const free = (b: Building, row: Building[] = [], gap = 1, onSquare = false, ground: (x: number, y: number) => boolean = env.inPlace): boolean =>
    ground(b.x, b.y) &&
    (onSquare || apart(b, lot, 0.5) || !overlaps(b, lot, s, 0.5)) &&
    (onSquare || !wharf.some((o) => Math.abs(o.x - b.x) * s.mx < 40 && Math.abs(o.y - b.y) * s.my < 40 && overlaps(b, planOf(o), s, 0.5))) &&
    !meets(b, parishes, 0.5) &&
    !meets(b, grounds, 0.5) &&
    !near.about(b, made).some((o) => overlaps(b, o, s, gap)) &&
    !row.some((o) => overlaps(b, o, s, gap)) &&
    !onRoad(b, roads, s) &&
    !inWater(b, s, env.wetAt) &&
    ((b.kind !== undefined && QUAYSIDE.has(b.kind)) || !flooded(b, s, env.floodAt)) &&
    // (a terraced town's houses are built into the slope, their lower side on a storey of stone: they stand where the ground under them falls by up to half their length)
    (terraced ? groundUnder(b, s, env.groundAt).drop <= Math.max(b.w, b.d) * TERRACE_HOUSE_FALL : !groundUnder(b, s, env.groundAt).steep);
  const cover = pick(TOWN_COVERS, rnd());
  const tones = [0, 1, 2].map(() => Math.floor(rnd() * COVER_TONES));
  // (a kind of the common pack is built as the town's people and faith build it: see model/styles.ts)
  const kind = (id: string): BuildingShape => {
    const own = kindIn(env.style, id);
    return { ...kindOf(own)!.shape, kind: own, cover, tone: tones[0] };
  };
  /** The last building made, if it is a house of prayer, laid as its faith asks where it has room to lie so: whatever way its street runs. */
  const head = headOf(env.style);
  const hallow = () => {
    const b = made[made.length - 1];
    if (head === null || !b || !isTemple(b.kind)) return;
    made.pop();
    const turned = { ...b, rot: head };
    made.push(free(turned) ? turned : b);
  };
  /** Whether open ground may lie there: on dry ground of the place, within as many walls as `zone` says and clear of them, off the streets and the squares, clear of every building but its own and of every other ground. */
  const groundFree = (p: Plot, zone: number, owner: Building | null): boolean => {
    const plan = planOf(p);
    if (!env.inPlace(p.x, p.y) || inWater(plan, s, env.wetAt) || onRoad(plan, roads, s) || overlaps(plan, lot, s, 0.5)) return false;
    const c = Math.cos(p.rot);
    const n = Math.sin(p.rot);
    for (const [fu, fv] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      const x = p.x + ((fu * p.w) / 2 * c - (fv * p.d) / 2 * n) / s.mx;
      const y = p.y + ((fu * p.w) / 2 * n + (fv * p.d) / 2 * c) / s.my;
      if (!env.inPlace(x, y) || withinWall(x, y) !== zone || byWall(x, y, 4)) return false;
    }
    if (meets(plan, parishes, 1) || meets(plan, wharf, 1) || meets(plan, piers, 1) || meets(plan, grounds, 1)) return false;
    return !near.about(p, made, Math.hypot(p.w, p.d) / 2 + 30).some((o) => o !== owner && !apart(plan, o, 0.8) && overlaps(plan, o, s, 0.8));
  };
  /**
   * The open ground that goes with a building, laid by it: behind it, away from the street it stands by, as broad as it and so
   * much more on either side. `about`: the building is in it, at its front (a churchyard about its church); else it begins at
   * the building's back. `ways`: so many of its sides are tried, the one away from the street
   * first, then its flanks, then its front. The first of the sizes asked that has room (see groundFree) is kept; null: none.
   */
  const groundOf = (b: Building, use: PlotUse, backs: number[], sides: number[], about: boolean, ways = 1): Plot | null => {
    let street: { x: number; y: number; d: number } | null = null;
    for (const line of [...edges, ...roadsNear(roads, s, b.x, b.y, 80).map((i) => roads[i])]) {
      const to = nearestOnRoad(line, s, b.x, b.y, 80);
      if (to && to.d <= 80 && (!street || to.d < street.d)) street = to;
    }
    const away = street ? Math.atan2((b.y - street.y) * s.my, (b.x - street.x) * s.mx) : b.rot + Math.PI / 2;
    const cr = Math.cos(b.rot);
    const sr = Math.sin(b.rot);
    const du = Math.cos(away) * cr + Math.sin(away) * sr;
    const dv = -Math.cos(away) * sr + Math.sin(away) * cr;
    // (its sides: 0 the end along its length, 1 the side across it, 2 and 3 the others; the one away from the street first)
    const first = Math.abs(du) > Math.abs(dv) ? (du > 0 ? 0 : 2) : dv > 0 ? 1 : 3;
    const zone = withinWall(b.x, b.y);
    // (of the sizes that have room the largest, and none more than twice and a half as long as it is broad: a garden, not a strip)
    let best: Plot | null = null;
    for (const k of [0, 1, 3, 2].slice(0, ways)) {
      const side = (first + k) % 4;
      const alongW = side % 2 === 0;
      const sign = side < 2 ? 1 : -1;
      const half = alongW ? b.w / 2 : b.d / 2;
      const other = alongW ? b.d / 2 : b.w / 2;
      for (const back of backs)
        for (const aside of sides) {
          const lo = about ? -half : half + 0.6;
          const hi = half + back;
          const wide = 2 * (other + aside);
          if (Math.max(hi - lo, wide) > 2.5 * Math.min(hi - lo, wide) || (best && (hi - lo) * wide <= best.w * best.d)) continue;
          const mid = ((lo + hi) / 2) * sign;
          const [ou, ov] = alongW ? [mid, 0] : [0, mid];
          const plot: Plot = { id: '', x: b.x + (ou * cr - ov * sr) / s.mx, y: b.y + (ou * sr + ov * cr) / s.my, w: alongW ? hi - lo : wide, d: alongW ? wide : hi - lo, rot: b.rot, use };
          if (groundFree(plot, zone, b)) best = plot;
        }
    }
    if (!best) return null;
    best.id = env.newId();
    grounds.push(best);
    return best;
  };
  /** A great house's garden by it: walks, lawns and beds of flowers, a fountain, trees along its hedge (the castle's, the manor's: the pleasure garden of the Middle Ages, the hortus deliciarum, before the gardens of the Renaissance laid it out larger). */
  const pleasance = (b: Building): Plot | null => groundOf(b, 'pleasance', [44, 34, 26, 18], [8, 4, 0], false, 4);
  /** A churchyard about a church: the parish was buried about its church, within a low wall, the church in its midst a little nearer the street. */
  const churchyard = (b: Building | undefined): void => {
    if (!b || !isTemple(b.kind) || (env.style?.faith ?? 'church') !== 'church') return;
    groundOf(b, 'churchyard', b.kind === 'chapel' ? [12, 8, 5] : [26, 20, 14, 9, 5], [10, 7, 4, 2, 0], true, 3);
  };

  // ---- the gates of the walls pulled down: one in two left standing in the ring street, where the street out of the square goes through it (the Porte Saint-Denis, the Ishtar gate of the old town)
  for (const [ri, ring] of razed.entries())
    for (let j = 0; j < ring.length; j++) {
      const way = razedGates[ri][j];
      if (way === undefined || rnd() < 0.5) continue;
      const gate: Building = { id: env.newId(), x: cx + ring[j][0] / s.mx, y: cy + ring[j][1] / s.my, ...kindOf('gatehouse')!.shape, kind: 'gatehouse', rot: way + Math.PI / 2, cover: 'slate', tone: tones[1] };
      if (env.wetAt(gate.x, gate.y) || near.about(gate, made).some((o) => overlaps(gate, o, s, 1))) continue;
      made.push(gate);
    }
  // ---- the wall's pieces: a gatehouse where a street out of the square goes through, towers at its other corners, lengths of wall between; a castle on its highest ground
  for (const [ri, ring] of rings.entries()) {
    const gates = allGates[ri];
    const world = ([u, v]: [number, number]): [number, number] => [cx + u / s.mx, cy + v / s.my];
    const stone = { cover: 'slate' as RoofCover, tone: tones[1] };
    for (let j = 0; j < ring.length; j++) {
      const [x, y] = world(ring[j]);
      const next = ring[(j + 1) % ring.length];
      const prev = ring[(j + ring.length - 1) % ring.length];
      const along = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
      // (the waterfront: no wall along it, and no tower but the two the wall ends in at the water's edge)
      const front = onShore.has(ring[j]) && onShore.has(next);
      // (a new town's wall where it is the old town's: built with the old wall, its towers the old wall's)
      const olds = shared.has(ring[j]) && ri !== mainRing;
      if (!olds && !env.wetAt(x, y) && !(front && onShore.has(prev))) made.push(gates[j] !== undefined ? { id: env.newId(), x, y, ...kindOf('gatehouse')!.shape, kind: 'gatehouse', rot: gates[j]! + Math.PI / 2, ...stone } : { id: env.newId(), x, y, ...kindOf(j % 2 ? 'roundtower' : 'tower')!.shape, kind: j % 2 ? 'roundtower' : 'tower', rot: along, ...stone });
      // (the wall on to the next corner, from this corner's tower or gatehouse to the next one's: in lengths no longer than a building may be)
      const len = Math.hypot(next[0] - ring[j][0], next[1] - ring[j][1]);
      if (front || (olds && shared.has(next))) continue;
      // (a gatehouse stands square to its street and a tower to the wall's run, neither to this length of it: the wall stops short of their corners)
      const from = gates[j] !== undefined ? 9.5 : 5.3;
      const to = len - (gates[(j + 1) % ring.length] !== undefined ? 9.5 : 5.3);
      const pieces = Math.ceil((to - from) / WALL_PIECE_M);
      for (let p = 0; p < pieces && to - from >= WALL_SHORTEST_M; p++) {
        const at = from + ((to - from) * (p + 0.5)) / pieces;
        const mid: [number, number] = [ring[j][0] + ((next[0] - ring[j][0]) * at) / len, ring[j][1] + ((next[1] - ring[j][1]) * at) / len];
        const [mx, my] = world(mid);
        if (env.wetAt(mx, my)) continue;
        made.push({ id: env.newId(), x: mx, y: my, ...kindOf('wall')!.shape, kind: 'wall', w: (to - from) / pieces, rot: Math.atan2(next[1] - ring[j][1], next[0] - ring[j][0]), ...stone });
      }
    }
    // (the castle: on the height within the outer wall, if the town has one; else by the wall's highest corner; on level
    // ground, by the corner farthest from the gates; where there is room. A citadel marked by hand stands at its mark: below)
    if (ri !== mainRing || marks?.citadel) continue;
    // (a hill within the wall that stands well above the square is the castle's: a castle was set on the height that
    // commands a town, and the town lay under it. It looks down on the town, and a lane leads down from its gate)
    const top: { x: number; y: number; h: number }[] = [];
    const h0 = env.groundAt(cx, cy);
    for (let v = -WALL_M; v <= WALL_M; v += 24)
      for (let u = -WALL_M; u <= WALL_M; u += 24) {
        const x = cx + u / s.mx;
        const y = cy + v / s.my;
        if (Math.hypot(u, v) < 90 || !insideOf(ring, x, y) || byWall(x, y, 36) || env.wetAt(x, y)) continue;
        const h = env.groundAt(x, y);
        if (h - h0 >= CASTLE_RISE_M) top.push({ x, y, h });
      }
    top.sort((p, q) => q.h - p.h);
    let onHill = false;
    for (const t of top.slice(0, 12)) {
      const down = Math.atan2((cy - t.y) * s.my, (cx - t.x) * s.mx);
      const castle: Building = { id: env.newId(), ...kindOf('castle')!.shape, kind: 'castle', x: t.x, y: t.y, rot: down + Math.PI, ...stone };
      if (!free(castle)) continue;
      made.push(castle);
      pleasance(castle);
      const gate: [number, number] = [t.x + (Math.cos(down) * (castle.w / 2 + 5)) / s.mx, t.y + (Math.sin(down) * (castle.w / 2 + 5)) / s.my];
      // (straight down to the town: left to itself a lane turns along the slope, and would run round the hill)
      const lane = lay(gate, down, 260, false, 'straight');
      if (lane) {
        leadOn(lane);
        lines.push(lane);
        roads.push(lane);
      }
      onHill = true;
      break;
    }
    if (onHill) continue;
    const gateAt = gates.flatMap((g, j) => (g === undefined ? [] : [j]));
    const fromGate = (j: number) => Math.min(...[...gateAt, -1e6].map((g) => Math.min(Math.abs(g - j), ring.length - Math.abs(g - j))));
    const order = ring.map((_, j) => j).filter((j) => gates[j] === undefined).sort((p, q) => Math.round(env.groundAt(...world(ring[q])) - env.groundAt(...world(ring[p]))) || fromGate(q) - fromGate(p));
    // (just within the wall, or a little farther in, past the street within the wall and the lanes off it)
    place: for (const j of order.slice(0, 12))
      for (const back of CASTLE_BACK_M) {
        const [hu, hv] = ring[j];
        const inward = Math.max(0, Math.hypot(hu, hv) - back) / (Math.hypot(hu, hv) || 1);
        const castle: Building = { id: env.newId(), ...kindOf('castle')!.shape, kind: 'castle', x: cx + (hu * inward) / s.mx, y: cy + (hv * inward) / s.my, rot: Math.atan2(hv, hu), ...stone };
        if (!free(castle)) continue;
        made.push(castle);
        pleasance(castle);
        break place;
      }
  }

  // ---- a citadel marked by hand: the castle at the mark, walled town or not, facing the town, a lane down from its gate to the town's streets
  if (marks?.citadel) {
    const [kx, ky] = marks.citadel;
    const stone = { cover: 'slate' as RoofCover, tone: tones[1] };
    citadel: for (let r = 0; r <= CITADEL_MARK_M; r += 8)
      for (let k = 0; k < (r ? Math.ceil((2 * Math.PI * r) / 8) : 1); k++) {
        const a = r ? (k / Math.ceil((2 * Math.PI * r) / 8)) * 2 * Math.PI : 0;
        const x = kx + (Math.cos(a) * r) / s.mx;
        const y = ky + (Math.sin(a) * r) / s.my;
        if (env.wetAt(x, y)) continue;
        const down = Math.atan2((cy - y) * s.my, (cx - x) * s.mx);
        const castle: Building = { id: env.newId(), ...kindOf('castle')!.shape, kind: 'castle', x, y, rot: down + Math.PI, ...stone };
        if (!free(castle, [], 1, false, marks.place)) continue;
        made.push(castle);
        pleasance(castle);
        // (its lane goes to the nearest street on its own side of the wall: one led straight at the town would end blind under the wall)
        const side = withinWall(x, y);
        const [gu, gv] = mOf(x, y);
        let to: [number, number] | null = null;
        for (const list of laidAt.values())
          for (const q of list)
            if ((!to || Math.hypot(q[0] - gu, q[1] - gv) < Math.hypot(to[0] - gu, to[1] - gv)) && withinWall(cx + q[0] / s.mx, cy + q[1] / s.my) === side) to = q;
        const way = to ? Math.atan2(to[1] - gv, to[0] - gu) : down;
        const gate: [number, number] = [x + (Math.cos(way) * (castle.w / 2 + 5)) / s.mx, y + (Math.sin(way) * (castle.w / 2 + 5)) / s.my];
        // (straight from its gate to that street, where one is near enough; else led over the land towards the town)
        const lane = to && Math.hypot(to[0] - gu, to[1] - gv) < CITADEL_LANE_M ? push({ id: env.newId(), points: [gate, [cx + to[0] / s.mx, cy + to[1] / s.my]], widthM: LANE_M, main: false }) : lay(gate, way, Math.min(900, Math.max(60, farM(x, y) - 20)), false, 'straight');
        if (lane) {
          leadOn(lane);
          lines.push(lane);
          roads.push(lane);
        }
        break citadel;
      }
  }

  // ---- on the square: the market hall and the well
  const hall: Building = { id: env.newId(), ...kind('markethall'), x: at(-hw * 0.32, 0)[0], y: at(-hw * 0.32, 0)[1], rot };
  // (a hall longer than the square has room for, a covered market, is built as long as the square lets it)
  let hasHall = false;
  for (const fit of [1, 0.85, 0.72, 0.6]) {
    const fitted = { ...hall, w: hall.w * fit, d: hall.d * Math.max(fit, 0.8) };
    if (!free(fitted, [], 1, true)) continue;
    made.push(fitted);
    hasHall = true;
    break;
  }
  const fountain: Building = { id: env.newId(), ...kind('fountain'), cover: 'slate', x: at(hw * 0.5, hd * 0.2)[0], y: at(hw * 0.5, hd * 0.2)[1], rot };
  if (free(fountain, [], 1, true)) made.push(fountain);
  // (the market's stalls: rows of them on the square, by the hall)
  for (let k = 0; k < 6; k++) {
    const stall: Building = { id: env.newId(), ...kind('stalls'), cover: 'shingle', tone: tones[k % 3], x: 0, y: 0, rot };
    [stall.x, stall.y] = at(hw * (0.08 + 0.26 * (k % 3)) + (rnd() - 0.5) * 2, hd * (k < 3 ? -0.5 : 0.62) + (rnd() - 0.5));
    if (free(stall, [], 1, true)) made.push(stall);
  }
  // ---- by the square, facing it: the church, the town hall, the inns, a warehouse
  const facing = (id: string, side: number, share: number, more: Partial<BuildingShape> = {}) => {
    const edge = edges[side];
    for (const of of [1, -1] as const) {
      const b = settleBeside({ id: env.newId(), x: 0, y: 0, ...kind(id), ...more }, edge, of, roadLength(edge, s) * share, s, (o) => free(o), 30);
      if (b) return made.push(b);
    }
    return 0;
  };
  // (each by a side of its own where there is room; where a side is too short, as a market street's ends are, by another)
  const beside = (id: string, sides: [number, number][], more: Partial<BuildingShape> = {}) => sides.some(([side, share]) => facing(id, side, share, more));
  // (a market that is a street has no room in its midst for a hall: it stands by its side)
  if (!hasHall) beside('markethall', [[1, 0.5], [3, 0.5], [0, 0.3], [2, 0.7]]);
  const hasTemple = beside('church', [[0, 0.5], [2, 0.5]], { cover: 'slate' });
  // (its churchyard is laid when the harbour is: the quay's corner is the customs house's)
  let mainChurch: Building | undefined;
  if (hasTemple) {
    hallow();
    mainChurch = made[made.length - 1];
  }
  beside('townhall', [[1, 0.5], [2, 0.2], [0, 0.2]], { cover: 'slate' });
  beside('guildhall', [[3, 0.5], [2, 0.5], [0, 0.85]], { cover: 'slate' });
  const inns = [beside('inn', [[2, 0.3], [0, 0.8]])];
  beside('warehouse', [[2, 0.75], [0, 0.15]]);
  inns.push(beside('inn', [[3, 0.15], [2, 0.9], [0, 0.9]]));
  // (the houses of its merchants: on the square, where there is a side left)
  for (const [side, share] of [[0, 0.12], [2, 0.08], [0, 0.92], [1, 0.1], [3, 0.88]] as const) facing('merchant', side, share);
  // ---- the harbour. A quay is not a street with a few stores on it: the stretch of it nearest the town's street down to
  // the water is the harbour, and it is built for ships (the waterfronts of the trading towns of the north and of the
  // inland sea alike: Bergen's wharf, Lübeck's, Gdańsk's with its crane). The ground between the quay and the water is a
  // paved wharf, open, with piers out from it every so far; a crane stands on it at the first pier's foot; fish is sold
  // from stalls on it. On the land side stand the customs house, at the corner where the street comes down, and
  // warehouses, wall to wall; merchants live along the quay (their houses are made of the row built there, below). At the
  // quay's far end, past the last warehouse, is the shipwright's yard: a shed by the water, a slip down into it, timber
  // stacked beside. A river town's landing is the same in little: a wharf, a pier or two, a few warehouses.
  const harbour = form === 'harbour';
  const port = PORT[env.size ?? 'town'];
  /** How far the water is from a point the way of an angle, metres; null: not within `most`. */
  const shoreAt = (x: number, y: number, a: number, most: number): number | null => {
    for (let d = 1; d <= most; d++) if (env.wetAt(x + (Math.cos(a) * d) / s.mx, y + (Math.sin(a) * d) / s.my)) return d;
    return null;
  };
  /** The water side of a quay at a point of it: which way the water is, square to the quay, and how far; null: no water at hand. */
  const waterside = (p: { x: number; y: number; tx: number; ty: number }): { a: number; d: number } | null => {
    const t = Math.atan2(p.ty, p.tx);
    let best: { a: number; d: number } | null = null;
    for (const a of [t + Math.PI / 2, t - Math.PI / 2]) {
      const d = shoreAt(p.x, p.y, a, 60);
      if (d !== null && (!best || d < best.d)) best = { a, d };
    }
    return best;
  };
  const off = (p: { x: number; y: number }, a: number, m: number): [number, number] => [p.x + (Math.cos(a) * m) / s.mx, p.y + (Math.sin(a) * m) / s.my];
  /** How much of each quay, from the street down to the water, is the harbour, metres. */
  const harbours: { quay: RoadLine; stretch: number }[] = [];
  for (const [qi, quay] of quays.entries()) {
    const len = roadLength(quay, s);
    // (a great port's is the longer, and a town whose ground was drawn far larger than it builds is not so much the greater a port)
    const stretch = Math.min(len - 6, harbour ? (60 + 55 * Math.min(grown, 3)) * port.stretch : 50 + 25 * grown);
    const first = pointAlong(quay, s, Math.min(len / 2, 24));
    const to0 = first && waterside(first);
    if (!first || !to0 || stretch < 30) continue;
    harbours.push({ quay, stretch });
    const land = nearestOnRoad(quay, s, ...off(first, to0.a, -12))?.side ?? 1;
    // (the wharf, length by length, and the piers out from it)
    let pier = 14 + rnd() * 12;
    let cranes = harbour || grown > 1.3 ? 1 : 0;
    for (let d = 2; d + 12 <= stretch; d += 12) {
      const p = pointAlong(quay, s, d + 6);
      const to = p && waterside(p);
      if (!p || !to) continue;
      const depth = to.d - STREET_M / 2;
      if (depth < 5 || depth > 40) continue;
      const [x, y] = off(p, to.a, STREET_M / 2 + depth / 2);
      wharf.push({ id: env.newId(), x, y, w: 12.8, d: depth + 1, rot: Math.atan2(p.ty, p.tx), use: 'square' });
      if (d + 6 < pier) continue;
      pier += 42 + rnd() * 24;
      // (a pier as long as the water is deep before it, a ship's length and more; on a river a boat's)
      const length = harbour ? 30 + rnd() * 18 : Math.min(22, Math.max(12, (water?.broad ?? 60) * 0.22));
      if ([0.3, 0.65, 1].some((f) => !env.wetAt(...off(p, to.a, to.d + length * f)))) continue;
      const [jx, jy] = off(p, to.a, to.d + length / 2 - 2.5);
      piers.push({ id: env.newId(), x: jx, y: jy, w: length, d: harbour ? 5 : 3.2, rot: to.a, use: 'jetty' });
      if (cranes > 0 && qi === 0) {
        const [bx, by2] = off(p, to.a, to.d - 5.5);
        const crane: Building = { id: env.newId(), x: bx + (Math.cos(to.a + Math.PI / 2) * 7) / s.mx, y: by2 + (Math.sin(to.a + Math.PI / 2) * 7) / s.my, ...kind('crane'), rot: to.a };
        if (free(crane, [], 0.5, true)) {
          made.push(crane);
          cranes--;
        }
      }
    }
    // (the fish market: stalls on the wharf, by the water, on the second quay)
    if (harbour && qi === Math.min(1, quays.length - 1))
      for (let i = 0; i < 4; i++) {
        const p = pointAlong(quay, s, 16 + i * 7.5);
        const to = p && waterside(p);
        if (!p || !to || to.d < 14) continue;
        const [x, y] = off(p, to.a, to.d - 6);
        const stall: Building = { id: env.newId(), x, y, ...kind('stalls'), rot: Math.atan2(p.ty, p.tx) };
        if (free(stall, [], 0.5, true)) made.push(stall);
      }
    // (the land side: the customs house at the corner, then warehouses wall to wall, one wanting here and there)
    if (harbour && qi === 0) {
      const b = settleBeside({ id: env.newId(), x: 0, y: 0, ...kind('customs') }, quay, land, 13, s, (o) => free(o), 12);
      if (b) made.push(b);
    }
    for (let d = harbour && qi === 0 ? 34 : 16; d < stretch; d += 18.5) {
      if (rnd() < 0.14) continue;
      const b = settleBeside({ id: env.newId(), x: 0, y: 0, ...kind('warehouse') }, quay, land, d, s, (o) => free(o), 5);
      if (b) made.push(b);
    }
    // (a great port's mole, at the harbour's far end, out into broad water: the first spot about the last pier where it has water all its length)
    if (harbour && qi < port.moles)
      for (let d = Math.max(20, stretch - 60); d + 6 < len && d < stretch + 120; d += 10) {
        const p = pointAlong(quay, s, d);
        const to = p && waterside(p);
        if (!p || !to || to.d > 40) continue;
        const long = MOLE_M[0] + rnd() * (MOLE_M[1] - MOLE_M[0]);
        if ([0.1, 0.4, 0.7, 1].some((f) => !env.wetAt(...off(p, to.a, to.d + long * f))) || breadth(env, p.x, p.y, to.a, to.d, MOLE_WATER_M + 20) <= MOLE_WATER_M) continue;
        const [mx, my] = off(p, to.a, to.d + long / 2 - 3);
        const mole: Plot = { id: env.newId(), x: mx, y: my, w: long, d: MOLE_BROAD_M, rot: to.a, use: 'jetty' };
        if (piers.some((o) => !apart(mole, o, 6) && overlaps(planOf(mole), planOf(o), s, 6))) continue;
        piers.push(mole);
        break;
      }
  }
  // (the shipwright's yard, past the end of the longer quay, on the shore)
  // (a great port's at the far ends of both its quays, the longer first)
  for (const quay of harbour ? quays.slice().sort((a, b) => roadLength(b, s) - roadLength(a, s)).slice(0, port.yards) : []) {
    const len = roadLength(quay, s);
    for (const back of [10, 34, 58]) {
      const p = pointAlong(quay, s, len - back);
      const to = p && waterside(p);
      if (!p || !to || to.d < 17 || to.d > 34) continue;
      // (the shed end on to the water, its slip before it; the timber beside)
      const long = Math.min(24, to.d - STREET_M / 2 - 2);
      const [x, y] = off(p, to.a, to.d - 1 - long / 2);
      const shed: Building = { id: env.newId(), x, y, ...kind('shipyard'), w: long, rot: to.a };
      if (!free(shed, [], 1, true) || [0.4, 1].some((f) => !env.wetAt(...off(p, to.a, to.d + 18 * f)))) continue;
      made.push(shed);
      const [sx, sy] = off(p, to.a, to.d + 7);
      piers.push({ id: env.newId(), x: sx, y: sy, w: 20, d: 7, rot: to.a, use: 'jetty' });
      const t = Math.atan2(p.ty, p.tx);
      for (const side of [1, -1]) {
        const yard: Plot = { id: env.newId(), x: x + (Math.cos(t) * side * 16) / s.mx, y: y + (Math.sin(t) * side * 16) / s.my, w: 14, d: 15, rot: to.a, use: 'woodyard' };
        if (inWater(planOf(yard), s, env.wetAt) || onRoad(planOf(yard), roads, s) || near.about(yard, made).some((o) => overlaps(planOf(yard), o, s, 1)) || wharf.some((o) => overlaps(planOf(yard), planOf(o), s, 0.5))) continue;
        wharf.push(yard);
        break;
      }
      break;
    }
  }

  churchyard(mainChurch);

  // ---- what a town has beside houses, each where it belongs: stables by the ways out, barracks under the wall, a monastery and a hospital at the town's edge
  /**
   * Whether a street of the town is at hand: one within so many metres, the way to it dry. What the town builds for
   * itself, a parish church, a hospital, barracks, stands where a street leads: not alone in the wood past the town's
   * last houses, nor on the far bank of its river.
   */
  const streetBy = (x: number, y: number, within: number): boolean => {
    for (const i of roadsNear(lines, s, x, y, within)) {
      const to = nearestOnRoad(lines[i], s, x, y, within);
      if (!to || to.d > within) continue;
      let dry = true;
      for (let i = 1; i < 6 && dry; i++) dry = !env.wetAt(x + ((to.x - x) * i) / 6, y + ((to.y - y) * i) / 6);
      if (dry) return true;
    }
    return false;
  };
  const about = (id: string, r0: number, r1: number, more: Partial<BuildingShape> = {}): Building | null => {
    const turn = rnd() * 2 * Math.PI;
    for (let r = r0; r <= r1; r += 14)
      for (let k = 0; k < 18; k++) {
        const a = turn + (k / 18) * 2 * Math.PI;
        const b: Building = { id: env.newId(), ...kind(id), ...more, x: cx + (Math.cos(a) * r) / s.mx, y: cy + (Math.sin(a) * r) / s.my, rot: a + Math.PI / 2 };
        if (withinWall(b.x, b.y) >= Math.min(1, rings.length) && !byWall(b.x, b.y, 16) && streetBy(b.x, b.y, STREET_BY_M) && free(b)) return made.push(b), b;
      }
    return null;
  };
  // (a house of prayer too great for a side of the square stands a little off it, the nearest it has room)
  if (!hasTemple && about('church', Math.hypot(hw, hd) + 12, CORE_M * 1.6, { cover: 'slate' })) {
    hallow();
    churchyard(made[made.length - 1]);
  }
  // (an inn too large for a side of the square, a caravanserai, stands farther out, by a way into the town)
  for (const stands of inns) if (!stands) about('inn', CORE_M * 0.75, TOWN_M * 0.95);
  // (the house of those who have left the world: a monastery, the schools of the mosque, a second temple; those who pray to the sky have none)
  const cloister = !env.style || env.style.faith === 'church' ? 'monastery' : env.style.faith === 'mosque' ? 'guildhall' : env.style.faith === 'temple' ? 'church' : null;
  for (let k = 0; k < size.great; k++) {
    const house = cloister ? about(cloister, TOWN_M * 0.6, TOWN_M * 0.93, { cover: 'slate' }) : null;
    if (house?.kind === 'monastery') {
      // (its cloister: the garth within its four ranges, quartered by paths with a well in the midst; behind it the monks'
      // garden, and an orchard by its side, within the precinct's wall)
      const c = Math.cos(house.rot);
      const n = Math.sin(house.rot);
      const v = 0.04 * house.d;
      grounds.push({ id: env.newId(), x: house.x - (v * n) / s.mx, y: house.y + (v * c) / s.my, w: house.w * 0.6 - 1, d: house.d * 0.52 - 1, rot: house.rot, use: 'cloister' });
      groundOf(house, 'garden', [26, 19, 13], [0, -6], false, 3);
      groundOf(house, 'orchard', [34, 24, 16], [2, -4], false, 3);
    }
    about('barracks', TOWN_M * 0.77, TOWN_M, { cover: 'slate' });
    about('stable', TOWN_M * 0.7, TOWN_M * 0.98);
    about('stable', TOWN_M * 0.7, TOWN_M * 0.98);
    about('hospital', TOWN_M * 0.65, TOWN_M * 0.95, { cover: 'slate' });
    if (k) about('guildhall', CORE_M * 0.6, CORE_M * 1.3, { cover: 'slate' });
    if (k) about('warehouse', CORE_M * 0.8, TOWN_M * 0.8);
    if (k) about('inn', CORE_M * 0.7, TOWN_M * 0.9);
  }
  // ---- the town houses of the nobility: a manor within the town, a garden behind it (the hôtels of a French city, the Höfe of
  // a German one: a lord kept a house in the town he held his court or his market in); a market town has one at most
  const manors = env.size === 'city' ? 2 : env.size === 'metropolis' ? 4 : rnd() < 0.5 ? 1 : 0;
  for (let k = 0; k < manors && !medina; k++) {
    const manor = about('manor', CORE_M * 0.75, TOWN_M * 0.85, { cover: rnd() < 0.5 ? 'slate' : cover });
    if (manor) pleasance(manor);
  }
  // ---- the fairground before a gate: the field the beasts were driven to and sold on, at the fairs of the year, out of the
  // streets; a town's by the road out of one of its gates, a great city's by two. A town without a wall has it at its edge.
  const fairs = env.size === 'metropolis' ? 2 : 1;
  const ways = lines.filter((l) => streets.find((st) => st.id === l.id)?.main).sort(() => rnd() - 0.5);
  for (const way of ways) {
    if (grounds.filter((g) => g.use === 'fair').length >= fairs) break;
    const pts = metresOf(way);
    // (from where the street has left the town behind it: past its wall, or past where its houses are a town's)
    const out = pts.findIndex(([u, v]) => (rings.length ? withinWall(cx + u / s.mx, cy + v / s.my) === 0 && Math.hypot(u, v) > WALL_M * 0.8 : Math.hypot(u, v) > TOWN_M * 0.85));
    if (out < 0) continue;
    let gone = 0;
    fair: for (let k = out + 1; k < pts.length - 1; k++) {
      gone += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      if (gone < 24 || gone % 12 > 4) continue;
      if (gone > 170) break;
      const a = Math.atan2(pts[k + 1][1] - pts[k - 1][1], pts[k + 1][0] - pts[k - 1][0]);
      const w = 60 + rnd() * 30;
      const d = 38 + rnd() * 16;
      for (const side of [1, -1]) {
        const off = d / 2 + STREET_M / 2 + 3;
        const [u, v] = [pts[k][0] - Math.sin(a) * off * side, pts[k][1] + Math.cos(a) * off * side];
        const plot: Plot = { id: '', x: cx + u / s.mx, y: cy + v / s.my, w, d, rot: a, use: 'fair' };
        if (byWall(plot.x, plot.y, 30) || !groundFree(plot, 0, null)) continue;
        plot.id = env.newId();
        grounds.push(plot);
        break fair;
      }
    }
  }
  // ---- a city's parishes: each a small square of its own some way out, with its church and its well
  for (let k = 0; k < size.parishes; k++) {
    // (somewhere in its own part of the city where the streets leave room: a score of places are tried)
    let place: Plot | null = null;
    let a = 0;
    for (let tries = 0; tries < 24 && !place; tries++) {
      a = rot + ((k + rnd()) / size.parishes) * 2 * Math.PI;
      const r = TOWN_M * (0.42 + 0.38 * rnd());
      const lot: Plot = { id: env.newId(), x: cx + (Math.cos(a) * r) / s.mx, y: cy + (Math.sin(a) * r) / s.my, w: 28 + rnd() * 10, d: 20 + rnd() * 8, rot: rnd() * Math.PI, use: 'square' };
      const ground = planOf(lot);
      if (!env.inPlace(lot.x, lot.y) || !streetBy(lot.x, lot.y, STREET_BY_M) || inWater(ground, s, env.wetAt) || onRoad(ground, roads, s) || near.about(lot, made).some((o) => overlaps(ground, o, s, 2)) || parishes.some((o) => overlaps(ground, planOf(o), s, 6))) continue;
      place = lot;
    }
    if (!place) continue;
    parishes.push(place);
    // (its church by the square, on whichever side has room)
    for (let side = 0; side < 8; side++) {
      const way = place.rot + (side * Math.PI) / 4;
      const off = (side % 2 ? Math.hypot(place.w, place.d) / 2 : side % 4 ? place.d / 2 : place.w / 2) + 9;
      const church: Building = { id: env.newId(), ...kind(k % 2 || (env.style && env.style.faith !== 'church') ? 'chapel' : 'church'), cover: 'slate', x: place.x + (Math.cos(way) * off) / s.mx, y: place.y + (Math.sin(way) * off) / s.my, rot: way + Math.PI / 2 };
      if (!free(church)) continue;
      made.push(church);
      hallow();
      churchyard(made[made.length - 1]);
      break;
    }
    const well: Building = { id: env.newId(), ...kind('well'), x: place.x, y: place.y, rot: 0 };
    made.push(well);
  }

  // ---- the houses: in rows along the square's sides and along every street, by how far out they stand
  // (within a new town's wall the houses stand as in the town, not as before its gates)
  const zoneAt = (x: number, y: number) => (farM(x, y) < CORE_M ? 0 : farM(x, y) < TOWN_M || (newTown && insideOf(newTown, x, y)) ? 1 : 2);
  for (const line of [...edges, ...lines]) {
    const len = roadLength(line, s);
    for (let z = 0; z < ZONES.length; z++) {
      // (the stretch of the street that lies so far out)
      let from = Infinity;
      let to = -Infinity;
      for (let d = 0; d <= len; d += 6) {
        const p = pointAlong(line, s, d);
        if (!p || zoneAt(p.x, p.y) !== z) continue;
        from = Math.min(from, d);
        to = Math.max(to, d + 6);
      }
      if (to - from < 10) continue;
      const zone = ZONES[z];
      made.push(...rowAlong(line, { ...zone.shape, cover, tone: tones[0] }, s, rnd, env.newId, (b, row) => zoneAt(b.x, b.y) === z && free(b, row, zone.gap), from, Math.min(to, len), 500, zone.loose, zone.least, zone.turned));
    }
  }
  if (made.length < 20) return null;
  // (the roofs: most of one tone of the town's roofing, the rest of two more; the houses out of the middle of several plans)
  for (const b of made) {
    if (b.kind && b.kind !== 'townhouse') continue;
    const r = rnd();
    b.tone = tones[r < 0.6 ? 0 : r < 0.85 ? 1 : 2];
  }
  varyHouses(made, rnd);
  // (the town's houses are of several plans too; one in a dozen out of true)
  for (const b of made) {
    if (b.kind !== 'townhouse') continue;
    const plan = pick<string | null>([[null, 0.44], ['townhouse-wing', b.w < b.d ? 0.24 : 0], ['townhouse-shop', b.w < b.d ? 0.2 : 0], ['tenement', Math.min(b.w, b.d) >= 6.6 ? 0.1 : 0]], rnd());
    if (plan) b.kind = plan;
    else if (rnd() < 0.08) b.figure = 'skew';
  }
  // ---- a city's quarters: between its streets out of the square the city is of one kind or another, and is roofed and built by it
  const fronts = [...edges, ...roads];
  /** Houses taken into a great house beside them (see `great`): no longer buildings of their own. */
  const gone = new Set<Building>();
  /** Which quarter of a city a house stands in. */
  const quarterOf = new Map<Building, (typeof QUARTERS)[number]>();
  if (size.parishes > 0) {
    const sectors = Math.max(4, size.arms);
    const turn = rnd() * QUARTERS.length;
    const house = (b: Building) => !b.kind || b.kind.startsWith('house-') || b.kind.startsWith('townhouse') || b.kind === 'tenement';
    /**
     * A merchant's great house: a rich man bought the house next his own and built the two plots as one, a front on the
     * street the breadth of both and wings behind it about a court (the merchants' and patricians' houses of a trading
     * city: a block of the rich is of a few such, not of many narrow ones). The house takes its neighbour in the row,
     * if it has one and there is room behind; else it is a merchant's house on its own narrow plot.
     */
    const great = (b: Building): void => {
      b.kind = 'merchant';
      const back = behind(b, fronts, s);
      if (!back || Math.abs(Math.cos(b.rot - back.rot)) < 0.7) return;
      const ux = Math.cos(back.rot);
      const uy = Math.sin(back.rot);
      let beside: { o: Building; along: number } | null = null;
      for (const o of near.about(b, made)) {
        if (o === b || gone.has(o) || !house(o) || Math.abs(Math.cos(o.rot - b.rot)) < 0.97) continue;
        const du = (o.x - b.x) * s.mx;
        const dv = (o.y - b.y) * s.my;
        const along = du * ux + dv * uy;
        if (Math.abs(-du * uy + dv * ux) > 2.5 || Math.abs(along) > (b.w + o.w) / 2 + 2) continue;
        if (!beside || Math.abs(along) < Math.abs(beside.along)) beside = { o, along };
      }
      if (!beside) return;
      const lo = Math.min(-b.w / 2, beside.along - beside.o.w / 2);
      const hi = Math.max(b.w / 2, beside.along + beside.o.w / 2);
      const d = Math.max(b.d, GREAT_HOUSE_M);
      const mid = (lo + hi) / 2;
      const shift = (d - b.d) / 2;
      const merged: Building = { ...b, w: hi - lo, d, storeys: Math.max(3, b.storeys), x: b.x + (ux * mid + (back.ox / back.len) * shift) / s.mx, y: b.y + (uy * mid + (back.oy / back.len) * shift) / s.my };
      if (onRoad(merged, roads, s) || near.about(merged, made).some((o) => o !== b && o !== beside!.o && !gone.has(o) && overlaps(merged, o, s, 0.2))) return;
      Object.assign(b, merged);
      gone.add(beside.o);
    };
    for (const b of made) {
      const [u, v] = mOf(b.x, b.y);
      const d = Math.hypot(u, v);
      // (the middle is the whole city's, and the suburbs are suburbs)
      if (gone.has(b) || !house(b) || d < CORE_M * 0.6 || d > TOWN_M) continue;
      const sector = Math.floor(((((Math.atan2(v, u) - rot) / (2 * Math.PI)) % 1) + 1) * sectors) % sectors;
      // (a quarter is not all of one kind: one house in four is as the next quarter's are)
      const quarter = QUARTERS[Math.floor(sector + turn + (rnd() < 0.25 ? 1 : 0)) % QUARTERS.length];
      quarterOf.set(b, quarter);
      if (quarter === 'merchant') {
        // (merchants: tall houses under slate, here and there a great one about its court; and a family's tower over its house
        // here and there, the towers of the patricians of an Italian city, built for pride and for the feuds of the families)
        if (b.kind?.startsWith('townhouse') || b.kind === 'tenement') {
          if (rnd() < 0.3 && !gone.has(b)) great(b);
          else if (b.kind !== 'merchant' && vary() < TOWER_HOUSES[env.size ?? 'town']) b.kind = 'towerhouse';
        } else if (!b.kind) b.storeys = Math.max(2, b.storeys);
        if (rnd() < 0.45) b.cover = 'slate';
      } else if (quarter === 'craft') {
        // (crafts: workshops among the houses, under shingle; and the hall of a craft's guild, where its masters met)
        if (!b.kind && rnd() < 0.16) b.kind = pick([['smithy', 3], ['bakery', 2], ['brewery', 1], ['warehouse', 2]], rnd());
        else if (!b.kind && b.w >= 7.5 && vary() < 0.025) {
          b.kind = 'hall';
          b.storeys = 2;
        }
        if (rnd() < 0.5) b.cover = 'shingle';
      } else {
        // (the poor: low houses under thatch, many out of true; many no more than a cottage of one room and a loft)
        if (b.kind?.startsWith('townhouse') || b.kind === 'tenement') b.kind = 'townhouse';
        b.storeys = Math.min(b.storeys, b.kind ? 2 : 1);
        b.cover = rnd() < 0.7 ? 'thatch' : 'shingle';
        if (!b.kind && rnd() < 0.25) b.figure = 'skew';
        else if (!b.kind && vary() < 0.35) b.kind = 'cottage';
      }
    }
  }
  // ---- along the harbour live those who trade by it: of the houses built on the quay there, many are merchants'
  for (const { quay, stretch } of harbours) {
    if (!harbour) continue;
    for (const b of made) {
      if (gone.has(b) || !(b.kind?.startsWith('townhouse') || b.kind === 'tenement' || !b.kind)) continue;
      const on = nearestOnRoad(quay, s, b.x, b.y, 20);
      if (!on || on.along > stretch + 20 || rnd() > 0.5) continue;
      b.kind = 'merchant';
      b.cover = 'slate';
      b.storeys = Math.max(3, b.storeys);
    }
  }
  // ---- what a town has among its houses: bakers, a brewer, a bathhouse (houses of the middle ring given to them)
  const middle = made.filter((b) => !b.kind && !gone.has(b) && zoneAt(b.x, b.y) === 1 && b.w >= b.d);
  for (const [k, id] of ['bakery', 'bakery', 'brewery', 'bathhouse', 'bakery'].entries()) {
    const b = middle[Math.floor(((k + rnd()) / 5) * middle.length)];
    if (b && !b.kind) b.kind = id;
  }

  // ---- the suburbs: before the gate of each of the two largest an inn; in the largest, if it is large, a chapel
  if (rings.length) {
    // (a new town is the suburb of its gate, walled: it has its inn by the old gate and its chapel as any large suburb)
    const ring = rings[mainRing];
    const gatesAt = ring.filter((_, j) => allGates[mainRing][j] !== undefined);
    const without = made.filter((b) => (!b.kind || b.kind.startsWith('townhouse')) && !gone.has(b) && !insideOf(ring, b.x, b.y));
    const off = (b: Building, g: [number, number]) => Math.hypot(mOf(b.x, b.y)[0] - g[0], mOf(b.x, b.y)[1] - g[1]);
    const suburbs = gatesAt
      .map((g) => ({ g, houses: without.filter((b) => off(b, g) < 420 && gatesAt.every((o) => o === g || off(b, o) >= off(b, g))) }))
      .filter((o) => o.houses.length >= 8)
      .sort((a, b) => b.houses.length - a.houses.length);
    for (const [k, sub] of suburbs.entries()) {
      // (a people that lodges its travellers in a great house of its own, a caravanserai, has it within: see above)
      if (k < 2 && kindIn(env.style, 'inn') === 'inn') {
        const inn = sub.houses.filter((b) => b.w >= b.d && off(b, sub.g) < SUBURB_INN_M).sort((a, b) => off(a, sub.g) - off(b, sub.g))[0];
        if (inn) inn.kind = 'inn';
      }
      // (a new town is a parish of its own, whatever its size)
      const walledIn = !!newTown && sub.houses.filter((b) => insideOf(newTown!, b.x, b.y)).length > sub.houses.length / 2;
      if ((k === 0 && sub.houses.length >= SUBURB_CHAPEL_FROM) || walledIn) {
        // (the chapel takes a house's ground in the suburb's midst, if it has room there)
        const byMid = sub.houses.filter((b) => !b.kind).sort((a, b) => Math.abs(off(a, sub.g) - 130) - Math.abs(off(b, sub.g) - 130));
        for (const house of byMid.slice(0, walledIn ? 40 : 8)) {
          const chapel: Building = { id: house.id, ...kind('chapel'), x: house.x, y: house.y, rot: house.rot };
          if (near.about(chapel, made).some((o) => o !== house && overlaps(chapel, o, s, 1)) || onRoad(chapel, roads, s) || inWater(chapel, s, env.wetAt)) continue;
          // (the house becomes the chapel: the same building of the list, so what is kept of where each stands holds)
          Object.assign(house, chapel);
          break;
        }
      }
    }
  }

  // ---- behind every house its plot: a yard in the middle of the town, a garden farther out, a village's plot at its edge
  const plots: Plot[] = [square, ...parishes, ...wharf, ...piers, ...grounds];
  // (plots near a plot are found as buildings near a building are: a city has thousands)
  const lots = new Near(s);
  const taken: Building[] = [];
  const chances = plotChances(eco);
  /** A plot laid behind a building, so deep, if it has room there: its back's line from the street (see behind), then the plot's middle and plan. */
  const behindOf = (b: Building, back: NonNullable<ReturnType<typeof behind>>, depth: number, w: number, use: PlotUse): Plot | null => {
    const off = back.back + 0.6 + depth / 2;
    const plot: Plot = { id: '', x: b.x + ((back.ox / back.len) * off) / s.mx, y: b.y + ((back.oy / back.len) * off) / s.my, w, d: depth, rot: back.rot, use, house: b.id };
    const plan = planOf(plot);
    if (!env.inPlace(plot.x, plot.y) || inWater(plan, s, env.wetAt) || onRoad(plan, roads, s) || (!apart(plan, lot, 0.5) && overlaps(plan, lot, s, 0.5))) return null;
    if (meets(plan, parishes, 0.5) || meets(plan, grounds, 0.5)) return null;
    if (near.about(plot, made).some((o) => o.id !== b.id && overlaps(plan, o, s, 0)) || lots.about(plot, taken).some((o) => overlaps(plan, o, s, 0))) return null;
    plot.id = env.newId();
    plots.push(plot);
    taken.push(plan);
    return plot;
  };
  /** A small building at the far end of a plot behind a house, to one side: a shed, a byre, a barn. */
  const outhouse = (b: Building, back: NonNullable<ReturnType<typeof behind>>, plot: Plot, id: string): void => {
    const shape = kindOf(id)!.shape;
    const bw = Math.min(plot.w - 1, shape.w);
    const bd = Math.min(plot.d * 0.4, shape.d);
    if (bw < 3 || bd < 2.5) return;
    const far = back.back + 0.6 + plot.d - bd / 2 - 0.6;
    const side = (vary() < 0.5 ? -1 : 1) * Math.max(0, (plot.w - bw) / 2 - 0.5);
    const o: Building = { id: env.newId(), ...shape, kind: id, w: bw, d: bd, rot: back.rot, x: b.x + ((back.ox / back.len) * far + Math.cos(back.rot) * side) / s.mx, y: b.y + ((back.oy / back.len) * far + Math.sin(back.rot) * side) / s.my };
    if (free(o, [], 0.3)) made.push(o);
  };
  for (const b of made.slice()) {
    // (a merchant's great house and an inn: a paved court behind, the inn's with its stable; a merchant's on the square has none)
    if (!gone.has(b) && (b.kind === 'merchant' || b.kind === 'inn')) {
      const back = behind(b, fronts, s);
      if (!back) continue;
      const depths = b.kind === 'inn' ? [20, 15, 10] : [13, 9, 6];
      for (const depth of depths) if (behindOf(b, back, depth, Math.max(6, back.front - 2), 'court')) break;
      continue;
    }
    if (gone.has(b) || (b.kind && !b.kind.startsWith('townhouse') && b.kind !== 'tenement' && !b.kind.startsWith('house-') && b.kind !== 'cottage' && b.kind !== 'towerhouse')) continue;
    const back = behind(b, fronts, s);
    if (!back) continue;
    const z = zoneAt(b.x, b.y);
    // (the larger the town and the nearer its middle, the dearer the ground: what was a house's garden is a paved yard with a
    // workshop or a back house on it, built over little by little as the town filled up; gardens are left at its edge)
    const filled = rnd() < (medina && z < 2 ? 0.94 : size.filled[z]);
    let use: PlotUse = z === 0 ? 'yard' : z === 1 ? (rnd() < (medina ? 0 : size.gardens) ? 'garden' : 'yard') : pick(chances, rnd());
    // (in a craft quarter a yard is a workshop's: the tenter frames a cloth is stretched to dry on, a joiner's or a cooper's timber)
    if (use === 'yard' && !filled && quarterOf.get(b) === 'craft') {
      const r = vary();
      use = r < 0.14 ? 'racks' : r < 0.24 ? 'woodyard' : use;
    }
    for (const depth of filled ? FILLED_DEPTHS[z] : ZONES[z].depths) {
      const plot = behindOf(b, back, depth, z === 2 ? back.front : back.front - 4, use);
      if (!plot) continue;
      // (at the town's edge a house's plot is a smallholding's: a shed at the end of the garden, a byre or a barn by the beasts' pen)
      if (z === 2 && !filled && depth >= 20) {
        const r = vary();
        if ((use === 'garden' || use === 'orchard') && r < 0.3) outhouse(b, back, plot, 'shed');
        else if (use === 'pen' && r < 0.55) outhouse(b, back, plot, r < 0.3 ? 'byre' : 'barn');
      }
      if (filled && depth >= 9) {
        // (the back of the plot built on: a workshop, a store or a back house at its far end, the yard between it and the house)
        // (in a great town's middle it takes the plot's whole breadth and most of its depth: a yard is a few paces of paving)
        const dense = (medina || size.filled[0] > 0.7) && z < 2 && rnd() < (medina ? 0.85 : 0.65);
        const bw = dense ? plot.w - 0.5 : Math.min(plot.w - 0.6, 4 + rnd() * 3.5);
        const bd = Math.min(depth - 3, dense ? 7 + rnd() * 7 : 4.5 + rnd() * 4);
        const far = back.back + 0.6 + depth - bd / 2 - 0.3;
        const side = (rnd() - 0.5) * Math.max(0, plot.w - bw - 0.6);
        const tall = rnd() < (z === 0 ? 0.45 : 0.2);
        const behindIt: Building = {
          id: env.newId(),
          x: b.x + ((back.ox / back.len) * far + Math.cos(back.rot) * side) / s.mx,
          y: b.y + ((back.oy / back.len) * far + Math.sin(back.rot) * side) / s.my,
          w: bw,
          d: bd,
          rot: back.rot,
          storeys: tall ? 2 : 1,
          roof: rnd() < 0.3 ? 'flat' : 'gable',
          cover: rnd() < 0.5 ? b.cover : 'shingle',
          tone: tones[Math.floor(rnd() * 3)],
        };
        if (free(behindIt, [], 0.2)) made.push(behindIt);
      }
      break;
    }
  }

  // ---- what the town lives by: smithies at its edge, mills and a tannery by the water, and the rest as a village's
  let reach = 0;
  for (const b of made) reach = Math.max(reach, farM(b.x, b.y));
  const outer = made.filter((b) => !b.kind && zoneAt(b.x, b.y) > 0).sort((a, b) => farM(b.x, b.y) - farM(a.x, a.y));
  for (const b of outer.slice(0, 3)) b.kind = 'smithy';
  const byWater: string[] = ['mill', 'tannery', 'mill'];
  water: for (let r = 40; r <= reach + 160 && byWater.length; r += 20)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const on = (m: number): [number, number] => [cx + (Math.cos(a) * m) / s.mx, cy + (Math.sin(a) * m) / s.my];
      if (env.wetAt(...on(r)) || !env.wetAt(...on(r + 14))) continue;
      // (a wheel is turned by running water: a mill stands by a river, not on a lake's or the sea's shore)
      if (byWater[0] === 'mill' && breadth(env, cx, cy, a, r + 14, 240) > MILL_WATER_MOST_M) continue;
      const b: Building = { id: env.newId(), x: on(r)[0], y: on(r)[1], ...kind(byWater[0]), rot: a + Math.PI / 2 };
      if (!free(b) || plots.some((o) => overlaps(b, planOf(o), s, 1)) || made.some((o) => (o.kind === 'mill' || o.kind === 'tannery') && Math.hypot((o.x - b.x) * s.mx, (o.y - b.y) * s.my) < 70)) continue;
      made.push(b);
      byWater.shift();
      if (!byWater.length) break water;
    }
  trades({ env, eco, rnd, made, plots, free: (b) => free(b), cover, tone: tones[0], reach });

  // ---- the ground within the walls that no street reached and no house was built on: gardens, orchards and vineyards. A
  // walled town was never built up to its wall all round: it walled in more than it built on, for the town to grow into and to
  // feed itself behind its wall in a siege, and its gardens lay within (Cologne's wall of 1180 held a third of its ground in
  // gardens and vineyards for six hundred years). A medina has its gardens outside, by the water.
  if (rings.length && !medina) {
    const vines = (env.style?.culture ?? 'west') !== 'highland' && eco.arable >= 0.3 ? 0.3 : 0;
    const uses: [PlotUse, number][] = [['orchard', 0.4], ['garden', 0.35], ['vineyard', vines]];
    const plans = new Near(s);
    const held = plots.map(planOf);
    let most = 0;
    for (const ring of rings) for (const [u, v] of ring) most = Math.max(most, Math.hypot(u, v));
    const STEP = 9;
    for (let v = -most; v <= most; v += STEP)
      for (let u = -most; u <= most; u += STEP) {
        const x = cx + u / s.mx;
        const y = cy + v / s.my;
        if (!withinWall(x, y) || byWall(x, y, 7) || !env.inPlace(x, y) || env.wetAt(x, y)) continue;
        // (open ground: no building, street or plot within a few metres)
        const probe: Building = { id: '', x, y, w: 12, d: 12, rot: 0, storeys: 1, roof: 'flat', cover: 'turf' };
        const about = near.about(probe, made, ENCLOSED_M);
        if (about.some((o) => !apart(probe, o, 1) && overlaps(probe, o, s, 1)) || plans.about(probe, held, 60).some((o) => !apart(probe, o, 0.5) && overlaps(probe, o, s, 0.5)) || onRoad(probe, roads, s)) continue;
        // (a gap among the houses, not open country: houses stand about it on three sides at the least. A wall laid round
        // ground drawn by hand may hold kilometres the town never reached: that is the town's land, not its gardens)
        const sides = new Set<number>();
        for (const o of about) {
          const du = (o.x - x) * s.mx;
          const dv = (o.y - y) * s.my;
          if (Math.hypot(du, dv) < ENCLOSED_M) sides.add(Math.abs(du) > Math.abs(dv) ? (du > 0 ? 0 : 2) : dv > 0 ? 1 : 3);
        }
        if (sides.size < 3) continue;
        // (laid square to the street nearest it, as its neighbours are)
        let to: { d: number; tx: number; ty: number } | null = null;
        for (const i of roadsNear(roads, s, x, y, 80)) {
          const n = nearestOnRoad(roads[i], s, x, y, 80);
          if (n && n.d <= 80 && (!to || n.d < to.d)) to = n;
        }
        if (!to || to.d > ENCLOSED_M) continue;
        const turn = Math.atan2(to.ty, to.tx);
        const use = pick(uses, rnd());
        for (const [w, d] of [[46, 34], [36, 28], [28, 22], [22, 17], [16, 13]]) {
          const plot: Plot = { id: '', x, y, w, d, rot: turn, use };
          const plan = planOf(plot);
          if (plans.about(plot, held, 60).some((o) => !apart(plan, o, 0.5) && overlaps(plan, o, s, 0.5)) || !groundFree(plot, withinWall(x, y), null)) continue;
          plot.id = env.newId();
          plots.push(plot);
          held.push(plan);
          break;
        }
      }
  }

  // (the fields keep out of the town: outside a round about its middle; of a town whose ground was drawn, outside what was drawn, see planFields)
  return { streets, buildings: gone.size ? made.filter((b) => !gone.has(b)) : made, plots, economy: eco, form, history, fields: { x: cx, y: cy, rM: Math.min(size.fieldsM, Math.max(620, reach * 1.5 + 420)) * Math.max(TOWN_TILLED, fieldsReach(eco)) + 20, turn: rot, innerM: chief ? 0 : (rings.length ? WALL_M : TOWN_M) + 20, ...(newTown ? { keepOut: [newTown.map(([u, v]): [number, number] => [cx + u / s.mx, cy + v / s.my])] } : {}) } };
}
