import { designatePeak, removePeak } from '../editor/commands';
import { editor } from '../editor/Editor';
import { useEditor } from '../store/editorStore';
import { hitPeak } from './hitTest';
import type { Session } from './session';
import { t } from '../i18n';

/** The Peak tool: a click names a summit (or picks one that is there); Alt takes it off. */
export function peakTool(s: Session) {
  function peakClick(x: number, y: number, remove: boolean) {
    const ctx = s.hitCtx();
    const st = useEditor.getState();
    const p = hitPeak({ ...ctx, layersVisible: { ...ctx.layersVisible, peaks: true } }, x, y, 14);
    if (remove) {
      if (p) removePeak(p.id);
      return;
    }
    if (p) {
      st.select([{ kind: 'peak', id: p.id }]);
      return;
    }
    const m = editor.model!;
    if (m.heightAt(x, y) <= m.seaLevel) {
      st.notify(t('Peaks can only be designated on land'));
      return;
    }
    const id = designatePeak(m.geo.wrapX(x), y);
    st.select([{ kind: 'peak', id }]);
  }

  return { peakClick };
}
