import { uid } from '../core/math';
import { setReference } from '../editor/commands';
import { editor } from '../editor/Editor';
import type { Vec2 } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { nearX } from './hitTest';
import type { Session } from './session';
import { t } from '../i18n';

interface ReferenceDrag {
  corner: number;
  start: Vec2;
  orig: { x: number; y: number; w: number; h: number };
  key: string;
}

/** Placing the tracing picture (while that is on, presses go here whatever the tool). */
export function referenceTool(s: Session) {
  /** Placing the tracing picture: a corner handle resizes it, inside moves it, outside ends placing. */
  function referenceDown(x: number, y: number) {
    const ref = useDoc.getState().doc.reference;
    const st = useEditor.getState();
    if (!ref || ref.locked) {
      st.set({ referenceEdit: false });
      return;
    }
    // on a planet, work with the copy of the picture nearest the pointer
    const px = nearX(editor.model!.geo, ref.x + ref.w / 2, x);
    const tol = 10 / editor.zoom;
    const corners: Vec2[] = [
      [ref.x, ref.y],
      [ref.x + ref.w, ref.y],
      [ref.x + ref.w, ref.y + ref.h],
      [ref.x, ref.y + ref.h],
    ];
    const corner = corners.findIndex(([cx, cy]) => Math.abs(px - cx) < tol && Math.abs(y - cy) < tol);
    const inside = px >= ref.x && px <= ref.x + ref.w && y >= ref.y && y <= ref.y + ref.h;
    if (corner < 0 && !inside) {
      st.set({ referenceEdit: false });
      return;
    }
    const d: ReferenceDrag = { corner, start: [px, y], orig: { x: ref.x, y: ref.y, w: ref.w, h: ref.h }, key: uid('ref-place-') };
    s.drag = { kind: 'reference', move: (_e, mx, my) => referenceDrag(d, mx, my) };
  }

  function referenceDrag(d: ReferenceDrag, x: number, y: number) {
    const o = d.orig;
    const px = nearX(editor.model!.geo, d.start[0], x);
    let next: { x: number; y: number; w: number; h: number };
    if (d.corner < 0) next = { ...o, x: o.x + px - d.start[0], y: o.y + y - d.start[1] };
    else {
      // the opposite corner stays put; Shift lets the proportions change
      const right = d.corner === 1 || d.corner === 2;
      const below = d.corner === 2 || d.corner === 3;
      const fx = right ? o.x : o.x + o.w;
      const fy = below ? o.y : o.y + o.h;
      const min = 4;
      let w = Math.max(min, (px - fx) * (right ? 1 : -1));
      let h = Math.max(min, (y - fy) * (below ? 1 : -1));
      if (!s.shift) {
        const aspect = o.h / o.w;
        if (h / w > aspect) w = h / aspect;
        else h = w * aspect;
      }
      next = { x: right ? fx : fx - w, y: below ? fy : fy - h, w, h };
    }
    setReference(next, t('Move reference image'), d.key);
  }

  return { referenceDown };
}
