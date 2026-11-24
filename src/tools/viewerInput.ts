import { editor } from '../editor/Editor';
import { inspectAt } from '../editor/geography/inspect';
import { togglePanel, useEditor } from '../store/editorStore';
import { hitAny } from './hitTest';
import type { ProjectedView } from './projectedView';
import type { Session } from './session';

/** The viewer's (read-only) input: fingers that pan and pinch, a tap that asks what is there. */
export function viewerInput(s: Session, projected: ProjectedView) {
  /** Active pointers, a pinch, and a possible tap. */
  const touches = new Map<number, [number, number]>();
  let pinch: { dist: number; mx: number; my: number } | null = null;
  let tap: { x: number; y: number; t: number } | null = null;

  /** One finger pans, two pinch to zoom; a tap shows what is there. Nothing is edited. */
  function viewerDown(e: PointerEvent) {
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 };
      tap = null;
    } else if (touches.size === 1) tap = { x: e.clientX, y: e.clientY, t: performance.now() };
  }

  function viewerMove(e: PointerEvent) {
    const prev = touches.get(e.pointerId)!;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    const cam = editor.renderer!.camera;
    const rect = s.canvas!.getBoundingClientRect();
    const pv = editor.projView;
    if (pv) {
      if (pinch && touches.size >= 2) {
        const [a, b] = [...touches.values()];
        const dist = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
        const mx = (a[0] + b[0]) / 2;
        const my = (a[1] + b[1]) / 2;
        projected.syncProjection(pv.drag(mx - pinch.mx, my - pinch.my));
        pv.zoomAt(mx - rect.left, my - rect.top, dist / pinch.dist);
        pinch = { dist, mx, my };
      } else {
        projected.syncProjection(pv.drag(e.clientX - prev[0], e.clientY - prev[1]));
        if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap = null;
      }
      return;
    }
    if (pinch && touches.size >= 2) {
      const [a, b] = [...touches.values()];
      const dist = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      cam.pan(mx - pinch.mx, my - pinch.my);
      cam.zoomAt(mx - rect.left, my - rect.top, dist / pinch.dist, false);
      pinch = { dist, mx, my };
    } else {
      cam.pan(e.clientX - prev[0], e.clientY - prev[1]);
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap = null;
    }
    editor.renderer!.viewChanged();
  }

  function viewerUp(e: PointerEvent) {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    const held = tap;
    tap = null;
    if (!held || touches.size || performance.now() - held.t > 500 || !editor.model) return;
    const w = s.world(e);
    if (!w) return;
    const [x, y] = w;
    const hit = hitAny(s.hitCtx(), x, y);
    if (hit) useEditor.getState().select([hit]);
    else {
      useEditor.getState().select([]);
      void inspectAt(x, y);
    }
    // a tap asks "what is here?": show the answer even if the panel is tucked away
    if (useEditor.getState().panelHidden) togglePanel(true);
  }

  return { viewerDown, viewerMove, viewerUp, has: (pointerId: number) => touches.has(pointerId) };
}
