import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { surfaceAreaKm2 } from '../core/planet';
import { formatArea } from '../core/units';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';

/** First-run guidance shown over an empty ocean planet. */
export function Welcome() {
  const { t } = useTranslation();
  const stats = useEditor((s) => s.landStats);
  const busy = useEditor((s) => s.busy);
  const set = useEditor((s) => s.set);
  const setTool = useEditor((s) => s.setTool);
  const objects = useDoc((s) => Object.keys(s.doc.objects).length);
  const planet = useDoc((s) => s.meta?.planet);
  const units = useEditor((s) => s.units);
  const [dismissed, setDismissed] = useState(false);
  if (dismissed || busy || !stats || !planet || stats.areaKm2 > 0 || objects > 0) return null;
  const flat = planet.mapType === 'flat';
  return (
    <div className="welcome">
      <h3>{flat ? t('An empty map') : t('An empty ocean world')}</h3>
      <p>
        {(flat ? t('A flat map of {area}, all water. Sculpt land by hand or let the generator draft it for you — everything stays editable.', { area: formatArea(surfaceAreaKm2(planet), units) }) : t('A planet of {area}, all water. Sculpt land by hand or let the generator draft it for you — everything stays editable.', { area: formatArea(surfaceAreaKm2(planet), units) }))}
      </p>
      <div className="btn-row">
        <button
          className="btn primary"
          onClick={() => {
            setTool('raise');
            setDismissed(true);
          }}
        >
          {t('Raise land')} <kbd>R</kbd>
        </button>
        <button className="btn" onClick={() => set({ dialog: 'generate' })}>
          {t('Generate a world…')}
        </button>
        <button className="btn ghost" onClick={() => setDismissed(true)}>
          {t('Dismiss')}
        </button>
      </div>
    </div>
  );
}
