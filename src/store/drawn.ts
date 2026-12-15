import { create } from 'zustand';
import type { Box, DrawnBiome, DrawnDoc, LabelLook, Pt } from '../model/drawn/types';
import type { SettlementKind } from '../model/steads';
import type { Culture } from '../model/styles';

/*
 * What the drawn maps' editor holds: the map, its past, and the hand: the tool, what is picked,
 * the settings of the brushes. A map is never changed in place: every step replaces it, and the
 * one before is kept, which is all there is to undo.
 */

export type DrawnTool = 'select' | 'pan' | 'erase' | 'measure' | 'land' | 'water' | 'mountains' | 'river' | 'biome' | 'road' | 'border' | 'place' | 'stamp' | 'label';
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
  places: ['place', 'road'],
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
  borderColor: string;
  eraseBiomes: boolean;
  eraseStamps: boolean;
  look: LabelLook;
  labelPx: number;
  place: SettlementKind;
  placeSize: 'town' | 'city' | 'metropolis';
  culture: Culture;
}

interface Step {
  doc: DrawnDoc;
  label: string;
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
  apply(label: string, f: (d: DrawnDoc) => DrawnDoc): void;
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
    borderColor: '#8c2f24',
    eraseBiomes: true,
    eraseStamps: true,
    look: 'land',
    labelPx: 30,
    place: 'town',
    placeSize: 'town',
    culture: 'west',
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
  setTool: (tool) => {
    const s = get();
    if (s.before) s.cancel();
    // (a tool brings its task's panel, unless the open one has it too)
    const task = DRAWN_TASK_TOOLS[s.task].includes(tool) ? s.task : ((Object.keys(DRAWN_TASK_TOOLS) as DrawnTask[]).find((t) => DRAWN_TASK_TOOLS[t].includes(tool)) ?? s.task);
    set({ tool, task, line: null, frame: null, measure: null, pick: tool === 'select' ? s.pick : null });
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
  open: (doc) => set({ doc, past: [], future: [], before: null, saved: true, pick: null, line: null, frame: null, measure: null }),
  apply: (label, f) => {
    const { doc, past } = get();
    if (!doc) return;
    const next = f(doc);
    if (next === doc) return;
    set({ doc: next, past: [...past.slice(-PAST), { doc, label }], future: [], saved: false });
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
    const { doc, past, future, pick, before } = get();
    if (before) return get().cancel();
    const last = past[past.length - 1];
    if (!doc || !last) return;
    set({ doc: last.doc, past: past.slice(0, -1), future: [...future, { doc, label: last.label }], saved: false, pick: still(last.doc, pick) });
  },
  redo: () => {
    const { doc, past, future, pick } = get();
    const next = future[future.length - 1];
    if (!doc || !next) return;
    set({ doc: next.doc, future: future.slice(0, -1), past: [...past, { doc, label: next.label }], saved: false, pick: still(next.doc, pick) });
  },
  notify: (text, kind = 'info') => set({ toast: { id: ++notices, text, kind } }),
}));
