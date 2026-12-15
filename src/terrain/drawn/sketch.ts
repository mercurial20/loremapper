import { groundField } from '../../model/drawn/fields';
import { groundOf as groundAsked } from '../../model/drawn/ground';
import { withLandforms } from '../../model/drawn/landforms';
import { emptyDrawn, type BiomeStroke, type DrawnDoc, type DrawnLine, type GroundStroke, type Pt, type Stamp } from '../../model/drawn/types';
import { bodies, gridOf, placeOf, stepsTo, type Grid } from './grid';
import { landOf, type Land } from './land';
import { climateOf, clothe, coverOf, groundOf, shoresOf } from './nature';
import { realmsOf, sitesOf, type Realm, type Site } from './people';
import { reliefOf } from './relief';
import { roadsOf } from './roads';
import { scaleOf } from './scale';
import { riversOf, waterOf } from './water';
import type { SketchWish } from './wish';
import { worldOf } from './worlds';

/*
 * A drawn map generated: the world is thought out on a lattice of its own, and what comes of it
 * is drawn as a hand would have drawn it. Nothing but strokes, drawings, lines and places is
 * given out, so the map is as any other from then on. The names are given by who asked.
 */

/** Something that bears a name, and where the name would stand. */
export interface Nameable {
  what: 'ocean' | 'sea' | 'bay' | 'lake' | 'land' | 'isle' | 'realm' | 'range';
  at: Pt;
  /** Letters' height, metres; their slant and bend. */
  size: number;
  rot: number;
  arc: number;
}

export interface Sketch {
  base: 'water' | 'land';
  ground: GroundStroke[];
  cover: BiomeStroke[];
  stamps: Stamp[];
  lines: DrawnLine[];
  places: { wish: Site['wish']; at: Pt; shore: boolean }[];
  names: Nameable[];
}

export function sketchMap(wish: SketchWish): Sketch {
  const world = worldOf(wish.world);
  const scale = scaleOf(wish.w, wish.h, wish.round);
  const g = gridOf(wish.w, wish.h, wish.round);
  const land = landOf(g, wish, scale);
  const climate = climateOf(g, wish, land);
  const clothes = clothe(g, wish, world, land, climate);
  const water = waterOf(g, wish, scale, land, climate.wet);
  const shore = shoresOf(g, wish, world, land, climate, clothes, water);
  const relief = reliefOf(g, wish, scale, world, land, climate, water, shore.before);
  const pits = withLandforms<Pick<DrawnDoc, 'ground' | 'cover' | 'lines'>>({ ground: [...groundOf(g, land.level), ...water.lakes], cover: [...coverOf(g, clothes), ...relief.cover, ...shore.strokes], lines: {} }, relief.forms.filter((f) => f.lines[0].pts[0][0] < wish.w * 1.02));
  const { ground } = pits;
  const walked: Land = { ...land, ridge: relief.steep };
  const sites = sitesOf(g, wish, scale, land, climate, water, clothes, relief.taken, shore.steep);
  const { of, realms, borders } = realmsOf(g, wish, sites, walked, water);
  // ---- where exactly each place stands, by the shore as it is drawn
  const sheet: DrawnDoc = { ...emptyDrawn('', wish.w, wish.h, 'water'), ground };
  const asked = groundAsked(sheet, g.step / 2);
  const rivers = riversOf(g, water, land, sheet, asked);
  const bare: DrawnDoc = { ...sheet, lines: Object.fromEntries(rivers.map((l) => [l.id, l])) };
  const at = new Map<number, Pt>();
  for (const s of sites) at.set(s.k, standing(bare, placeOf(g, s.k), g.step * 2.5, s.shore ? 260 : 900));
  const roads = roadsOf(g, sites, walked, water, at, bare, asked, wish.seed);
  return {
    base: 'water',
    ground,
    cover: pits.cover,
    // (what stands past a planet's seam stands at its other side already)
    stamps: relief.stamps.filter((s) => s.x < wish.w),
    lines: [...Object.values(pits.lines), ...rivers, ...roads, ...borders],
    places: sites.map((s) => ({ wish: s.wish, at: at.get(s.k)!, shore: s.shore })),
    names: wish.names ? namesOf(g, land, of, realms, relief.ranges, sites.map((s) => s.k)) : [],
  };
}

/** Dry ground about so many metres from the water, near a point: looked for coarsely, then closely. */
function standing(doc: DrawnDoc, at: Pt, reach: number, off: number): Pt {
  let best = at;
  for (let r = reach; r > 40; r /= 6) {
    const n = 33;
    const step = (2 * r) / (n - 1);
    const g = { x0: best[0] - r, y0: best[1] - r, step, nx: n, ny: n };
    const f = groundField(doc, g, { reach: Math.max(off * 3, step * 4), riverFrom: 1 });
    let least = Infinity;
    let found = best;
    for (let j = 0, k = 0; j < n; j++)
      for (let i = 0; i < n; i++, k++) {
        const aside = Math.hypot(i - (n - 1) / 2, j - (n - 1) / 2) * step;
        const v = Math.abs(f[k] - off) * (f[k] < off * 0.5 ? 6 : 1) + aside * 0.12;
        if (f[k] > 0 && v < least) {
          least = v;
          found = [g.x0 + i * step, g.y0 + j * step];
        }
      }
    best = found;
  }
  return best;
}

/** The seas, the lands or the realms, and the greatest ranges, each with the largest letters it has room for. */
function namesOf(g: Grid, land: Land, of: Int16Array, realms: Realm[], ranges: { at: Pt; along: number; mountains: number }[], sites: number[]): Nameable[] {
  const { nx, ny, step } = g;
  const n = nx * ny;
  const long = Math.max(nx, ny);
  const out: Nameable[] = [];
  // (a place and the name under it are written already)
  const written = new Uint8Array(n);
  for (const k of sites) for (let b = -3; b <= 7; b++) for (let a = -13; a <= 13; a++) if ((k % nx) + a >= 0 && (k % nx) + a < nx && k + b * nx + a >= 0 && k + b * nx + a < n) written[k + b * nx + a] = 1;
  /** The widest room in a body: the cell farthest from its sides, those rather that have as much room to both hands. */
  const heart = (is: (k: number) => boolean): { at: Pt; room: number } | null => {
    const d = stepsTo(g, (k) => {
      const i = k % nx;
      const j = (k - i) / nx;
      return written[k] > 0 || !is(k) || i < 2 || j < 2 || i > nx - 3 || j > ny - 3;
    });
    let best = -1;
    let room = 0;
    for (let k = 0; k < n; k++) {
      if (d[k] <= 0) continue;
      const w = Math.min(long * 0.16, d[k] + 0.35 * Math.min(d[k + Math.min(nx - 1 - (k % nx), Math.round(d[k]))], d[k - Math.min(k % nx, Math.round(d[k]))]));
      if (w > room) {
        room = w;
        best = k;
      }
    }
    return best < 0 ? null : { at: placeOf(g, best, 0), room };
  };
  /** A name's place, moved so that all of it is on the sheet. */
  const inside = ([x, y]: Pt, size: number): Pt => [Math.max(size * 5.4, Math.min((nx - 1) * step - size * 5.4, x)), y];
  const put = (what: Nameable['what'], h: { at: Pt; room: number } | null, most: number, least = 0.011) => {
    if (!h) return;
    const size = Math.min(most * long, h.room * 0.3);
    if (size > least * long) out.push({ what, at: inside(h.at, size * step), size: size * step, rot: 0, arc: 0 });
  };
  // ---- the seas: the ocean has its name where there is most room, and once more far from there
  const seas = bodies(g, (k) => land.level[k] <= 0);
  const named: Pt[] = [];
  // (a sea of a world is an ocean, and what is called a sea on a continent is a bay or a lake on a valley's map)
  const rim = new Set<number>();
  for (let k = 0; k < n; k++) if (k < nx || k >= n - nx || k % nx === 0 || k % nx === nx - 1) rim.add(seas.of[k]);
  const called = (b: number): 'ocean' | 'sea' | 'bay' | 'lake' => {
    const km2 = (seas.size[b] * step * step) / 1e6;
    return km2 > 1.5e7 ? 'ocean' : km2 > 1.2e4 ? 'sea' : rim.has(b) ? 'bay' : 'lake';
  };
  seas.size.forEach((s, b) => {
    if (s < n * 0.004) return;
    for (let t = 0; t < (s > n * 0.3 && called(b) !== 'bay' ? 3 : 1); t++) {
      const h = heart((k) => seas.of[k] === b && named.every((p) => Math.hypot(p[0] / step - (k % nx), p[1] / step - Math.floor(k / nx)) > long * 0.3));
      if (!h) break;
      named.push(h.at);
      put(called(b), h, t ? 0.026 : 0.034);
    }
  });
  if (realms.length) realms.forEach((_, r) => put('realm', heart((k) => land.level[k] > 0 && of[k] === r), 0.03, 0.007));
  const lands = bodies(g, (k) => land.level[k] > 0);
  lands.size
    .map((s, b) => ({ s, b }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 9)
    .forEach(({ s, b }) => {
      const great = s > n * 0.035;
      if (great && realms.length) return;
      put(great ? 'land' : 'isle', heart((k) => lands.of[k] === b), great ? 0.036 : 0.018, 0.007);
    });
  for (const r of ranges.slice(0, 5)) if (r.mountains > 7) out.push({ what: 'range', at: inside(r.at, 0.016 * long * step), size: 0.016 * long * step, rot: Math.abs(r.along) < 0.9 ? r.along : 0, arc: 0 });
  return out;
}
