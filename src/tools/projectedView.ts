import { editor } from '../editor/Editor';
import { inspectAt } from '../editor/geography/inspect';
import { togglePanel, useEditor } from '../store/editorStore';
import type { PointerLook } from './pointerLook';
import type { Session } from './session';

/** The map shown in a projection (a globe, an atlas sheet): it is turned and slid, and a click asks what is there. Nothing is edited. */
export function projectedView(s: Session, look: PointerLook) {
  /** A drag in progress (it turns or slides the view; a press without moving is a click). */
  let projDrag: { x: number; y: number; sx: number; sy: number; moved: boolean } | null = null;

  function down(e: PointerEvent) {
    projDrag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
  }

  function projectedMove(e: PointerEvent) {
    const pv = editor.projView!;
    const d = projDrag;
    if (d) {
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
      d.moved = true;
      syncProjection(pv.drag(e.clientX - d.x, e.clientY - d.y));
      d.x = e.clientX;
      d.y = e.clientY;
      s.canvas!.style.cursor = 'grabbing';
      return;
    }
    const w = s.world(e);
    const r = s.canvas!.getBoundingClientRect();
    s.pointer = { sx: e.clientX - r.left, sy: e.clientY - r.top, x: w?.[0] ?? 0, y: w?.[1] ?? 0, inside: !!w };
    look.updateCursorInfo();
  }

  function up(e: PointerEvent) {
    const d = projDrag;
    projDrag = null;
    if (d && !d.moved && s.tool === 'select') {
      const w = s.world(e);
      if (w) {
        useEditor.getState().select([]);
        if (useEditor.getState().panelHidden) togglePanel(true);
        void inspectAt(w[0], w[1]);
      }
    }
    look.updateCursorStyle();
  }

  /** A turned globe moves the projection's centre: keep the menus in step. */
  function syncProjection(p: ReturnType<NonNullable<typeof editor.projView>['drag']>) {
    if (p) useEditor.getState().set({ viewProjection: p });
  }

  return { down, projectedMove, up, syncProjection };
}

export type ProjectedView = ReturnType<typeof projectedView>;
