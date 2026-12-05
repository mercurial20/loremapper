import { areaLakeAt, commitInArea, lakeClickInArea, selectAreaLake } from '../editor/areaLakes';
import { areaLands } from '../editor/areaLands';
import { editor } from '../editor/Editor';
import { selectLake } from '../editor/lakes';
import { pushTileChange, pushTileChanges } from '../editor/rasterHistory';
import type { Vec2 } from '../model/types';
import { useEditor } from '../store/editorStore';
import type { AreaLand } from '../terrain/areaLand';
import type { Stroke } from '../terrain/brushes';
import { clearLake, fillBasin, lakeAt, paintLake, setLake, touchingLakes } from '../terrain/lakes';
import { t } from '../i18n';

/** The Lake tool: a click fills a hollow or picks a lake, a painted shape becomes one; inverted, water is taken away. */
export function lakeTool() {
  /**
   * Lake tool, a click: on a lake, selects it (its level and figures show in the panel); elsewhere
   * water fills the hollow under the cursor up to where it would spill. Inverted, the lake there drains.
   */
  function lakeClick(x: number, y: number, remove: boolean) {
    const model = editor.model!;
    const st = useEditor.getState();
    // (inside a detail area the water fills hollows of the area's own ground, and the lake is the
    // area's; so too where a place on the lattice shows its own land at the click, entered or not:
    // the ground seen there is the place's)
    const land = areaLands.inside ?? areaLands.placeShownAt(x, y);
    if (land && land.holds(x, y) && lakeClickInArea(land, x, y, remove)) return;
    const wx = model.geo.wrapX(x);
    const at: Vec2 = [Math.floor(wx), Math.floor(y)];
    const here = lakeAt(model, wx, y);
    if (remove) {
      const change = here.length ? clearLake(model, here) : null;
      if (change) pushTileChange(change, t('Remove a lake'), model);
      selectLake(null);
      return;
    }
    if (here.length) {
      selectLake(at);
      return;
    }
    if (st.lakeMode === 'paint') {
      selectLake(null);
      return;
    }
    const basin = fillBasin(model, wx, y);
    if ('reason' in basin) {
      st.notify(basin.reason === 'too-big' ? t('This hollow is too large to fill.') : t('No hollow here: water would run off downhill. Click lower, in a dip, or paint a lake.'));
      return;
    }
    // a lake already in the hollow (or touching it) joins the new one
    const joined = touchingLakes(model, basin.cells);
    const change = setLake(model, [...basin.cells, ...joined.cells], Math.max(basin.level, joined.level));
    if (change) pushTileChange(change, t('Fill a lake'), model);
    const k = basin.cells[0];
    selectLake([k % model.W, (k / model.W) | 0]);
  }

  /**
   * A stroke of the water brush let go while the Lake tool is in hand (`land`: it was painted
   * inside a detail area, on the area's grid: `last` and `start` are then in its cells).
   */
  function strokeReleased(d: { stroke: Stroke; last: Vec2; start?: Vec2; lakeErase?: boolean; land?: AreaLand }) {
    const model = d.land?.model ?? editor.model!;
    // a click on a lake (no drag) selects it
    const click = d.start && Math.hypot(d.last[0] - d.start[0], d.last[1] - d.start[1]) < 1;
    if (click && !d.lakeErase && lakeAt(model, model.geo.wrapX(d.start![0]), d.start![1]).length) {
      const change = d.stroke.finish();
      if (change) model.applyTiles(change, 'before');
      if (!d.land) selectLake([Math.floor(model.geo.wrapX(d.start![0])), Math.floor(d.start![1])]);
      else {
        // (in an area: a lake made in it, or the world's lake that reaches into it there)
        const [wx, wy] = d.land.toWorld(d.start![0], d.start![1]);
        const own = areaLakeAt(wx, wy);
        if (own) selectAreaLake(own);
        else selectLake([Math.floor(editor.model!.geo.wrapX(wx)), Math.floor(wy)]);
      }
    } else endLakeStroke(d.stroke, !!d.lakeErase, d.land);
  }

  /** Lake tool, painting: the painted shape becomes a lake whose shore runs along it (or, inverted, loses its water). */
  function endLakeStroke(stroke: Stroke, remove: boolean, land?: AreaLand) {
    const change = stroke.finish();
    if (!change) return;
    const model = land?.model ?? editor.model!;
    // the painted water was only the shape: take it back off the water layer
    const wg = model.water;
    const D = wg.TS / model.TS;
    // how much of each terrain cell this stroke painted, 0 … 1
    const cover = new Map<number, number>();
    for (const [k, tile] of change.after) {
      if (!tile) continue;
      const before = change.before.get(k);
      const tx = k % wg.NX;
      const ty = Math.floor(k / wg.NX);
      for (let y = 0; y < model.TS; y++)
        for (let x = 0; x < model.TS; x++) {
          let sum = 0;
          for (let j = 0; j < D; j++)
            for (let i = 0; i < D; i++) {
              const li = (y * D + j) * wg.TS + x * D + i;
              sum += Math.max(0, tile[li] - (before ? before[li] : 0));
            }
          const c = sum / (D * D * 255);
          const wy = ty * model.TS + y;
          const wx = tx * model.TS + x;
          if (c > 0.01 && wy < model.H && wx < model.W) cover.set(wy * model.W + wx, Math.min(1, c));
        }
    }
    model.applyTiles(change, 'before');
    if (!cover.size) return;
    if (remove) {
      const cells = [...cover].filter(([, c]) => c >= 0.5).map(([k]) => k);
      const c = clearLake(model, cells);
      if (land) commitInArea(land, [c], t('Remove a lake'));
      else if (c) pushTileChange(c, t('Remove a lake'), model);
      return;
    }
    const { changes, cells } = paintLake(model, cover, useEditor.getState().lakeDepth);
    if (land) {
      // (painted in a detail area: the bed is cut in the area's ground, the lake is the area's own)
      commitInArea(land, changes, t('Paint a lake'));
      if (cells.length) selectAreaLake({ land, cell: [cells[0] % model.W, (cells[0] / model.W) | 0] });
      return;
    }
    if (changes.length) pushTileChanges(changes, t('Paint a lake'), model);
    if (cells.length) selectLake([cells[0] % model.W, (cells[0] / model.W) | 0]);
  }

  return { lakeClick, strokeReleased };
}

export type LakeTool = ReturnType<typeof lakeTool>;
