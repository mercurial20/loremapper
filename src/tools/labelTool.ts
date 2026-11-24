import { uid } from '../core/math';
import { addFeature } from '../editor/commands';
import { editor } from '../editor/Editor';
import { groupStyle, mapLong, nameGroup } from '../model/names';
import { NAME_GROUP, type MapLabel } from '../model/types';
import { useEditor } from '../store/editorStore';
import { hitAny } from './hitTest';
import type { SelectTool } from './selectTool';
import type { Session } from './session';
import { t } from '../i18n';

/** The Label tool: a press on a label picks it up to be moved; elsewhere it writes a new one. */
export function labelTool(s: Session, select: SelectTool) {
  function labelDown(x: number, y: number) {
    const ctx = s.hitCtx();
    const st = useEditor.getState();
    const existing = hitAny(ctx, x, y);
    if (existing?.kind === 'label') {
      st.select([existing]);
      st.set({ focusLabel: existing.id });
      s.drag = select.moving({ start: [x, y], base: ctx.doc, refs: [existing], moved: false, key: uid('drag-') });
      return;
    }
    // a new label joins the chosen group and takes its look (any property can be set on it later)
    const group = nameGroup(ctx.doc, st.labelDefaults.group, NAME_GROUP.labels);
    const gs = groupStyle(group, mapLong(editor.model!.W, editor.model!.H));
    const l: MapLabel = {
      id: uid('label-'),
      text: t('New label'),
      x: ctx.geo.wrapX(x),
      y,
      size: gs.size,
      font: gs.font,
      color: gs.color,
      rotation: 0,
      letterSpacing: gs.font === 'display' ? 0.12 : 0.02,
      uppercase: gs.uppercase,
      italic: gs.italic,
      halo: gs.halo,
      curve: 0,
      opacity: 1,
      hidden: false,
      locked: false,
      group: group.id,
      own: [],
    };
    addFeature('label', l, t('Add label'));
    st.select([{ kind: 'label', id: l.id }]);
    st.set({ focusLabel: l.id });
  }

  return { labelDown };
}
