import { useHeld } from './held';
import { create } from 'zustand';
import type { Region } from '../model/drawn/regions';
import { riverDefault, sizesFor, type HandSizes } from './drawnSizes';
import { nearestRiverSize } from '../model/riverSizes';
import type { Building, BuildingShape } from '../model/buildings';
import { withoutSettled, withPlace } from '../model/drawn/places';
import { PLAIN_WISH, type Box, type DrawnBiome, type DrawnDoc, type BorderDash, type LabelLook, type PickKind, type PlaceWish, type Plan, type Pt, type RoadRank } from '../model/drawn/types';
import type { Plot } from '../model/plots';
import type { DrawKind, Territory } from '../model/territory';

/*
 * What the drawn maps' editor holds: the map, its past, and the hand: the tool, what is picked,
 * the settings of the brushes. A map is never changed in place: every step replaces it, and the
 * one before is kept, which is all there is to undo.
 */

export type DrawnTool = 'select' | 'pan' | 'erase' | 'measure' | 'land' | 'water' | 'lake' | 'mountains' | 'river' | 'slope' | 'biome' | 'road' | 'route' | 'border' | 'place' | 'build' | 'stamp' | 'label' | 'fog';
/** The tasks, as a world's map has them (store/tools.ts), that a map of either kind is learnt once. */
export type DrawnTask = 'world' | 'relief' | 'water' | 'climate' | 'realms' | 'places' | 'names' | 'show';
export interface Pick {
  kind: PickKind;
  id: string;
}

/** The tools of each task, as a world's map has them: the land and the sea where the world raises and lowers its relief, the lake with the rivers, the drawings beside the roads. */
export const DRAWN_TASK_TOOLS: Record<DrawnTask, DrawnTool[]> = {
  world: [],
  // (slopes are put by for now: a map that has some keeps them, but no new ones are drawn)
  relief: ['land', 'water', 'mountains'],
  water: ['river', 'lake'],
  climate: ['biome'],
  realms: ['border', 'road', 'route', 'stamp'],
  places: ['place', 'build', 'road'],
  names: ['label'],
  show: ['fog'],
};

/** Tools at hand in every task (the rail above the tasks). */
export const DRAWN_UNIVERSAL: DrawnTool[] = ['select', 'pan', 'erase', 'measure'];

export type DrawnDialog = 'maps' | 'new' | 'generate' | 'export' | 'biome' | 'shortcuts' | 'place' | 'settings' | 'whatsNew' | 'share' | null;

/** The tool last taken up in each task, taken up again when the task is opened. */
const lastTool: Partial<Record<DrawnTask, DrawnTool>> = {};

/** The settings of the hand. Its sizes are metres of the map, whatever the view (see drawnSizes.ts). */
export interface Hand extends HandSizes {
  rough: number;
  biome: string | null;
  density: number;
  mountain: string;
  stamp: string;
  /** Stamps stand apart by so many of their own breadths when the pointer is drawn along. */
  stampGap: number;
  /** How much they differ: in size, a share of it; in their turn, radians to each side; and whether some are mirrored. */
  stampVary: number;
  stampTurn: number;
  stampMirror: boolean;
  /** A river's breadth at its mouth, metres; null: the map's own (see riverDefault). */
  riverM: number | null;
  riverWind: number;
  riverEven: boolean;
  /** A slope falls away on both sides of its line. */
  slopeBoth: boolean;
  roadWind: number;
  /** A road's breadth, metres. */
  roadM: number;
  roadRank: RoadRank;
  /** Roads are drawn to gates and to other roads; and one begun on another is of its kind. */
  roadInherit: boolean;
  /** Roads go straight from click to click, with a corner at each. */
  roadStraight: boolean;
  routeColor: string;
  borderColor: string;
  borderDash: BorderDash;
  borderFill: number;
  /** The fog brush lays fog, or clears it; how dense; how soft its edge. */
  fogHide: boolean;
  fogDense: number;
  fogSoft: number;
  eraseBiomes: boolean;
  eraseStamps: boolean;
  /** The Eraser takes the points of rivers; of roads, routes and borders; names. */
  eraseRivers: boolean;
  eraseRoads: boolean;
  eraseLabels: boolean;
  look: LabelLook;
  /** The side of the next place, metres. */
  placeM: number;
}

interface Step {
  doc: DrawnDoc;
  label: string;
  /** Changes of the same key in a row are one step: a slider's, a drag's, the arrow keys'. */
  key?: string;
}

export type { Plan } from '../model/drawn/types';
/** What speaks for a site: water by it, a walk off or far, a road, the land about it. */
export type SiteWhy = 'shore' | 'river' | 'near' | 'dry' | 'road' | 'forest' | 'steppe' | 'farm' | 'grass';
/** A site offered for a settlement. */
export interface SiteOffer {
  at: Pt;
  why: SiteWhy[];
}
/** The plans looked through for one settlement, and which of them is shown. */
export interface Trial {
  plans: Plan[];
  at: number;
  /** The settlement of the place that is laid out anew; null: it is one more. */
  anew: string | null;
}

/** The ground of a settlement being drawn by hand, and what the next stroke draws of it. */
export interface Sketch extends Territory {
  kind: DrawKind;
}

/** A building or a plot by the settlement it is of and its own id. */
export interface HouseRef {
  place: string;
  id: string;
}

export type PlotShape = Omit<Plot, 'id' | 'x' | 'y' | 'house' | 'set'>;

/** What the Build tool has in hand and has picked: the same three states a world's has (one in hand to set down, some picked, nothing). */
export interface Builder {
  mode: 'houses' | 'plots';
  shape: BuildingShape;
  inHand: boolean;
  picked: HouseRef[];
  plotShape: PlotShape;
  plotInHand: boolean;
  plot: HouseRef | null;
  /** A wall is laid with a tower at each corner. */
  towers: boolean;
  /** What the next click would set down, and whether it may stand there. */
  ghost: { list: Building[]; ok: boolean } | null;
  /** The frame drawn about what is to be picked. */
  net: Box | null;
}

const PAST = 120;

interface DrawnState {
  doc: DrawnDoc | null;
  past: Step[];
  future: Step[];
  /** The map before the step that is being made, while the pointer is down. */
  before: DrawnDoc | null;
  saved: boolean;
  tool: DrawnTool;
  task: DrawnTask;
  panelOpen: boolean;
  /** Where the line being laid would be drawn to: a gate or another road, the shore or another river. */
  magnet: Pt | null;
  /** What the free pointer is over, and what it looks like there; none: as the tool has it. */
  over: Pick | null;
  look: string | null;
  pick: Pick | null;
  /** What is picked beside it, as long as it is the one picked (see picksOf). */
  group: { chief: string; more: Pick[] } | null;
  /** The lake, sea, island or land that is picked: found by a point, for the map holds only strokes. */
  region: Region | null;
  hand: Hand;
  /** The place being worked in: its bar is shown, and what is generated is generated in it. */
  inside: string | null;
  /** The place just made, whose way in is offered. */
  offer: string | null;
  /** The frame laid for a new place, while its name is asked for. */
  asking: Box | null;
  /** What the settlement generated in the place is asked to be. */
  wish: PlaceWish;
  /** Where it may stand, offered to choose from; then its ground drawn by hand, or its plan. */
  sites: SiteOffer[] | null;
  sketch: Sketch | null;
  trial: Trial | null;
  /** The settlement of the place that is being laid out anew; null: the next will be one more. */
  anew: string | null;
  build: Builder;
  dialog: DrawnDialog;
  /** The map is looked at as a planet. */
  planet: boolean;
  /** The biome being made or changed in its dialog. */
  biomeDraft: DrawnBiome | null;
  toast: { id: number; text: string; kind: 'info' | 'error' } | null;
  busy: string | null;
  /** The pack of drawings is loaded; it grows when the user brings a picture. */
  packs: number;
  mpp: number;
  /** The view's shorter side, css pixels. */
  viewPx: number;
  cursor: Pt | null;
  /** The points of the line being drawn, and the frame of the place being drawn. */
  line: Pt[] | null;
  frame: Box | null;
  measure: Pt[] | null;
  /** The measuring is over (Enter, a double click): the line stays as it is, and the next click begins another. */
  measureDone: boolean;
  set(p: Partial<DrawnState>): void;
  setHand(p: Partial<Hand>): void;
  setTool(t: DrawnTool): void;
  setTask(t: DrawnTask): void;
  open(doc: DrawnDoc): void;
  /** One step: it can be undone. */
  apply(label: string, f: (d: DrawnDoc) => DrawnDoc, key?: string): void;
  setBuild(p: Partial<Builder>): void;
  /** A change while the pointer is down: shown at once, a step only when `commit` ends it. */
  live(f: (d: DrawnDoc) => DrawnDoc): void;
  commit(label: string): void;
  cancel(): void;
  undo(): void;
  redo(): void;
  notify(text: string, kind?: 'info' | 'error'): void;
}

let notices = 0;

/** What is picked may be gone after a step back. */
const still = (d: DrawnDoc, p: Pick | null): Pick | null => (p && { stamp: d.stamps, line: d.lines, label: d.labels, place: d.places }[p.kind][p.id] ? p : null);

/** What is built and no longer there is not picked any more. */
const stillBuilt = (d: DrawnDoc, b: Builder): Builder => {
  const picked = b.picked.filter((r) => d.places[r.place]?.buildings.some((h) => h.id === r.id));
  const plot = b.plot && d.places[b.plot.place]?.plots.some((q) => q.id === b.plot!.id) ? b.plot : null;
  return picked.length === b.picked.length && plot === b.plot ? b : { ...b, picked, plot };
};

const tableOf = (d: DrawnDoc, k: PickKind) => ({ stamp: d.stamps, line: d.lines, label: d.labels, place: d.places })[k];
/** Everything that is picked, the chief one first. */
export function picksOf(s: { doc: DrawnDoc | null; pick: Pick | null; group: { chief: string; more: Pick[] } | null }): Pick[] {
  const { doc, pick, group } = s;
  if (!pick || !doc) return [];
  return group?.chief === pick.id ? [pick, ...group.more.filter((p) => tableOf(doc, p.kind)[p.id])] : [pick];
}

const shownOf = new WeakMap<Trial, { doc: DrawnDoc; with: DrawnDoc }>();
/** The map as it is shown: with the plan that is being looked at in it. */
export function shownDoc(s: { doc: DrawnDoc | null; trial: Trial | null }): DrawnDoc | null {
  const { doc, trial } = s;
  const plan = trial?.plans[trial.at];
  if (!doc || !plan) return doc;
  let had = shownOf.get(trial);
  if (!had || had.doc !== doc) shownOf.set(trial, (had = { doc, with: withPlan(doc, plan) }));
  return had.with;
}

/** The map with a plan built in it; what stood there of the same settlement goes, with its country. */
export const withPlan = (d: DrawnDoc, p: Plan): DrawnDoc => {
  let out = withPlace(withoutSettled(d, p.place.id, p.one.id), p.place, p.streets);
  for (const q of p.around ?? []) out = withPlace(out, q.place, q.streets);
  return p.roads?.length ? { ...out, lines: { ...out.lines, ...Object.fromEntries(p.roads.map((l) => [l.id, l])) } } : out;
};

export const useDrawn = create<DrawnState>()((set, get) => ({
  doc: null,
  past: [],
  future: [],
  before: null,
  saved: true,
  tool: 'select',
  task: 'relief',
  panelOpen: true,
  magnet: null,
  over: null,
  look: null,
  pick: null,
  group: null,
  region: null,
  hand: {
    brushM: 1e4,
    mountainM: 1e4,
    stampM: 1e4,
    labelM: 1e4,
    slopeM: 1e4,
    rough: 0.45,
    biome: 'pine',
    density: 1,
    mountain: 'mountain',
    stamp: 'castle',
    stampGap: 1,
    stampVary: 0,
    stampTurn: 0,
    stampMirror: false,
    riverM: null,
    riverWind: 0.5,
    riverEven: false,
    slopeBoth: false,
    roadWind: 0.15,
    roadM: 6,
    roadRank: 'road',
    roadInherit: true,
    roadStraight: false,
    routeColor: '#33312e',
    borderColor: '#8c2f24',
    borderDash: 'mixed',
    borderFill: 0.09,
    fogHide: true,
    fogDense: 1,
    fogSoft: 0.6,
    eraseBiomes: true,
    eraseStamps: true,
    eraseRivers: false,
    eraseRoads: false,
    eraseLabels: false,
    look: 'land',
    placeM: 1000,
  },
  inside: null,
  offer: null,
  asking: null,
  wish: PLAIN_WISH,
  sites: null,
  sketch: null,
  trial: null,
  anew: null,
  build: {
    mode: 'houses',
    shape: { w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' },
    inHand: false,
    picked: [],
    plotShape: { w: 12, d: 24, rot: 0, use: 'garden' },
    plotInHand: false,
    plot: null,
    towers: true,
    ghost: null,
    net: null,
  },
  dialog: null,
  planet: false,
  biomeDraft: null,
  toast: null,
  busy: null,
  packs: 0,
  mpp: 1,
  viewPx: 800,
  cursor: null,
  line: null,
  frame: null,
  measure: null,
  measureDone: false,
  set: (p) => set(p),
  setHand: (p) => set((s) => ({ hand: { ...s.hand, ...p } })),
  setBuild: (p) => set((s) => ({ build: { ...s.build, ...p } })),
  setTool: (tool) => {
    // (the keys lit on a touch screen are the tool's: another tool begins with none held)
    useHeld.getState().clear();
    const s = get();
    if (s.before) s.cancel();
    // (a tool brings its task's panel, unless the open one has it too)
    const task = DRAWN_TASK_TOOLS[s.task].includes(tool) ? s.task : ((Object.keys(DRAWN_TASK_TOOLS) as DrawnTask[]).find((t) => DRAWN_TASK_TOOLS[t].includes(tool)) ?? s.task);
    if (DRAWN_TASK_TOOLS[task].includes(tool)) lastTool[task] = tool;
    // (what is picked stays so between Select and Build; what was in hand, or only looked at, is put down)
    const builds = tool === 'select' || tool === 'build';
    const build: Builder = { ...s.build, ghost: null, net: null, ...(builds ? {} : { picked: [], plot: null }), ...(tool === 'build' ? {} : { inHand: false, plotInHand: false }) };
    set({ tool, task, magnet: null, over: null, look: null, line: null, frame: null, measure: null, pick: tool === 'select' ? s.pick : null, region: tool === 'select' ? s.region : null, build, trial: null, sketch: null, sites: null, anew: null });
  },
  setTask: (task) => {
    const s = get();
    if (task === s.task) return set({ panelOpen: !s.panelOpen });
    // (as on a world's map: the tool last in hand there; one at hand everywhere, or of both tasks, stays; places are looked at with Select, a click with the place tool makes one)
    set({ task, panelOpen: true });
    const last = lastTool[task];
    if (last) return get().setTool(last);
    if (DRAWN_UNIVERSAL.includes(s.tool)) return;
    if (DRAWN_TASK_TOOLS[task].includes(s.tool)) {
      lastTool[task] = s.tool;
      return;
    }
    get().setTool(task === 'places' ? 'select' : (DRAWN_TASK_TOOLS[task][0] ?? 'select'));
    set({ task });
  },
  open: (doc) => set((s) => ({ doc, hand: { ...s.hand, ...sizesFor(doc), riverM: nearestRiverSize(riverDefault(doc)) }, past: [], future: [], before: null, saved: true, pick: null, region: null, line: null, frame: null, measure: null, inside: null, offer: null, asking: null, trial: null, sketch: null, sites: null, anew: null, build: { ...s.build, picked: [], plot: null, ghost: null, net: null } })),
  apply: (label, f, key) => {
    const { doc, past } = get();
    if (!doc) return;
    const next = f(doc);
    if (next === doc) return;
    const more = key !== undefined && past[past.length - 1]?.key === key;
    set({ doc: next, past: more ? past : [...past.slice(-PAST), { doc, label, key }], future: [], saved: false });
  },
  live: (f) => {
    const { doc, before } = get();
    if (!doc) return;
    const next = f(doc);
    if (next !== doc) set({ doc: next, before: before ?? doc });
  },
  commit: (label) => {
    const { before, doc, past } = get();
    if (!before || !doc) return;
    set({ before: null, past: [...past.slice(-PAST), { doc: before, label }], future: [], saved: false });
  },
  cancel: () => {
    const { before } = get();
    if (before) set({ doc: before, before: null });
  },
  undo: () => {
    const { doc, past, future, pick, before, build, inside } = get();
    if (before) return get().cancel();
    const last = past[past.length - 1];
    if (!doc || !last) return;
    set({ region: null, doc: last.doc, past: past.slice(0, -1), future: [...future, { doc, label: last.label }], saved: false, pick: still(last.doc, pick), build: stillBuilt(last.doc, build), trial: null, sites: null, inside: inside && last.doc.places[inside] ? inside : null });
  },
  redo: () => {
    const { doc, past, future, pick, build, inside } = get();
    const next = future[future.length - 1];
    if (!doc || !next) return;
    set({ region: null, doc: next.doc, future: future.slice(0, -1), past: [...past, { doc, label: next.label }], saved: false, pick: still(next.doc, pick), build: stillBuilt(next.doc, build), trial: null, sites: null, inside: inside && next.doc.places[inside] ? inside : null });
  },
  notify: (text, kind = 'info') => set({ toast: { id: ++notices, text, kind } }),
}));
