import { SquareDashed } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { useDrawProbes } from '../store/viewInfo';

/**
 * Shown over the map while a detail area is being worked in: which one, how it is looked at
 * (flat, as a map; or at a slant, a trial: see areaLands.syncTilt), and the way out. Being inside
 * a place is a state of its own, and this is where it is seen and left.
 */
export function PlaceBar() {
  const { t } = useTranslation();
  const id = useEditor((s) => s.insideArea);
  const name = useDoc((s) => (id ? s.doc.areas[id]?.name : undefined));
  const set = useEditor((s) => s.set);
  const tilt = useDrawProbes((s) => s.tilt);
  if (!id || name === undefined) return null;
  return (
    <div className="projection-banner place-bar" role="status">
      <SquareDashed size={14} /> <b>{name}</b>
      <div className="place-view" role="group" aria-label={t('View')}>
        <button className={`btn small${tilt ? '' : ' primary'}`} onClick={() => useDrawProbes.setState({ tilt: false })} title={t('Flat, as a map: all tools work')}>
          {t('2D')}
        </button>
        <button
          className={`btn small${tilt ? ' primary' : ''}`}
          onClick={() => useDrawProbes.setState({ tilt: true })}
          title={t('At a slant, from the south, the relief standing up. A trial, to look at only: the rest of the map is left out, and tools do not follow the slant.')}
        >
          {t('2.5D (trial)')}
        </button>
      </div>
      <button className="btn small" onClick={() => set({ insideArea: null })} title={t('Leave the area (Esc)')}>
        {t('Leave')}
      </button>
    </div>
  );
}
