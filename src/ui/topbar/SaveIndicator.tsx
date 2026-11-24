import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { useEditor } from '../../store/editorStore';
import { useTranslation } from 'react-i18next';

/** Whether the map is saved: saving, saved, or failed. */
export function SaveIndicator() {
  const { t } = useTranslation();
  const status = useEditor((s) => s.saveStatus);
  if (status === 'saving' || status === 'pending')
    return (
      <span className="save-ind saving" title={t('Your work is saved automatically to this browser')}>
        <LoaderCircle size={14} className="spin" /> <span>{t('Saving…')}</span>
      </span>
    );
  if (status === 'error')
    return (
      <span className="save-ind error" title={t('Saving failed — export your project as a backup')}>
        <CircleAlert size={14} /> <span>{t('Not saved')}</span>
      </span>
    );
  return (
    <span className="save-ind" title={t('Saved locally in this browser (IndexedDB)')}>
      <Check size={14} /> <span>{t('Saved')}</span>
    </span>
  );
}
