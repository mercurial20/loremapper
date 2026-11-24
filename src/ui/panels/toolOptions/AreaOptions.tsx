import { formatLength } from '../../../core/units';
import { useEditor } from '../../../store/editorStore';
import { Segmented } from '../../controls/controls';
import { useTranslation } from 'react-i18next';

/** Sizes an area is often placed at (km): a fort or battle site, a town, a city, a great city. */
const AREA_SIZES = [0.5, 1, 5, 20];

export function AreaOptions() {
  const { t } = useTranslation();
  const size = useEditor((s) => s.areaSize);
  const units = useEditor((s) => s.units);
  const set = useEditor((s) => s.set);
  const square = Math.abs(size.wKm - size.hKm) < 1e-6;
  const current = square ? AREA_SIZES.find((k) => Math.abs(k - size.wKm) < 1e-6) : undefined;
  return (
    <>
      <Segmented
        label={t('Frame: {w} × {h}', { w: formatLength(size.wKm, units), h: formatLength(size.hKm, units) })}
        value={current === undefined ? '' : String(current)}
        options={AREA_SIZES.map((k) => ({ value: String(k), label: formatLength(k, units) }))}
        onChange={(v) => set({ areaSize: { wKm: Number(v), hKm: Number(v) } })}
      />
    </>
  );
}
