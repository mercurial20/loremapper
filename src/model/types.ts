import type { PlanetSettings } from '../core/planet';
import { N_ } from '../i18n/mark';

export type Vec2 = [number, number];

/** A placed instance of an asset. Positions are world cell units. */
export interface MapObject {
  id: string;
  assetId: string;
  layerId: string;
  x: number;
  y: number;
  /** Base width in world units (cells). Height follows the asset aspect ratio. */
  size: number;
  scale: number;
  /** Height stretched against the artwork's own proportions (1 = as drawn). */
  stretch?: number;
  /** Write the object's name on the map under it (default: whenever it has a name). */
  showName?: boolean;
  /** The name group whose style the name takes (default: the Objects group). */
  nameGroup?: string;
  /** Style of this name that differs from its group's. */
  nameStyle?: Partial<NameStyle>;
  /** Where the name sits, world units from the object's centre (default: under it). */
  nameOffset?: Vec2;
  /** Degrees, clockwise. */
  rotation: number;
  flipX: boolean;
  opacity: number;
  z: number;
  locked: boolean;
  hidden: boolean;
  /** Kept from the players: on the map as ever, left out of a picture of it made for them (see secrets.ts). */
  secret?: boolean;
  name: string;
  description: string;
  meta: Record<string, string>;
  /** A settlement's rank among a great map's many: 0 a capital, 1 a city, 2 a town or a castle, 3 a village or a tower. */
  rank?: number;
}

/** A border is a line between realms: drawn with the territories, and the outlines of realms filled between borders follow it. */
export type PathKind = 'river' | 'road' | 'border';
export type RoadStyle = 'solid' | 'dashed' | 'dotted' | 'double';
/** What a road is: a trail, a road, a highway (see model/roads). */
export type RoadClass = 'trail' | 'road' | 'highway';
/** What a road is paved with, drawn close up. */
export type RoadSurface = 'dirt' | 'gravel' | 'stone' | 'asphalt';

export type PathOutlet = { kind: 'water' } | { kind: 'path'; id: string; t: number };

export interface PathFeature {
  id: string;
  kind: PathKind;
  /** Control points of a Catmull-Rom spline, continuous (unwrapped) world coords. */
  points: Vec2[];
  /** Width in world units at the widest point. */
  width: number;
  /** Rivers: the width is physical; absent on older, cartographic rivers whose drawing is kept. */
  physicalWidth?: boolean;
  /** Hand-drawn river that may go round a new obstruction after a ground edit. */
  followLand?: boolean;
  /** Generated rivers on large maps: hide the smallest ones from afar. */
  lesser?: boolean;
  color: string;
  style: RoadStyle;
  /** Rivers: taper from source (thin) to mouth (wide). */
  taper: boolean;
  /** Rivers: wider below each tributary that joins it, its `width` being the width at its mouth (default: no, as wide as it is set all along). */
  widenBelowTributaries?: boolean;
  /**
   * Rivers: where the river ends. In the sea or a lake (its mouth is drawn running into the water),
   * or in another river (a tributary: it joins that river `t` of the way along it, 0 … 1, and
   * the river grows wider below the join). None: it ends on land.
   */
  outlet?: PathOutlet;
  /** Rivers: the water source it flows from (its course is worked out from the land, not drawn). */
  source?: string;
  /** Rivers from a source: the discharge at each point, m³/s (its width follows it). */
  flow?: number[];
  /** An oxbow lake: a loop the river once made and left behind, standing water beside it. */
  oxbow?: boolean;
  name: string;
  hidden: boolean;
  /** Kept from the players: on the map as ever, left out of a picture of it made for them (see secrets.ts). */
  secret?: boolean;
  locked: boolean;
  /** Write the name on the map along it (default: whenever it has a name). */
  showName?: boolean;
  /** The name group whose style the name takes (default: Waters for a river, Labels for a road). */
  nameGroup?: string;
  nameStyle?: Partial<NameStyle>;
  /** Where along it the name sits, 0 (start) … 1 (end); default the middle. */
  nameAt?: number;
  /**
   * Roads: what it is (default a road). The class sets how thick its line is on screen at most and
   * from how far it shows; `width`, `style` and `color` are how its line is drawn from afar.
   */
  roadClass?: RoadClass;
  /** Roads: how wide it truly is, metres (default by its class); close up it is drawn that wide. */
  widthM?: number;
  /** Roads: what it is paved with, drawn close up (default stone). */
  surface?: RoadSurface;
  /** Roads: which generated settlement's street it is, or which settlement it was led from (see Building.set in model/buildings.ts). */
  settlement?: string;
  /** Roads: led between settlements by the generator (see editor/village.ts): a stretch of it may be raised to a greater class when a greater road takes its way. */
  link?: boolean;
  /** Roads: laid straight from point to point, a corner at each (default: a smooth curve through them; see pathLine in model/curves.ts). */
  corners?: boolean;
}

/** How a source's water ended: in the sea, a lake, a lake of its own with no outflow, … */
export type SourceEnd = 'sea' | 'lake' | 'closed-lake' | 'marsh' | 'river' | 'edge' | 'pit' | 'dry';

/**
 * A water source (a spring, the outflow of a glacier, the head of a river): where the water
 * comes out and how much. Where it goes is worked out from the land: rivers downhill, lakes in
 * hollows, until it reaches the sea or the bed and the air have taken it all.
 */
export interface WaterSource {
  id: string;
  name: string;
  /** Where the water comes out, continuous (unwrapped) world coords. */
  at: Vec2;
  /** Discharge, m³/s. */
  q: number;
  /** River width in metres; null follows discharge. Absent on older sources: keep their cartographic widths. */
  widthM?: number | null;
  /** Collect terrain runoff; absent on older sources, which keep their saved behaviour. */
  catchment?: boolean;
  /** A stopped reach the map maker asked to continue without losses. */
  keepWaterFrom?: Vec2;
  /** Net evaporation (evaporation minus rain on open water), mm a year; null: from the latitude. */
  aridity: number | null;
  /**
   * Its rivers keep their course through ground raised across them, cutting a gorge (as rivers
   * older than the hills they cross do), instead of being dammed into a lake and finding another way.
   */
  cuts?: boolean;
  /** What it made the last time it ran (its rivers are the paths with this `source`). */
  made: {
    /** A cell of each lake it filled. */
    lakes: number[];
    end: SourceEnd;
    /** The simulation's last point, before smoothing, for continuing this reach. */
    stoppedAt?: Vec2;
    /** Where its water went (rivers and lakes), world cells: x0, y0, x1, y1. */
    box?: [number, number, number, number];
  };
  locked: boolean;
}

/** One crest line of a mountain range: the main divide, or a branch off another line. */
export interface RangeLine {
  id: string;
  /** Points along the crest, continuous (unwrapped) world coords. */
  points: Vec2[];
  /**
   * A branch: the line it grows from, and where along it (0 … 1 of its length). The line may
   * belong to another range (`range`): a branch drawn off a range becomes a range of its own,
   * so it can be lower, narrower or of another nature than the one it grows from.
   */
  from?: { line: string; t: number; range?: string };
}

/**
 * A mountain range drawn as crest lines. Its relief is computed from the lines (uplift carved
 * by rivers) and kept apart from the land under it (see TerrainModel.relief), so it can be
 * reshaped or removed later.
 */
export interface MountainRange {
  id: string;
  name: string;
  lines: RangeLine[];
  /** Highest summits, metres above the land around. */
  heightM: number;
  /** Width across the range, km. */
  widthKm: number;
  /** 0 = even along its length … 1 = summits in clusters, a crest that wanders. */
  irregularity: number;
  /** −1 … 1: which side is the short, steep one (0 = both alike). */
  asymmetry: number;
  /** 0 … 1: how much the range's width changes along it (where it is wider, it is lower). */
  widthVariation?: number;
  /** Picks one of the many ways rivers could carve the same range. */
  seed: number;
  locked: boolean;
}

export const TERRITORY_TYPES = ['kingdom', 'khaganate', 'republic', 'empire', 'tribe', 'city', 'other'] as const;
export type TerritoryType = (typeof TERRITORY_TYPES)[number];
export const TERRITORY_TYPE_LABELS: Record<TerritoryType, string> = {
  kingdom: N_('Kingdom'),
  khaganate: N_('Khaganate'),
  republic: N_('Republic'),
  empire: N_('Empire'),
  tribe: N_('Tribal lands'),
  city: N_('Independent city'),
  other: N_('Other'),
};

export type BorderStyle = 'solid' | 'dashed' | 'dotted' | 'double';

export interface Territory {
  id: string;
  name: string;
  type: TerritoryType;
  points: Vec2[];
  color: string;
  fillOpacity: number;
  borderColor: string;
  borderStyle: BorderStyle;
  borderWidth: number;
  showLabel: boolean;
  /**
   * A piece of a realm that names itself when needed: its name stands on the map only where the
   * piece lies far from the realm's other names or closer to another realm (`namedPieces`), and
   * `showLabel` is not asked.
   */
  autoName?: boolean;
  labelSize: number;
  /** Label anchor; null = polygon centroid. */
  labelPos: Vec2 | null;
  description: string;
  hidden: boolean;
  /** Kept from the players: on the map as ever, left out of a picture of it made for them (see secrets.ts). */
  secret?: boolean;
  locked: boolean;
  /** Fill only: no wash or line along the outline (its borders are drawn apart, none along a shore). */
  fillOnly?: boolean;
  /**
   * Filled between borders: the outline is not drawn by hand but is the land around this point
   * as far as the borders and the shore, and is traced again when a border moves. Neighbours
   * filled so meet exactly along their border.
   */
  seed?: Vec2;
  /** Pieces of one realm (a land and its islands) carry the same value here and share what `REALM_SHARED` lists. */
  realm?: string;
}

export type LabelFont = 'display' | 'serif' | 'script' | 'sans';

/** What a label names, so it goes with it: a landmass or body of water (by a point inside it). */
export interface LabelAnchor {
  kind: 'region';
  x: number;
  y: number;
  /** The region is land (else water). */
  land: boolean;
  /** Keep the text equal to the region's name. */
  syncText: boolean;
  /** The region's size when the label was made (cells; its extent is looked up again once the map is measured). */
  w?: number;
  h?: number;
}

export interface MapLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  /** Letter (font) size in world units. */
  size: number;
  font: LabelFont;
  color: string;
  rotation: number;
  letterSpacing: number;
  uppercase: boolean;
  italic: boolean;
  halo: boolean;
  /** Adaptive size (see NameStyle), when the label sets it itself. */
  adaptive?: boolean;
  /** Arc the text: 0 = straight, ±1 = strong curve. */
  curve: number;
  opacity: number;
  hidden: boolean;
  /** Kept from the players: on the map as ever, left out of a picture of it made for them (see secrets.ts). */
  secret?: boolean;
  locked: boolean;
  /** The name group whose style it takes (default: Labels; a region's name: Lands or Waters). */
  group?: string;
  /** The style properties set on the label itself; the rest come from its group. Missing: all its own (older maps). */
  own?: NameStyleKey[];
  /** What it names, so it goes with it. */
  anchor?: LabelAnchor;
}

/** The style of a name on the map, shared by a group and overridable item by item. */
export interface NameStyle {
  font: LabelFont;
  /** Letter (font) size in world units (cells); 0 = sized to the map automatically. */
  size: number;
  color: string;
  halo: boolean;
  uppercase: boolean;
  italic: boolean;
  /**
   * Adaptive size: kept within its group's sizes on screen (not growing past them when zoomed in,
   * so the land shows; not shrinking below them when zoomed out), and hidden when what it names is
   * too small on screen. Otherwise its size is on the map, hidden when too small to read.
   */
  adaptive: boolean;
}
export type NameStyleKey = keyof NameStyle;
export const NAME_STYLE_KEYS: NameStyleKey[] = ['font', 'size', 'color', 'halo', 'uppercase', 'italic', 'adaptive'];

export type NameGroupKind = 'peaks' | 'objects' | 'places' | 'waters' | 'labels' | 'custom';

/** A group of names on the map with one style (peaks, objects, places, labels, or the user's own). */
export interface NameGroup {
  id: string;
  name: string;
  kind: NameGroupKind;
  style: NameStyle;
  visible: boolean;
  /** Shown however small (never hidden when zoomed out). */
  always: boolean;
  /** Adaptive names: the smallest and largest letter size on screen, px. */
  minPx: number;
  maxPx: number;
}

export interface PeakAnnotation {
  id: string;
  x: number;
  y: number;
  name: string;
  /** designated = always shown (and named); suppressed = hidden automatic peak */
  mode: 'designated' | 'suppressed';
  nameGroup?: string;
  nameStyle?: Partial<NameStyle>;
}

export interface ObjectLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
}

/** The map's own layers. `paths` is the rivers' (and all water painted or drawn); roads have `roads`. */
export type SystemLayerId = 'terrain' | 'biomes' | 'paths' | 'roads' | 'territories' | 'objects' | 'labels' | 'peaks' | 'fog';

export interface SystemLayerState {
  visible: boolean;
  opacity: number;
  locked: boolean;
}

export type StylePresetId = 'parchment' | 'atlas' | 'political' | 'relief' | 'anime' | 'strategy' | 'pixel' | 'antique';

export interface ViewSettings {
  style: StylePresetId;
  hillshade: number;
  /** Biome edges: 0 crisp … 1 soft, with wide fringes (forests thin out gradually). */
  biomeSoftness?: number;
  contours: boolean;
  contourInterval: number;
  heightOverlay: boolean;
  graticule: boolean;
  showPeaks: boolean;
  peakMinElevation: number;
  coastRipples: boolean;
  /** Planets: repeat the map east–west in the view (presentation only; the planet still wraps). */
  repeat: boolean;
  /** How settlements are marked from afar, where their houses are too small to see: by a symbol of their size (the default), by their chief building drawn large, or not at all. */
  settlements?: 'off' | 'symbol' | 'building';
}

/** A name given to a landmass or body of water, pinned to a point inside it. */
export interface RegionName {
  id: string;
  x: number;
  y: number;
  name: string;
}

/**
 * A picture laid over the map to trace from (for example a map made in
 * another tool). It never changes the terrain; the image itself is stored as
 * an asset of kind 'reference'.
 */
export interface ReferenceImage {
  assetId: string;
  /** World rectangle (cells) the picture covers; on a planet it may extend past the map's edges. */
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  /** Drawn into exported map images. */
  inExport: boolean;
}

/**
 * What a detail area is: a place of no kind (`relief`: land worked on finely), or a city, a
 * village, a fort, a farm, a battle site, a castle, a monastery. The kind is told and shown, and
 * says what the place offers to generate (see editor/village.ts and editor/steadKinds.ts); a
 * place of no kind takes the kind of what is first generated in it.
 */
export type AreaKind = 'relief' | 'city' | 'village' | 'fort' | 'farm' | 'battle' | 'castle' | 'monastery';

/**
 * A detail area: a rectangle of the world, its sides along the map's, with a grid of its own much
 * finer than the world's. It weighs nothing until its relief is made (on the first edit inside).
 */
/**
 * A lake made in a detail area, as the world knows it. The lake itself lives on the area's own
 * fine grid, kept with the area's land, which is loaded only when the area is looked at close; this
 * record of it lies in the map itself, so the lake can be drawn from afar, listed among the waters
 * and named without the area's land. It is made again from the area's land whenever the lake changes.
 */
export interface AreaLake {
  id: string;
  /** The name given to it, if any. */
  name?: string;
  /** A place on its water (its deepest), world cells. */
  at: Vec2;
  /** Its level, metres (the datum's); its area, km²; its greatest depth, metres. */
  level: number;
  areaKm2: number;
  maxDepth: number;
  /** Its shore: closed rings of points, world cells (x, y, x, y, …); the first is the outer one, the rest islands. */
  shore: number[][];
}

/** A water surface kept by hand, over the place's frame at the time. The frame can
 * subsequently move on the lattice, so a saved flood always stays on the same ground. */
export interface PlaceWater {
  x: number;
  y: number;
  w: number;
  h: number;
  nx: number;
  ny: number;
  seconds: number;
  /** Deflated float32 cells in row order: level, depth, east and south velocity. */
  data: string;
}

export interface DetailArea {
  id: string;
  name: string;
  kind: AreaKind;
  /** The west and north edges and the size, in world cells (on a planet `x` may run past the map's east edge). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Cells of its own grid along its longer side (cells are square, on a planet at its centre's latitude). */
  cells: number;
  /**
   * Set: the place lies on the world's lattice (see model/areas.ts). Its grid is the world's
   * cells, each divided into this many along a side (a power of two, chosen so that a cell is
   * about a metre), its frame lies on whole tiles of that lattice, and what is made in it is kept
   * by the lattice's tiles, wherever the frame is; `cells` is then its longer side in such cells.
   * Absent: an area with a grid of its own, `cells` along its longer side, as made before.
   */
  lattice?: number;
  /** The area it lies in, when it lies inside another. */
  parent?: string;
  /**
   * With what its relief was made: the detail seed and the version of the detail kernel. Absent while
   * it has none. `detail`: its tiles hold the hand detail over the kernel's relief of the world (absent:
   * whole heights, as kept before 13 Nov 2026).
   */
  baked?: { seed: number; kernel: number; detail?: boolean };
  /**
   * The version of the detail kernel its ground was laid by when something was first built in it,
   * no relief of its own kept yet: what stands in it stands on that ground. Absent in a place built
   * in before it was told (then version 2) and in one with nothing built in it.
   */
  kernel?: number;
  /** The lakes made in the area itself (see AreaLake), if any. */
  lakes?: AreaLake[];
  /** A calculated water surface, only when explicitly kept. */
  water?: PlaceWater;
  /** The symbol on the world map this area belongs to (a city's), if any. */
  objectId?: string;
  /** What a kind of area holds beside relief (a city's streets and quarters), in that kind's own format. Not made yet. */
  content?: { format: number; data: unknown };
  /** What the world map draws of it from afar (a city's footprint, walls, main streets, landmarks). Not made yet. */
  summary?: unknown;
  createdAt: number;
}

export interface MapDocument {
  objects: Record<string, MapObject>;
  paths: Record<string, PathFeature>;
  ranges: Record<string, MountainRange>;
  sources: Record<string, WaterSource>;
  territories: Record<string, Territory>;
  labels: Record<string, MapLabel>;
  peaks: Record<string, PeakAnnotation>;
  regionNames: Record<string, RegionName>;
  /** Detail areas, by id. */
  areas: Record<string, DetailArea>;
  /** Groups of names with a shared style: the built-in ones, then the user's own. */
  nameGroups: NameGroup[];
  objectLayers: ObjectLayer[];
  systemLayers: Record<SystemLayerId, SystemLayerState>;
  view: ViewSettings;
  /** The tracing picture, if any. */
  reference: ReferenceImage | null;
}

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  planet: PlanetSettings;
  /** Seed used for deterministic procedural details (ridges, textures). */
  seed: number;
  /** Where the terrain came from, when it isn't the user's own (e.g. a built-in world). */
  source?: string;
}

export type SelectionKind = 'object' | 'path' | 'territory' | 'label' | 'peak';
export interface SelectionRef {
  kind: SelectionKind;
  id: string;
}

export function defaultView(): ViewSettings {
  return {
    style: 'parchment',
    hillshade: 0.3,
    contours: false,
    contourInterval: 500,
    heightOverlay: false,
    graticule: false,
    showPeaks: true,
    peakMinElevation: 2000,
    coastRipples: true,
    repeat: true,
  };
}

export function emptyDocument(): MapDocument {
  return {
    objects: {},
    paths: {},
    ranges: {},
    sources: {},
    territories: {},
    labels: {},
    peaks: {},
    regionNames: {},
    areas: {},
    nameGroups: defaultNameGroups(),
    reference: null,
    objectLayers: [
      { id: 'layer-settlements', name: N_('Settlements'), visible: true, locked: false, opacity: 1 },
      { id: 'layer-features', name: N_('Features'), visible: true, locked: false, opacity: 1 },
      { id: 'layer-creatures', name: N_('Creatures'), visible: true, locked: false, opacity: 1 },
    ],
    systemLayers: {
      terrain: { visible: true, opacity: 1, locked: false },
      biomes: { visible: true, opacity: 1, locked: false },
      paths: { visible: true, opacity: 1, locked: false },
      roads: { visible: true, opacity: 1, locked: false },
      territories: { visible: true, opacity: 1, locked: false },
      objects: { visible: true, opacity: 1, locked: false },
      labels: { visible: true, opacity: 1, locked: false },
      peaks: { visible: true, opacity: 1, locked: false },
      fog: { visible: true, opacity: 1, locked: false },
    },
    view: defaultView(),
  };
}

export const NAME_GROUP = { peaks: 'names-peaks', objects: 'names-objects', places: 'names-places', waters: 'names-waters', labels: 'names-labels' } as const;

/** The built-in name groups, sized to the map automatically. */
export function defaultNameGroups(): NameGroup[] {
  const g = (id: string, name: string, kind: NameGroupKind, style: NameStyle): NameGroup => ({ id, name, kind, style, visible: true, always: false, ...ADAPTIVE_PX[kind] });
  return [
    g(NAME_GROUP.places, N_('Lands'), 'places', { font: 'display', size: 0, color: '#2d2216', halo: true, uppercase: true, italic: false, adaptive: true }),
    g(NAME_GROUP.waters, N_('Waters'), 'waters', { font: 'serif', size: 0, color: '#2f5874', halo: true, uppercase: false, italic: true, adaptive: true }),
    g(NAME_GROUP.objects, N_('Objects'), 'objects', { font: 'serif', size: 0, color: '#2d2216', halo: true, uppercase: false, italic: false, adaptive: false }),
    g(NAME_GROUP.peaks, N_('Peaks'), 'peaks', { font: 'serif', size: 0, color: '#2b2016', halo: true, uppercase: false, italic: false, adaptive: true }),
    g(NAME_GROUP.labels, N_('Labels'), 'labels', { font: 'display', size: 0, color: '#2d2216', halo: true, uppercase: false, italic: false, adaptive: false }),
  ];
}

/** Each kind of group's sizes on screen for adaptive names (letter size, px), and whether its names are adaptive at first. */
export const ADAPTIVE_PX: Record<NameGroupKind, { minPx: number; maxPx: number }> = {
  places: { minPx: 13, maxPx: 28 },
  waters: { minPx: 11, maxPx: 22 },
  objects: { minPx: 11, maxPx: 16 },
  peaks: { minPx: 10, maxPx: 13 },
  labels: { minPx: 12, maxPx: 24 },
  custom: { minPx: 11, maxPx: 20 },
};
export const ADAPTIVE_DEFAULT: Record<NameGroupKind, boolean> = { places: true, waters: true, objects: false, peaks: true, labels: false, custom: false };

