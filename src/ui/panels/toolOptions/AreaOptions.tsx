import { formatLength } from '../../../core/units';
import { PLACE_MAX_KM } from '../../../model/areas';
import { useEditor } from '../../../store/editorStore';
import { Segmented } from '../../controls/controls';
import { useTranslation } from 'react-i18next';

/** Sizes an area is often placed at (km): a fort or battle site, a town, a city, a great city (the most a place may be). */
const AREA_SIZES = [0.5, 1, 5, PLACE_MAX_KM];

export function AreaOptions() {
  const { t } = useTranslation();
  const size = useEditor((s) => s.areaSize);
  const units = useEditor((s) => s.units);
  const set = useEditor((s) => s.set);
  const mode = useEditor((s) => s.areaMode);
  const square = Math.abs(size.wKm - size.hKm) < 1e-6;
  const current = square ? AREA_SIZES.find((k) => Math.abs(k - size.wKm) < 1e-6) : undefined;
  return (
    <>
      <Segmented
        label={t('The frame makes')}
        value={mode}
        options={[
          { value: 'place', label: t('A place') },
          { value: 'land', label: t('A settled land') },
        ]}
        onChange={(v) => set({ areaMode: v as 'place' | 'land' })}
      />
      {mode === 'place' ? (
        <Segmented
          label={t('Frame: {w} × {h}', { w: formatLength(size.wKm, units), h: formatLength(size.hKm, units) })}
          value={current === undefined ? '' : String(current)}
          options={AREA_SIZES.map((k) => ({ value: String(k), label: formatLength(k, units) }))}
          onChange={(v) => set({ areaSize: { wKm: Number(v), hKm: Number(v) } })}
        />
      ) : (
        <p className="muted">{t('Drag a frame over a land: towns, villages, castles, monasteries and farms are set where people would settle, each in a place of its own, joined by roads. You are told how many before anything is built.')}</p>
      )}
    </>
  );
}
