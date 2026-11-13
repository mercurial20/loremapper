import type { ProjectionParams } from '../core/projections';
import { create } from 'zustand';
import { detectViewer } from './viewer';
import type { Units } from '../core/units';
import type { RegionInfo } from '../terrain/geography';
import type { BrushParams } from '../terrain/brushes';
import type { ResolvedPeak } from '../terrain/peaks';
import type { BorderStyle, RoadStyle, SelectionRef, TerritoryType, Vec2 } from '../model/types';
import type { BorderFollow } from '../model/borderRoute';
import { N_, t } from '../i18n';

export type ToolId =
  | 'select'
  | 'pan'
  | 'raise'
  | 'lower'
  | 'smooth'
  | 'flatten'
  | 'ridge'
  | 'paint'
  | 'erase'
  | 'river'
  | 'lake'
  | 'road'
  | 'border'
  | 'object'
  | 'label'
  | 'territory'
  | 'fog'
  | 'measure'
  | 'peak'
  | 'area';

export type BrushGroup = 'terrain' | 'paint' | 'fog' | 'erase' | 'water';

export const TERRAIN_TOOLS: ToolId[] = ['raise', 'lower', 'smooth', 'flatten', 'ridge'];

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
}

/** What the user is working on; the left panel holds that task's tools, their settings and its layers. */
export type TaskId = 'world' | 'relief' | 'water' | 'climate' | 'realms' | 'names' | 'show';

/** The tools of each task, in the order the panel shows them. */
export const TASK_TOOLS: Record<TaskId, ToolId[]> = {
  world: ['area'],
  relief: ['raise', 'lower', 'ridge', 'smooth', 'flatten'],
  water: ['river', 'lake'],
  climate: ['paint'],
  realms: ['territory', 'border', 'road', 'object'],
  names: ['label', 'peak'],
  show: ['fog'],
};

/** Tools at hand in every task (the rail above the tasks). */
export const UNIVERSAL_TOOLS: ToolId[] = ['select', 'pan', 'erase', 'measure'];

/** The task a tool belongs to; null for the tools at hand everywhere. */
export function taskOf(tool: ToolId): TaskId | null {
  for (const id of Object.keys(TASK_TOOLS) as TaskId[]) if (TASK_TOOLS[id].includes(tool)) return id;
  return null;
}

/** The tool last used in each task, taken up again when the task is opened. */
const lastTool: Partial<Record<TaskId, ToolId>> = {};

export type DialogId = null | 'projects' | 'export' | 'generate' | 'planet' | 'shortcuts' | 'newProject' | 'share' | 'whatsNew' | 'area';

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
  eraseTargets: { biomes: boolean; objects: boolean; paths: boolean; labels: boolean };
  fogMode: 'hide' | 'reveal';
  /** Show what fog hides (editor preview). */
  fogPreview: boolean;
  assetId: string | null;
  stamp: StampSettings;
  activeObjectLayer: string;
  /** New rivers use metres; roads and borders use a share of the map's shorter side. */
  pathDefaults: {
    river: { widthM: number; color: string; taper: boolean };
    road: { share: number; color: string; style: RoadStyle };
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
  /** The detail area picked in the list or just made (its frame in the accent, with handles). */
  activeArea: string | null;
  /** A rectangle placed with the area tool, waiting to be confirmed as an area (the area dialog). */
  areaPending: { x: number; y: number; w: number; h: number } | null;
  /** The detail area being worked inside (its relief brushes shape its own grid), if any. */
  insideArea: string | null;
  /**
   * When the world's relief changes under a detail area: its hand detail rides on the new land as it
   * was (`keep`), or goes where the land changed (`reset`).
   */
  areaUnderWorld: 'keep' | 'reset';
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
  /** Which raise-brush preset the terrain brush follows ('custom' once a slider is moved). */
  terrainPreset: TerrainPreset;
  /** Read-only viewer (phones and tablets): look around, no editing. */
  readOnly: boolean;
  /** Landmass or water body shown in the inspector (found again by its anchor after edits). */
  inspect: { land: boolean; id: number; anchorX: number; anchorY: number } | null;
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
  set(p: Partial<EditorState>): void;
  select(sel: SelectionRef[]): void;
  notify(text: string, kind?: 'info' | 'error'): void;
}

/** Switch display units everywhere (and remember the choice in this browser). */
export type TerrainPreset = 'plains' | 'hills' | 'plateau' | 'mountains' | 'custom';

/**
 * Raise-brush presets: each builds a kind of land and stops at a sensible
 * height, so a first map looks right without touching a slider.
 */
export const TERRAIN_PRESETS: Record<Exclude<TerrainPreset, 'custom'>, { label: string; hint: (h: string) => string; params: Omit<BrushParams, 'radiusKm'> }> = {
  plains: { label: N_('Plains'), hint: (h) => t('Low, flat land that levels off around {h}.', { h }), params: { strength: 0.6, falloff: 0.8, opacity: 1, roughness: 0, ceiling: 180, ceilingVar: 0.25 } },
  hills: { label: N_('Hills'), hint: (h) => t('Rolling uplands that rise to about {h}.', { h }), params: { strength: 0.5, falloff: 0.75, opacity: 1, roughness: 0, ceiling: 900, ceilingVar: 0.6 } },
  plateau: { label: N_('Plateau'), hint: (h) => t('A high, level tableland around {h}.', { h }), params: { strength: 0.6, falloff: 0.5, opacity: 1, roughness: 0, ceiling: 1600, ceilingVar: 0.12 } },
  mountains: { label: N_('Mountains'), hint: () => t('Keeps rising while you paint: build peaks (or use the Mountain range tool).'), params: { strength: 0.75, falloff: 0.85, opacity: 1, roughness: 0 } },
};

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

function storedUnits(): Units {
  try {
    return localStorage.getItem('loremapper.units') === 'imperial' ? 'imperial' : 'metric';
  } catch {
    return 'metric';
  }
}

export const useEditor = create<EditorState>((set, get) => ({
  tool: detectViewer() ? 'select' : 'raise',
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
  eraseTargets: { biomes: true, objects: true, paths: false, labels: false },
  fogMode: 'hide',
  fogPreview: true,
  assetId: null,
  stamp: { mode: 'single', share: 1 / 45, spacingShare: 1 / 40, randomScale: 0.25, randomRotation: 0, randomFlip: true },
  activeObjectLayer: 'layer-settlements',
  pathDefaults: {
    river: { widthM: 150, color: '#4f86ad', taper: true },
    road: { share: 1 / 1500, color: '#7a5532', style: 'dashed' },
    border: { share: 1 / 1100, color: '#5a2a22', style: 'dashed', follow: 'free' },
  },
  territoryDefaults: { type: 'kingdom', color: '#b5452f', borderStyle: 'dashed', piece: false, method: 'draw' },
  labelDefaults: { group: 'names-labels' },
  selection: [],
  cursor: null,
  peaks: [],
  dialog: null,
  areaSize: { wKm: 1, hKm: 1 },
  activeArea: null,
  areaPending: null,
  insideArea: null,
  areaUnderWorld: 'keep',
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
  terrainPreset: 'plains',
  readOnly: detectViewer(),
  inspect: null,
  geography: null,
  geoBusy: false,
  geoListOpen: false,
  units: storedUnits(),
  panelHidden: storedPanelHidden(),
  viewProjection: null,
  referenceEdit: false,
  riverMode: 'path',
  sourceQ: 100,
  sourceWidthM: null,
  activeSource: null,
  riverCarve: true,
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
    const task = taskOf(tool);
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
    // the world is looked at with Select (its one tool, for detail areas, is taken up when wanted)
    s.setTool(task === 'world' ? 'select' : (TASK_TOOLS[task][0] ?? 'select'));
  },
  deselect() {
    set({ selection: [], inspect: null, selectedLake: null });
  },
  setBrush(g, p) {
    set({ brushes: { ...get().brushes, [g]: { ...get().brushes[g], ...p } } });
  },
  set(p) {
    set(p);
  },
  select(selection) {
    set(selection.length ? { selection, inspect: null, selectedLake: null } : { selection });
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
  if (s.readOnly || tool === 'select') return {};
  const none = { selection: [], inspect: null, selectedLake: null };
  if (tool === 'lake') return { selection: [], inspect: s.selectedLake ? s.inspect : null };
  const kinds: Partial<Record<ToolId, SelectionRef['kind']>> = { river: 'path', road: 'path', border: 'path', object: 'object', label: 'label', territory: 'territory', peak: 'peak' };
  const kind = kinds[tool];
  if (kind && s.selection.length && s.selection.every((r) => r.kind === kind)) return { inspect: null, selectedLake: null };
  return none;
}

/** Camera readout for the status bar & scale bar (updated at most once a frame). */
export interface ViewInfo {
  zoom: number;
  centerX: number;
  centerY: number;
  viewW: number;
  viewH: number;
}
export const useViewInfo = create<ViewInfo>(() => ({ zoom: 1, centerX: 0, centerY: 0, viewW: 1, viewH: 1 }));
