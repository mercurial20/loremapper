/*
 * How a settlement's ploughland is parted. An open-field village did not plough a chequerboard:
 * its land lay in two or three great fields, each going out from the houses its own way, and a
 * great field was parted into furlongs as the ground allowed, a long one beside two short, their
 * strips running along the furlong's length and broader in one furlong than in the next. So
 * here: the round about the settlement is shared among great fields, each laid at its own turn,
 * and each is parted into furlongs by halving and halving again at uneven shares.
 *
 * All in metres about the fields' middle; what stands on the ground (roads, houses, water) is
 * not known here: see planFields in village.ts, which cuts every strip to what it may lie on.
 */

/** A furlong: a block of strips lying side by side. */
export interface Furlong {
  /** Its middle. */
  u: number;
  v: number;
  /** The way its strips run, radians. */
  rot: number;
  /** Its length along its strips and its breadth across them. */
  alongM: number;
  acrossM: number;
  /** How many strips lie in it side by side. */
  strips: number;
  /** The great field it is of (see Furlongs.fieldAt). */
  field: number;
}

export interface Furlongs {
  furlongs: Furlong[];
  /** Which great field a point is of: a furlong's strips lie only in their own. */
  fieldAt(u: number, v: number): number;
}

/** A furlong's side is no longer than this and, where it was parted by choice, no shorter than this. */
const SIDE_MOST_M = 320;
const SIDE_LEAST_M = 80;
/** A side as long as this is as likely parted as not; one longer or shorter by this much, surely or never. */
const PART_AT_M = 240;
const PART_RANGE_M = 110;
/** The unploughed ground about a furlong, where the plough turns: half of what lies between two furlongs. */
const HEADLAND_M = 3;
/** A strip's breadth: the narrowest and the broadest a furlong's strips are made. */
const STRIP_LEAST_M = 15;
const STRIP_MOST_M = 30;
/** Fields of a reach below these have one great field, two, three, four; larger have five. */
const FIELDS_BY_REACH_M = [330, 560, 800, 1150];
/** A great field is turned from the settlement's own turn by no more than this, radians. */
const FIELD_TURN = 0.6;

/**
 * The furlongs of a round of `rM` about the middle. `turn`: the way the settlement lies (its
 * main street), which its first great field follows; `one`: all of it is one great field (a
 * field drawn by hand, a holding of one farm).
 */
export function layFurlongs(rM: number, turn: number, rnd: () => number, one = false): Furlongs {
  // ---- the great fields: each about a point of its own, a share of the way out from the middle
  const n = one ? 1 : 1 + FIELDS_BY_REACH_M.filter((r) => rM >= r).length;
  const first = rnd() * 2 * Math.PI;
  const seeds = Array.from({ length: n }, (_, k) => {
    if (n === 1) return { u: 0, v: 0, turn };
    const a = first + ((k + (rnd() - 0.5) * 0.5) * 2 * Math.PI) / n;
    const r = (0.45 + 0.2 * rnd()) * rM;
    return { u: r * Math.cos(a), v: r * Math.sin(a), turn: k === 0 ? turn : turn + (rnd() * 2 - 1) * FIELD_TURN };
  });
  const fieldAt = (u: number, v: number): number => {
    let best = 0;
    for (let k = 1; k < n; k++) if ((u - seeds[k].u) ** 2 + (v - seeds[k].v) ** 2 < (u - seeds[best].u) ** 2 + (v - seeds[best].v) ** 2) best = k;
    return best;
  };

  const furlongs: Furlong[] = [];
  seeds.forEach((seed, field) => {
    const cs = Math.cos(seed.turn);
    const sn = Math.sin(seed.turn);
    const out = (x: number, y: number): [number, number] => [seed.u + x * cs - y * sn, seed.v + x * sn + y * cs];
    /** A piece of the great field, in its own frame: parted again, or a furlong. */
    const part = (x0: number, y0: number, x1: number, y1: number) => {
      const w = x1 - x0;
      const h = y1 - y0;
      // (what lies wholly outside the round, or wholly in other great fields, is not parted further)
      const [mu, mv] = out((x0 + x1) / 2, (y0 + y1) / 2);
      if (Math.hypot(mu, mv) > rM + Math.hypot(w, h) / 2) return;
      const long = Math.max(w, h);
      const short = Math.min(w, h);
      if (long > SIDE_MOST_M || (long >= 2 * SIDE_LEAST_M && rnd() < 0.5 + (long - PART_AT_M) / PART_RANGE_M)) {
        const share = 0.36 + 0.28 * rnd();
        if (w >= h) {
          part(x0, y0, x0 + w * share, y1);
          part(x0 + w * share, y0, x1, y1);
        } else {
          part(x0, y0, x1, y0 + h * share);
          part(x0, y0 + h * share, x1, y1);
        }
        return;
      }
      // (its strips run along its length; a furlong nearly square, either way)
      const along = long / short > 1.3 ? rnd() < 0.88 : rnd() < 0.5;
      const lengthwise = along === w >= h;
      const breadth = STRIP_LEAST_M + (STRIP_MOST_M - STRIP_LEAST_M) * rnd();
      const mine = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]].some(([fx, fy]) => fieldAt(...out(x0 + w * fx, y0 + h * fy)) === field);
      if (!mine) return;
      const alongM = (lengthwise ? w : h) - 2 * HEADLAND_M;
      const acrossM = (lengthwise ? h : w) - 2 * HEADLAND_M;
      furlongs.push({ u: mu, v: mv, rot: seed.turn + (lengthwise ? 0 : Math.PI / 2), alongM, acrossM, strips: Math.max(2, Math.ceil(acrossM / STRIP_MOST_M), Math.round(acrossM / breadth)), field });
    };
    // (the great field's frame holds the round whichever way it is turned; where it is first parted is by chance)
    const half = rM + Math.hypot(seed.u, seed.v) + SIDE_MOST_M;
    const du = (rnd() - 0.5) * SIDE_MOST_M;
    const dv = (rnd() - 0.5) * SIDE_MOST_M;
    part(-half + du, -half + dv, half + du, half + dv);
  });
  return { furlongs, fieldAt };
}
