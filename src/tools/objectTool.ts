import { uid } from '../core/math';
import { addObjects, newObject } from '../editor/commands';
import { editor } from '../editor/Editor';
import { mapSpan } from '../model/names';
import type { Vec2 } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { Session } from './session';
import { t } from '../i18n';

/** Symbols being stamped along a drag: where the last one went, and the undo step they share. */
interface StampDrag {
  last: Vec2 | null;
  key: string;
}

/** The Symbol tool: a click places the chosen symbol; in stamp mode a drag strews them. */
export function objectTool(s: Session) {
  function down(x: number, y: number) {
    const st = useEditor.getState();
    if (!st.assetId) {
      st.notify(t('Pick an asset in the library first'));
      useEditor.getState().set({ assetPanelOpen: true });
      return;
    }
    if (st.stamp.mode === 'stamp') {
      const d: StampDrag = { last: null, key: uid('stamp-') };
      s.drag = { kind: 'stamp', move: (_e, mx, my) => stampAt(d, mx, my) };
      stampAt(d, x, y);
    } else placeObject(x, y);
  }

  function placeObject(x: number, y: number) {
    const st = useEditor.getState();
    const geo = editor.model!.geo;
    const layer = useDoc.getState().doc.objectLayers.find((l) => l.id === st.activeObjectLayer);
    if (layer?.locked) {
      st.notify(t('Layer “{name}” is locked', { name: t(layer.name) }));
      return;
    }
    const o = newObject({ assetId: st.assetId!, x: geo.wrapX(x), y, size: st.stamp.share * mapSpan(editor.model!.W, editor.model!.H), name: '' });
    addObjects([o]);
    st.select([{ kind: 'object', id: o.id }]);
  }

  function stampAt(d: StampDrag, x: number, y: number) {
    const st = useEditor.getState();
    const geo = editor.model!.geo;
    const span = mapSpan(editor.model!.W, editor.model!.H);
    const spacing = st.stamp.spacingShare * span;
    if (d.last && Math.hypot(geo.deltaX(d.last[0], x), y - d.last[1]) < spacing) return;
    d.last = [x, y];
    const s = st.stamp;
    const jitter = spacing * 0.25;
    const o = newObject({
      assetId: st.assetId!,
      x: geo.wrapX(x + (Math.random() - 0.5) * jitter),
      y: y + (Math.random() - 0.5) * jitter,
      size: s.share * span,
      scale: 1 + (Math.random() * 2 - 1) * s.randomScale,
      rotation: (Math.random() * 2 - 1) * s.randomRotation,
      flipX: s.randomFlip && Math.random() < 0.5,
    });
    useDoc.getState().commit(t('Stamp objects'), (dd) => ({ objects: { ...dd.objects, [o.id]: o } }), d.key);
  }

  return { down };
}
