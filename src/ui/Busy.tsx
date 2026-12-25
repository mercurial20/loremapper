import { LoaderCircle, Snowflake } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useEditor } from '../store/editorStore';
import { useLights } from '../store/holiday';

/** The sign that the editor is at work, with a way to call the work off where there is one. */
export function Busy() {
  const { t } = useTranslation();
  const busy = useEditor((s) => s.busy);
  const cancel = useEditor((s) => s.busyCancel);
  const Turning = useLights() ? Snowflake : LoaderCircle;
  if (!busy) return null;
  return (
    <div className="busy">
      <Turning className="spin" size={22} />
      <span>{busy}</span>
      {cancel && (
        <button className="btn small" onClick={cancel}>
          {t('Cancel')}
        </button>
      )}
    </div>
  );
}
