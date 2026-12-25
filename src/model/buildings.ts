import { kindsFor, LOCAL_KINDS } from './architecture';
import { N_ } from '../i18n/mark';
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

/** A roof: two slopes, four, none, or a dome (on a round plan; on a rectangle it is drawn hipped). */
export type RoofKind = 'gable' | 'hip' | 'flat' | 'dome';
/** What a roof is covered with. Beside the roofings of a temperate country: beaten clay (the flat roofs of a dry land), lime plaster (the white cubes of a warm coast), glazed tile (a dome's turquoise), felt (a yurt). */
export type RoofCover = 'tile' | 'thatch' | 'slate' | 'shingle' | 'turf' | 'canvas' | 'clay' | 'plaster' | 'glaze' | 'felt';
/** How many tones each roofing has: a village's roofs are of a few of them, alike and not the same. */
export const COVER_TONES = 6;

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
  /** Which tone of its roofing (0 … COVER_TONES - 1; none: the first). */
  tone?: number;
  /** What it is, of the pack of buildings (see BUILDING_PACK): a kind may be made of several parts. None: a plain house. */
  kind?: string;
  /** The figure of its plan: none, a rectangle; round: a round or an oval as long and as deep as the plan (a tower, a mill, a kiln); skew: its corners a little out of true, as an old house's are. What rules ask of its plan (whether it meets another, whether it holds a point) is asked of the rectangle about it. */
  figure?: BuildingFigure;
  /** Built as a dry land builds: every part of it flat-roofed whatever its kind's parts are roofed with (its domes and round towers kept). */
  flat?: boolean;
  /** How it stands, where it is not whole: being built (its walls up, its roof's timbers bare, a scaffold by it) or a ruin (what is left of its walls, open to the sky). None: whole. */
  state?: BuildingState;
  /** A wall, a tower or a gate in its holiday dress, and which of its sides the gnomes stand on (see holidayDress.ts). None: undressed. */
  dress?: 'front' | 'back';
  /** Which generated settlement it is of: what was made with it at one stroke (its houses, plots and streets) bears the same, so the whole can be taken away or made anew. None: set down by hand, or made before settlements were told apart so. */
  set?: string;
}

export type BuildingFigure = 'round' | 'skew';
export type BuildingState = 'site' | 'ruin';

/** The shape a building is placed with: all of a building but its id and its place. */
export type BuildingShape = Omit<Building, 'id' | 'x' | 'y'>;

/** The kind a wall's lengths are of, and the kinds a wall is joined by: its lengths end at a tower or a gatehouse (see walls.ts). */
export const WALL_KIND = 'wall';
export const WALL_KINDS = [WALL_KIND, ...kindsFor('wall'), 'wall-timber', 'wall-earth', 'wall-adobe', 'wall-brick', 'wall-buttress'];
export const TOWER_KINDS = ['tower', 'roundtower', 'watchtower', 'lookout', 'octagon', 'bastion', ...kindsFor('tower')];
export const GATE_KINDS = ['gatehouse', 'gate-timber', 'gate-twin', ...kindsFor('gate')];
const WALL_JOINTS = new Set([...TOWER_KINDS, ...GATE_KINDS]);
export const isGatehouse = (b: { kind?: string }): boolean => !!b.kind && GATE_KINDS.includes(b.kind);
export const isWall = (b: { kind?: string }): boolean => !!b.kind && WALL_KINDS.includes(b.kind);
export const isWallJoint = (b: { kind?: string }): boolean => !!b.kind && WALL_JOINTS.has(b.kind);

/**
 * The kinds a fence's lengths are of, and how high each stands, metres. A fence is kept with the
 * buildings and laid as a wall is, corner by corner (see fences.ts), but it is no house: it is as
 * thin as its kind is, has neither storeys nor a roof, and is not counted among a settlement's.
 */
const FENCE_M = { 'fence-rail': 1.1, 'fence-wattle': 1.3, 'fence-picket': 1.2, 'fence-palisade': 2.4, 'fence-stone': 1.1, 'fence-hedge': 1.5, 'fence-gate': 1.4, 'fence-iron': 1.8, 'fence-cart': 2.1 };
export type FenceKind = keyof typeof FENCE_M;
export const isFence = (b: { kind?: string }): boolean => !!b.kind && Object.hasOwn(FENCE_M, b.kind);
/** The gate of a fence, which is set into one or astride a road as a gatehouse is; and a length of fence itself. */
export const isFenceGate = (b: { kind?: string }): boolean => b.kind === 'fence-gate' || b.kind === 'fence-cart';
export const isFenceRun = (b: { kind?: string }): boolean => isFence(b) && !isFenceGate(b);

/** The shape of a building that stands: what another is placed with to be its like (which settlement it is of is not part of it). */
export function shapeOf(b: Building): BuildingShape {
  const { id: _id, x: _x, y: _y, set: _set, ...shape } = b;
  return shape;
}

/** What a building becomes made another kind: the kind's own shape, its turn and tone kept; a length of fence or of wall made another such stays as long as it is. Null: there is no such kind. */
export function retyped(cur: BuildingShape, id: string): Partial<BuildingShape> | null {
  const k = kindOf(id);
  if (!k) return null;
  const { w, ...rest } = k.shape;
  const line = (b: { kind?: string }) => isWall(b) || isFenceRun(b);
  return { ...rest, ...(line(cur) && line({ kind: id }) ? {} : { w }), figure: k.shape.figure, rot: cur.rot, tone: cur.tone, kind: id === 'house' ? undefined : id };
}

/** A turn brought within one round: 0 up to, not reaching, two right angles twice over. */
export function roundTurn(rot: number): number {
  const full = 2 * Math.PI;
  const r = ((rot % full) + full) % full;
  // (a hair under a full round is none)
  return full - r < 1e-9 ? 0 : r;
}

/** A storey's height, metres; a pitched roof's slope, as rise over run (40 degrees). */
export const STOREY_M = 3;
export const ROOF_PITCH = Math.tan((40 * Math.PI) / 180);
/** The least and the greatest side of a building's plan, metres; the most storeys. */
export const BUILDING_MIN_M = 2;
export const BUILDING_MAX_M = 80;
export const STOREYS_MAX = 6;
/** The shortest length of fence, metres. */
export const FENCE_SHORTEST_M = 0.5;
/** The format of a place's content (DetailArea.content.format) that holds buildings. */
export const PLACE_FORMAT = 1;

/** How many metres there are to one of the world's cells, east–west and north–south, where the building stands. */
export interface Scale {
  mx: number;
  my: number;
}

/** The height of its walls, metres: to the eaves. */
export const eavesM = (b: BuildingShape): number => (isFence(b) ? FENCE_M[b.kind as FenceKind] : b.storeys * STOREY_M);
/** How far its roof rises above the eaves, metres (a flat roof: not at all). */
export const roofRiseM = (b: BuildingShape): number => (b.roof === 'flat' ? 0 : b.roof === 'dome' ? Math.min(b.w, b.d) / 2 : (Math.min(b.w, b.d) / 2) * ROOF_PITCH);
/** Its height to the ridge, metres. */
export const ridgeM = (b: BuildingShape): number => eavesM(b) + roofRiseM(b);

/** A point of its plan (metres along the ridge and across, from its middle) in the world's cells. */
export function toWorld(b: Building, s: Scale, u: number, v: number): [number, number] {
  const c = Math.cos(b.rot);
  const n = Math.sin(b.rot);
  return [b.x + (u * c - v * n) / s.mx, b.y + (u * n + v * c) / s.my];
}

/** How many sides a round plan is drawn with. */
export const ROUND_SIDES = 20;

/**
 * The outline of a building's plan, in its own frame (metres along the ridge and across, from
 * its middle), `pad` metres out from it: a rectangle's four corners; a round's many; a skew
 * plan's four, each drawn in a little by a chance of the building's own (the same for the same
 * id).
 */
export function outline(b: Pick<Building, 'id' | 'w' | 'd' | 'figure'>, pad = 0): [number, number][] {
  const hw = b.w / 2 + pad;
  const hd = b.d / 2 + pad;
  if (b.figure === 'round') return Array.from({ length: ROUND_SIDES }, (_, k): [number, number] => [Math.cos((k / ROUND_SIDES) * 2 * Math.PI) * hw, Math.sin((k / ROUND_SIDES) * 2 * Math.PI) * hd]);
  const corners: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  if (b.figure !== 'skew') return corners;
  let h = 2166136261;
  for (let i = 0; i < b.id.length; i++) h = Math.imul(h ^ b.id.charCodeAt(i), 16777619);
  const chance = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  return corners.map(([u, v]): [number, number] => [u * (1 - 0.16 * chance()), v * (1 - 0.16 * chance())]);
}

/**
 * A point of a building's plan as its figure has it: a skew plan's rectangle is drawn out of
 * true with its corners, so what is drawn on the plan (the roof's faces) goes with them.
 */
export function onFigure(b: Pick<Building, 'id' | 'w' | 'd' | 'figure'>, u: number, v: number): [number, number] {
  if (b.figure !== 'skew') return [u, v];
  const [a, c, e, f] = outline(b);
  const tu = u / b.w + 0.5;
  const tv = v / b.d + 0.5;
  return [(a[0] * (1 - tu) + c[0] * tu) * (1 - tv) + (f[0] * (1 - tu) + e[0] * tu) * tv, (a[1] * (1 - tu) + c[1] * tu) * (1 - tv) + (f[1] * (1 - tu) + e[1] * tu) * tv];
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

/**
 * Whether a point lies in a turned rectangle: `du`, `dv` metres east and south of its middle,
 * `cos`, `sin` of its turn, `hw`, `hd` its half sides. For what holds many rectangles as numbers
 * and asks of them often (see editor/coverObjects.ts).
 */
export function inTurned(du: number, dv: number, cos: number, sin: number, hw: number, hd: number): boolean {
  return Math.abs(du * cos + dv * sin) <= hw && Math.abs(-du * sin + dv * cos) <= hd;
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
  // (a fence is as thin as its kind is, and may be short)
  if (isFence(s)) return { ...s, w: Math.min(BUILDING_MAX_M, Math.max(FENCE_SHORTEST_M, s.w)), d: kindOf(s.kind)!.shape.d };
  const side = (m: number) => Math.min(BUILDING_MAX_M, Math.max(BUILDING_MIN_M, m));
  return { ...s, w: side(s.w), d: side(s.d), storeys: Math.min(STOREYS_MAX, Math.max(1, Math.round(s.storeys))) };
}

/**
 * A part of a building of the pack: a rectangle of the building's plan (its middle and its size
 * as shares of the plan's length and depth), with storeys and a roof of its own (`across`: its
 * ridge runs across the building's, as a wing's or a transept's does).
 */
export interface BuildingPart {
  u: number;
  v: number;
  w: number;
  d: number;
  storeys: number;
  roof: RoofKind;
  across?: boolean;
  /** The part's own figure (see Building.figure): a round tower at a castle's corner. */
  figure?: BuildingFigure;
  /** The part's own roofing and tone, whatever the building's: a dome's glazed tile over a hall of clay. */
  cover?: RoofCover;
  tone?: number;
}

/** A kind of building: what it is called, the shape it is placed with, and the parts it is made of (none: one part, the plan itself). */
export interface BuildingKind {
  id: string;
  name: string;
  shape: BuildingShape;
  parts?: BuildingPart[];
}

/**
 * The pack of buildings: the kinds a village or a town is made of. Each is data (a plan and its
 * parts), so a kind can be redrawn or replaced by a model made elsewhere without the map's
 * buildings changing. The names are English; the interface translates them.
 */
export const BUILDING_PACK: BuildingKind[] = [
  { id: 'house', name: N_('House'), shape: { w: 9, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' } },
  // (houses of other plans: the same walls and roofing, another shape, so a row of houses is not one house many times)
  {
    id: 'house-wing',
    name: N_('House with a wing'),
    shape: { w: 10, d: 8, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' },
    parts: [
      { u: 0, v: -0.18, w: 1, d: 0.64, storeys: 1, roof: 'gable' },
      { u: 0.29, v: 0.28, w: 0.42, d: 0.44, storeys: 1, roof: 'gable', across: true },
    ],
  },
  {
    id: 'house-outshot',
    name: N_('House with an outshot'),
    shape: { w: 9, d: 7.5, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' },
    parts: [
      { u: 0, v: -0.14, w: 1, d: 0.72, storeys: 1, roof: 'gable' },
      { u: -0.12, v: 0.36, w: 0.66, d: 0.28, storeys: 1, roof: 'flat' },
    ],
  },
  {
    id: 'house-porch',
    name: N_('House with a porch'),
    shape: { w: 9, d: 7.5, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' },
    parts: [
      { u: 0, v: 0.12, w: 1, d: 0.76, storeys: 1, roof: 'gable' },
      { u: 0.08, v: -0.36, w: 0.3, d: 0.28, storeys: 1, roof: 'gable', across: true },
    ],
  },
  {
    id: 'house-two',
    name: N_('House of two parts'),
    shape: { w: 12, d: 6.5, rot: 0, storeys: 2, roof: 'gable', cover: 'thatch' },
    parts: [
      { u: -0.2, v: 0, w: 0.6, d: 1, storeys: 2, roof: 'gable' },
      { u: 0.3, v: 0.04, w: 0.4, d: 0.86, storeys: 1, roof: 'gable' },
    ],
  },
  {
    id: 'house-cross',
    name: N_('House with a cross wing'),
    shape: { w: 12, d: 9, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' },
    parts: [
      { u: 0.14, v: 0, w: 0.72, d: 0.66, storeys: 1, roof: 'gable' },
      { u: -0.33, v: 0, w: 0.34, d: 1, storeys: 2, roof: 'gable', across: true },
    ],
  },
  { id: 'cottage', name: N_('Cottage'), shape: { w: 7, d: 5, rot: 0, storeys: 1, roof: 'hip', cover: 'thatch' } },
  { id: 'farmhouse', name: N_('Farmhouse'), shape: { w: 12, d: 7.5, rot: 0, storeys: 2, roof: 'hip', cover: 'thatch' } },
  { id: 'longhouse', name: N_('Longhouse'), shape: { w: 18, d: 6.5, rot: 0, storeys: 1, roof: 'hip', cover: 'thatch' } },
  { id: 'barn', name: N_('Barn'), shape: { w: 14, d: 8, rot: 0, storeys: 2, roof: 'gable', cover: 'shingle' } },
  { id: 'shed', name: N_('Shed'), shape: { w: 5, d: 3.5, rot: 0, storeys: 1, roof: 'gable', cover: 'shingle' } },
  { id: 'townhouse', name: N_('Townhouse'), shape: { w: 6, d: 10, rot: 0, storeys: 3, roof: 'gable', cover: 'tile' } },
  {
    id: 'townhall',
    name: N_('Town hall'),
    shape: { w: 20, d: 12, rot: 0, storeys: 3, roof: 'hip', cover: 'slate' },
    parts: [
      { u: 0.1, v: 0, w: 0.8, d: 1, storeys: 3, roof: 'hip' },
      { u: -0.38, v: 0, w: 0.24, d: 0.5, storeys: 5, roof: 'hip' },
    ],
  },
  { id: 'markethall', name: N_('Market hall'), shape: { w: 22, d: 9, rot: 0, storeys: 1, roof: 'hip', cover: 'tile' } },
  { id: 'warehouse', name: N_('Warehouse'), shape: { w: 16, d: 10, rot: 0, storeys: 3, roof: 'gable', cover: 'tile' } },
  {
    id: 'tannery',
    name: N_('Tannery'),
    shape: { w: 14, d: 9, rot: 0, storeys: 1, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: -0.15, v: 0, w: 0.7, d: 1, storeys: 2, roof: 'gable' },
      { u: 0.35, v: 0.1, w: 0.3, d: 0.7, storeys: 1, roof: 'flat' },
    ],
  },
  { id: 'hall', name: N_('Hall'), shape: { w: 16, d: 9, rot: 0, storeys: 2, roof: 'gable', cover: 'tile' } },
  {
    id: 'inn',
    name: N_('Inn'),
    shape: { w: 16, d: 14, rot: 0, storeys: 2, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: -0.25, w: 1, d: 0.5, storeys: 2, roof: 'gable' },
      { u: -0.3, v: 0.25, w: 0.4, d: 0.5, storeys: 2, roof: 'gable', across: true },
    ],
  },
  {
    id: 'smithy',
    name: N_('Smithy'),
    shape: { w: 10, d: 8, rot: 0, storeys: 1, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: 0, v: -0.15, w: 1, d: 0.7, storeys: 1, roof: 'gable' },
      { u: 0.2, v: 0.35, w: 0.6, d: 0.3, storeys: 1, roof: 'flat' },
    ],
  },
  {
    id: 'mill',
    name: N_('Mill'),
    shape: { w: 12, d: 9, rot: 0, storeys: 2, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: -0.12, v: 0, w: 0.76, d: 1, storeys: 2, roof: 'gable' },
      { u: 0.38, v: 0.1, w: 0.24, d: 0.5, storeys: 1, roof: 'flat' },
    ],
  },
  {
    id: 'church',
    name: N_('Church'),
    shape: { w: 26, d: 12, rot: 0, storeys: 3, roof: 'gable', cover: 'slate' },
    parts: [
      { u: 0.02, v: 0, w: 0.56, d: 0.75, storeys: 3, roof: 'gable' },
      { u: 0.4, v: 0, w: 0.2, d: 0.5, storeys: 2, roof: 'gable' },
      { u: -0.38, v: 0, w: 0.24, d: 0.55, storeys: 6, roof: 'hip' },
    ],
  },
  { id: 'chapel', name: N_('Chapel'), shape: { w: 11, d: 6, rot: 0, storeys: 2, roof: 'gable', cover: 'slate' } },
  { id: 'tower', name: N_('Tower'), shape: { w: 7, d: 7, rot: 0, storeys: 5, roof: 'hip', cover: 'slate' } },
  {
    id: 'manor',
    name: N_('Manor'),
    shape: { w: 24, d: 16, rot: 0, storeys: 2, roof: 'hip', cover: 'tile' },
    parts: [
      { u: 0, v: -0.2, w: 1, d: 0.6, storeys: 2, roof: 'hip' },
      { u: -0.35, v: 0.3, w: 0.3, d: 0.4, storeys: 2, roof: 'gable', across: true },
      { u: 0.35, v: 0.3, w: 0.3, d: 0.4, storeys: 2, roof: 'gable', across: true },
    ],
  },
  { id: 'byre', name: N_('Byre'), shape: { w: 16, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' } },
  {
    id: 'lodge',
    name: N_("Hunter's lodge"),
    shape: { w: 9, d: 8, rot: 0, storeys: 1, roof: 'hip', cover: 'shingle' },
    parts: [
      { u: 0, v: -0.15, w: 1, d: 0.7, storeys: 1, roof: 'hip' },
      { u: -0.25, v: 0.35, w: 0.5, d: 0.3, storeys: 1, roof: 'flat' },
    ],
  },
  { id: 'smokehouse', name: N_('Smokehouse'), shape: { w: 4, d: 4, rot: 0, storeys: 2, roof: 'hip', cover: 'shingle' } },
  { id: 'kiln', name: N_('Charcoal kiln'), shape: { w: 6, d: 6, rot: 0, storeys: 1, roof: 'hip', cover: 'turf', figure: 'round' } },
  { id: 'windmill', name: N_('Windmill'), shape: { w: 7, d: 7, rot: 0, storeys: 4, roof: 'hip', cover: 'shingle', figure: 'round' } },
  { id: 'boathouse', name: N_('Boathouse'), shape: { w: 10, d: 5, rot: 0, storeys: 1, roof: 'gable', cover: 'shingle' } },
  // (a harbour's: the house where dues are paid, the shed a ship is built under, the crane on the quay)
  { id: 'customs', name: N_('Customs house'), shape: { w: 15, d: 10, rot: 0, storeys: 2, roof: 'hip', cover: 'slate' } },
  { id: 'shipyard', name: N_('Shipwright’s shed'), shape: { w: 24, d: 11, rot: 0, storeys: 2, roof: 'gable', cover: 'shingle' } },
  { id: 'crane', name: N_('Harbour crane'), shape: { w: 6, d: 6, rot: 0, storeys: 3, roof: 'hip', cover: 'shingle' } },
  // (a town's houses and what a town has beside them)
  {
    id: 'townhouse-wing',
    name: N_('Townhouse with a back wing'),
    shape: { w: 6.5, d: 13, rot: 0, storeys: 3, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: -0.18, w: 1, d: 0.64, storeys: 3, roof: 'gable' },
      { u: 0.14, v: 0.32, w: 0.6, d: 0.36, storeys: 2, roof: 'gable', across: true },
    ],
  },
  {
    id: 'townhouse-shop',
    name: N_('Townhouse with a shop'),
    shape: { w: 7, d: 11, rot: 0, storeys: 2, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: 0.1, w: 1, d: 0.8, storeys: 2, roof: 'gable' },
      { u: 0, v: -0.42, w: 0.86, d: 0.16, storeys: 1, roof: 'flat' },
    ],
  },
  { id: 'tenement', name: N_('Tenement'), shape: { w: 10, d: 12, rot: 0, storeys: 4, roof: 'hip', cover: 'tile' } },
  {
    id: 'merchant',
    name: N_("Merchant's house"),
    shape: { w: 14, d: 13, rot: 0, storeys: 3, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: -0.24, w: 1, d: 0.52, storeys: 3, roof: 'gable' },
      { u: -0.33, v: 0.26, w: 0.34, d: 0.48, storeys: 2, roof: 'gable', across: true },
      { u: 0.33, v: 0.26, w: 0.34, d: 0.48, storeys: 2, roof: 'gable', across: true },
    ],
  },
  {
    id: 'guildhall',
    name: N_('Guildhall'),
    shape: { w: 17, d: 11, rot: 0, storeys: 3, roof: 'gable', cover: 'slate' },
    parts: [
      { u: 0.06, v: 0, w: 0.88, d: 1, storeys: 3, roof: 'gable' },
      { u: -0.42, v: -0.3, w: 0.16, d: 0.3, storeys: 4, roof: 'hip', figure: 'round' },
    ],
  },
  { id: 'stalls', name: N_('Market stalls'), shape: { w: 11, d: 3.2, rot: 0, storeys: 1, roof: 'gable', cover: 'shingle' } },
  { id: 'fountain', name: N_('Fountain'), shape: { w: 5, d: 5, rot: 0, storeys: 1, roof: 'flat', cover: 'slate', figure: 'round' } },
  {
    id: 'stable',
    name: N_('Stables'),
    shape: { w: 20, d: 14, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' },
    parts: [
      { u: 0, v: -0.28, w: 1, d: 0.44, storeys: 1, roof: 'gable' },
      { u: -0.36, v: 0.2, w: 0.28, d: 0.56, storeys: 1, roof: 'gable', across: true },
      { u: 0.36, v: 0.2, w: 0.28, d: 0.56, storeys: 1, roof: 'gable', across: true },
    ],
  },
  {
    id: 'barracks',
    name: N_('Barracks'),
    shape: { w: 26, d: 10, rot: 0, storeys: 2, roof: 'gable', cover: 'slate' },
    parts: [
      { u: 0, v: 0, w: 1, d: 0.8, storeys: 2, roof: 'gable' },
      { u: -0.42, v: 0, w: 0.16, d: 1, storeys: 3, roof: 'hip' },
      { u: 0.42, v: 0, w: 0.16, d: 1, storeys: 3, roof: 'hip' },
    ],
  },
  {
    id: 'bathhouse',
    name: N_('Bathhouse'),
    shape: { w: 13, d: 9, rot: 0, storeys: 1, roof: 'hip', cover: 'tile' },
    parts: [
      { u: -0.16, v: 0, w: 0.68, d: 1, storeys: 1, roof: 'hip' },
      { u: 0.32, v: 0, w: 0.36, d: 0.52, storeys: 2, roof: 'hip', figure: 'round' },
    ],
  },
  {
    id: 'bakery',
    name: N_('Bakery'),
    shape: { w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' },
    parts: [
      { u: -0.12, v: 0, w: 0.76, d: 1, storeys: 2, roof: 'gable' },
      { u: 0.36, v: 0.1, w: 0.28, d: 0.4, storeys: 1, roof: 'hip', figure: 'round' },
    ],
  },
  {
    id: 'brewery',
    name: N_('Brewery'),
    shape: { w: 17, d: 10, rot: 0, storeys: 2, roof: 'gable', cover: 'tile' },
    parts: [
      { u: -0.14, v: 0, w: 0.72, d: 1, storeys: 2, roof: 'gable' },
      { u: 0.34, v: -0.14, w: 0.3, d: 0.5, storeys: 3, roof: 'hip', figure: 'round' },
      { u: 0.3, v: 0.32, w: 0.4, d: 0.36, storeys: 1, roof: 'flat' },
    ],
  },
  { id: 'hospital', name: N_('Hospital'), shape: { w: 24, d: 9, rot: 0, storeys: 2, roof: 'gable', cover: 'slate' } },
  {
    id: 'monastery',
    name: N_('Monastery'),
    shape: { w: 34, d: 30, rot: 0, storeys: 2, roof: 'gable', cover: 'slate' },
    parts: [
      { u: 0, v: -0.36, w: 1, d: 0.28, storeys: 3, roof: 'gable' },
      { u: 0.4, v: -0.36, w: 0.2, d: 0.3, storeys: 5, roof: 'hip' },
      { u: -0.4, v: 0.12, w: 0.2, d: 0.72, storeys: 2, roof: 'gable', across: true },
      { u: 0.4, v: 0.12, w: 0.2, d: 0.72, storeys: 2, roof: 'gable', across: true },
      { u: 0, v: 0.4, w: 0.6, d: 0.2, storeys: 2, roof: 'gable' },
    ],
  },
  { id: 'watchtower', name: N_('Watchtower'), shape: { w: 6.5, d: 6.5, rot: 0, storeys: 5, roof: 'hip', cover: 'slate', figure: 'round' } },
  { id: 'roundtower', name: N_('Round tower'), shape: { w: 8, d: 8, rot: 0, storeys: 5, roof: 'hip', cover: 'slate', figure: 'round' } },
  // (a town's wall is built of these: lengths of wall between towers, a gatehouse where a street goes through; a castle on the height)
  { id: 'wall', name: N_('Town wall'), shape: { w: 40, d: 2.6, rot: 0, storeys: 3, roof: 'flat', cover: 'slate' } },
  // (a fence about a yard, as a wall laid from corner to corner: of rails, of wattle, of pales; of logs side by side; of field stones; a clipped hedge)
  { id: 'fence-rail', name: N_('Rail fence'), shape: { w: 6, d: 0.3, rot: 0, storeys: 1, roof: 'flat', cover: 'shingle' } },
  { id: 'fence-wattle', name: N_('Wattle fence'), shape: { w: 6, d: 0.4, rot: 0, storeys: 1, roof: 'flat', cover: 'shingle' } },
  { id: 'fence-picket', name: N_('Picket fence'), shape: { w: 6, d: 0.3, rot: 0, storeys: 1, roof: 'flat', cover: 'shingle' } },
  { id: 'fence-palisade', name: N_('Palisade'), shape: { w: 6, d: 0.5, rot: 0, storeys: 1, roof: 'flat', cover: 'shingle' } },
  { id: 'fence-stone', name: N_('Stone fence'), shape: { w: 6, d: 0.7, rot: 0, storeys: 1, roof: 'flat', cover: 'slate' } },
  { id: 'fence-gate', name: N_('Gate'), shape: { w: 3, d: 0.3, rot: 0, storeys: 1, roof: 'flat', cover: 'shingle' } },
  { id: 'fence-hedge', name: N_('Hedge'), shape: { w: 6, d: 1.1, rot: 0, storeys: 1, roof: 'flat', cover: 'turf' } },
  {
    id: 'castle',
    name: N_('Castle'),
    shape: { w: 34, d: 30, rot: 0, storeys: 3, roof: 'flat', cover: 'slate' },
    parts: [
      { u: 0, v: -0.46, w: 0.86, d: 0.08, storeys: 3, roof: 'flat' },
      { u: 0, v: 0.46, w: 0.86, d: 0.08, storeys: 3, roof: 'flat' },
      { u: -0.46, v: 0, w: 0.08, d: 0.86, storeys: 3, roof: 'flat' },
      { u: 0.46, v: 0, w: 0.08, d: 0.86, storeys: 3, roof: 'flat' },
      { u: 0.1, v: -0.22, w: 0.6, d: 0.3, storeys: 3, roof: 'gable' },
      { u: -0.22, v: 0.16, w: 0.36, d: 0.4, storeys: 6, roof: 'hip' },
      { u: -0.42, v: -0.42, w: 0.2, d: 0.22, storeys: 5, roof: 'hip', figure: 'round' },
      { u: 0.42, v: -0.42, w: 0.2, d: 0.22, storeys: 5, roof: 'hip', figure: 'round' },
      { u: 0.42, v: 0.42, w: 0.2, d: 0.22, storeys: 5, roof: 'hip', figure: 'round' },
      { u: -0.42, v: 0.42, w: 0.2, d: 0.22, storeys: 5, roof: 'hip', figure: 'round' },
    ],
  },
  // (an army in the field: the men's tents in rows, round or ridged, and the commander's pavilion among them; all of cloth)
  { id: 'tent', name: N_('Tent'), shape: { w: 4.2, d: 4.2, rot: 0, storeys: 1, roof: 'hip', cover: 'canvas', figure: 'round' } },
  { id: 'tent-ridge', name: N_('Ridge tent'), shape: { w: 5, d: 3.2, rot: 0, storeys: 1, roof: 'gable', cover: 'canvas' } },
  { id: 'pavilion', name: N_('Pavilion'), shape: { w: 10, d: 7.5, rot: 0, storeys: 2, roof: 'hip', cover: 'canvas', figure: 'round' } },
  { id: 'granary', name: N_('Granary'), shape: { w: 7, d: 5, rot: 0, storeys: 2, roof: 'hip', cover: 'thatch' } },
  { id: 'well', name: N_('Well'), shape: { w: 2.5, d: 2.5, rot: 0, storeys: 1, roof: 'hip', cover: 'shingle', figure: 'round' } },
  {
    id: 'gatehouse',
    name: N_('Gatehouse'),
    shape: { w: 14, d: 7, rot: 0, storeys: 3, roof: 'flat', cover: 'slate' },
    parts: [
      { u: -0.36, v: 0, w: 0.28, d: 1, storeys: 4, roof: 'flat' },
      { u: 0, v: 0, w: 0.44, d: 0.7, storeys: 2, roof: 'gable' },
      { u: 0.36, v: 0, w: 0.28, d: 1, storeys: 4, roof: 'flat' },
    ],
  },
  // ---- a dry land's town (see model/styles.ts): houses of clay about their courts, the mosque, the covered market, the caravanserai
  {
    id: 'courthouse',
    name: N_('Courtyard house'),
    shape: { w: 12, d: 12, rot: 0, storeys: 1, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0, v: -0.34, w: 1, d: 0.32, storeys: 2, roof: 'flat' },
      { u: 0.36, v: 0.16, w: 0.28, d: 0.68, storeys: 1, roof: 'flat' },
      { u: -0.36, v: 0.16, w: 0.28, d: 0.68, storeys: 1, roof: 'flat' },
      { u: 0, v: 0.42, w: 0.44, d: 0.16, storeys: 1, roof: 'flat' },
    ],
  },
  {
    id: 'riad',
    name: N_('Great courtyard house'),
    shape: { w: 18, d: 17, rot: 0, storeys: 2, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0, v: -0.37, w: 1, d: 0.26, storeys: 2, roof: 'flat' },
      { u: 0, v: 0.37, w: 1, d: 0.26, storeys: 2, roof: 'flat' },
      { u: -0.39, v: 0, w: 0.22, d: 0.48, storeys: 2, roof: 'flat' },
      { u: 0.39, v: 0, w: 0.22, d: 0.48, storeys: 3, roof: 'flat' },
    ],
  },
  {
    id: 'mosque',
    name: N_('Mosque'),
    shape: { w: 34, d: 24, rot: 0, storeys: 2, roof: 'flat', cover: 'clay' },
    parts: [
      // (the prayer hall at the end that faces the holy city, its dome over the niche; the court before it within its arcades; the minaret by the gate)
      { u: 0.24, v: 0, w: 0.52, d: 1, storeys: 2, roof: 'flat' },
      { u: 0.3, v: 0, w: 0.3, d: 0.42, storeys: 3, roof: 'dome', figure: 'round', cover: 'glaze', tone: 0 },
      { u: -0.26, v: -0.43, w: 0.48, d: 0.14, storeys: 1, roof: 'flat' },
      { u: -0.26, v: 0.43, w: 0.48, d: 0.14, storeys: 1, roof: 'flat' },
      { u: -0.46, v: 0, w: 0.08, d: 0.72, storeys: 1, roof: 'flat' },
      { u: -0.44, v: -0.4, w: 0.12, d: 0.17, storeys: 6, roof: 'dome', figure: 'round', cover: 'glaze', tone: 0 },
    ],
  },
  {
    id: 'masjid',
    name: N_('Small mosque'),
    shape: { w: 13, d: 9, rot: 0, storeys: 1, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0.1, v: 0, w: 0.8, d: 1, storeys: 1, roof: 'flat' },
      { u: 0.16, v: 0, w: 0.4, d: 0.58, storeys: 2, roof: 'dome', figure: 'round', cover: 'glaze', tone: 0 },
      { u: -0.4, v: -0.3, w: 0.2, d: 0.29, storeys: 4, roof: 'dome', figure: 'round', cover: 'glaze', tone: 0 },
    ],
  },
  {
    id: 'madrasa',
    name: N_('Madrasa'),
    shape: { w: 24, d: 22, rot: 0, storeys: 2, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0, v: -0.4, w: 1, d: 0.2, storeys: 2, roof: 'flat' },
      { u: 0, v: 0.4, w: 1, d: 0.2, storeys: 2, roof: 'flat' },
      { u: -0.4, v: 0, w: 0.2, d: 0.6, storeys: 2, roof: 'flat' },
      { u: 0.4, v: 0, w: 0.2, d: 0.6, storeys: 2, roof: 'flat' },
      { u: 0.4, v: 0, w: 0.2, d: 0.26, storeys: 3, roof: 'flat' },
      { u: -0.38, v: -0.38, w: 0.2, d: 0.22, storeys: 3, roof: 'dome', figure: 'round', cover: 'glaze', tone: 1 },
      { u: -0.38, v: 0.38, w: 0.2, d: 0.22, storeys: 3, roof: 'dome', figure: 'round', cover: 'glaze', tone: 1 },
    ],
  },
  {
    id: 'caravanserai',
    name: N_('Caravanserai'),
    shape: { w: 30, d: 28, rot: 0, storeys: 2, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0, v: -0.42, w: 1, d: 0.16, storeys: 2, roof: 'flat' },
      { u: 0, v: 0.42, w: 1, d: 0.16, storeys: 2, roof: 'flat' },
      { u: -0.42, v: 0, w: 0.16, d: 0.68, storeys: 2, roof: 'flat' },
      { u: 0.42, v: 0, w: 0.16, d: 0.68, storeys: 2, roof: 'flat' },
      { u: 0, v: 0.42, w: 0.2, d: 0.2, storeys: 3, roof: 'flat' },
    ],
  },
  {
    id: 'bazaar',
    name: N_('Covered market'),
    shape: { w: 30, d: 9, rot: 0, storeys: 1, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 1, roof: 'flat' },
      { u: -0.38, v: 0, w: 0.17, d: 0.56, storeys: 2, roof: 'dome', figure: 'round' },
      { u: -0.19, v: 0, w: 0.17, d: 0.56, storeys: 2, roof: 'dome', figure: 'round' },
      { u: 0, v: 0, w: 0.2, d: 0.68, storeys: 2, roof: 'dome', figure: 'round' },
      { u: 0.19, v: 0, w: 0.17, d: 0.56, storeys: 2, roof: 'dome', figure: 'round' },
      { u: 0.38, v: 0, w: 0.17, d: 0.56, storeys: 2, roof: 'dome', figure: 'round' },
    ],
  },
  {
    id: 'hammam',
    name: N_('Bath'),
    shape: { w: 13, d: 9, rot: 0, storeys: 1, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 1, roof: 'flat' },
      { u: -0.24, v: 0, w: 0.4, d: 0.58, storeys: 2, roof: 'dome', figure: 'round' },
      { u: 0.26, v: -0.14, w: 0.26, d: 0.38, storeys: 2, roof: 'dome', figure: 'round' },
    ],
  },
  // ---- a herding people's camp: felt tents, the khan's among them, and the cairn on the height where the sky is prayed to
  { id: 'yurt', name: N_('Yurt'), shape: { w: 5.6, d: 5.6, rot: 0, storeys: 1, roof: 'dome', cover: 'felt', figure: 'round' } },
  { id: 'yurt-great', name: N_('Great yurt'), shape: { w: 12, d: 12, rot: 0, storeys: 1, roof: 'dome', cover: 'felt', figure: 'round' } },
  { id: 'cart', name: N_('Wagon'), shape: { w: 4.6, d: 2.2, rot: 0, storeys: 1, roof: 'gable', cover: 'felt' } },
  { id: 'ovoo', name: N_('Cairn shrine'), shape: { w: 5, d: 5, rot: 0, storeys: 1, roof: 'dome', cover: 'slate', figure: 'round' } },
  // ---- a mountain people's: the house with its tower of refuge
  {
    id: 'towerhouse',
    name: N_('Tower house'),
    shape: { w: 11, d: 7, rot: 0, storeys: 2, roof: 'gable', cover: 'slate' },
    parts: [
      { u: -0.18, v: 0, w: 0.64, d: 1, storeys: 2, roof: 'gable' },
      { u: 0.32, v: -0.07, w: 0.36, d: 0.6, storeys: 5, roof: 'hip' },
    ],
  },
  // ---- a warm coast's: the chapel under its dome, the lighthouse
  {
    id: 'chapel-dome',
    name: N_('Domed chapel'),
    shape: { w: 10, d: 7, rot: 0, storeys: 1, roof: 'flat', cover: 'plaster' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 1, roof: 'flat' },
      { u: 0.12, v: 0, w: 0.5, d: 0.7, storeys: 2, roof: 'dome', figure: 'round', cover: 'glaze', tone: 2 },
      { u: -0.4, v: 0, w: 0.2, d: 0.36, storeys: 3, roof: 'flat' },
    ],
  },
  { id: 'lighthouse', name: N_('Lighthouse'), shape: { w: 6, d: 6, rot: 0, storeys: 6, roof: 'dome', cover: 'plaster', figure: 'round' } },
  // ---- the old gods': a temple on its platform, its hall within a colonnade, and a wayside shrine
  {
    id: 'temple',
    name: N_('Temple'),
    shape: { w: 26, d: 13, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 1, roof: 'flat', cover: 'slate', tone: 2 },
      { u: 0, v: 0, w: 0.86, d: 0.72, storeys: 3, roof: 'gable' },
    ],
  },
  {
    id: 'shrine',
    name: N_('Shrine'),
    shape: { w: 7, d: 5, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 1, roof: 'flat', cover: 'slate', tone: 2 },
      { u: 0, v: 0, w: 0.7, d: 0.7, storeys: 2, roof: 'gable' },
    ],
  },
  {
    id: 'house-lobby',
    name: N_('Log house with a vestibule'),
    shape: { w: 11, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: -0.12, v: 0, w: 0.76, d: 1, storeys: 1, roof: 'gable' },
      { u: 0.38, v: 0.1, w: 0.24, d: 0.64, storeys: 1, roof: 'gable', across: true },
    ],
  },
  {
    id: 'house-cellar',
    name: N_('House on a stone basement'),
    shape: { w: 10, d: 8, rot: 0, storeys: 2, roof: 'hip', cover: 'shingle' },
    parts: [
      { u: -0.08, v: 0, w: 0.84, d: 1, storeys: 2, roof: 'hip' },
      { u: 0.42, v: 0.2, w: 0.16, d: 0.6, storeys: 1, roof: 'flat', cover: 'slate' },
    ],
  },
  {
    id: 'house-jettied',
    name: N_('Jettied timber house'),
    shape: { w: 8, d: 7, rot: 0, storeys: 3, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 3, roof: 'gable' },
      { u: -0.22, v: 0.31, w: 0.36, d: 0.38, storeys: 3, roof: 'gable', across: true },
    ],
  },
  {
    id: 'house-chalet',
    name: N_('Mountain chalet'),
    shape: { w: 12, d: 9, rot: 0, storeys: 2, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: 0, v: -0.1, w: 1, d: 0.8, storeys: 2, roof: 'gable' },
      { u: 0, v: 0.4, w: 0.96, d: 0.2, storeys: 1, roof: 'flat' },
    ],
  },
  {
    id: 'house-stilts',
    name: N_('Stilt house'),
    shape: { w: 9, d: 8, rot: 0, storeys: 2, roof: 'hip', cover: 'thatch' },
    parts: [
      { u: 0, v: -0.1, w: 1, d: 0.8, storeys: 2, roof: 'hip' },
      { u: 0, v: 0.4, w: 1, d: 0.2, storeys: 1, roof: 'flat', cover: 'shingle' },
    ],
  },
  {
    id: 'house-stairs',
    name: N_('Coastal house with stairs'),
    shape: { w: 10, d: 8, rot: 0, storeys: 2, roof: 'flat', cover: 'plaster' },
    parts: [
      { u: -0.1, v: 0, w: 0.8, d: 1, storeys: 2, roof: 'flat' },
      { u: 0.4, v: -0.36, w: 0.2, d: 0.28, storeys: 2, roof: 'flat' },
      { u: -0.26, v: -0.24, w: 0.32, d: 0.52, storeys: 3, roof: 'flat' },
    ],
  },
  {
    id: 'house-gallery',
    name: N_('House with a gallery'),
    shape: { w: 13, d: 9, rot: 0, storeys: 2, roof: 'hip', cover: 'tile' },
    parts: [
      { u: 0, v: -0.12, w: 1, d: 0.76, storeys: 2, roof: 'hip' },
      { u: 0, v: 0.38, w: 1, d: 0.24, storeys: 1, roof: 'flat', cover: 'shingle' },
    ],
  },
  {
    id: 'house-dugout',
    name: N_('Earth shelter'),
    shape: { w: 8, d: 6, rot: 0, storeys: 1, roof: 'hip', cover: 'turf' },
    parts: [
      { u: 0, v: -0.1, w: 1, d: 0.8, storeys: 0.55, roof: 'hip' },
      { u: 0, v: 0.35, w: 0.35, d: 0.3, storeys: 0.65, roof: 'gable', cover: 'shingle', across: true },
    ],
  },
  { id: 'fence-iron', name: N_('Wrought iron fence'), shape: { w: 6, d: 0.28, rot: 0, storeys: 1, roof: 'flat', cover: 'slate' } },
  { id: 'fence-cart', name: N_('Double cart gate'), shape: { w: 5.6, d: 0.42, rot: 0, storeys: 1, roof: 'flat', cover: 'shingle' } },
  {
    id: 'henhouse',
    name: N_('Henhouse'),
    shape: { w: 5, d: 3, rot: 0, storeys: 1, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: -0.14, v: 0, w: 0.72, d: 1, storeys: 0.78, roof: 'gable' },
      { u: 0.36, v: -0.08, w: 0.28, d: 0.7, storeys: 0.5, roof: 'hip', cover: 'thatch' },
    ],
  },
  { id: 'dovecote', name: N_('Dovecote'), shape: { w: 4, d: 4, rot: 0, storeys: 2, roof: 'hip', cover: 'tile', figure: 'round' } },
  {
    id: 'sheepfold',
    name: N_('Sheepfold'),
    shape: { w: 15, d: 10, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' },
    parts: [
      { u: 0, v: -0.27, w: 1, d: 0.46, storeys: 1, roof: 'gable' },
      { u: -0.34, v: 0.23, w: 0.32, d: 0.54, storeys: 1, roof: 'gable', across: true },
      { u: 0.34, v: 0.23, w: 0.32, d: 0.54, storeys: 1, roof: 'gable', across: true },
    ],
  },
  {
    id: 'pigsty',
    name: N_('Pigsty'),
    shape: { w: 9, d: 6, rot: 0, storeys: 1, roof: 'hip', cover: 'shingle' },
    parts: [
      { u: 0, v: -0.15, w: 1, d: 0.7, storeys: 1, roof: 'hip' },
      { u: 0, v: 0.35, w: 0.9, d: 0.3, storeys: 0.5, roof: 'flat' },
    ],
  },
  {
    id: 'sawmill',
    name: N_('Sawmill'),
    shape: { w: 17, d: 9, rot: 0, storeys: 2, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: -0.14, v: -0.1, w: 0.72, d: 0.8, storeys: 2, roof: 'gable' },
      { u: 0.36, v: 0, w: 0.28, d: 1, storeys: 1, roof: 'gable', across: true },
    ],
  },
  {
    id: 'ferry',
    name: N_('Ferryman’s house'),
    shape: { w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' },
    parts: [
      { u: -0.15, v: 0, w: 0.7, d: 1, storeys: 1, roof: 'gable' },
      { u: 0.35, v: -0.12, w: 0.3, d: 0.76, storeys: 2, roof: 'hip', cover: 'shingle' },
    ],
  },
  {
    id: 'net-rack',
    name: N_('Net drying shed'),
    shape: { w: 12, d: 5, rot: 0, storeys: 1, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: -0.34, v: 0, w: 0.32, d: 1, storeys: 1, roof: 'gable', across: true },
    ],
  },
  {
    id: 'saltworks',
    name: N_('Salt works'),
    shape: { w: 16, d: 9, rot: 0, storeys: 2, roof: 'hip', cover: 'tile' },
    parts: [
      { u: -0.1, v: -0.24, w: 0.8, d: 0.52, storeys: 2, roof: 'hip' },
      { u: -0.32, v: 0.26, w: 0.36, d: 0.48, storeys: 1, roof: 'gable', across: true },
      { u: 0.4, v: -0.24, w: 0.2, d: 0.34, storeys: 3, roof: 'flat', figure: 'round' },
    ],
  },
  {
    id: 'pottery',
    name: N_('Pottery workshop'),
    shape: { w: 11, d: 9, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' },
    parts: [
      { u: -0.16, v: 0, w: 0.68, d: 1, storeys: 1, roof: 'gable' },
      { u: 0.34, v: 0.16, w: 0.32, d: 0.4, storeys: 1, roof: 'dome', figure: 'round', cover: 'clay' },
    ],
  },
  {
    id: 'dyehouse',
    name: N_('Dye works'),
    shape: { w: 13, d: 10, rot: 0, storeys: 2, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: 0, v: -0.2, w: 1, d: 0.6, storeys: 2, roof: 'gable' },
      { u: -0.36, v: 0.3, w: 0.28, d: 0.4, storeys: 1, roof: 'hip' },
    ],
  },
  {
    id: 'glassworks',
    name: N_('Glassworks'),
    shape: { w: 14, d: 10, rot: 0, storeys: 2, roof: 'hip', cover: 'tile' },
    parts: [
      { u: 0, v: 0, w: 1, d: 0.8, storeys: 1, roof: 'hip' },
      { u: -0.19, v: 0, w: 0.4, d: 0.6, storeys: 3, roof: 'hip', figure: 'round', cover: 'clay' },
      { u: 0.24, v: 0, w: 0.29, d: 0.42, storeys: 2, roof: 'hip', figure: 'round', cover: 'clay' },
    ],
  },
  {
    id: 'weaving',
    name: N_('Weaver’s workshop'),
    shape: { w: 12, d: 9, rot: 0, storeys: 2, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: -0.25, w: 1, d: 0.5, storeys: 2, roof: 'gable' },
      { u: -0.25, v: 0.25, w: 0.5, d: 0.5, storeys: 1, roof: 'gable' },
      { u: 0.25, v: 0.25, w: 0.5, d: 0.5, storeys: 1, roof: 'gable' },
    ],
  },
  {
    id: 'townhouse-bay',
    name: N_('Corner house with a bay'),
    shape: { w: 10, d: 10, rot: 0, storeys: 3, roof: 'hip', cover: 'tile' },
    parts: [
      { u: 0, v: -0.2, w: 1, d: 0.6, storeys: 3, roof: 'hip' },
      { u: -0.22, v: 0.3, w: 0.56, d: 0.4, storeys: 3, roof: 'gable', across: true },
      { u: 0.28, v: 0.13, w: 0.32, d: 0.32, storeys: 4, roof: 'hip', figure: 'round', cover: 'slate' },
    ],
  },
  {
    id: 'townhouse-arch',
    name: N_('House with a passage'),
    shape: { w: 14, d: 9, rot: 0, storeys: 3, roof: 'gable', cover: 'tile' },
    parts: [
      { u: -0.33, v: 0, w: 0.34, d: 1, storeys: 3, roof: 'gable' },
      { u: 0, v: 0, w: 0.32, d: 0.8, storeys: 2, roof: 'hip' },
      { u: 0.33, v: 0, w: 0.34, d: 1, storeys: 3, roof: 'gable' },
    ],
  },
  {
    id: 'school',
    name: N_('School'),
    shape: { w: 19, d: 12, rot: 0, storeys: 2, roof: 'gable', cover: 'tile' },
    parts: [
      { u: 0, v: -0.17, w: 1, d: 0.66, storeys: 2, roof: 'gable' },
      { u: 0, v: 0.33, w: 0.31, d: 0.34, storeys: 2, roof: 'gable', across: true },
      { u: 0, v: -0.18, w: 0.14, d: 0.22, storeys: 3, roof: 'hip', cover: 'slate' },
    ],
  },
  {
    id: 'theatre',
    name: N_('Theatre'),
    shape: { w: 24, d: 20, rot: 0, storeys: 3, roof: 'hip', cover: 'slate' },
    parts: [
      { u: 0, v: -0.1, w: 1, d: 0.8, storeys: 3, roof: 'dome', figure: 'round' },
      { u: 0, v: 0.34, w: 0.82, d: 0.32, storeys: 2, roof: 'gable', cover: 'tile' },
    ],
  },
  {
    id: 'belfry-clock',
    name: N_('Clock tower'),
    shape: { w: 7, d: 7, rot: 0, storeys: 6, roof: 'hip', cover: 'slate' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 4, roof: 'flat' },
      { u: 0, v: 0, w: 0.82, d: 0.82, storeys: 6, roof: 'hip', cover: 'glaze' },
    ],
  },
  {
    id: 'cathedral',
    name: N_('Twin-spired cathedral'),
    shape: { w: 32, d: 19, rot: 0, storeys: 4, roof: 'gable', cover: 'slate' },
    parts: [
      { u: 0, v: 0, w: 0.84, d: 0.56, storeys: 4, roof: 'gable' },
      { u: 0.15, v: 0, w: 0.26, d: 1, storeys: 4, roof: 'gable', across: true },
      { u: 0.4, v: 0, w: 0.2, d: 0.35, storeys: 3, roof: 'hip', figure: 'round' },
      { u: -0.38, v: -0.26, w: 0.23, d: 0.34, storeys: 6, roof: 'hip' },
      { u: -0.38, v: 0.26, w: 0.23, d: 0.34, storeys: 6, roof: 'hip' },
    ],
  },
  {
    id: 'campanile',
    name: N_('Bell tower'),
    shape: { w: 6, d: 6, rot: 0, storeys: 5, roof: 'hip', cover: 'tile' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 4, roof: 'flat' },
      { u: 0, v: 0, w: 0.8, d: 0.8, storeys: 5, roof: 'hip' },
    ],
  },
  {
    id: 'pagoda',
    name: N_('Pagoda'),
    shape: { w: 12, d: 12, rot: 0, storeys: 6, roof: 'hip', cover: 'glaze' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 2, roof: 'hip' },
      { u: 0, v: 0, w: 0.76, d: 0.76, storeys: 4, roof: 'hip' },
      { u: 0, v: 0, w: 0.5, d: 0.5, storeys: 6, roof: 'hip' },
    ],
  },
  {
    id: 'stupa',
    name: N_('Stupa'),
    shape: { w: 13, d: 13, rot: 0, storeys: 4, roof: 'dome', cover: 'plaster', figure: 'round' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 1, roof: 'flat', figure: 'round' },
      { u: 0, v: 0, w: 0.8, d: 0.8, storeys: 2, roof: 'dome', figure: 'round' },
      { u: 0, v: 0, w: 0.24, d: 0.24, storeys: 4, roof: 'hip', figure: 'round', cover: 'glaze' },
    ],
  },
  {
    id: 'windcatcher',
    name: N_('House with a windcatcher'),
    shape: { w: 11, d: 9, rot: 0, storeys: 2, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0, v: 0, w: 1, d: 1, storeys: 1, roof: 'flat' },
      { u: -0.2, v: -0.2, w: 0.55, d: 0.6, storeys: 2, roof: 'flat' },
      { u: 0.32, v: 0.26, w: 0.26, d: 0.32, storeys: 4, roof: 'flat' },
    ],
  },
  {
    id: 'cistern',
    name: N_('Domed cistern'),
    shape: { w: 15, d: 12, rot: 0, storeys: 2, roof: 'dome', cover: 'clay' },
    parts: [
      { u: -0.1, v: 0, w: 0.8, d: 1, storeys: 1, roof: 'dome', figure: 'round' },
      { u: 0.4, v: 0, w: 0.2, d: 0.32, storeys: 1, roof: 'flat' },
    ],
  },
  {
    id: 'iwan',
    name: N_('Palace with an iwan'),
    shape: { w: 30, d: 23, rot: 0, storeys: 3, roof: 'flat', cover: 'clay' },
    parts: [
      { u: 0, v: -0.25, w: 1, d: 0.5, storeys: 3, roof: 'flat' },
      { u: 0, v: -0.22, w: 0.34, d: 0.45, storeys: 4, roof: 'dome', figure: 'round', cover: 'glaze' },
      { u: -0.4, v: 0.25, w: 0.2, d: 0.5, storeys: 2, roof: 'flat' },
      { u: 0.4, v: 0.25, w: 0.2, d: 0.5, storeys: 2, roof: 'flat' },
      { u: 0, v: 0.1, w: 0.36, d: 0.2, storeys: 4, roof: 'flat', cover: 'plaster' },
    ],
  },
  {
    id: 'yurt-workshop',
    name: N_('Yurt with an awning'),
    shape: { w: 10, d: 7, rot: 0, storeys: 1, roof: 'dome', cover: 'felt' },
    parts: [
      { u: -0.15, v: 0, w: 0.7, d: 1, storeys: 1, roof: 'dome', figure: 'round' },
      { u: 0.35, v: 0.08, w: 0.3, d: 0.62, storeys: 0.8, roof: 'flat', cover: 'canvas' },
    ],
  },
  { id: 'council-tent', name: N_('Open council tent'), shape: { w: 13, d: 8, rot: 0, storeys: 2, roof: 'hip', cover: 'canvas' } },
  { id: 'wall-timber', name: N_('Covered log wall'), shape: { w: 32, d: 3, rot: 0, storeys: 2, roof: 'gable', cover: 'shingle' } },
  { id: 'wall-earth', name: N_('Earthen rampart'), shape: { w: 36, d: 7, rot: 0, storeys: 1, roof: 'flat', cover: 'turf' } },
  { id: 'wall-adobe', name: N_('Stepped adobe wall'), shape: { w: 36, d: 3, rot: 0, storeys: 2, roof: 'flat', cover: 'clay' } },
  { id: 'wall-brick', name: N_('Arcaded brick wall'), shape: { w: 36, d: 3, rot: 0, storeys: 3, roof: 'flat', cover: 'tile' } },
  { id: 'wall-buttress', name: N_('Buttressed curtain wall'), shape: { w: 36, d: 4, rot: 0, storeys: 3, roof: 'flat', cover: 'slate' } },
  { id: 'lookout', name: N_('Timber lookout'), shape: { w: 6, d: 6, rot: 0, storeys: 4, roof: 'hip', cover: 'shingle' } },
  { id: 'octagon', name: N_('Octagonal tower'), shape: { w: 9, d: 9, rot: 0, storeys: 5, roof: 'hip', cover: 'slate', figure: 'round' } },
  { id: 'bastion', name: N_('Horseshoe tower'), shape: { w: 10, d: 11, rot: 0, storeys: 4, roof: 'flat', cover: 'slate' } },
  {
    id: 'gate-timber',
    name: N_('Covered timber gate'),
    shape: { w: 11, d: 5, rot: 0, storeys: 2, roof: 'gable', cover: 'shingle' },
    parts: [
      { u: -0.38, v: 0, w: 0.24, d: 1, storeys: 3, roof: 'hip' },
      { u: 0, v: 0, w: 0.52, d: 0.85, storeys: 2, roof: 'gable' },
      { u: 0.38, v: 0, w: 0.24, d: 1, storeys: 3, roof: 'hip' },
    ],
  },
  {
    id: 'gate-twin',
    name: N_('Round-towered gate'),
    shape: { w: 19, d: 7, rot: 0, storeys: 3, roof: 'flat', cover: 'slate' },
    parts: [
      { u: -0.33, v: 0, w: 0.34, d: 1, storeys: 5, roof: 'hip', figure: 'round' },
      { u: 0, v: 0, w: 0.36, d: 0.8, storeys: 3, roof: 'flat' },
      { u: 0.33, v: 0, w: 0.34, d: 1, storeys: 5, roof: 'hip', figure: 'round' },
    ],
  },
  {
    id: 'field-kitchen',
    name: N_('Field kitchen'),
    shape: { w: 8, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'canvas' },
    parts: [
      { u: -0.12, v: 0, w: 0.76, d: 1, storeys: 1, roof: 'gable' },
      { u: 0.38, v: -0.14, w: 0.24, d: 0.34, storeys: 1, roof: 'dome', cover: 'clay', figure: 'round' },
    ],
  },
  {
    id: 'infirmary',
    name: N_('Field infirmary'),
    shape: { w: 12, d: 9, rot: 0, storeys: 1, roof: 'gable', cover: 'canvas' },
    parts: [
      { u: 0, v: -0.15, w: 1, d: 0.7, storeys: 1, roof: 'gable' },
      { u: 0, v: 0.35, w: 0.34, d: 0.3, storeys: 1, roof: 'gable', across: true },
    ],
  },
  ...LOCAL_KINDS,
];

const kinds = new Map(BUILDING_PACK.map((k) => [k.id, k]));
export const kindOf = (id: string | undefined): BuildingKind | undefined => id ? kinds.get(id) : undefined;

/**
 * The parts a building is made of, each a building in itself (a rectangle of the world with its
 * own storeys and roof, of the building's roofing and tone): what is drawn. A plain building is
 * its own one part.
 */
export function partsOf(b: Building, s: Scale): Building[] {
  const parts = kindOf(b.kind)?.parts;
  if (!parts) return [b];
  return parts.map((p, i) => {
    const [x, y] = toWorld(b, s, p.u * b.w, p.v * b.d);
    const w = p.w * b.w;
    const d = p.d * b.d;
    // (built as a dry land builds: its pitched roofs flat, its domes and round towers as they are)
    const roof = b.flat && p.roof !== 'dome' && p.figure !== 'round' ? 'flat' : p.roof;
    return { ...b, id: `${b.id}.${i}`, kind: undefined, x, y, w: p.across ? d : w, d: p.across ? w : d, rot: p.across ? b.rot + Math.PI / 2 : b.rot, storeys: p.storeys, roof, figure: p.figure, cover: p.cover ?? b.cover, tone: p.tone ?? b.tone };
  });
}
