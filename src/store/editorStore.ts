import type { ProjectionParams } from '../core/projections';
import { create } from 'zustand';
import { detectViewer } from './viewer';
import type { Units } from '../core/units';
import type { RegionInfo } from '../terrain/geography';
import type { BrushParams } from '../terrain/brushes';
import type { ResolvedPeak } from '../terrain/peaks';
import type { BorderStyle, RoadStyle, SelectionRef, TerritoryType, Vec2 } from '../model/types';
import type { BorderFollow } from '../model/borderRoute';
import type { BuildingShape } from '../model/buildings';
import type { PlotUse } from '../model/plots';
import type { SettlementKind } from '../model/steads';
import { CAMP_DEFAULTS, type CampOptions, type TownForm, type VillageForm } from '../model/villageStreets';
import type { Culture, Faith } from '../model/styles';
import type { DrawKind, Territory } from '../model/territory';
import { t } from '../i18n';
import { TERRAIN_PRESETS, type TerrainPreset } from './terrainPresets';
import { type BrushGroup, TASK_TOOLS, TERRAIN_TOOLS, type TaskId, type ToolId, UNIVERSAL_TOOLS, taskOf } from './tools';

/*
 * The editor's state: the tool in hand and every tool's settings, what is selected, which panels
 * and dialogs are open, and what the bars say. One store: the editor is one.
 */

export interface StampSettings {
  mode: 'single' | 'stamp';
  /** Width of a placed symbol, as a share of the map's shorter side: the same on the map at any zoom. */
  share: number;
  /** Stamp brush: distance between symbols, the same way. */
  spacingShare: number;
  randomScale: number;
  randomRotation: number;
  randomFlip: boolean;
}

export interface CursorInfo {
  x: number;
  y: number;
  lat: number;
  lon: number;
  elevation: number;
  biome: number;
  fog: number;
  /** The level of the lake under the cursor (metres, datum), or null. */
  lake: number | null;
  /** The ground there is dry lowland: land under the sea's level, where the map draws no water. */
  dry: boolean;
}

/** The tool last used in each task, taken up again when the task is opened. */
const lastTool: Partial<Record<TaskId, ToolId>> = {};
/** The size each brush was last given by hand, km: what it comes back to when the view has room for it again (see editor/brushSize.ts). */
const wanted: Partial<Record<BrushGroup, number>> = {};
export const brushWanted = (g: BrushGroup): number => wanted[g] ?? useEditor.getState().brushes[g].radiusKm;

export type DialogId = null | 'projects' | 'export' | 'generate' | 'planet' | 'shortcuts' | 'newProject' | 'share' | 'whatsNew' | 'area' | 'areaExpand' | 'land';

export type SaveStatus = 'saved' | 'saving' | 'pending' | 'error';

interface EditorState {
  tool: ToolId;
  task: TaskId;
  /** The task panel beside the rail is open (clicking the open task again folds it away). */
  taskPanelOpen: boolean;
  prevTool: ToolId | null;
  brushes: Record<BrushGroup, BrushParams>;
  flattenMode: 'sample' | 'fixed';
  flattenHeight: number;
  biome: number;
  /** What the eraser takes: `paths` the rivers' points, `roads` the roads' and borders'. */
  eraseTargets: { biomes: boolean; objects: boolean; paths: boolean; roads: boolean; labels: boolean };
  fogMode: 'hide' | 'reveal';
  /** Show what fog hides (editor preview). */
  fogPreview: boolean;
  assetId: string | null;
  stamp: StampSettings;
  activeObjectLayer: string;
  /** New rivers use metres; roads and borders use a share of the map's shorter side. */
  pathDefaults: {
    river: { widthM: number; color: string; taper: boolean };
    /**
     * (`inherit`: a road begun on another road is of that road's kind, not of what is set here;
     * `straight`: laid straight from click to click, a corner at each, led by guides along the roads
     * near it (see model/roadGuides.ts), else a smooth curve through the clicks; `blockM`: how far
     * apart, metres, a street laid straight is led parallel to another, a block of houses between)
     */
    road: { share: number; color: string; style: RoadStyle; inherit: boolean; straight: boolean; blockM: number };
    /** (`follow`: the line between the points set is led along the crest of the mountains or along a river) */
    border: { share: number; color: string; style: RoadStyle; follow: BorderFollow };
  };
  /**
   * (`piece`: what is drawn next becomes one more piece of the selected territory's realm;
   * `method`: draw the outline by hand, or click land to fill it as far as the borders and the shore)
   */
  territoryDefaults: { type: TerritoryType; color: string; borderStyle: BorderStyle; piece: boolean; method: 'draw' | 'fill' };
  /** Label tool: the name group a new label joins (and takes its style from). */
  labelDefaults: { group: string };
  selection: SelectionRef[];
  cursor: CursorInfo | null;
  peaks: ResolvedPeak[];
  dialog: DialogId;
  /** Area tool: the size a new area is placed at (km), changed with Alt + the mouse wheel. */
  areaSize: { wKm: number; hKm: number };
  /** What the area tool's frame makes: a detail place, or a land settled (see editor/settleLand.ts); the frame of a land awaiting its dialog, and how thickly lands are settled. */
  areaMode: 'place' | 'land';
  landPending: { x: number; y: number; w: number; h: number } | null;
  landDensity: 'sparse' | 'usual' | 'dense';
  /** The detail area picked in the list or just made (its frame in the accent, with handles). */
  activeArea: string | null;
  /** A rectangle placed with the area tool, waiting to be confirmed as an area (the area dialog). */
  areaPending: { x: number; y: number; w: number; h: number } | null;
  /** A place just made, whose way in is shown over the map for some seconds (see EnterOffer); null: none. */
  enterOffer: string | null;
  /** The place being grown (the Expand dialog is open for it). */
  areaExpand: string | null;
  /**
   * The buildings picked (each by the place it stands in and its id; the first is the one whose
   * shape the options show), with the Building tool or with Select; and the shape the next one is
   * placed with. Picked with either tool, they stay picked in the other (see keptOnSwitch).
   */
  buildingPick: { area: string; id: string }[];
  buildingShape: BuildingShape;
  /**
   * Whether the Building tool has a building in hand: its ghost follows the pointer and a click on
   * open ground places it. A kind chosen in the pack is taken in hand; a building picked, let go
   * of or taken away leaves the hand empty, and a click then only picks.
   */
  buildingInHand: boolean;
  /** Building tool, a wall laid from corner to corner: whether a tower is set at each corner. */
  wallTowers: boolean;
  /** The Building tool works on buildings, or on plots (the ground about them: gardens, yards, pens, fields): which; the plot picked (with that tool or with Select); and what a new plot is. */
  buildingMode: 'buildings' | 'plots';
  plot: { area: string; id: string } | null;
  plotShape: { w: number; d: number; rot: number; use: PlotUse; crop?: number };
  /**
   * Whether what is put down is drawn to what is near it: a road's point onto a road near it
   * (`roads`), a building to the road beside it and wall to wall with a neighbour (`buildings`),
   * a yard or a garden to a house's wall, another plot or a road (`plots`), a fence to the corners
   * and sides of houses and yards (`fences`).
   * Alt held does the other way for the while. Remembered in this browser (see setSnap).
   */
  snap: { roads: boolean; buildings: boolean; plots: boolean; fences: boolean };
  /** Whether the Building tool, at work on plots, has a plot in hand: a click on open ground lays one. As with a building (see buildingInHand), a use chosen takes one in hand, a plot picked or let go of leaves the hand empty. */
  plotInHand: boolean;
  /** The detail area being worked inside (its relief brushes shape its own grid), if any. */
  insideArea: string | null;
  /** Looking at the current detail place in read-only 3D view (editing stays in 2D). */
  placeView3D: boolean;
  /** 3D place view camera mode: orbit diorama or ground-level walk. */
  place3DMode: 'orbit' | 'walk' | 'fly';
  /** 3D place view sun lighting preset. */
  place3DSun: 'morning' | 'day' | 'golden' | 'dusk';
  /** 3D place view vertical relief exaggeration (buildings keep true proportions). */
  place3DRelief: number;
  /** Bumped to reset the 3D camera back to framing the place. */
  place3DResetRev: number;
  /** A settlement is about to be generated and its site is being chosen: in which place, a village or a town, and the sites offered (the world's cells, the best first, each with what speaks for it). The next click on the map chooses: an offered site, or any point of the place. */
  sitePick: {
    area: string;
    what: SettlementKind;
    sites: { x: number; y: number; why: string[] }[];
    /** Its ground is being drawn by hand and not a site chosen (see model/territory.ts): which is drawn by the next stroke, where it is built or where its fields lie, and the outlines drawn so far, in the world's cells. */
    draw?: Territory & { kind: DrawKind };
  } | null;
  /** How large the next town generated is to be: a market town, a city, a great city (see model/town.ts). */
  townSize: 'town' | 'city' | 'metropolis';
  /** Whether the next town generated has its country about it: its fields, farmsteads, hamlets and granges (see model/planSettlement.ts); off, the town alone, its gardens behind its houses. */
  townFarms: boolean;
  /** Whose the next settlement generated is to be: the people that builds it and the faith it keeps (see model/styles.ts); auto: as its land makes likeliest, the faith as that people's is. */
  settleCulture: Culture | 'auto';
  campOptions: CampOptions;
  steppeOutskirts: boolean;
  townWalls: 'yes' | 'no' | 'auto';
  townForm: TownForm | 'auto';
  villageForm: VillageForm | 'auto';
  settleFaith: Faith | 'auto';
  /** A settlement's plan is shown and not yet built (see editor/village.ts, previewSettlement): in which place, what it is, where, which of the plans for that site it is, and how many buildings it has. */
  planPreview: { area: string; what: SettlementKind; at: [number, number]; shuffle: number; buildings: number; drawn?: Territory } | null;
  /**
   * When the world's relief changes under a detail area: its hand detail rides on the new land as it
   * was (`keep`), or goes where the land changed (`reset`).
   */
  areaUnderWorld: 'keep' | 'reset';
  /**
   * What becomes of land a brush lowers under the sea's level in a place no water reaches: water
   * stands in it (`water`, as ever), or it stays dry land (`dry`: a depression like the Caspian's
   * shores; see terrain/dryLand.ts).
   */
  lowland: 'water' | 'dry';
  assetPanelOpen: boolean;
  inspectorOpen: boolean;
  layersOpen: boolean;
  /** The right panel's Names on the map section is open. */
  namesOpen: boolean;
  saveStatus: SaveStatus;
  lastSavedAt: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string;
  redoLabel: string;
  toast: { id: number; text: string; kind: 'info' | 'error' } | null;
  /** Label id whose text field the inspector should focus. */
  focusLabel: string | null;
  /** True-area land statistics of the current map. */
  landStats: { areaKm2: number; fraction: number; highest: number } | null;
  busy: string | null;
  /** When set, the busy overlay offers a Cancel button that calls it. */
  busyCancel: (() => void) | null;
  /** First launch (no maps in this browser): show the welcome screen. */
  welcome: boolean;
  /** There is news the user has not opened yet (see NEWS_SINCE in announcement.ts): a dot on the top bar's What's new button. */
  newsUnseen: boolean;
  /** Which raise-brush preset the terrain brush follows ('custom' once a slider is moved). */
  terrainPreset: TerrainPreset;
  /** Read-only viewer (asked for in the address): look around, no editing. */
  /** A line is being drawn by clicks, or a distance measured: its keys (Enter, Backspace, Esc) are offered as buttons where there is no keyboard. */
  drafting: 'line' | 'measure' | null;
  readOnly: boolean;
  /** Landmass or water body shown in the inspector (found again by its anchor after edits); `small`: an islet or a pond the map draws and none of its cells holds, with what is known of it (its id is -1); `joined`: a cell of each other land (or water) the map draws as one with it, joined by a neck that passes no cell's middle. */
  inspect: { land: boolean; id: number; anchorX: number; anchorY: number; small?: RegionInfo; joined?: [number, number][] } | null;
  /** Landmasses and water bodies of the current terrain (null until first measured). */
  geography: { land: RegionInfo[]; water: RegionInfo[]; landKm2: number; mapKm2: number } | null;
  geoBusy: boolean;
  geoListOpen: boolean;
  /** Units for areas and distances in the geography panels. */
  units: Units;
  /** The right-hand panel is hidden to give the map more room (remembered per browser). */
  panelHidden: boolean;
  /** Planets: looking at the map in another projection (null = the editable equirectangular map). */
  viewProjection: ProjectionParams | null;
  /** Placing the tracing picture: drag to move, corners to resize. */
  referenceEdit: boolean;
  /** River tool: paint water with a brush, draw a river as a path, or place a source and let the water find its way. */
  riverMode: 'brush' | 'path' | 'source';
  /** River tool, sources: how much water a new source gives, m³/s. */
  sourceQ: number;
  /** New sources: null follows discharge, a number sets the width in metres. */
  sourceWidthM: number | null;
  /** The water source being edited. */
  activeSource: string | null;
  /** Rivers cut a bed and a soft valley into the terrain as they are drawn. */
  riverCarve: boolean;
  /** A river drawn by clicks finds its way down the land between them, as water would (see model/riverRoute.ts). */
  riverFollow: boolean;
  /** Lake tool: fill a hollow up to where it spills (a click), or paint a lake's shape. */
  lakeMode: 'fill' | 'paint';
  /** Lake tool, painting: depth of a painted lake's middle, metres. */
  lakeDepth: number;
  /** A cell of the selected lake (its figures and level are shown in the tool's panel), or null. */
  selectedLake: Vec2 | null;
  /** Bumped whenever lakes change, so what shows them is worked out again. */
  lakeRev: number;
  /** Mountain range tool: build ranges with a brush, or draw their crests as lines (alpha). */
  rangeMode: 'brush' | 'lines';
  /** The mountain range being drawn or edited (lines mode). */
  activeRange: string | null;
  /** Raise tool: build land directly, or paint uplift that rivers carve into mountains (alpha). */
  raiseMethod: 'classic' | 'erosion';
  /** Raise tool, erosion method: height of the highest summit above sea level, metres. */
  upliftPeak: number;

  setTool(t: ToolId): void;
  /** Open a task: its last tool is taken up again (a tool at hand everywhere stays). */
  setTask(task: TaskId): void;
  /** Let go of whatever is selected: objects, a landmass or water body, a lake. */
  deselect(): void;
  setBrush(g: BrushGroup, p: Partial<BrushParams>): void;
  /** Size a brush to what the screen shows of the map, the size asked for kept (see brushWanted). */
  fitBrush(g: BrushGroup, radiusKm: number): void;
  set(p: Partial<EditorState>): void;
  select(sel: SelectionRef[]): void;
  notify(text: string, kind?: 'info' | 'error'): void;
}

export function brushGroupOf(tool: ToolId): BrushGroup | null {
  // the mountain range tool draws crest lines instead of brushing, in its lines mode
  if (tool === 'ridge' && useEditor.getState().rangeMode === 'lines') return null;
  if (TERRAIN_TOOLS.includes(tool)) return 'terrain';
  // the river tool paints water with a brush unless it's drawing paths
  if (tool === 'river' && useEditor.getState().riverMode === 'brush') return 'water';
  // the lake tool paints a lake's shape with the water brush, or fills a hollow with a click
  if (tool === 'lake' && useEditor.getState().lakeMode === 'paint') return 'water';
  if (tool === 'paint') return 'paint';
  if (tool === 'fog') return 'fog';
  if (tool === 'erase') return 'erase';
  return null;
}

/** Switch display units everywhere (and remember the choice in this browser). */
export function setUnits(units: Units) {
  useEditor.getState().set({ units });
  try {
    localStorage.setItem('loremapper.units', units);
  } catch {
    // remembering the choice is a convenience only
  }
}

/** The viewer (phones and tablets) remembers its own choice: the panel starts hidden there. */
const panelKey = () => (detectViewer() ? 'loremapper.panel.viewer' : 'loremapper.panel');

export function togglePanel(show?: boolean) {
  const hidden = show === undefined ? !useEditor.getState().panelHidden : !show;
  useEditor.getState().set({ panelHidden: hidden });
  try {
    localStorage.setItem(panelKey(), hidden ? 'hidden' : 'shown');
  } catch {
    // remembering the choice is a convenience only
  }
}

function storedPanelHidden(): boolean {
  const viewer = detectViewer();
  try {
    const v = localStorage.getItem(panelKey());
    return v === null ? viewer : v === 'hidden';
  } catch {
    return viewer;
  }
}

const SNAP_KEY = 'loremapper.snap';

/** Whether roads, buildings, plots and fences are drawn to what is near them, as last set in this browser (all of them, at first). */
function storedSnap(): EditorState['snap'] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(SNAP_KEY) ?? '{}');
    const k = (kept ?? {}) as Partial<EditorState['snap']>;
    return { roads: k.roads !== false, buildings: k.buildings !== false, plots: k.plots !== false, fences: k.fences !== false };
  } catch {
    return { roads: true, buildings: true, plots: true, fences: true };
  }
}

/** One of them drawn to what is near it, or not (and the choice remembered in this browser). */
export function setSnap(what: keyof EditorState['snap'], on: boolean) {
  const snap = { ...useEditor.getState().snap, [what]: on };
  useEditor.getState().set({ snap });
  try {
    localStorage.setItem(SNAP_KEY, JSON.stringify(snap));
  } catch {
    // remembering the choice is a convenience only
  }
}

function storedUnits(): Units {
  try {
    return localStorage.getItem('loremapper.units') === 'imperial' ? 'imperial' : 'metric';
  } catch {
    return 'metric';
  }
}

export const useEditor = create<EditorState>((set, get) => ({
  // (the map opens to be looked at: a brush is taken up when wanted, not found in the hand)
  tool: 'select',
  task: 'relief',
  taskPanelOpen: true,
  prevTool: null,
  brushes: {
    terrain: { ...TERRAIN_PRESETS.plains.params, radiusKm: 260 },
    paint: { radiusKm: 220, strength: 0.6, falloff: 0.85, opacity: 1 },
    fog: { radiusKm: 400, strength: 0.7, falloff: 0.6, opacity: 1 },
    erase: { radiusKm: 200, strength: 0.8, falloff: 0.3, opacity: 1 },
    water: { radiusKm: 4, strength: 0.9, falloff: 0.35, opacity: 1 },
  },
  flattenMode: 'sample',
  flattenHeight: 200,
  biome: 1,
  eraseTargets: { biomes: true, objects: true, paths: false, roads: false, labels: false },
  fogMode: 'hide',
  fogPreview: true,
  assetId: null,
  stamp: { mode: 'single', share: 1 / 45, spacingShare: 1 / 40, randomScale: 0.25, randomRotation: 0, randomFlip: true },
  activeObjectLayer: 'layer-settlements',
  pathDefaults: {
    river: { widthM: 150, color: '#4f86ad', taper: true },
    road: { share: 1 / 1500, color: '#7a5532', style: 'dashed', inherit: true, straight: false, blockM: 60 },
    border: { share: 1 / 1100, color: '#5a2a22', style: 'dashed', follow: 'free' },
  },
  territoryDefaults: { type: 'kingdom', color: '#b5452f', borderStyle: 'dashed', piece: false, method: 'draw' },
  labelDefaults: { group: 'names-labels' },
  selection: [],
  cursor: null,
  peaks: [],
  dialog: null,
  areaSize: { wKm: 1, hKm: 1 },
  areaMode: 'place',
  landPending: null,
  landDensity: 'usual',
  activeArea: null,
  areaPending: null,
  enterOffer: null,
  areaExpand: null,
  buildingPick: [],
  buildingShape: { w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' },
  buildingInHand: true,
  wallTowers: true,
  buildingMode: 'buildings',
  plot: null,
  plotShape: { w: 12, d: 24, rot: 0, use: 'garden' },
  plotInHand: true,
  snap: storedSnap(),
  insideArea: null,
  placeView3D: false,
  place3DMode: 'orbit',
  place3DSun: 'day',
  place3DRelief: 1,
  place3DResetRev: 0,
  sitePick: null,
  townSize: 'town',
  townFarms: true,
  settleCulture: 'auto',
  campOptions: CAMP_DEFAULTS,
  steppeOutskirts: false,
  townWalls: 'auto',
  townForm: 'auto',
  villageForm: 'auto',
  settleFaith: 'auto',
  planPreview: null,
  areaUnderWorld: 'keep',
  lowland: 'water',
  assetPanelOpen: false,
  inspectorOpen: true,
  layersOpen: true,
  namesOpen: false,
  saveStatus: 'saved',
  lastSavedAt: 0,
  canUndo: false,
  canRedo: false,
  undoLabel: '',
  redoLabel: '',
  toast: null,
  focusLabel: null,
  landStats: null,
  busy: null,
  busyCancel: null,
  welcome: false,
  newsUnseen: false,
  terrainPreset: 'plains',
  drafting: null,
  readOnly: detectViewer(),
  inspect: null,
  geography: null,
  geoBusy: false,
  geoListOpen: false,
  units: storedUnits(),
  panelHidden: storedPanelHidden(),
  viewProjection: null,
  referenceEdit: false,
  riverMode: 'source',
  sourceQ: 1,
  sourceWidthM: null,
  activeSource: null,
  riverCarve: false,
  riverFollow: true,
  lakeMode: 'fill',
  lakeDepth: 40,
  selectedLake: null,
  lakeRev: 0,
  rangeMode: 'lines',
  activeRange: null,
  raiseMethod: 'classic',
  upliftPeak: 3000,

  setTool(tool) {
    const cur = get().tool;
    if (tool === cur) return;
    // the viewer only looks: select (to inspect) and pan
    if (get().readOnly && tool !== 'select' && tool !== 'pan') return;
    // other projections are for looking; editing goes back to the editable map
    if (get().viewProjection && !get().readOnly && tool !== 'select' && tool !== 'pan') {
      set({ viewProjection: null });
      get().notify(t('Back to the editable map: editing works in the equirectangular view'));
    }
    // 3D place view supports viewing, placing buildings and laying roads; picking another editing tool returns to 2D editing
    if (get().placeView3D && !get().readOnly && tool !== 'select' && tool !== 'pan' && tool !== 'building' && tool !== 'road') {
      set({ placeView3D: false });
      get().notify(t('Back to 2D: editing works in the 2D view'));
    }
    const task = taskOf(tool, get().task);
    if (task) lastTool[task] = tool;
    set({ tool, task: task ?? get().task, prevTool: cur, assetPanelOpen: tool === 'object' ? true : get().assetPanelOpen, referenceEdit: false, ...keptOnSwitch(get(), tool) });
  },
  setTask(task) {
    const s = get();
    if (s.readOnly) return;
    if (task === s.task) return set({ taskPanelOpen: !s.taskPanelOpen });
    set({ task, taskPanelOpen: true });
    const last = lastTool[task];
    if (last) return s.setTool(last);
    if (UNIVERSAL_TOOLS.includes(s.tool)) return;
    // (a tool of both tasks stays in hand: the road, between the countries and the places)
    if (TASK_TOOLS[task].includes(s.tool)) {
      lastTool[task] = s.tool;
      return;
    }
    // the world has no tools of its own, and places are looked at with Select: a click with the
    // place tool makes a place, so it is taken up when wanted
    s.setTool(task === 'places' ? 'select' : (TASK_TOOLS[task][0] ?? 'select'));
  },
  deselect() {
    set({ selection: [], inspect: null, selectedLake: null });
  },
  setBrush(g, p) {
    if (p.radiusKm !== undefined) wanted[g] = p.radiusKm;
    set({ brushes: { ...get().brushes, [g]: { ...get().brushes[g], ...p } } });
  },
  fitBrush(g, radiusKm) {
    set({ brushes: { ...get().brushes, [g]: { ...get().brushes[g], radiusKm } } });
  },
  set(p) {
    const leave3D =
      ('insideArea' in p && p.insideArea !== get().insideArea) ||
      (p.sitePick && get().placeView3D) ||
      (p.planPreview && get().placeView3D);
    if (leave3D && !('placeView3D' in p)) set({ ...p, placeView3D: false });
    else set(p);
  },
  select(selection) {
    // (one thing is picked at a time: a road or a symbol, or buildings, or a plot)
    set(selection.length ? { selection, inspect: null, selectedLake: null, buildingPick: [], plot: null } : { selection });
  },
  notify(text, kind = 'info') {
    set({ toast: { id: Date.now(), text, kind } });
  },
}));

/**
 * What stays selected when switching to `tool`: everything in Select (it shows anything), what a
 * tool works on in that tool (a lake in the Lake tool, a river or road in theirs…), nothing in
 * the others, so a selection never gets in the way of painting or panning.
 */
function keptOnSwitch(s: EditorState, tool: ToolId): Partial<EditorState> {
  if (s.readOnly) return {};
  // (buildings and a plot are picked with Select or with the Building tool, and stay picked from one to the other: in the
  // Building tool their options are shown, on buildings or on plots as what is picked is, and nothing is in hand)
  const picks = tool === 'select' ? {} : tool === 'building' ? pickedInBuildingTool(s) : s.buildingPick.length || s.plot ? { buildingPick: [], plot: null } : {};
  if (tool === 'select') return picks;
  if (tool === 'building') return { ...picks, selection: [], inspect: null, selectedLake: null };
  const none = { selection: [], inspect: null, selectedLake: null };
  if (tool === 'lake') return { ...picks, selection: [], inspect: s.selectedLake ? s.inspect : null };
  const kinds: Partial<Record<ToolId, SelectionRef['kind']>> = { river: 'path', road: 'path', border: 'path', object: 'object', label: 'label', territory: 'territory', peak: 'peak' };
  const kind = kinds[tool];
  if (kind && s.selection.length && s.selection.every((r) => r.kind === kind)) return { ...picks, inspect: null, selectedLake: null };
  return { ...none, ...picks };
}

/** The Building tool taken up with buildings or a plot picked: it works on what is picked, and has nothing in hand. */
function pickedInBuildingTool(s: EditorState): Partial<EditorState> {
  if (s.plot) return { buildingMode: 'plots', plotInHand: false, buildingPick: [] };
  if (s.buildingPick.length) return { buildingMode: 'buildings', buildingInHand: false };
  return {};
}
