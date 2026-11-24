import { useTranslation } from 'react-i18next';
import { useState } from 'react';

/** The viewer's one-line note: editing is a desktop thing. */
export function ViewerNotice() {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div className="viewer-notice" role="note">
      <span>{t('For the full map editing experience, open LoreMapper in a desktop browser.')}</span>
      <button className="icon-btn small" onClick={() => setHidden(true)} aria-label={t('Dismiss')}>
        ×
      </button>
    </div>
  );
}
