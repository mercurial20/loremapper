import type { DetailArea } from './types';

/*
 * Buildings of a place. A building is told by what it is, not drawn: where it stands, its plan
 * (a rectangle: its length along the ridge, its depth across), which way it is turned, how many
 * storeys it has, the kind of its roof and what the roof is covered with. From that it is drawn
 * from above (its roof's slopes lit and shaded, its shadow on the ground), and the same is enough
 * to stand it up as a volume later.
 *
 * They are kept with the place they stand in (DetailArea.content), in the world's cells, so they
 * stay where they are when the place's frame is changed, and go with the place when it is deleted.
 */

export type RoofKind = 'gable' | 'hip' | 'flat';
export type RoofCover = 'tile' | 'thatch' | 'slate';

export interface Building {
  id: string;
  /** Its middle, in the world's cells. */
  x: number;
  y: number;
  /** Its plan, metres: along its ridge, and across it. */
  w: number;
  d: number;
  /** Which way its ridge runs: radians from east, turning towards south (as the map's y grows). */
  rot: number;
  storeys: number;
  roof: RoofKind;
  cover: RoofCover;
}

/** The shape a building is placed with: all of a building but its id and its place. */
export type BuildingShape = Omit<Building, 'id' | 'x' | 'y'>;

/** A storey's height, metres; a pitched roof's slope, as rise over run (40 degrees). */
export const STOREY_M = 3;
export const ROOF_PITCH = Math.tan((40 * Math.PI) / 180);
/** The least and the greatest side of a building's plan, metres; the most storeys. */
export const BUILDING_MIN_M = 2;
export const BUILDING_MAX_M = 80;
export const STOREYS_MAX = 6;
/** The format of a place's content (DetailArea.content.format) that holds buildings. */
export const PLACE_FORMAT = 1;

/** How many metres there are to one of the world's cells, east–west and north–south, where the building stands. */
export interface Scale {
  mx: number;
  my: number;
}

/** The height of its walls, metres: to the eaves. */
export const eavesM = (b: BuildingShape): number => b.storeys * STOREY_M;
/** How far its roof rises above the eaves, metres (a flat roof: not at all). */
export const roofRiseM = (b: BuildingShape): number => (b.roof === 'flat' ? 0 : (Math.min(b.w, b.d) / 2) * ROOF_PITCH);
/** Its height to the ridge, metres. */
export const ridgeM = (b: BuildingShape): number => eavesM(b) + roofRiseM(b);

/** A point of its plan (metres along the ridge and across, from its middle) in the world's cells. */
export function toWorld(b: Building, s: Scale, u: number, v: number): [number, number] {
  const c = Math.cos(b.rot);
  const n = Math.sin(b.rot);
  return [b.x + (u * c - v * n) / s.mx, b.y + (u * n + v * c) / s.my];
}

/** A point of the world on its plan: metres along the ridge and across, from its middle. */
export function toPlan(b: Building, s: Scale, x: number, y: number): [number, number] {
  const dx = (x - b.x) * s.mx;
  const dy = (y - b.y) * s.my;
  const c = Math.cos(b.rot);
  const n = Math.sin(b.rot);
  return [dx * c + dy * n, -dx * n + dy * c];
}

/** The corners of its plan in the world's cells, round it. */
export function corners(b: Building, s: Scale): [number, number][] {
  const hw = b.w / 2;
  const hd = b.d / 2;
  return [toWorld(b, s, -hw, -hd), toWorld(b, s, hw, -hd), toWorld(b, s, hw, hd), toWorld(b, s, -hw, hd)];
}

/** Whether a point of the world lies on its plan (`pad`: and this many metres about it). */
export function holds(b: Building, s: Scale, x: number, y: number, pad = 0): boolean {
  const [u, v] = toPlan(b, s, x, y);
  return Math.abs(u) <= b.w / 2 + pad && Math.abs(v) <= b.d / 2 + pad;
}

/** A face of a roof: its corners on the plan (metres along the ridge, across it, and above the eaves), round it, and which way it faces (a unit vector: along, across, up). */
export interface RoofFace {
  points: [number, number, number][];
  normal: [number, number, number];
}

/**
 * The faces of a building's roof. The ridge runs along the plan's length, at its middle: a gable
 * roof is two slopes, a hipped one two slopes and two ends (four ends meeting in a point where
 * the plan is no longer than it is deep), a flat one a single face.
 */
export function roofFaces(b: BuildingShape): RoofFace[] {
  const hw = b.w / 2;
  const hd = b.d / 2;
  if (b.roof === 'flat') return [{ points: [[-hw, -hd, 0], [hw, -hd, 0], [hw, hd, 0], [-hw, hd, 0]], normal: [0, 0, 1] }];
  const k = 1 / Math.hypot(1, ROOF_PITCH);
  const across = (sign: number): [number, number, number] => [0, sign * ROOF_PITCH * k, k];
  const along = (sign: number): [number, number, number] => [sign * ROOF_PITCH * k, 0, k];
  if (b.roof === 'gable' || b.w <= b.d) {
    // (a ridge along the plan's length whatever its proportions; a hipped roof on a plan no longer than deep is told below)
    if (b.roof === 'gable') {
      const rise = hd * ROOF_PITCH;
      return [
        { points: [[-hw, -hd, 0], [hw, -hd, 0], [hw, 0, rise], [-hw, 0, rise]], normal: across(-1) },
        { points: [[-hw, 0, rise], [hw, 0, rise], [hw, hd, 0], [-hw, hd, 0]], normal: across(1) },
      ];
    }
    // (hipped, and no longer than it is deep: the ridge runs across instead, or is a point)
    const rise = hw * ROOF_PITCH;
    const r = hd - hw;
    return [
      { points: [[-hw, -hd, 0], [hw, -hd, 0], [0, -r, rise]], normal: across(-1) },
      { points: [[hw, -hd, 0], [hw, hd, 0], [0, r, rise], [0, -r, rise]], normal: along(1) },
      { points: [[hw, hd, 0], [-hw, hd, 0], [0, r, rise]], normal: across(1) },
      { points: [[-hw, hd, 0], [-hw, -hd, 0], [0, -r, rise], [0, r, rise]], normal: along(-1) },
    ];
  }
  const rise = hd * ROOF_PITCH;
  const r = hw - hd;
  return [
    { points: [[-hw, -hd, 0], [hw, -hd, 0], [r, 0, rise], [-r, 0, rise]], normal: across(-1) },
    { points: [[hw, -hd, 0], [hw, hd, 0], [r, 0, rise]], normal: along(1) },
    { points: [[hw, hd, 0], [-hw, hd, 0], [-r, 0, rise], [r, 0, rise]], normal: across(1) },
    { points: [[-hw, hd, 0], [-hw, -hd, 0], [-r, 0, rise]], normal: along(-1) },
  ];
}

/**
 * The ground under a building: its lowest and highest points over the plan (the corners, the
 * middles of the sides and the middle), and the drop between them, metres. `steep`: the drop is
 * more than a quarter of the plan's longer side, ground a house does not stand on without a
 * terrace cut for it.
 */
export function groundUnder(b: Building, s: Scale, heightAt: (x: number, y: number) => number): { low: number; high: number; drop: number; steep: boolean } {
  let low = Infinity;
  let high = -Infinity;
  for (const fu of [-1, 0, 1])
    for (const fv of [-1, 0, 1]) {
      const [x, y] = toWorld(b, s, (fu * b.w) / 2, (fv * b.d) / 2);
      const h = heightAt(x, y);
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  const drop = high - low;
  return { low, high, drop, steep: drop > Math.max(b.w, b.d) / 4 };
}

/** The buildings of a place, by id (none: the place holds none). */
export function buildingsOf(area: DetailArea | undefined): Record<string, Building> {
  const c = area?.content;
  if (!c || c.format !== PLACE_FORMAT) return {};
  return (c.data as { buildings?: Record<string, Building> }).buildings ?? {};
}

/** A place with these buildings for its own. */
export function withBuildings(area: DetailArea, buildings: Record<string, Building>): DetailArea {
  const data = area.content?.format === PLACE_FORMAT ? (area.content.data as object) : {};
  return { ...area, content: { format: PLACE_FORMAT, data: { ...data, buildings } } };
}

/** A building's shape kept within what a building may be. */
export function fitShape(s: BuildingShape): BuildingShape {
  const side = (m: number) => Math.min(BUILDING_MAX_M, Math.max(BUILDING_MIN_M, m));
  return { ...s, w: side(s.w), d: side(s.d), storeys: Math.min(STOREYS_MAX, Math.max(1, Math.round(s.storeys))) };
}
