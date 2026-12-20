import { formatLength } from '../core/units';
import { editor } from '../editor/Editor';
import type { Vec2 } from '../model/types';
import { useEditor } from '../store/editorStore';
import { nearX } from './hitTest';
import type { Session } from './session';
import { t } from '../i18n';

/** The Measure tool: clicks lay a line over the map, and its lengths are written along it. */
export function measureTool(s: Session) {
  let measure: Vec2[] = [];
  let measureDone = false;

  /** Whether a distance is being measured is told to the page (it offers the keys as buttons where there is no keyboard). */
  function told() {
    const st = useEditor.getState();
    const now = measure.length ? 'measure' : st.drafting === 'measure' ? null : st.drafting;
    if (st.drafting !== now) st.set({ drafting: now });
  }

  function measureClick(x: number, y: number) {
    if (measureDone) {
      measure = [];
      measureDone = false;
    }
    const geo = editor.model!.geo;
    measure.push(measure.length ? [nearX(geo, measure[measure.length - 1][0], x), y] : [x, y]);
    showMeasure(null);
  }

  /** The measuring is over (Enter, a double click): the line stays as it is. */
  function finish() {
    measureDone = true;
    showMeasure(null);
  }

  /** The free pointer: while measuring, the line runs on to it. */
  function hover(x: number, y: number) {
    if (s.tool === 'measure' && measure.length && !measureDone) showMeasure([x, y]);
  }

  /** Re-label the measurement (e.g. after the display units changed). */
  function refreshMeasure() {
    if (measure.length && editor.model) showMeasure(null);
  }

  function showMeasure(cursor: Vec2 | null) {
    const geo = editor.model!.geo;
    const pts = cursor && measure.length ? [...measure, [nearX(geo, measure[measure.length - 1][0], cursor[0]), cursor[1]] as Vec2] : measure;
    const arcs: Vec2[][] = [];
    const labels: { x: number; y: number; text: string }[] = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const km = geo.distanceKm(ax, ay, bx, by);
      total += km;
      const arc = geo.greatCircle(ax, ay, bx, by, 64);
      arcs.push(arc);
      const mid = arc[Math.floor(arc.length / 2)];
      if (pts.length > 2) labels.push({ x: mid[0], y: mid[1], text: formatLength(km, useEditor.getState().units) });
    }
    if (pts.length >= 2) {
      const last = pts[pts.length - 1];
      labels.push({ x: last[0], y: last[1] - 6 / editor.zoom, text: pts.length > 2 ? t('Total {len}', { len: formatLength(total, useEditor.getState().units) }) : formatLength(total, useEditor.getState().units) });
    }
    s.overlay().set({ measure: pts.length ? { points: pts, arcs, labels } : null });
    editor.requestRender();
    told();
  }

  function clearMeasure() {
    measure = [];
    measureDone = false;
    s.overlay().set({ measure: null });
    editor.requestRender();
    told();
  }

  return { measureClick, finish, hover, refreshMeasure, clearMeasure };
}

export type MeasureTool = ReturnType<typeof measureTool>;
