import { ROOF_PITCH, eavesM, isGatehouse, isWall, isWallJoint, toWorld, type Building, type Scale } from './buildings';
import { wallEnds } from './walls';

/*
 * The holiday dress of a town's defences: strings of lamps along the walls, snow on their
 * battlements, a wreath over a gate, and gnomes at the posts. A building bears it as a mark of its
 * own (Building.dress), so it goes with the building and is seen by everybody who opens the map; and
 * while the New Year's lights are up they are all drawn in it (see render/festive.ts).
 * Here is where everything of it hangs and stands, in metres of the building's own plan; the plan's
 * view and the 3D view both draw it from this.
 */

/** Which side of its plan a dressed building's gnomes stand on: its front (the side a town's gates turn outwards), or its back. */
export type HolidayDress = 'front' | 'back';

/** A length of wall, a tower or a gatehouse that stands whole can be dressed. */
export const dressable = (b: { kind?: string; state?: string }): boolean => !b.state && (isWall(b) || isWallJoint(b));
export const isDressed = (b: Building): boolean => !!b.dress && dressable(b);

/** A point of a building's plan: along its ridge, across it, and up from the ground, metres. */
export type DressPoint = [u: number, v: number, z: number];
export interface Lamp {
  at: DressPoint;
  /** Which of the lamps' colours it is of, 0 to 3; and which of three goes out in its turn, 0 to 2. */
  hue: number;
  beat: number;
}
export type GnomeKind = 'guard' | 'lantern' | 'sleeper';
export interface Gnome {
  kind: GnomeKind;
  at: DressPoint;
  /** Which way he faces: 1, towards the plan's far side (v grows), or -1. */
  facing: 1 | -1;
  /** A guard holds his pike on the one side or on the other, away from the way he keeps. */
  hand: 1 | -1;
  /** He stands on the ground, and not on the building. */
  ground: boolean;
}
export interface Wreath {
  at: DressPoint;
  r: number;
  facing: 1 | -1;
}
export interface DressOfPart {
  wires: DressPoint[][];
  lamps: Lamp[];
  wreaths: Wreath[];
  gnomes: Gnome[];
}

/** From hook to hook, how far a string hangs down between them, and from lamp to lamp, metres. */
const SPAN_M = 4.2;
const SAG_M = 0.75;
const LAMP_M = 0.75;
/** How far a string hangs off a wall, and off the edge of a roof. */
const OFF_WALL_M = 0.14;
const OFF_EAVES_M = 0.42;
/** Of the towers with a roof, one in so many has its gnome asleep; the others' keep watch. */
const ASLEEP = 3;

function chance(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % 997;
}

/** The arch of a gate's way through, as its front is drawn (see render/drawn/facade.ts): its breadth and its height. */
export const archOf = (part: { w: number }, eaves: number): { w: number; h: number } => ({ w: Math.min(4.2, part.w * 0.78), h: Math.min(4.4, eaves * 0.83) });

/**
 * The dress of one part of a building (see partsOf), in the part's own plan: `index` of `parts`.
 * A gate's way through is its middle part, and what stands before the gate goes with it.
 */
export function dressOf(whole: Building, parts: readonly Building[], index: number): DressOfPart {
  const part = parts[index];
  const out: DressOfPart = { wires: [], lamps: [], wreaths: [], gnomes: [] };
  const facing: 1 | -1 = whole.dress === 'back' ? 1 : -1;
  const eaves = eavesM(part);
  const flat = part.roof === 'flat';
  const hw = part.w / 2;
  const hd = part.d / 2;
  let hung = chance(whole.id) % 4;
  const lamp = (at: DressPoint) => {
    out.lamps.push({ at, hue: hung % 4, beat: hung % 3 });
    hung++;
  };
  /** A string along a line, `at(0)` to `at(1)`, `length` metres long, hung from `spans` + 1 hooks. */
  const string = (at: (t: number) => [number, number], z: number, length: number, spans: number, sag = Math.min(SAG_M, (length / spans) * 0.18)) => {
    const hang = (t: number): DressPoint => {
      const f = (t * spans) % 1;
      return [...at(t), z - 4 * sag * f * (1 - f)];
    };
    const steps = spans * 5;
    out.wires.push(Array.from({ length: steps + 1 }, (_, i) => hang(i / steps)));
    const n = Math.max(2, Math.round(length / LAMP_M));
    for (let i = 0; i < n; i++) {
      const [u, v, h] = hang((i + 0.5) / n);
      lamp([u, v, h - 0.16]);
    }
  };
  const along = (a: [number, number], b: [number, number], z: number) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.8) return;
    string((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], z, length, Math.max(1, Math.round(length / SPAN_M)));
  };

  // ---- the strings: under the battlements of a flat roof, from the edge of any other
  const off = flat ? OFF_WALL_M : OFF_EAVES_M;
  const z = flat ? eaves + 0.55 : eaves - OFF_EAVES_M * ROOF_PITCH * 0.65;
  const way = isGatehouse(whole) && index === (parts.length > 1 ? 1 : 0);
  if (part.figure === 'round') {
    const round = Math.PI * (hw + hd + 2 * off);
    string((t) => [(hw + off) * Math.cos(t * 2 * Math.PI), (hd + off) * Math.sin(t * 2 * Math.PI)], z, round, Math.max(6, Math.round(round / SPAN_M)));
  } else {
    // (a wall and a gate's middle have their neighbours at their ends, and a gate's tower its middle, if that is as high)
    const ends = !isWall(whole) && !way;
    const inner = isGatehouse(whole) && parts.length > 2 && eavesM(parts[1]) > eaves - 1 ? (index ? -1 : 1) : 0;
    for (const s of [-1, 1]) {
      along([-hw, s * (hd + off)], [hw, s * (hd + off)], z);
      if (ends && s !== inner) along([s * (hw + off), -hd], [s * (hw + off), hd], z);
    }
  }

  // ---- a gate: lamps about its arch and a wreath over it, on both sides; a string from tower to tower; two guards
  if (way) {
    const arch = archOf(part, eaves);
    const spring = arch.h * 0.55;
    const ru = arch.w / 2 + 0.75;
    const rz = arch.h - spring + 0.75;
    const room = eaves - arch.h - 0.5;
    for (const s of [-1, 1] as const) {
      const v = s * (hd + 0.16);
      for (let i = 0; i <= 14; i++) lamp([ru * Math.cos((i / 14) * Math.PI), v, spring + rz * Math.sin((i / 14) * Math.PI)]);
      for (const side of [-1, 1]) for (let h = spring - 0.6; h > 0.4; h -= 0.6) lamp([side * ru, v, h]);
      const r = Math.min(0.62, room / 2);
      if (r > 0.34) out.wreaths.push({ at: [0, v, arch.h + 0.4 + r], r, facing: s });
      const tower = parts[0] !== part ? parts[0] : null;
      const high = tower ? eavesM(tower) - 1.6 : 0;
      if (tower && high > eaves + 1.5) {
        const at = s * (tower.d / 2 + OFF_WALL_M);
        string((t) => [-hw + part.w * t, at], high, part.w, 1, Math.min(1.5, part.w * 0.22));
      }
    }
    const before = Math.max(...parts.map((p) => p.d)) / 2 + 1;
    const aside = Math.max(ru + 0.7, Math.min(whole.w * 0.27, 5));
    for (const hand of [-1, 1] as const) out.gnomes.push({ kind: 'guard', at: [hand * aside, facing * before, 0], facing, hand, ground: true });
  } else if (isWallJoint(whole) && !isGatehouse(whole) && index === 0) {
    // ---- a tower: a gnome with a lantern on a flat roof, between two merlons; by the foot of a peaked one, awake or not
    if (flat) {
      const merlons = Math.max(1, Math.floor((part.w - 0.6) / 2.1));
      const gap = part.figure !== 'round' && merlons % 2 ? (part.w - 0.6) / merlons / 2 : 0;
      out.gnomes.push({ kind: 'lantern', at: [gap, facing * (hd - 1.15), eaves + 0.05 + DECK_BOX_M], facing, hand: 1, ground: false });
    } else {
      const u = part.figure === 'round' ? 0 : hw * 0.4;
      out.gnomes.push({ kind: chance(whole.id) % ASLEEP === 0 ? 'sleeper' : 'lantern', at: [u, facing * (hd + 1.05), 0], facing, hand: 1, ground: true });
    }
  }
  return out;
}

/** The box a gnome on a tower stands on, to see over its battlements, metres high. */
export const DECK_BOX_M = 0.7;

/** How far the ends of two pieces of one wall may be from each other, metres. */
const JOIN_M = 4;

/** The walls there are among a place's buildings: each of the lengths, the towers and the gates that are joined to one another. */
export function wallsOf(all: Iterable<Building>, s: Scale): Building[][] {
  const stood = [...all].filter(dressable);
  // (in metres from the first of them)
  const pieces = stood.map((b) => ({
    b,
    reach: isWall(b) ? 0 : Math.hypot(b.w, b.d) / 2,
    ends: (isWall(b) ? wallEnds(b, s) : [[b.x, b.y] as [number, number]]).map(([x, y]) => [(x - stood[0].x) * s.mx, (y - stood[0].y) * s.my]),
  }));
  type Piece = (typeof pieces)[number];
  const side = JOIN_M + 2 * pieces.reduce((most, p) => Math.max(most, p.reach), 0);
  const squares = new Map<string, Piece[]>();
  for (const p of pieces)
    for (const [x, y] of p.ends) {
      const key = Math.floor(x / side) + '/' + Math.floor(y / side);
      const there = squares.get(key);
      if (there) there.push(p);
      else squares.set(key, [p]);
    }
  const joined = (a: Piece, o: Piece) => a.ends.some(([ax, ay]) => o.ends.some(([ox, oy]) => Math.hypot(ax - ox, ay - oy) <= JOIN_M + a.reach + o.reach));
  const taken = new Set<Piece>();
  const walls: Building[][] = [];
  for (const first of pieces) {
    if (taken.has(first)) continue;
    taken.add(first);
    const wall = [first];
    for (let i = 0; i < wall.length; i++)
      for (const [x, y] of wall[i].ends)
        for (let sx = Math.floor(x / side) - 1; sx <= Math.floor(x / side) + 1; sx++)
          for (let sy = Math.floor(y / side) - 1; sy <= Math.floor(y / side) + 1; sy++)
            for (const o of squares.get(sx + '/' + sy) ?? [])
              if (!taken.has(o) && joined(wall[i], o)) {
                taken.add(o);
                wall.push(o);
              }
    walls.push(wall.map((p) => p.b));
  }
  return walls;
}

/** The wall a building is of, itself among it; none for what is no part of a wall. */
export function wallAbout(b: Building, all: Iterable<Building>, s: Scale): Building[] {
  return wallsOf(all, s).find((wall) => wall.some((o) => o.id === b.id)) ?? [];
}

/** The side of a building that looks out of the wall it is of: away from the middle of the whole wall. */
export function outwards(b: Building, wall: readonly Building[], s: Scale): HolidayDress {
  if (wall.length < 3) return 'front';
  const x = wall.reduce((sum, o) => sum + o.x, 0) / wall.length;
  const y = wall.reduce((sum, o) => sum + o.y, 0) / wall.length;
  const [ox, oy] = toWorld(b, s, 0, 1);
  const v = (ox - b.x) * s.mx * (b.x - x) * s.mx + (oy - b.y) * s.my * (b.y - y) * s.my;
  return v > 1 ? 'back' : 'front';
}
