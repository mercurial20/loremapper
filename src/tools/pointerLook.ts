import { assetLibrary } from '../assets/library';
import { formatLength } from '../core/units';
import { editor } from '../editor/Editor';
import { areaLands } from '../editor/areaLands';
import { drawnOverSea, dryLowlandAt } from '../editor/drawnGround';
import { mapSpan } from '../model/names';
import { hexToNumber, STYLE_PRESETS } from '../render/styles';
import { brushGroupOf, useEditor } from '../store/editorStore';
import type { ToolId } from '../store/tools';
import { lakeDepthAt } from '../terrain/lakes';
import type { TerrainModel } from '../terrain/TerrainModel';
import type { AreaTool } from './areaTool';
import { fogOp } from './brushTool';
import type { Session } from './session';

const BRUSH_COLORS: Partial<Record<ToolId, number>> = {
  raise: 0xffffff,
  lower: 0x8fd6ff,
  smooth: 0xc9f5a6,
  flatten: 0xf6d77c,
  ridge: 0xffb27a,
  erase: 0xff8a8a,
  river: 0x7fd3ff,
};

/** What lies under the pointer is told no oftener than this, ms. */
const CURSOR_EVERY_MS = 80;

/** The level of the lake at a point, where the map shows its water (inside a detail area that is shown: as the area's own grid has it). */
function lakeLevelAt(m: TerrainModel, x: number, y: number): number | null {
  if (y < 0 || y >= m.H) return null;
  const area = areaLands.shownAt(x, y);
  if (area) {
    const [ax, ay] = area.toArea(x, y);
    const { depth, level } = lakeDepthAt(area.model, ax, ay);
    return depth > 0 ? level : null;
  }
  const { depth, level } = lakeDepthAt(m, m.geo.wrapX(x), y);
  return depth > 0 ? level : null;
}

/** How the pointer looks over the map: its cursor, the brush's ring, a symbol about to be placed, and what the status bar says is under it. */
export function pointerLook(s: Session, area: AreaTool) {
  let cursorRaf = 0;
  let cursorWait = 0;
  let cursorAt = 0;

  function updateCursorStyle() {
    if (!s.canvas) return;
    const tool = s.tool;
    let c = 'crosshair';
    if (useEditor.getState().referenceEdit) c = 'move';
    else if (tool === 'pan') c = s.drag?.kind === 'pan' ? 'grabbing' : 'grab';
    else if (tool === 'select') c = s.handleCursor ?? 'default';
    else if (brushGroupOf(tool)) c = 'none';
    else if (tool === 'label') c = 'text';
    else if (tool === 'area') c = area.cursor(s.pointer.x, s.pointer.y);
    s.canvas.style.cursor = c;
  }

  function updateBrushCursor() {
    if (!editor.layers) return;
    const st = useEditor.getState();
    const tool = s.tool;
    const g = brushGroupOf(tool);
    if (!g || !s.pointer.inside) {
      s.overlay().set({ brush: null });
    } else {
      let color = BRUSH_COLORS[tool] ?? 0xffffff;
      if (tool === 'paint') color = hexToNumber(STYLE_PRESETS.atlas.biomes[st.biome] ?? '#ffffff');
      if (tool === 'fog') color = fogOp(s) === 'fogHide' ? 0xd8ccff : 0xfff2a8;
      if ((tool === 'raise' || tool === 'lower') && (s.shift || s.alt)) color = tool === 'raise' ? 0x8fd6ff : 0xffffff;
      const b = st.brushes[g];
      s.overlay().set({ brush: { x: s.pointer.x, y: s.pointer.y, radiusKm: b.radiusKm, falloff: b.falloff, color, label: formatLength(b.radiusKm, st.units) } });
    }
    updateStampPreview();
    editor.requestRender();
  }

  function updateStampPreview() {
    const st = useEditor.getState();
    if (s.tool !== 'object' || !st.assetId || !s.pointer.inside) {
      s.overlay().set({ stampPreview: null });
      return;
    }
    const info = assetLibrary.get(st.assetId);
    const w = st.stamp.share * mapSpan(editor.model!.W, editor.model!.H);
    s.overlay().set({ stampPreview: { x: s.pointer.x, y: s.pointer.y, w, h: w * (info?.aspect ?? 1), rotation: 0 } });
  }

  /**
   * What lies under the pointer, for the status bar: told a dozen times a second while the
   * pointer moves, and once more where it comes to rest. (The height is asked of the picture
   * itself, which holds the graphics card up each time, and the bars are laid out anew: at
   * every move of the mouse that was a part of every frame.)
   */
  function updateCursorInfo() {
    if (cursorRaf || cursorWait) return;
    const wait = CURSOR_EVERY_MS - (performance.now() - cursorAt);
    if (wait > 0) {
      cursorWait = window.setTimeout(() => {
        cursorWait = 0;
        updateCursorInfo();
      }, wait);
      return;
    }
    cursorRaf = requestAnimationFrame(() => {
      cursorRaf = 0;
      cursorAt = performance.now();
      const m = editor.model;
      if (!m || !s.pointer.inside) {
        useEditor.getState().set({ cursor: null });
        return;
      }
      const { x, y } = s.pointer;
      if (y < 0 || y > m.H) {
        useEditor.getState().set({ cursor: null });
        return;
      }
      useEditor.getState().set({
        cursor: {
          x: m.geo.wrapX(x),
          y,
          lat: m.geo.lat(y),
          lon: m.geo.lon(x),
          // (what the map draws there, a detail area's own land in an area; the cells' own height where it cannot be asked)
          elevation: (editor.projView ? null : drawnOverSea(x, y)) ?? m.heightAt(x, y) - m.seaLevel,
          dry: dryLowlandAt(x, y),
          biome: m.biomeAt(x, y),
          fog: m.fogAt(x, y),
          lake: lakeLevelAt(m, x, y),
        },
      });
    });
  }

  return { updateCursorStyle, updateBrushCursor, updateStampPreview, updateCursorInfo };
}

export type PointerLook = ReturnType<typeof pointerLook>;
