import { useTranslation } from 'react-i18next';
import { useState } from 'react';

/** This page's address without the viewer asked for: the editor. */
function editorAddress(): string {
  const url = new URL(location.href);
  url.searchParams.delete('viewer');
  return url.toString();
}

/** The viewer's one-line note: nothing is changed here, and the editor is a tap away on any device. */
export function ViewerNotice() {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div className="viewer-notice" role="note">
      <span>
        {t('This is the viewer: the map is not changed here. Make your own maps in the editor, on a computer, a tablet or a phone.')}{' '}
        <a href={editorAddress()}>{t('Open the editor')}</a>
      </span>
      <button className="icon-btn small" onClick={() => setHidden(true)} aria-label={t('Dismiss')}>
        ×
      </button>
    </div>
  );
}
