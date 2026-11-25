import { type Vec2 } from '../../model/types';
import { useEditor } from '../../store/editorStore';
import type { RegionInfo } from '../../terrain/geography';
import { drawnShore } from '../../terrain/drawnShore';
import { pickedCells } from '../../terrain/pickedCells';
import { bodyAt } from '../../terrain/smallBody';
import { editor } from '../Editor';
import { current, ensureGeography, freshGeography, regionAt } from './current';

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

function select(r: RegionInfo, ax: number, ay: number) {
  // a lake with its own level is selected as a lake: its level and depth can be changed
  const lake: Vec2 | null = r.level !== undefined ? [Math.floor(ax), Math.floor(ay)] : null;
  useEditor.getState().set({ selection: [], inspect: { land: r.land, id: r.id, anchorX: ax, anchorY: ay }, selectedLake: lake, inspectorOpen: true });
  setOutline(r);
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
  const zoom = rd.camera.zoom;
  const over = drawnShore((i, j) => m.height.get(i, j), m.W, m.seaLevel, rd.styleValues.uSeed as number, zoom);
  // (followed on a grid of a pixel or two, then coarser ones, up to an eighth of a cell)
  const found = bodyAt(over, labelAt, x, y, 1.5 / zoom, Math.max(1.5 / zoom, 0.125));
  if (found && 'small' in found) {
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
    rd.setPicked({ own: b.own, w: b.n, h: b.n, land: b.land, span: Math.min(b.x1 - b.x0, b.y1 - b.y0), rect: b.rect });
    return;
  }
  const r = found ? (found.label >= 0 ? g.land[found.label] : g.water[-found.label - 1]) : regionAt(g, x, y);
  if (!r) return;
  if (cur && !cur.small && cur.land === r.land && cur.id === r.id) st.deselect();
  // (its anchor is a cell of its own: the point itself, unless it lies on a cape past its cells)
  else if (regionAt(g, x, y) === r) select(r, x, y);
  else select(r, r.anchorX, r.anchorY);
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
export function setOutline(r: RegionInfo | null) {
  const g = current?.geo;
  // a lake glows along its own shore instead (the map draws it)
  const shown = r && g && !(r.kind === 'ocean' && !r.land) && r.level === undefined ? r : null;
  if (!shown || !g) editor.renderer?.setPicked(null);
  else editor.renderer?.setPicked({ own: pickedCells(g, shown.land, shown.id, !!editor.model?.height.wrap), w: g.W, h: g.H, land: shown.land, span: Math.min(shown.x1 - shown.x0, shown.y1 - shown.y0) + 1 });
  editor.requestRender();
}

/** The landmass / water body shown in the inspector, if any (React hook). */
export function useInspectedRegion(): RegionInfo | null {
  const inspect = useEditor((s) => s.inspect);
  const geography = useEditor((s) => s.geography);
  if (!inspect || !geography) return null;
  if (inspect.small) return inspect.small;
  return (inspect.land ? geography.land[inspect.id] : geography.water[inspect.id]) ?? null;
}

// selecting something else (or anything that clears `inspect`) removes the outline
useEditor.subscribe((s, prev) => {
  if (!s.inspect && prev.inspect) setOutline(null);
  if (asksWhatIsHere(s) && s.tool !== prev.tool && editor.model) void ensureGeography();
});
