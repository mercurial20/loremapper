import { N_ } from '../i18n/mark';
import { buildingsOf, type Building, type Scale } from './buildings';
import type { DetailArea } from './types';

/*
 * The settlements of a map: buildings that stand together. A place may hold a village, two
 * hamlets a kilometre apart, or one hut; each group of buildings standing near one another is a
 * settlement, told from afar by a mark on the map (see render/SettlementLayer.ts) so that it is
 * not lost when its houses are too small to see.
 */

/** Buildings no farther apart than this, metres, are of one settlement. */
export const SETTLEMENT_GAP_M = 220;

/** What stands apart from a settlement and is yet its own: a lodge in the forest, a kiln, a mill by the water. A couple of such alone are no settlement: they are of the nearest one of their place, within this many metres. */
const OUTLYING: ReadonlySet<string> = new Set(['lodge', 'smokehouse', 'kiln', 'windmill', 'mill', 'tannery', 'byre', 'boathouse']);
const OUTLYING_M = 800;

/** What a settlement is by how many buildings it has: a building alone, a hamlet, a village, a town. */
export type SettlementSize = 'building' | 'hamlet' | 'village' | 'town' | 'city';
export const SETTLEMENT_SIZES: { id: SettlementSize; name: string; from: number }[] = [
  { id: 'building', name: N_('Building'), from: 1 },
  { id: 'hamlet', name: N_('Hamlet'), from: 3 },
  { id: 'village', name: N_('Village'), from: 12 },
  { id: 'town', name: N_('Town'), from: 150 },
  { id: 'city', name: N_('City'), from: 700 },
];

export interface Settlement {
  /** The place it stands in, and its own id (the place's, with a number after the first). */
  area: string;
  id: string;
  /** The place's name, for the largest settlement of the place (the rest have none). */
  name: string;
  size: SettlementSize;
  count: number;
  /** Where its mark stands: its chief building's middle, in the world's cells. */
  x: number;
  y: number;
  /** Its chief building: a church or a hall if it has one, else its largest. */
  chief: Building;
  /** How far its farthest building is from the chief one, metres. */
  reachM: number;
}

/** A building's weight among its neighbours: its floor, storey by storey; a church, a hall or a manor is the chief of a village whatever its size. */
function weight(b: Building): number {
  const chief = b.kind === 'church' || b.kind === 'hall' || b.kind === 'manor' ? 4 : b.kind === 'chapel' || b.kind === 'inn' || b.kind === 'tower' || b.kind === 'gatehouse' ? 2 : 1;
  return b.w * b.d * b.storeys * chief;
}

/** The settlements of a place, kept by what the place holds (its content, as the document has it: another object when it changes). */
const kept = new WeakMap<object, { id: string; name: string; list: Settlement[] }>();

export const settlementSize = (count: number): SettlementSize => SETTLEMENT_SIZES.reduce((s, k) => (count >= k.from ? k.id : s), 'building' as SettlementSize);

/** The settlements of the map's places: every group of buildings standing together, the largest of a place first. */
export function settlementsOf(areas: Record<string, DetailArea>, scale: (y: number) => Scale): Settlement[] {
  const all: Settlement[] = [];
  for (const a of Object.values(areas)) {
    // (a place's settlements are worked out once for what it holds: the map's are asked for at every change, and most places have not changed)
    const content = a.content as object | undefined;
    const had = content && kept.get(content);
    if (had && had.name === a.name && had.id === a.id) {
      all.push(...had.list);
      continue;
    }
    const out: Settlement[] = [];
    const bs = Object.values(buildingsOf(a));
    if (!bs.length) continue;
    const s = scale(a.y + a.h / 2);
    // ---- the groups: buildings joined through neighbours within the gap (sorted into squares of the gap's side)
    const group = bs.map((_, i) => i);
    const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
    const squares = new Map<string, number[]>();
    const key = (b: Building) => [Math.floor((b.x * s.mx) / SETTLEMENT_GAP_M), Math.floor((b.y * s.my) / SETTLEMENT_GAP_M)];
    bs.forEach((b, i) => {
      const [gx, gy] = key(b);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          for (const j of squares.get(`${gx + dx}/${gy + dy}`) ?? []) {
            if (Math.hypot((bs[j].x - b.x) * s.mx, (bs[j].y - b.y) * s.my) <= SETTLEMENT_GAP_M) group[find(i)] = find(j);
          }
      const list = squares.get(`${gx}/${gy}`);
      if (list) list.push(i);
      else squares.set(`${gx}/${gy}`, [i]);
    });
    const groups = new Map<number, Building[]>();
    bs.forEach((b, i) => {
      const g = find(i);
      const list = groups.get(g);
      if (list) list.push(b);
      else groups.set(g, [b]);
    });
    // ---- each a settlement: the largest of the place bears its name
    const found = [...groups.values()].sort((p, q) => q.length - p.length);
    // (a lodge or two out in the forest are of the settlement they belong to)
    for (let i = found.length - 1; i > 0; i--) {
      const few = found[i];
      if (few.length > 2 || !few.every((b) => OUTLYING.has(b.kind ?? ''))) continue;
      let near = -1;
      let best = OUTLYING_M;
      for (let j = 0; j < found.length; j++) {
        if (j === i || found[j].length < 3) continue;
        for (const b of found[j]) {
          const d = Math.hypot((b.x - few[0].x) * s.mx, (b.y - few[0].y) * s.my);
          if (d < best) {
            best = d;
            near = j;
          }
        }
      }
      if (near < 0) continue;
      found[near].push(...few);
      found.splice(i, 1);
    }
    found.forEach((members, n) => {
      const chief = members.reduce((best, b) => (weight(b) > weight(best) ? b : best));
      let reachM = 0;
      for (const b of members) reachM = Math.max(reachM, Math.hypot((b.x - chief.x) * s.mx, (b.y - chief.y) * s.my));
      out.push({ area: a.id, id: n ? `${a.id}#${n}` : a.id, name: n ? '' : a.name, size: settlementSize(members.length), count: members.length, x: chief.x, y: chief.y, chief, reachM });
    });
    if (content) kept.set(content, { id: a.id, name: a.name, list: out });
    all.push(...out);
  }
  return all;
}
