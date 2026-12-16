import { Brush, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSay } from '../../i18n/drawn';

/** Remembered in this browser: the drawn maps have been looked at, and need not call for notice any more. */
const SEEN = 'loremapper.drawnMapSeen';

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN) !== null;
  } catch {
    return false;
  }
}

/** The way to the drawn maps, over the other ways to begin a map: in a frame that glows until it is first taken. */
export function DrawnMapBanner({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  const say = useSay();
  const [fresh] = useState(() => !seen());
  const open = () => {
    try {
      localStorage.setItem(SEEN, '1');
    } catch {
      // no storage: it glows the next time too
    }
    onClick();
  };
  return (
    <button className={'start-banner' + (fresh ? ' glow' : '')} style={{ backgroundImage: `url(${import.meta.env.BASE_URL}drawn/banner.jpg)` }} onClick={open}>
      <span className="start-banner-text">
        <b>
          <Brush size={18} /> {say('Drawn map')}
          <span className="alpha-badge static">{t('alpha')}</span>
          {fresh && <em>{t('New')}</em>}
        </b>
        <small>{say('Paint a world with a brush, or let one be generated: lands, forests, mountains and towns as drawings, from a whole planet down to the streets.')}</small>
      </span>
      <ChevronRight size={20} />
    </button>
  );
}
