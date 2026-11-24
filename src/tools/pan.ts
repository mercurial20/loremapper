import { editor } from '../editor/Editor';
import type { Gesture, Session } from './session';

/** The map dragged about: by the Pan tool, the middle or right button, or with Space held. */
export function panning(s: Session, down: PointerEvent): Gesture {
  const d = { sx: down.clientX, sy: down.clientY };
  return {
    kind: 'pan',
    move(e) {
      editor.renderer!.camera.pan(e.clientX - d.sx, e.clientY - d.sy);
      d.sx = e.clientX;
      d.sy = e.clientY;
      editor.renderer!.viewChanged();
      s.pointer.x = s.world(e)[0];
    },
  };
}
