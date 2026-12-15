import { create } from 'zustand';
import type { Building, BuildingShape } from '../model/buildings';
import { withPlace } from '../model/drawn/places';
import { PLAIN_WISH, type Box, type DrawnBiome, type DrawnDoc, type DrawnLine, type DrawnPlace, type LabelLook, type PlaceWish, type Pt } from '../model/drawn/types';
import type { Plot } from '../model/plots';
import type { DrawKind, Territory } from '../model/territory';

/*
 * What the drawn maps' editor holds: the map, its past, and the hand: the tool, what is picked,
 * the settings of the brushes. A map is never changed in place: every step replaces it, and the
 * one before is kept, which is all there is to undo.
 */

export type DrawnTool = 'select' | 'pan' | 'erase' | 'measure' | 'land' | 'water' | 'mountains' | 'river' | 'biome' | 'road' | 'border' | 'place' | 'build' | 'stamp' | 'label';
export type DrawnTask = 'land' | 'water' | 'biomes' | 'realms' | 'places' | 'drawings' | 'names' | 'show';
export type PickKind = 'stamp' | 'line' | 'label' | 'place';
export interface Pick {
  kind: PickKind;
  id: string;
}

/** The tools of each task, the first of them taken up with it. */
export const DRAWN_TASK_TOOLS: Record<DrawnTask, DrawnTool[]> = {
  land: ['land', 'water', 'mountains'],
  water: ['river', 'water'],
  biomes: ['biome'],
  realms: ['border', 'road'],
  places: ['place', 'build', 'road'],
  drawings: ['stamp'],
  names: ['label'],
  show: [],
};

export type DrawnDialog = 'maps' | 'new' | 'export' | 'biome' | 'shortcuts' | null;

/** The settings of the hand. Sizes are told on the screen, css pixels: the same brush draws a continent from afar and a yard close up. */
export interface Hand {
  brushPx: number;
  rough: number;
  biome: string | null;
  density: number;
  mountain: string;
  mountainPx: number;
  stamp: string;
  stampPx: number;
  /** Stamps stand apart by so many of their own breadths when the pointer is drawn along. */
  stampGap: number;
  riverPx: number;
  riverWind: number;
  riverEven: boolean;
  roadWind: number;
  /** A road's breadth, metres. */
  roadM: number;
  borderColor: string;
  eraseBiomes: boolean;
  eraseStamps: boolean;
  look: LabelLook;
  labelPx: number;
}

interface Step {
  doc: DrawnDoc;
  label: string;
  /** Changes of the same key in a row are one step: a slider's, a drag's, the arrow keys'. */
  key?: string;
}

/** A settlement laid out but not built yet: it is seen on the map, and is not in it. */
export interface Plan {
  place: DrawnPlace;
  streets: DrawnLine[];
}
/** The plans looked through for one settlement, and which of them is shown. */
export interface Trial {
  plans: Plan[];
  at: number;
  /** It stands on the map already, and is being laid out anew. */
  anew: boolean;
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
  /** Houses are drawn to roads and to their neighbours. */
  snap: boolean;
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
  pick: Pick | null;
  hand: Hand;
  /** What the next settlement is asked to be. */
  wish: PlaceWish;
  /** The Place tool: a settlement is laid out about a click, or on ground drawn for it. */
  sketch: Sketch | null;
  trial: Trial | null;
  build: Builder;
  dialog: DrawnDialog;
  /** The biome being made or changed in its dialog. */
  biomeDraft: DrawnBiome | null;
  toast: { id: number; text: string; kind: 'info' | 'error' } | null;
  busy: string | null;
  /** The pack of drawings is loaded; it grows when the user brings a picture. */
  packs: number;
  mpp: number;
  cursor: Pt | null;
  /** The points of the line being drawn, and the frame of the place being drawn. */
  line: Pt[] | null;
  frame: Box | null;
  measure: Pt[] | null;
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

const shownOf = new WeakMap<Trial, { doc: DrawnDoc; with: DrawnDoc }>();
/** The map as it is shown: with the plan that is being looked at in it. */
export function shownDoc(s: { doc: DrawnDoc | null; trial: Trial | null }): DrawnDoc | null {
  const { doc, trial } = s;
  const plan = trial?.plans[trial.at];
  if (!doc || !plan) return doc;
  let had = shownOf.get(trial);
  if (!had || had.doc !== doc) shownOf.set(trial, (had = { doc, with: withPlace(doc, plan.place, plan.streets) }));
  return had.with;
}

export const useDrawn = create<DrawnState>()((set, get) => ({
  doc: null,
  past: [],
  future: [],
  before: null,
  saved: true,
  tool: 'land',
  task: 'land',
  panelOpen: true,
  pick: null,
  hand: {
    brushPx: 44,
    rough: 0.45,
    biome: 'pine',
    density: 1,
    mountain: 'mountain',
    mountainPx: 70,
    stamp: 'castle',
    stampPx: 64,
    stampGap: 1,
    riverPx: 5,
    riverWind: 0.5,
    riverEven: false,
    roadWind: 0.15,
    roadM: 6,
    borderColor: '#8c2f24',
    eraseBiomes: true,
    eraseStamps: true,
    look: 'land',
    labelPx: 30,
  },
  wish: PLAIN_WISH,
  sketch: null,
  trial: null,
  build: {
    mode: 'houses',
    shape: { w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' },
    inHand: false,
    picked: [],
    plotShape: { w: 12, d: 24, rot: 0, use: 'garden' },
    plotInHand: false,
    plot: null,
    towers: true,
    snap: true,
    ghost: null,
    net: null,
  },
  dialog: null,
  biomeDraft: null,
  toast: null,
  busy: null,
  packs: 0,
  mpp: 1,
  cursor: null,
  line: null,
  frame: null,
  measure: null,
  set: (p) => set(p),
  setHand: (p) => set((s) => ({ hand: { ...s.hand, ...p } })),
  setBuild: (p) => set((s) => ({ build: { ...s.build, ...p } })),
  setTool: (tool) => {
    const s = get();
    if (s.before) s.cancel();
    // (a tool brings its task's panel, unless the open one has it too)
    const task = DRAWN_TASK_TOOLS[s.task].includes(tool) ? s.task : ((Object.keys(DRAWN_TASK_TOOLS) as DrawnTask[]).find((t) => DRAWN_TASK_TOOLS[t].includes(tool)) ?? s.task);
    // (what is picked stays so between Select and Build; what was in hand, or only looked at, is put down)
    const builds = tool === 'select' || tool === 'build';
    const build: Builder = { ...s.build, ghost: null, net: null, ...(builds ? {} : { picked: [], plot: null }), ...(tool === 'build' ? {} : { inHand: false, plotInHand: false }) };
    set({ tool, task, line: null, frame: null, measure: null, pick: tool === 'select' ? s.pick : null, build, ...(tool === 'place' ? {} : { trial: null, sketch: null }) });
  },
  setTask: (task) => {
    const s = get();
    if (task === s.task) return set({ panelOpen: !s.panelOpen });
    set({ task, panelOpen: true });
    const first = DRAWN_TASK_TOOLS[task][0];
    if (first) get().setTool(first);
    else get().setTool('select');
    set({ task });
  },
  open: (doc) => set((s) => ({ doc, past: [], future: [], before: null, saved: true, pick: null, line: null, frame: null, measure: null, trial: null, sketch: null, build: { ...s.build, picked: [], plot: null, ghost: null, net: null } })),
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
    const { doc, past, future, pick, before, build } = get();
    if (before) return get().cancel();
    const last = past[past.length - 1];
    if (!doc || !last) return;
    set({ doc: last.doc, past: past.slice(0, -1), future: [...future, { doc, label: last.label }], saved: false, pick: still(last.doc, pick), build: stillBuilt(last.doc, build), trial: null });
  },
  redo: () => {
    const { doc, past, future, pick, build } = get();
    const next = future[future.length - 1];
    if (!doc || !next) return;
    set({ doc: next.doc, future: future.slice(0, -1), past: [...past, { doc, label: next.label }], saved: false, pick: still(next.doc, pick), build: stillBuilt(next.doc, build), trial: null });
  },
  notify: (text, kind = 'info') => set({ toast: { id: ++notices, text, kind } }),
}));
