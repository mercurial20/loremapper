import { Copy, Lock, LockOpen, Trash2, Eye, EyeOff } from 'lucide-react';
import { deleteRefs, duplicateRefs } from '../../../editor/commands';
import { editor } from '../../../editor/Editor';
import { useEditor } from '../../../store/editorStore';
import { useTranslation } from 'react-i18next';

/** The row of what can be done to the selection: lock, hide, copy, delete. */
export function Actions({ locked, hidden, onLock, onHide }: { locked: boolean; hidden: boolean; onLock: () => void; onHide: () => void }) {
  const { t } = useTranslation();
  const sel = useEditor((s) => s.selection);
  return (
    <div className="btn-row">
      <button className="btn" onClick={() => duplicateRefs(sel, 12 / editor.zoom)} title={t('Duplicate (Ctrl+D)')}>
        <Copy size={14} /> {t('Duplicate')}
      </button>
      <button className={'icon-btn' + (hidden ? ' on' : '')} onClick={onHide} title={hidden ? t('Show') : t('Hide')}>
        {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
      <button className={'icon-btn' + (locked ? ' on' : '')} onClick={onLock} title={locked ? t('Unlock') : t('Lock')}>
        {locked ? <Lock size={16} /> : <LockOpen size={16} />}
      </button>
      <button className="icon-btn danger" onClick={() => deleteRefs(sel)} title={t('Delete (Del)')}>
        <Trash2 size={16} />
      </button>
    </div>
  );
}
