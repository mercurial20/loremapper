import { Clock, WandSparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** The dialog's foot: how long the map will take, and the two buttons. */
export function GenerateFooter({ time, onCancel, onGenerate }: { time: string; onCancel: () => void; onGenerate: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="btn-row end">
      <span className="gen-foot-hint">
        <Clock size={13} /> {time}
      </span>
      <button className="btn" onClick={onCancel}>
        {t('Cancel')}
      </button>
      <button className="btn primary" onClick={onGenerate}>
        <WandSparkles size={14} /> {t('Generate')}
      </button>
    </div>
  );
}
