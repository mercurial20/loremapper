import { ChevronRight, Mountain } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Remembered in this browser: the maps of the real world have been looked at, and need not call for notice any more. */
const SEEN = 'loremapper.realWorldSeen';

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN) !== null;
  } catch {
    return false;
  }
}

/** The way to the maps of the real world, over the other ways to begin a map: in a frame that glows until it is first taken. */
export function RealWorldBanner({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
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
    <button className={'real-banner' + (fresh ? ' glow' : '')} style={{ backgroundImage: `url(${import.meta.env.BASE_URL}real-world/banner.jpg)` }} onClick={open}>
      <span className="real-banner-text">
        <b>
          <Mountain size={18} /> {t('Real world')}
          {fresh && <em>{t('New')}</em>}
        </b>
        <small>{t('Begin with a region of the real Earth: true heights, seas, rivers and named summits. No towns or borders: the history is yours.')}</small>
      </span>
      <ChevronRight size={20} />
    </button>
  );
}
