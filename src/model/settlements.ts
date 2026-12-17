import { N_ } from '../i18n/mark';
import { buildingsOf, GATE_KINDS, isFence, PLACE_FORMAT, type Building, type Scale } from './buildings';
import type { TownHistory } from './townHistory';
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
  /** Its buildings, by id, and the fences among them, which are not counted. */
  members: string[];
}

/**
 * The names of a place's settlements that have names of their own, by the id of each one's chief
 * building: a place's largest settlement bears the place's name, the rest are nameless unless
 * named here (the villages about a town are, when they are generated).
 */
export function namesOf(area: DetailArea | undefined): Record<string, string> {
  const c = area?.content;
  if (!c || c.format !== PLACE_FORMAT) return {};
  return (c.data as { names?: Record<string, string> }).names ?? {};
}

/** A place with a settlement of it named (by its chief building's id); an empty name: its own name is taken from it. */
export function withName(area: DetailArea, chief: string, name: string): DetailArea {
  const data = area.content?.format === PLACE_FORMAT ? (area.content.data as object) : {};
  const names = { ...namesOf(area) };
  if (name) names[chief] = name;
  else delete names[chief];
  return { ...area, content: { format: PLACE_FORMAT, data: { ...data, names } } };
}

/** The histories of a place's towns (see model/townHistory.ts), by the id of each one's chief building when it was built: a town whose chief building is gone has lost it. */
export function historiesOf(area: DetailArea | undefined): Record<string, TownHistory> {
  const c = area?.content;
  if (!c || c.format !== PLACE_FORMAT) return {};
  return (c.data as { histories?: Record<string, TownHistory> }).histories ?? {};
}

/** A place with the history of a town of it kept, by its chief building's id. */
export function withHistory(area: DetailArea, chief: string, history: TownHistory): DetailArea {
  const data = area.content?.format === PLACE_FORMAT ? (area.content.data as object) : {};
  return { ...area, content: { format: PLACE_FORMAT, data: { ...data, histories: { ...historiesOf(area), [chief]: history } } } };
}

/** The chief building of some buildings standing together: a church or a hall if there is one, else the largest (see weight). */
export function chiefOf(buildings: Building[]): Building | undefined {
  return buildings.reduce<Building | undefined>((best, b) => (!best || weight(b) > weight(best) ? b : best), undefined);
}

const CHIEF: ReadonlySet<string> = new Set(['church', 'hall', 'manor', 'mosque', 'temple', 'yurt-great', 'steppe-palace', 'east-palace', 'oasis-palace', 'north-feast', 'slav-terem']);
const SECOND: ReadonlySet<string> = new Set(['chapel', 'inn', 'tower', ...GATE_KINDS, 'masjid', 'shrine', 'chapel-dome', 'caravanserai', 'steppe-caravan', 'yurt-guest']);

/** A building's weight among its neighbours: its floor, storey by storey; a house of prayer, a hall or a manor is the chief of a village whatever its size. */
function weight(b: Building): number {
  const chief = CHIEF.has(b.kind ?? '') ? 4 : SECOND.has(b.kind ?? '') ? 2 : 1;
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
    const names = namesOf(a);
    const stands = Object.values(buildingsOf(a));
    const fences = stands.filter(isFence);
    const bs = fences.length ? stands.filter((b) => !isFence(b)) : stands;
    if (!bs.length) continue;
    const s = scale(a.y + a.h / 2);
    // ---- the groups: buildings joined through neighbours within the gap. Told by squares of half the gap's side: two
    // squares with buildings in them, no more than two apart, are of one group (so are any two buildings within the gap, and
    // none much over twice it). By squares and not building by building: a city's three thousand, each with a thousand
    // neighbours within the gap, took seconds
    const side = SETTLEMENT_GAP_M / 2;
    const squares = new Map<string, Building[]>();
    const squareOf = (b: Building) => `${Math.floor((b.x * s.mx) / side)}/${Math.floor((b.y * s.my) / side)}`;
    for (const b of bs) {
      const k = squareOf(b);
      const list = squares.get(k);
      if (list) list.push(b);
      else squares.set(k, [b]);
    }
    const keys = [...squares.keys()];
    const at = new Map(keys.map((k, i) => [k, i]));
    const group = keys.map((_, i) => i);
    const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
    keys.forEach((k, i) => {
      const [gx, gy] = k.split('/').map(Number);
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const j = at.get(`${gx + dx}/${gy + dy}`);
          if (j !== undefined && j !== i) group[find(i)] = find(j);
        }
    });
    const groups = new Map<number, Building[]>();
    keys.forEach((k, i) => {
      const g = find(i);
      const list = groups.get(g);
      if (list) list.push(...squares.get(k)!);
      else groups.set(g, [...squares.get(k)!]);
    });
    // (a fence is of the settlement it stands in, and goes with it)
    const fenced = new Map<Building[], string[]>();
    for (const f of fences) {
      const [gx, gy] = squareOf(f).split('/').map(Number);
      const by = [0, 1, -1].flatMap((dy) => [0, 1, -1].map((dx) => at.get(`${gx + dx}/${gy + dy}`))).find((i) => i !== undefined);
      const list = by === undefined ? undefined : groups.get(find(by));
      if (list) fenced.set(list, [...(fenced.get(list) ?? []), f.id]);
    }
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
      out.push({ area: a.id, id: n ? `${a.id}#${n}` : a.id, name: names[chief.id] ?? (n ? '' : a.name), size: settlementSize(members.length), count: members.length, x: chief.x, y: chief.y, chief, reachM, members: [...members.map((b) => b.id), ...(fenced.get(members) ?? [])] });
    });
    if (content) kept.set(content, { id: a.id, name: a.name, list: out });
    all.push(...out);
  }
  return all;
}
