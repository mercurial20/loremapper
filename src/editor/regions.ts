import { t } from '../i18n';
import { history } from '../model/history';
import { traceRegions, type TraceGrid, type TracedRegion } from '../model/regionTrace';
import type { MapDocument, PathFeature, Territory, Vec2 } from '../model/types';
import { sampleSpline } from '../model/curves';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { drawnRows } from '../terrain/drawnHeight';
import type { TerrainModel } from '../terrain/TerrainModel';
import { editor } from './Editor';

/** Realms filled between borders: the land as a grid, the borders as lines, and the tracing kept in step with them. */

/**
 * The land grid has at most this many cells: a map of up to 4096 × 4096 cells is read cell for
 * cell, so an island of a single cell is found and has its own shore; a larger one at every 2nd,
 * 3rd… cell.
 */
const MAX_CELLS = 17_000_000;

let landOf: { model: TerrainModel; rev: number; sea: number; grid: TraceGrid } | null = null;

function landGrid(model: TerrainModel): TraceGrid {
  const rev = model.revision.height;
  if (landOf && landOf.model === model && landOf.rev === rev && landOf.sea === model.seaLevel) return landOf.grid;
  const step = Math.max(1, Math.ceil(Math.sqrt((model.W * model.H) / MAX_CELLS)));
  const w = Math.ceil(model.W / step);
  const h = Math.ceil(model.H / step);
  const land = new Uint8Array(w * h);
  const sea = model.seaLevel;
  // The land is the land the map draws: the ground as its shader smooths it (see drawnHeight.ts),
  // not the cells' own heights, whose shore lies up to half a cell off the one on the screen.
  if (step === 1)
    drawnRows(w, h, model.height.wrap, (y, into) => model.height.row(y, into), (y, row) => {
      // (dry lowland is land, though it lies under the sea's level)
      for (let x = 0; x < w; x++) if (row[x] >= sea || model.dryAt(x, y)) land[y * w + x] = 1;
    });
  else
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) if (model.drawnHeightAt((x + 0.5) * step, (y + 0.5) * step) >= sea || model.dryAt(Math.floor((x + 0.5) * step), Math.floor((y + 0.5) * step))) land[y * w + x] = 1;
  // (an outline's shore: where that ground comes down to the sea)
  const grid: TraceGrid = { w, h, step, land, level: (x, y) => model.drawnHeightAt(x, y) - sea };
  landOf = { model, rev, sea, grid };
  return grid;
}

const borders = (paths: MapDocument['paths']): PathFeature[] => Object.values(paths).filter((p) => p.kind === 'border' && !p.hidden && p.points.length >= 2);
const borderLines = (paths: MapDocument['paths']): Vec2[][] => borders(paths).map((p) => sampleSpline(p.points, 1, false, 2));

/** The region around a point: the land as far as the borders and the shore. Null in the sea. */
export function regionAt(x: number, y: number): TracedRegion | null {
  const model = editor.model;
  if (!model) return null;
  return traceRegions(landGrid(model), borderLines(useDoc.getState().doc.paths), [[x, y]])[0];
}

/** The region to fill around a point, and the territory already filled there, if any. */
export function fillAt(x: number, y: number): { region: TracedRegion | null; taken: Territory | null } {
  const model = editor.model;
  if (!model) return { region: null, taken: null };
  const doc = useDoc.getState().doc;
  const seeded = Object.values(doc.territories).filter((t) => t.seed && !t.hidden);
  const regions = traceRegions(landGrid(model), borderLines(doc.paths), [...seeded.map((t) => t.seed!), [x, y]]);
  const region = regions[seeded.length];
  return { region, taken: region && region.first < seeded.length ? seeded[region.first] : null };
}

const samePoints = (a: Vec2[], b: Vec2[]) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);

/**
 * The outlines of every territory filled between borders, traced again. Returns the territories
 * to store, or null when nothing changed. Where a border is open and two realms have run
 * together, both are left as they were and named in `open`.
 */
export function retraced(doc: MapDocument, model: TerrainModel): { territories: MapDocument['territories'] | null; open: string[] } {
  const seeded = Object.values(doc.territories).filter((x): x is Territory & { seed: Vec2 } => !!x.seed);
  if (!seeded.length) return { territories: null, open: [] };
  const regions = traceRegions(landGrid(model), borderLines(doc.paths), seeded.map((x) => x.seed));
  const realm = (x: Territory) => x.realm ?? x.id;
  // territories that came out as one region: an open border between them
  const merged = new Set<number>();
  regions.forEach((r, i) => {
    if (r && r.first !== i) merged.add(i).add(r.first);
  });
  const open = new Set<string>();
  let out: MapDocument['territories'] | null = null;
  seeded.forEach((terr, i) => {
    const r = regions[i];
    if (!r || r.points.length < 3) return;
    if (merged.has(i)) {
      // (pieces of one realm lying in one region are a mistake of another kind: left alone as well)
      if (seeded.some((o, j) => j !== i && merged.has(j) && (regions[j]!.first === r.first || j === r.first) && realm(o) !== realm(terr))) open.add(terr.name);
      return;
    }
    if (samePoints(r.points, terr.points)) return;
    out ??= { ...doc.territories };
    out[terr.id] = { ...terr, points: r.points };
  });
  return { territories: out, open: [...open] };
}

let timer: ReturnType<typeof setTimeout> | null = null;
let warned = '';

/** Trace again now; the change joins the last step of the history, so one undo takes back the border and its realms together. */
export function retraceNow() {
  const model = editor.model;
  if (!model || useEditor.getState().readOnly) return;
  const { territories, open } = retraced(useDoc.getState().doc, model);
  if (territories) {
    useDoc.getState().amend(() => ({ territories }));
    history.refreshTop();
  }
  const msg = open.join(', ');
  if (msg && msg !== warned) useEditor.getState().notify(t('A border is open: {names} would run together. They are left as they were until it is closed.', { names: msg }));
  warned = msg;
}

/** Keep traced realms in step with their borders: a little after a border changes they are traced again. */
export function watchBorders(): () => void {
  let prev = useDoc.getState().doc.paths;
  return useDoc.subscribe((s) => {
    const paths = s.doc.paths;
    if (paths === prev) return;
    const before = prev;
    prev = paths;
    const a = borders(before);
    const b = borders(paths);
    if (a.length === b.length && a.every((p, i) => p === b[i] || (p.points === b[i].points && p.id === b[i].id))) return;
    if (!Object.values(s.doc.territories).some((x) => x.seed)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      retraceNow();
    }, 250);
  });
}
