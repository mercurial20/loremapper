import { type Vec2 } from '../../model/types';
import { useEditor } from '../../store/editorStore';
import { landKind, type Geography, type RegionInfo } from '../../terrain/geography';
import { pickedCells } from '../../terrain/pickedCells';
import type { AreaLand } from '../../terrain/areaLand';
import { areaPickedMask } from '../../terrain/areaPicked';
import { lakeDepthAt } from '../../terrain/lakes';
import { bodyAt } from '../../terrain/smallBody';
import { areaLands } from '../areaLands';
import { editor } from '../Editor';
import { fineLand } from '../fineLand';
import { current, ensureGeography, freshGeography, regionAt } from './current';

/** The side of the square of the screen, in pixels, looked at about a point to tell what lies there: a body's grid of points at its coarsest spans it (see smallBody.ts). */
const SEEN_PX = 1284;

/** The side of the mask of a picked land over a detail area, points (a multiple of four). */
const AREA_MASK = 384;

/** Where each area draws land, on the mask's grid (1: land, 0: water, a lake's too), kept while its ground and lakes stay as they are. */
const drawnLandOf = new WeakMap<AreaLand, { key: string; land: Uint8Array }>();
function drawnLand(a: AreaLand): Uint8Array {
  const m = a.model;
  const key = `${m.revision.height}:${m.revision.lake}`;
  const kept = drawnLandOf.get(a);
  if (kept?.key === key) return kept.land;
  const land = new Uint8Array(AREA_MASK * AREA_MASK);
  const lakes = m.lake.tiles.size > 0;
  for (let j = 0; j < AREA_MASK; j++)
    for (let i = 0; i < AREA_MASK; i++) {
      const ax = ((i + 0.5) / AREA_MASK) * a.nx;
      const ay = ((j + 0.5) / AREA_MASK) * a.ny;
      if (lakes && lakeDepthAt(m, ax, ay).depth > 0) continue;
      if (m.drawnHeightAt(ax, ay) - m.seaLevel >= 0 || m.dryAt(Math.floor(ax), Math.floor(ay))) land[j * AREA_MASK + i] = 1;
    }
  drawnLandOf.set(a, { key, land });
  return land;
}

/**
 * In the detail areas shown, the picked land's (or water's) shore is lit as the area draws that
 * land: by a mask of the area's own (see terrain/areaPicked.ts), not by the world's cells, which
 * lit scraps of the shores of islets the area alone draws. `ids`: the lands (or waters) of the
 * world's cells that make the picked one up; null: nothing of the kind is picked (or a small
 * body is, which has its own mask everywhere), and the areas go by the map's mask again.
 */
function lightInAreas(g: Geography | null, land: boolean, ids: number[] | null) {
  watchAreas();
  for (const a of areaLands.shown()) {
    // (a place on the lattice is too great to be looked over whole for a mask of its own: its
    // land is lit by the world's cells' mask)
    if (!g || !ids || a.sparse) {
      areaLands.setPicked(a.id, null, AREA_MASK);
      continue;
    }
    const mine = new Set(ids.map((id) => (land ? id : -(id + 1))));
    const drawn = drawnLand(a);
    const own = land ? drawn : drawn.map((v) => 1 - v);
    // (the middles of the picked one's cells that lie in the area, on the mask's grid)
    const seeds: number[] = [];
    const r = a.rect;
    for (let y = Math.max(0, Math.floor(r.y)); y <= Math.min(g.H - 1, Math.floor(r.y + r.h)); y++)
      for (let x = Math.floor(r.x); x <= Math.floor(r.x + r.w); x++) {
        if (!mine.has(g.labels[y * g.W + (((x % g.W) + g.W) % g.W)])) continue;
        const [ax, ay] = a.toArea(x + 0.5, y + 0.5);
        const i = Math.floor((ax / a.nx) * AREA_MASK);
        const j = Math.floor((ay / a.ny) * AREA_MASK);
        if (i >= 0 && j >= 0 && i < AREA_MASK && j < AREA_MASK) seeds.push(j * AREA_MASK + i);
      }
    // (none of it in the area: nothing is lit there)
    areaLands.setPicked(a.id, areaPickedMask(AREA_MASK, own, seeds) ?? new Uint8Array(AREA_MASK * AREA_MASK), AREA_MASK);
  }
}

/** The tool that answers "what is here?": Info in the editor, a tap (Select) in the viewer. */
export const asksWhatIsHere = (st: { tool: string; readOnly: boolean }) => st.tool === 'select';

/** Show the landmass or water body under a map position in the inspector. */
export async function inspectAt(x: number, y: number) {
  const g = await ensureGeography();
  if (!g) return;
  const r = regionAt(g, x, y);
  if (!r || useEditor.getState().selection.length) return;
  select(r, x, y);
}

/** Inspect a region (from the list) and fly to it. */
export function showRegion(r: RegionInfo) {
  const g = freshGeography();
  if (!g) return;
  useEditor.getState().select([]);
  select(r, r.anchorX, r.anchorY);
  const rd = editor.renderer;
  if (!rd) return;
  const cam = rd.camera;
  const w = Math.max(8, r.x1 - r.x0);
  const h = Math.max(8, r.y1 - r.y0);
  const zoom = Math.min(cam.viewW / (w * 1.25), cam.viewH / (h * 1.25), 6);
  cam.centerOn((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, zoom);
  rd.viewChanged();
}

/** Select a region (with the others the map draws as one with it: `joined`, a cell of each), found again by a cell of its own (ax, ay). */
function select(r: RegionInfo, ax: number, ay: number, joined: RegionInfo[] = []) {
  // a lake with its own level is selected as a lake: its level and depth can be changed
  const lake: Vec2 | null = r.level !== undefined ? [Math.floor(ax), Math.floor(ay)] : null;
  const anchors = joined.map((j): [number, number] => [j.anchorX, j.anchorY]);
  useEditor.getState().set({ selection: [], inspect: { land: r.land, id: r.id, anchorX: ax, anchorY: ay, ...(anchors.length ? { joined: anchors } : {}) }, selectedLake: lake, inspectorOpen: true });
  setOutline(r, joined);
}

/** The other lands (or waters) the inspected one is drawn as one with, as the geography now has them. */
export function joinedOf(g: Geography, inspect: { land: boolean; id: number; joined?: [number, number][] }): RegionInfo[] {
  const out: RegionInfo[] = [];
  for (const [x, y] of inspect.joined ?? []) {
    const r = regionAt(g, x, y);
    if (r && r.land === inspect.land && r.id !== inspect.id && !out.includes(r)) out.push(r);
  }
  return out;
}

/**
 * Lands (or waters) the map draws as one, as one: the greatest's name and place, the area, the
 * shores and the bounds of all (the neck between them adds a little shore that is not counted).
 */
function asOne(g: Geography, main: RegionInfo, others: RegionInfo[]): RegionInfo {
  if (!others.length) return main;
  const all = [main, ...others];
  const area = all.reduce((s, r) => s + r.areaKm2, 0);
  const top = all.reduce((best, r) => (main.land ? r.extreme > best.extreme : r.extreme < best.extreme) ? r : best);
  return {
    ...main,
    kind: main.land ? landKind(area, g.mapKm2, g.mapKm2 / (g.W * g.H)) : main.kind,
    areaKm2: area,
    coastKm: all.reduce((s, r) => s + r.coastKm, 0),
    cx: all.reduce((s, r) => s + r.cx * r.areaKm2, 0) / area,
    cy: all.reduce((s, r) => s + r.cy * r.areaKm2, 0) / area,
    x0: Math.min(...all.map((r) => r.x0)),
    x1: Math.max(...all.map((r) => r.x1)),
    y0: Math.min(...all.map((r) => r.y0)),
    y1: Math.max(...all.map((r) => r.y1)),
    extreme: top.extreme,
    extremeX: top.extremeX,
    extremeY: top.extremeY,
    mean: all.reduce((s, r) => s + r.mean * r.areaKm2, 0) / area,
    outlines: all.flatMap((r) => r.outlines),
  };
}

/**
 * Select the landmass or water body at a map position (a click with Select on no object); a
 * click on the one already selected lets it go. The body is the one the screen shows there: on a
 * cape that runs out past the land's own cells, that land; on an islet or a pond the map draws
 * and none of its cells holds, the islet or the pond itself.
 */
export async function pickRegionAt(x: number, y: number) {
  const g = await ensureGeography();
  const m = editor.model;
  const rd = editor.renderer;
  if (!g || !m || !rd) return;
  const st = useEditor.getState();
  const cur = st.inspect;
  const labelAt = (px: number, py: number) => g.labels[Math.min(g.H - 1, Math.max(0, Math.floor(py))) * g.W + (((Math.floor(px) % g.W) + g.W) % g.W)];
  // (the land as the screen shows it about the point, asked of the map's own shader; followed
  // pixel by pixel, then on grids twice and four times as coarse over the same square)
  const zoom = rd.camera.zoom;
  // (close up the land is the fine tiles': data; the shader is asked only of places they do not hold)
  let drawn: Uint8Array | null = null;
  const over = (px: number, py: number) => {
    // (where a detail area is shown the land is the area's own, on its fine grid: its capes,
    // islets and ponds are there and nowhere in the world's cells)
    const area = areaLands.shownAt(px, py);
    // (a lake's water is water, though its bed stands over the sea: an island in a lake is an
    // island, and the land is not followed across the lake to the shore beyond; told as deep as it is)
    const lakes = area?.model ?? m;
    if (lakes.lake.tiles.size) {
      const wet = area ? lakeDepthAt(area.model, ...area.toArea(px, py)).depth : lakeDepthAt(m, m.geo.wrapX(px), py).depth;
      if (wet > 0) return -wet;
    }
    if (area) {
      const [ax, ay] = area.toArea(px, py);
      const h = area.model.drawnHeightAt(ax, ay) - area.model.seaLevel;
      // (dry lowland is land, though it lies under the sea's level)
      return h >= 0 || area.model.dryAt(Math.floor(ax), Math.floor(ay)) ? Math.max(h, 1e-6) : h;
    }
    const fine = fineLand.overSea(px, py);
    // (its height itself: so a small body's highest point and mean are told as they are)
    if (fine !== null) return fine >= 0 ? Math.max(fine, 1e-6) : fine;
    drawn ??= rd.drawnLand(x, y, SEEN_PX);
    const i = Math.round((px - x) * zoom) + SEEN_PX / 2;
    const j = Math.round((py - y) * zoom) + SEEN_PX / 2;
    return i >= 0 && j >= 0 && i < SEEN_PX && j < SEEN_PX && drawn[j * SEEN_PX + i] ? 1 : -1;
  };
  const found = bodyAt(over, labelAt, x, y, 1 / zoom, 4 / zoom);
  if ('small' in found) {
    const b = found.small;
    // (a click on the small one already picked lets it go)
    if (cur?.small && cur.land === b.land && x >= cur.small.x0 && x <= cur.small.x1 && y >= cur.small.y0 && y <= cur.small.y1) {
      st.deselect();
      return;
    }
    const cell = m.geo.cellAreaKm2(Math.floor(y));
    const side = Math.sqrt(cell);
    const small: RegionInfo = {
      id: -1,
      land: b.land,
      kind: b.land ? 'islet' : 'lake',
      areaKm2: b.area * cell,
      coastKm: b.shore * side,
      cx: (b.x0 + b.x1) / 2,
      cy: (b.y0 + b.y1) / 2,
      anchorX: x,
      anchorY: y,
      x0: b.x0,
      x1: b.x1,
      y0: b.y0,
      y1: b.y1,
      extreme: b.extreme,
      extremeX: b.extremeX,
      extremeY: b.extremeY,
      mean: b.mean,
      outlines: [],
    };
    st.set({ selection: [], inspect: { land: b.land, id: -1, anchorX: x, anchorY: y, small }, selectedLake: null, inspectorOpen: true });
    lit = null;
    lightInAreas(null, b.land, null);
    rd.setPicked({ own: b.own, w: b.n, h: b.n, land: b.land, span: Math.min(b.x1 - b.x0, b.y1 - b.y0), rect: b.rect });
    return;
  }
  // (the lands, or waters, of the cells the body joins; one too great to follow on the screen's
  // pixels is the nearest land's, or water's)
  const near = 'labels' in found ? found.labels : [nearestLabel(g, x, y, found.land)].filter((l): l is number => l !== null);
  const parts = near.map((l) => (l >= 0 ? g.land[l] : g.water[-l - 1])).filter((r): r is RegionInfo => !!r);
  if (!parts.length) {
    const r = regionAt(g, x, y);
    if (r) parts.push(r);
  }
  if (!parts.length) return;
  // (named and found again by the greatest of them: the first in the geography's order, which is by size)
  const r = parts.reduce((a, b) => (b.id < a.id ? b : a));
  const joined = parts.filter((p) => p !== r);
  if (cur && !cur.small && cur.land === r.land && (cur.id === r.id || joined.some((j) => j.id === cur.id))) st.deselect();
  // (its anchor is a cell of its own: the point itself, unless it lies on a cape past its cells, or on another of the parts)
  else if (regionAt(g, x, y) === r) select(r, x, y, joined);
  else select(r, r.anchorX, r.anchorY, joined);
}

/** The label of the cell of a kind (a land's, or a water's) whose middle lies nearest a point, within a few cells; null if there is none. */
function nearestLabel(g: Geography, x: number, y: number, land: boolean): number | null {
  let best: number | null = null;
  let least = Infinity;
  const ci = Math.floor(x);
  const cj = Math.floor(y);
  for (let j = Math.max(0, cj - 3); j <= Math.min(g.H - 1, cj + 3); j++)
    for (let i = ci - 3; i <= ci + 3; i++) {
      const label = g.labels[j * g.W + (((i % g.W) + g.W) % g.W)];
      const far = Math.hypot(i + 0.5 - x, j + 0.5 - y);
      if (label >= 0 === land && far < least) {
        least = far;
        best = label;
      }
    }
  return best;
}

/** Let go of the inspected landmass or water body (and anything else selected). */
export function clearInspect() {
  useEditor.getState().deselect();
  setOutline(null);
}

/**
 * Show a region's shoreline on the map (the world ocean's would trace every coast, so it has none).
 * The map lights the shore itself, where it draws it: the region is told to it cell by cell, and
 * the lit line then lies on the drawn shore at every zoom, round an islet of a cell as round a
 * continent.
 */
export function setOutline(r: RegionInfo | null, joined: RegionInfo[] = []) {
  const g = current?.geo;
  // a lake glows along its own shore instead (the map draws it)
  const shown = r && g && !(r.kind === 'ocean' && !r.land) && r.level === undefined ? asOne(g, r, joined) : null;
  if (!shown || !g) {
    lit = null;
    lightInAreas(null, false, null);
    editor.renderer?.setPicked(null);
  } else {
    const ids = [shown.id, ...joined.map((j) => j.id)];
    lit = { land: shown.land, ids };
    editor.renderer?.setPicked({ own: pickedCells(g, shown.land, ids, !!editor.model?.height.wrap), w: g.W, h: g.H, land: shown.land, span: Math.min(shown.x1 - shown.x0, shown.y1 - shown.y0) + 1 });
    lightInAreas(g, shown.land, ids);
  }
  editor.requestRender();
}

/** The land (or water) lit now, by the lands of the world's cells that make it up; null: none, or a small body. */
let lit: { land: boolean; ids: number[] } | null = null;
let relight = 0;
let watching = false;
/** An area is shown or shown no more, or its land was sculpted: its own mask is made again, once the brush rests. (Asked for at the first pick, not when this file is read: the areas' own file reads others that read this one.) */
function watchAreas() {
  if (watching) return;
  watching = true;
  areaLands.onShown(() => {
    if (!lit) return;
    clearTimeout(relight);
    relight = window.setTimeout(() => {
      const g = freshGeography();
      if (lit && g) lightInAreas(g, lit.land, lit.ids);
    }, 300);
  });
}

/** The landmass / water body shown in the inspector, if any (React hook). */
export function useInspectedRegion(): RegionInfo | null {
  const inspect = useEditor((s) => s.inspect);
  const geography = useEditor((s) => s.geography);
  if (!inspect || !geography) return null;
  if (inspect.small) return inspect.small;
  const r = (inspect.land ? geography.land[inspect.id] : geography.water[inspect.id]) ?? null;
  const g = freshGeography();
  return r && g && inspect.joined ? asOne(g, r, joinedOf(g, inspect)) : r;
}

// selecting something else (or anything that clears `inspect`) removes the outline
useEditor.subscribe((s, prev) => {
  if (!s.inspect && prev.inspect) setOutline(null);
  if (asksWhatIsHere(s) && s.tool !== prev.tool && editor.model) void ensureGeography();
});
