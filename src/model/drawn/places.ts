import type { RoadLine } from '../buildingRules';
import { corners, type Building, type Scale } from '../buildings';
import type { Plot } from '../plots';
import { wayOf } from './lines';
import { PLAIN_WISH, boxOf, type Box, type DrawnDoc, type DrawnLine, type DrawnPlace, type PlaceWish, type Pt, type Settled } from './types';

/*
 * The settlements of a drawn map as the rules of building see them (model/buildingRules.ts,
 * model/walls.ts, the planners): those ask in the world's cells and a scale of metres to a cell,
 * and here a metre is a cell.
 */

export const FLAT: Scale = { mx: 1, my: 1 };

const builtBoxes = new WeakMap<Building[], Box>();
/** The box about what is built in a settlement; its frame where nothing is. */
export function builtBox(p: DrawnPlace): Box {
  if (!p.buildings.length) return { x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h };
  let b = builtBoxes.get(p.buildings);
  if (!b) builtBoxes.set(p.buildings, (b = boxOf(p.buildings.flatMap((h) => corners(h, FLAT)))));
  return b;
}

/** The settlement whose frame a point lies in: the smallest there. */
export function placeAt(d: DrawnDoc, x: number, y: number): DrawnPlace | null {
  let best: DrawnPlace | null = null;
  for (const id in d.places) {
    const p = d.places[id];
    if (x >= p.x && y >= p.y && x <= p.x + p.w && y <= p.y + p.h && (!best || p.w * p.h < best.w * best.h)) best = p;
  }
  return best;
}

/** The streets of a settlement. */
export const streetsOf = (d: DrawnDoc, place: string): DrawnLine[] => Object.values(d.lines).filter((l) => l.place === place);

/** The roads that come into a box, as buildings see them; `but`: not the streets of this settlement. */
export function roadsIn(d: DrawnDoc, box: Box, but?: string): RoadLine[] {
  const out: RoadLine[] = [];
  for (const id in d.lines) {
    const l = d.lines[id];
    if (l.kind !== 'road' || (but && l.place === but)) continue;
    for (const run of wayOf(l, box, 3) ?? []) if (run.pts.length > 1) out.push({ id, pts: run.pts, halfM: l.width / 2 });
  }
  return out;
}

/** A map with a settlement changed or added, and its streets in the stead of those it had (`streets` not given: they stay). */
export function withPlace(d: DrawnDoc, p: DrawnPlace, streets?: DrawnLine[]): DrawnDoc {
  const places = { ...d.places, [p.id]: p };
  if (!streets) return { ...d, places };
  const lines = Object.fromEntries(Object.entries(d.lines).filter(([, l]) => l.place !== p.id));
  for (const l of streets) lines[l.id] = l;
  return { ...d, places, lines };
}

/** A map without a settlement: its streets go with it. */
export function withoutPlace(d: DrawnDoc, id: string): DrawnDoc {
  const { [id]: _gone, ...places } = d.places;
  return { ...d, places, lines: Object.fromEntries(Object.entries(d.lines).filter(([, l]) => l.place !== id)) };
}

/** Was a thing laid out for a settlement? (its id tells: see Settled) */
export const isOf = (settled: string) => (v: { id: string }) => v.id.startsWith(`${settled}.`);

/** A map without one of a place's settlements: its buildings, plots and streets, and the villages and roads of its country. What was built by hand stays. */
export function withoutSettled(d: DrawnDoc, place: string, id: string): DrawnDoc {
  const p = d.places[place];
  if (!p) return d;
  const mine = isOf(id);
  const rest = p.settled.filter((s) => s.id !== id);
  const chief = chiefOf(rest);
  const places = Object.fromEntries(Object.entries(d.places).filter(([k]) => !k.startsWith(`${id}.v`)));
  places[place] = { ...p, ...(chief ? { what: chief.what, size: chief.size } : {}), settled: rest, buildings: p.buildings.filter((b) => !mine(b)), plots: p.plots.filter((q) => !mine(q)) };
  return { ...d, places, lines: Object.fromEntries(Object.entries(d.lines).filter(([k, l]) => !mine({ id: k }) && (!l.place || places[l.place]))) };
}

const RANK = (w: Pick<PlaceWish, 'what' | 'size'>) => (w.what === 'town' ? { town: 5, city: 6, metropolis: 7 }[w.size] : { aul: 2, orda: 5, castle: 4, fort: 3, monastery: 3, village: 2, camp: 1, farm: 0 }[w.what]);
/** The chief of a place's settlements, by which the place is known: the greatest. */
export const chiefOf = (list: readonly Settled[]): Settled | undefined => list.reduce<Settled | undefined>((a, b) => (a && RANK(a) >= RANK(b) ? a : b), undefined);

/** Places as older drawn maps kept them: one settlement in each, and in the first its streets too. */
type OldPlace = Partial<DrawnPlace> & { seed?: number; at?: Pt; ground?: Settled['ground']; streets?: { pts: Pt[]; width: number; main: boolean }[] };

/** The settlements and lines of a map of any format, as this one has them. */
export function readPlaces(raw: Pick<DrawnDoc, 'places' | 'lines'> & { format?: number }): Pick<DrawnDoc, 'places' | 'lines'> {
  const lines = { ...raw.lines };
  const places: Record<string, DrawnPlace> = {};
  for (const [id, had] of Object.entries(raw.places as unknown as Record<string, OldPlace>)) {
    const { streets, seed = 1, at, ground, ...p } = had;
    const place = { ...PLAIN_WISH, settled: [], ...p } as DrawnPlace;
    if (!had.settled && place.buildings.some(isOf(id))) place.settled = [{ ...wishOf(place), id, seed, ...(at ? { at } : {}), ...(ground ? { ground } : {}) }];
    // Before v5 a steppe town was a mobile court. Only migrate its recipe:
    // keep every placed object, including edits made after generation.
    if (raw.format && raw.format < 5) {
      place.settled = place.settled.map((s) => {
        if (s.what !== 'village' && s.what !== 'town') return s;
        const mobile = s.culture === 'nomad' || (s.culture === 'auto' && place.buildings.some((b) => isOf(s.id)(b) && b.kind === 'yurt'));
        return mobile ? { ...s, what: s.what === 'town' ? 'orda' : 'aul', culture: 'nomad' } : s;
      });
      const chief = chiefOf(place.settled);
      if (chief) place.what = chief.what;
    }
    places[id] = place;
    streets?.forEach((s, i) => {
      const key = `${id}.s${i}`;
      lines[key] = { id: key, kind: 'road', pts: s.pts, width: s.width, wind: 0, place: id, main: s.main };
    });
  }
  return { places, lines };
}

/** What is asked of a settlement, of whatever holds it. */
export const wishOf = ({ what, size, form, walls, farms, villages, culture, faith, camp, outskirts }: PlaceWish): PlaceWish => ({ what, size, form, walls, farms, villages, culture, faith, camp, outskirts });

/** A settlement moved by so many metres with all that is its own but its streets. */
export function movedPlace(o: DrawnPlace, dx: number, dy: number): DrawnPlace {
  const pt = ([x, y]: Pt): Pt => [x + dx, y + dy];
  return {
    ...o,
    x: o.x + dx,
    y: o.y + dy,
    settled: o.settled.map(({ at, ground: g, ...s }): Settled => ({
      ...s,
      ...(at ? { at: pt(at) } : {}),
      ...(g
        ? {
            ground: {
              built: g.built.map((r) => r.map(pt)),
              fields: g.fields.map((r) => r.map(pt)),
              ...(g.centre ? { centre: pt(g.centre) } : {}),
              ...(g.citadel ? { citadel: pt(g.citadel) } : {}),
              ...(g.harbour ? { harbour: pt(g.harbour) } : {}),
              ...(g.wall ? { wall: g.wall.map(pt) } : {}),
            },
          }
        : {}),
    })),
    buildings: o.buildings.map((b): Building => ({ ...b, x: b.x + dx, y: b.y + dy })),
    plots: o.plots.map((q): Plot => ({ ...q, x: q.x + dx, y: q.y + dy })),
  };
}
