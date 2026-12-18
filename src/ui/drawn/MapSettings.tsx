import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatArea, formatLength } from '../../core/units';
import { formatBytes } from '../../editor/areas';
import { formatNumber } from '../../i18n';
import { useSay } from '../../i18n/drawn';
import { landShare } from '../../model/drawn/pointInfo';
import { useDrawn } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import { Modal } from '../dialogs/Modal';
import { useMapWeight } from './weight';

/**
 * What the open drawn map is, as a world's map tells it in its Map settings (dialogs/PlanetDialog.tsx):
 * how large, how much of it is land and water, its geometry, and what it weighs. A drawn map has no
 * heights, so there is nothing of them to set.
 */
export function MapSettings({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const say = useSay();
  const doc = useDrawn((s) => s.doc);
  const units = useEditor((s) => s.units);
  const weight = useMapWeight(doc);
  const [land, setLand] = useState<{ share: number; area: number } | null>(null);
  useEffect(() => {
    if (doc) setLand(landShare(doc));
  }, [doc]);
  if (!doc) return null;
  const planet = doc.kind === 'planet';
  // (a planet's whole surface, four pi r squared, its girth the sheet's breadth)
  const area = (planet ? (doc.w * doc.w) / Math.PI : doc.w * doc.h) / 1e6;
  const share = (km2: number, f: number) => `${formatArea(km2, units)} (${formatNumber(f * 100, 1)}%)`;
  return (
    <Modal title={planet ? t('Planet') : t('Flat map')} onClose={onClose}>
      <div className="planet-stats">
        {planet ? (
          <div>
            <span>{t('Circumference')}</span>
            <b>{formatLength(doc.w / 1000, units)}</b>
          </div>
        ) : (
          <div>
            <span>{t('Size')}</span>
            <b>
              {formatLength(doc.w / 1000, units)} × {formatLength(doc.h / 1000, units)}
            </b>
          </div>
        )}
        <div>
          <span>{planet ? t('Surface area') : t('Area')}</span>
          <b>{formatArea(area, units)}</b>
        </div>
        <div>
          <span>{t('Land')}</span>
          <b>{land ? share(land.area / 1e6, land.share) : '—'}</b>
        </div>
        <div>
          <span>{t('Water')}</span>
          <b>{land ? share(area - land.area / 1e6, 1 - land.share) : '—'}</b>
        </div>
        <div>
          <span>{t('Geometry')}</span>
          <b>{planet ? t('Sphere, equirectangular map') : t('Flat: uniform scale, no wrapping')}</b>
        </div>
        {weight && (
          <div>
            <span>{say('What it weighs')}</span>
            <b>{formatBytes(weight.bytes)}</b>
          </div>
        )}
      </div>
    </Modal>
  );
}
