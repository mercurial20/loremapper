import { runOf } from './buildingRules';
import type { TownSize } from './town';
import { historyOf, type Growers, type TownHistory } from './townHistory';

/*
 * Where a generated world's people live: its realms, their capitals, cities, market towns and
 * villages, the castles that hold them and the towers that watch their passes, each where it would
 * stand on such land, and each town with the history it grew by.
 *
 * What a site is worth. A town lived off the land about it: the grain of its fields within a
 * day's cart (a market town's country, some 10 km about it; a city drew on 20 km and more, a
 * capital on a whole province). So a site is first weighed by the food about it: the fertile,
 * level, not too high land within that round (black earth best, grass and steppe well, forest
 * cleared in part, desert, swamp, rock and ice hardly at all). Then by its water and its trade: a
 * river (the broader the more it carries), two rivers meeting (Koblenz, Lyon, Belgrade), a river's
 * mouth (Hamburg, Bordeaux, Rouen), a sheltered bay (a harbour: Genoa, Kotor, Bergen), a lake's
 * shore. Then by its defence: a hill above its country, water on more than one side (a river's
 * bend, a point between two rivers, a peninsula). A capital wants all of it; a market town food and
 * a road; a village its fields and water at hand.
 *
 * How they are spread. Places of a rank keep apart, so that each has its own country: the old rule
 * that two markets stand no nearer than a day's walk there and back (Bracton's 6 2/3 miles), the
 * central places that serve rings of lesser ones (Christaller). Here the gap of a rank is as large
 * as the land shared out among as many places as there are of it, a little less (a land is not all
 * of it settled alike): the capitals first, then the cities, the towns, the villages.
 *
 * Realms. Each capital holds the land nearest it, as near is reckoned on the ground: a mountain
 * range or a broad river is a long way across, the sea longer still, so borders run along crests
 * and rivers, and an island goes with the realm across the narrowest strait. Castles stand on
 * heights, most of them by a border or by water, and towers watch the high passes.
 */

/** The land a world's towns are set on: its cells (world cells, x as the world runs), and what is known of each point. */
export interface WorldLand {
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** How long a cell is, km. */
  cellKm: number;
  /** Metres above the sea; at or under 0: the sea. */
  heightAt(x: number, y: number): number;
  /** The biome that holds most of a point, by its index (see core/planet BIOMES): grass, forest, fertile land, desert, swamp, snow, rock, steppe. */
  biomeAt(x: number, y: number): number;
  /** Whether a point is under a lake. */
  lakeAt?(x: number, y: number): boolean;
  /** The rivers: their points from the source to the mouth, and their width at the mouth, km. */
  rivers: { points: [number, number][]; widthKm: number }[];
  /** How many settlements in all (castles and towers among them). */
  count: number;
  seed: string;
}

export type WorldRank = 0 | 1 | 2 | 3;

export interface WorldTown {
  x: number;
  y: number;
  /** A town's rank: a capital, a city, a market town, a village; a castle's and a tower's, as large as they are drawn. */
  rank: WorldRank;
  kind: 'town' | 'castle' | 'tower';
  /** What a town is: a great city, a city, a market town; a village. Castles and towers: none. */
  size?: TownSize | 'village';
  /** The realm it lies in, by its index in `realms`; -1: none (a world of one realm, or none). */
  realm: number;
  /** What it lives by, 0 to 1 each. */
  growers?: Growers;
  /** How a town grew to its size (see townHistory.ts): a market town's and larger. */
  history?: TownHistory;
  /** What its site has: the reasons it stands where it does. */
  site: { river: boolean; confluence: boolean; mouth: boolean; harbour: boolean; hill: boolean };
}

export interface WorldRealm {
  /** Its capital, by its index in `towns`. */
  capital: number;
  /** The grid's cells it holds (see `grid`). */
  cells: number;
}

export interface WorldTowns {
  towns: WorldTown[];
  realms: WorldRealm[];
  /** Whose each cell of a coarse grid over the land is (the realm's index; -1: the sea, or no realm), `gw` × `gh`, each `step` world cells a side from (x0, y0). */
  grid: { owner: Int16Array; gw: number; gh: number; step: number; x0: number; y0: number };
}

/** How much a biome feeds, a level hectare of it against black earth's 1 (grass, forest, fertile land, desert, swamp, snow, rock, steppe). */
const FEEDS = [0.85, 0.45, 1, 0.04, 0.12, 0, 0.1, 0.6];
/** The land is too high to plough above this, metres, and fully good below the first. */
const PLOUGH_M: [number, number] = [600, 2200];
/** The round of food a place of each rank draws on, km. */
const FOOD_KM: Record<WorldRank, number> = { 0: 30, 1: 18, 2: 9, 3: 3 };
/** How many realms: one to so much land, km², two at the least where there is room for two, twelve at the most; none on less land than the first. */
const REALM_KM2 = 40000;
const REALMS_LEAST_KM2 = 30000;
const REALMS_MOST = 12;
/** The shares of a world's settlements of each kind and rank (as the map has drawn them before). */
const SHARES = { city: 0.1, town: 0.22, village: 0.4, castle: 0.14, tower: 0.1 };
/** Places of a rank keep this share of the gap the land shared out among them gives. */
const APART = 0.62;
/** How the coarse grid's cells are: about so many across the land. */
const GRID_ACROSS = 260;

export function planWorldTowns(land: WorldLand): WorldTowns {
  const rnd = runOf(`${land.seed}-world-towns`);
  const across = Math.max(land.w, land.h);
  const step = Math.max(1, across / GRID_ACROSS);
  const gw = Math.max(2, Math.round(land.w / step));
  const gh = Math.max(2, Math.round(land.h / step));
  const km = step * land.cellKm;
  const n = gw * gh;
  const cx = (i: number) => land.x0 + (i + 0.5) * step;
  const cy = (j: number) => land.y0 + (j + 0.5) * step;

  // ---- each cell: dry or not, its height, slope, how much it feeds
  const elev = new Float32Array(n);
  const dry = new Uint8Array(n);
  const feeds = new Float32Array(n);
  const biome = new Uint8Array(n);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const x = cx(i);
      const y = cy(j);
      const h = land.heightAt(x, y);
      const k = j * gw + i;
      elev[k] = h;
      biome[k] = land.biomeAt(x, y);
      dry[k] = h > 0 && !land.lakeAt?.(x, y) ? 1 : 0;
    }
  const slope = new Float32Array(n);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i;
      if (!dry[k]) continue;
      const e = (di: number, dj: number) => {
        const ii = Math.min(gw - 1, Math.max(0, i + di));
        const jj = Math.min(gh - 1, Math.max(0, j + dj));
        return Math.max(0, elev[jj * gw + ii]);
      };
      // (metres to the metre, over the cell's width)
      slope[k] = Math.hypot(e(1, 0) - e(-1, 0), e(0, 1) - e(0, -1)) / (2 * km * 1000);
      const high = elev[k] <= PLOUGH_M[0] ? 1 : Math.max(0, 1 - (elev[k] - PLOUGH_M[0]) / (PLOUGH_M[1] - PLOUGH_M[0]));
      const level = Math.max(0, 1 - slope[k] / 0.12);
      feeds[k] = (FEEDS[biome[k]] ?? 0.3) * high * level;
    }

  // ---- the rivers on the grid: the broadest through each cell (its width there, km, by how far down it is), and which rivers pass
  const riverW = new Float32Array(n);
  const riverId = new Int32Array(n).fill(-1);
  const meets = new Uint8Array(n);
  const mouth = new Uint8Array(n);
  land.rivers.forEach((r, ri) => {
    const len = r.points.length;
    let last = -1;
    r.points.forEach(([x, y], p) => {
      const i = Math.floor((x - land.x0) / step);
      const j = Math.floor((y - land.y0) / step);
      if (i < 0 || j < 0 || i >= gw || j >= gh) return;
      const k = j * gw + i;
      const width = r.widthKm * ((p + 1) / len) ** 0.8;
      if (k !== last) {
        // (another river through the cell already: they meet here)
        if (riverId[k] >= 0 && riverId[k] !== ri && Math.min(width, riverW[k]) > r.widthKm * 0.05) meets[k] = 1;
        last = k;
      }
      if (width > riverW[k]) {
        riverW[k] = width;
        riverId[k] = ri;
      }
      if (p === len - 1) mouth[k] = 1;
    });
  });
  const near = (k: number, arr: ArrayLike<number>, r = 1): number => {
    const i0 = k % gw;
    const j0 = (k - i0) / gw;
    let best = 0;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const i = i0 + di;
        const j = j0 + dj;
        if (i >= 0 && j >= 0 && i < gw && j < gh) best = Math.max(best, arr[j * gw + i]);
      }
    return best;
  };

  // ---- sums over rounds: food, height (for a hill), the sea (for a bay)
  const sat = (v: (k: number) => number) => {
    const s = new Float64Array((gw + 1) * (gh + 1));
    for (let j = 0; j < gh; j++) {
      let row = 0;
      for (let i = 0; i < gw; i++) {
        row += v(j * gw + i);
        s[(j + 1) * (gw + 1) + i + 1] = s[j * (gw + 1) + i + 1] + row;
      }
    }
    return (k: number, r: number) => {
      const i = k % gw;
      const j = (k - i) / gw;
      const i0 = Math.max(0, i - r);
      const j0 = Math.max(0, j - r);
      const i1 = Math.min(gw, i + r + 1);
      const j1 = Math.min(gh, j + r + 1);
      return { sum: s[j1 * (gw + 1) + i1] - s[j0 * (gw + 1) + i1] - s[j1 * (gw + 1) + i0] + s[j0 * (gw + 1) + i0], cells: (i1 - i0) * (j1 - j0) };
    };
  };
  const food = sat((k) => feeds[k]);
  const height = sat((k) => (dry[k] ? elev[k] : 0));
  const dryCells = sat((k) => dry[k]);
  const seaCells = sat((k) => (elev[k] <= 0 ? 1 : 0));
  const cellsOf = (kmR: number) => Math.max(1, Math.round(kmR / km));

  // ---- what each dry cell has
  interface Cell {
    k: number;
    food: Record<WorldRank, number>;
    river: number;
    confluence: boolean;
    mouth: boolean;
    coast: boolean;
    harbour: boolean;
    hill: number;
    mines: number;
  }
  const cells: (Cell | null)[] = new Array(n).fill(null);
  const ringHill = cellsOf(3);
  const ringBay = cellsOf(6);
  for (let k = 0; k < n; k++) {
    if (!dry[k] || (feeds[k] <= 0.02 && slope[k] > 0.2)) continue;
    const f = {} as Record<WorldRank, number>;
    for (const r of [0, 1, 2, 3] as WorldRank[]) f[r] = food(k, cellsOf(FOOD_KM[r])).sum * km * km;
    const coast = seaCells(k, 1).sum > 0;
    const bay = seaCells(k, ringBay);
    const share = bay.sum / bay.cells;
    const around = height(k, ringHill);
    const aroundDry = dryCells(k, ringHill);
    const hill = aroundDry.sum ? elev[k] - around.sum / aroundDry.sum : 0;
    // (ore in the hills about: rocky and high ground within the town's round)
    let rock = 0;
    let all = 0;
    const r9 = cellsOf(9);
    const i0 = k % gw;
    const j0 = (k - i0) / gw;
    for (let dj = -r9; dj <= r9; dj += Math.max(1, Math.floor(r9 / 3)))
      for (let di = -r9; di <= r9; di += Math.max(1, Math.floor(r9 / 3))) {
        const i = i0 + di;
        const j = j0 + dj;
        if (i < 0 || j < 0 || i >= gw || j >= gh) continue;
        const q = j * gw + i;
        if (!dry[q]) continue;
        all++;
        if (biome[q] === 6 || elev[q] > 1200 || slope[q] > 0.15) rock++;
      }
    cells[k] = {
      k,
      food: f,
      river: near(k, riverW),
      confluence: near(k, meets) > 0,
      mouth: near(k, mouth) > 0 && seaCells(k, 2).sum > 0,
      coast,
      // (a bay: the sea on a good part of the round about, not on most of it, which is a cape)
      harbour: coast && share > 0.18 && share < 0.6,
      hill,
      mines: all ? rock / all : 0,
    };
  }
  const list = cells.filter((c): c is Cell => !!c);
  if (!list.length) return { towns: [], realms: [], grid: { owner: new Int16Array(n).fill(-1), gw, gh, step, x0: land.x0, y0: land.y0 } };
  const landKm2 = list.length * km * km;
  // (the most food any cell has in each round: scores are shares of it)
  const most = {} as Record<WorldRank, number>;
  for (const r of [0, 1, 2, 3] as WorldRank[]) most[r] = Math.max(1e-9, ...list.map((c) => c.food[r]));
  const mostRiver = Math.max(0.01, ...list.map((c) => c.river));

  /** What a cell's water and trade add: a river by its breadth, two meeting, a mouth, a harbour, a coast. */
  const trade = (c: Cell) => (c.river > 0 ? 0.5 + 0.9 * Math.sqrt(c.river / mostRiver) : 0) + (c.confluence ? 0.7 : 0) + (c.mouth ? 0.9 : 0) + (c.harbour ? 0.8 : c.coast ? 0.3 : 0);
  const defence = (c: Cell) => Math.min(1, Math.max(0, c.hill) / 60) + (c.confluence || (c.coast && c.river > 0) ? 0.3 : 0);
  const score: Record<WorldRank, (c: Cell) => number> = {
    // (a capital is first the heart of a rich land: its water and trade count, less than for a city that lives by them)
    0: (c) => (c.food[0] / most[0]) ** 1.3 * (1 + 0.6 * trade(c)) * (1 + 0.4 * defence(c)) * (elev[c.k] < 900 ? 1 : 0.2),
    1: (c) => (c.food[1] / most[1]) ** 1.2 * (0.5 + trade(c)) * (1 + 0.3 * defence(c)) * (elev[c.k] < 1200 ? 1 : 0.3),
    2: (c) => (c.food[2] / most[2]) * (0.6 + 0.7 * trade(c)) * (1 + 0.15 * defence(c)),
    3: (c) => (c.food[3] / most[3]) * (c.river > 0 || c.coast ? 1.3 : 1) * (0.5 + feeds[c.k]),
  };

  const towns: WorldTown[] = [];
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) * land.cellKm;
  const pointOf = (c: Cell) => {
    // (a point within the cell, by chance, that is dry: a cell's middle on a grid looks laid out)
    const i = c.k % gw;
    const j = (c.k - i) / gw;
    for (let tries = 0; tries < 6; tries++) {
      const x = land.x0 + (i + 0.2 + 0.6 * rnd()) * step;
      const y = land.y0 + (j + 0.2 + 0.6 * rnd()) * step;
      if (land.heightAt(x, y) > 0 && !land.lakeAt?.(x, y)) return { x, y };
    }
    return { x: cx(i), y: cy(j) };
  };
  /** Places of a kind and rank, the best sites first, so far apart, `want` of them; `pick`: of which cells. */
  const place = (want: number, rank: WorldRank, kind: WorldTown['kind'], value: (c: Cell) => number, apartKm: number, pick: (c: Cell) => boolean = () => true, from: WorldTown[] = towns): Cell[] => {
    const out: Cell[] = [];
    if (want <= 0) return out;
    const ranked = list
      .filter(pick)
      .map((c) => ({ c, v: value(c) * (0.85 + 0.3 * rnd()) }))
      .filter((r) => r.v > 0.01)
      .sort((a, b) => b.v - a.v);
    for (const { c } of ranked) {
      if (out.length >= want) break;
      const p = { x: cx(c.k % gw), y: cy(Math.floor(c.k / gw)) };
      if (from.some((o) => dist(o, p) < (o.kind === kind && o.rank <= rank ? apartKm : apartKm * 0.45))) continue;
      out.push(c);
      const at = pointOf(c);
      towns.push({ x: at.x, y: at.y, rank, kind, realm: -1, site: { river: c.river > 0, confluence: c.confluence, mouth: c.mouth, harbour: c.harbour, hill: c.hill > 25 } });
    }
    return out;
  };
  const gap = (count: number) => APART * Math.sqrt(landKm2 / Math.max(1, count));

  // ---- the capitals, and the realms they hold
  /** How far each cell is from the nearest of some cells as the ground reckons it (a step costs as much more as it climbs, crosses a broad river, or goes by sea), in cells' widths of level going; and whose it is, by the index of that one. */
  const reckon = (from: number[]): { cost: Float64Array; whose: Int16Array } => {
    const cost = new Float64Array(n).fill(Infinity);
    const whose = new Int16Array(n).fill(-1);
    const heap: [number, number][] = [];
    const pushH = (c: number, k: number) => {
      heap.push([c, k]);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const popH = (): [number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    from.forEach((k, r) => {
      cost[k] = 0;
      whose[k] = r;
      pushH(0, k);
    });
    while (heap.length) {
      const [c, k] = popH();
      if (c > cost[k]) continue;
      const i = k % gw;
      const j = (k - i) / gw;
      for (const [di, dj, d] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]] as const) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= gw || jj >= gh) continue;
        const q = jj * gw + ii;
        const climb = Math.abs(Math.max(0, elev[q]) - Math.max(0, elev[k])) / (km * 1000);
        const next = c + d * (dry[q] ? 1 + 30 * climb + (elev[q] > 1500 ? 2 : 0) + (riverW[q] > 0.12 && riverW[k] <= riverW[q] * 0.5 ? 6 : 0) : 14);
        if (next < cost[q]) {
          cost[q] = next;
          whose[q] = whose[k];
          pushH(next, q);
        }
      }
    }
    return { cost, whose };
  };
  const realmCount = landKm2 < REALMS_LEAST_KM2 ? 1 : Math.min(REALMS_MOST, Math.max(2, Math.round(landKm2 / REALM_KM2)));
  // (as many as the land has realms, an eighth of the settlements at the most: a map of a few dozen has a few)
  const capitalsWanted = Math.max(1, Math.min(realmCount, Math.round(land.count * 0.12)));
  // (one after another: the best site of all first, then each the best of those far from the capitals there are as the
  // ground reckons it, so that a plain behind a range has a capital of its own and not two on one river)
  const realmGap = gap(realmCount) / km;
  const capitals: Cell[] = [];
  for (let r = 0; r < capitalsWanted; r++) {
    const far = capitals.length ? reckon(capitals.map((c) => c.k)).cost : null;
    // (and a land apart, behind a range or across the sea, counts as much more as it is farther on the ground than as the crow flies)
    const apart = (c: Cell) => {
      if (!far) return 1;
      const i = c.k % gw;
      const j = (c.k - i) / gw;
      const crow = Math.min(...capitals.map((o) => Math.hypot((o.k % gw) - i, Math.floor(o.k / gw) - j)));
      return Math.min(2.5, Math.max(1, far[c.k] / Math.max(1, crow)));
    };
    const got = place(1, 0, 'town', (c) => (far ? score[0](c) * Math.min(2, far[c.k] / realmGap) ** 2 * apart(c) * (far[c.k] > realmGap * 0.5 ? 1 : 0) : score[0](c)), 0);
    if (!got.length) break;
    capitals.push(got[0]);
  }
  const owner = new Int16Array(n).fill(-1);
  const realms: WorldRealm[] = [];
  if (capitals.length > 1) {
    const { whose } = reckon(capitals.map((c) => c.k));
    capitals.forEach((_, r) => realms.push({ capital: towns.length - capitals.length + r, cells: 0 }));
    for (let k = 0; k < n; k++) owner[k] = dry[k] ? whose[k] : -1;
    for (let k = 0; k < n; k++) if (owner[k] >= 0) realms[owner[k]].cells++;
  }
  const realmAt = (x: number, y: number) => {
    const i = Math.min(gw - 1, Math.max(0, Math.floor((x - land.x0) / step)));
    const j = Math.min(gh - 1, Math.max(0, Math.floor((y - land.y0) / step)));
    return owner[j * gw + i];
  };

  // ---- the cities, market towns and villages, each rank apart; castles on heights, by borders and water; towers on passes
  const counts = { city: Math.round(land.count * SHARES.city), town: Math.round(land.count * SHARES.town), village: Math.round(land.count * SHARES.village), castle: Math.round(land.count * SHARES.castle), tower: Math.round(land.count * SHARES.tower) };
  place(counts.city, 1, 'town', score[1], gap(counts.city + capitals.length));
  place(counts.town, 2, 'town', score[2], gap(counts.town + counts.city + capitals.length));
  place(counts.village, 3, 'town', score[3], gap(counts.village + counts.town + counts.city));
  const border = (c: Cell) => {
    if (owner[c.k] < 0) return false;
    const r = cellsOf(12);
    const i0 = c.k % gw;
    const j0 = (c.k - i0) / gw;
    for (let dj = -r; dj <= r; dj += Math.max(1, r >> 1))
      for (let di = -r; di <= r; di += Math.max(1, r >> 1)) {
        const i = i0 + di;
        const j = j0 + dj;
        if (i >= 0 && j >= 0 && i < gw && j < gh && owner[j * gw + i] >= 0 && owner[j * gw + i] !== owner[c.k]) return true;
      }
    return false;
  };
  place(counts.castle, 2, 'castle', (c) => (elev[c.k] > 2800 ? 0 : Math.min(1, Math.max(0, c.hill) / 50) * (0.3 + feeds[c.k] + 0.5 * c.food[2] / most[2]) * (border(c) ? 2 : 1) * (c.river > 0 || c.coast ? 1.4 : 1)), gap(counts.castle) * 0.8);
  place(counts.tower, 3, 'tower', (c) => (elev[c.k] < 600 || elev[c.k] > 4200 || biome[c.k] === 5 ? 0 : (0.4 + Math.min(1, slope[c.k] / 0.2)) * (border(c) ? 2 : 1) * (c.hill < 0 ? 1.5 : 0.6)), gap(counts.tower) * 0.6);

  // ---- what each town is and lives by, and how it grew
  const sizes: Record<WorldRank, WorldTown['size']> = { 0: 'metropolis', 1: 'city', 2: 'town', 3: 'village' };
  for (const t of towns) {
    t.realm = realms.length > 1 ? realmAt(t.x, t.y) : -1;
    if (t.kind !== 'town') continue;
    t.size = sizes[t.rank];
    const i = Math.min(gw - 1, Math.max(0, Math.floor((t.x - land.x0) / step)));
    const j = Math.min(gh - 1, Math.max(0, Math.floor((t.y - land.y0) / step)));
    const c = cells[j * gw + i];
    if (!c) continue;
    t.growers = { road: Math.min(1, (c.river > 0 ? 0.4 + 0.4 * Math.sqrt(c.river / mostRiver) : 0.15) + (c.confluence ? 0.3 : 0)), harbour: c.harbour || c.mouth ? 1 : c.coast ? 0.5 : 0, fields: Math.min(1, c.food[2] / most[2]), mines: Math.min(1, c.mines * 1.5) };
    if (t.size !== 'village') t.history = historyOf(t.size as TownSize, t.growers, runOf(`${land.seed}-history-${Math.round(t.x)}-${Math.round(t.y)}`));
  }
  return { towns, realms, grid: { owner, gw, gh, step, x0: land.x0, y0: land.y0 } };
}
