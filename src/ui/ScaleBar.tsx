import { formatLength, kmToDisplay, KM_PER_MI } from '../core/units';
import { editor } from '../editor/Editor';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { useViewInfo } from '../store/viewInfo';
import { useTranslation } from 'react-i18next';

const NICE = [1, 2, 5];
/** Largest 1 / 2 / 5 × 10ⁿ not above v. */
function nice(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  let best = p;
  for (const n of NICE) if (n * p <= v) best = n * p;
  return best;
}

/**
 * Scale bar in the display units. On planets it holds for the latitude at
 * the centre of the view (the equirectangular map stretches with latitude).
 */
export function ScaleBar() {
  const { t } = useTranslation();
  const { zoom, centerY } = useViewInfo();
  const meta = useDoc((s) => s.meta);
  const units = useEditor((s) => s.units);
  const model = editor.model;
  if (!model || !meta) return null;
  const geo = model.geo;
  const y = Math.min(model.H - 1, Math.max(1, centerY));
  const kmPerPx = Math.abs(geo.kmPerCellX(y)) / zoom;
  // a round length in the display units, about 140 px long
  const target = kmToDisplay(140 * kmPerPx, units);
  let len = nice(target);
  let km = units === 'imperial' ? len * KM_PER_MI : len;
  // below a mile (or a km) switch to feet (or metres) so the bar stays round
  if (units === 'imperial' && target < 1) {
    len = nice((target * KM_PER_MI * 1000) / 0.3048);
    km = (len * 0.3048) / 1000;
  } else if (units === 'metric' && target < 1) {
    len = nice(target * 1000);
    km = len / 1000;
  }
  const px = km / kmPerPx;
  const lat = geo.lat(y);
  return (
    <div className="scalebar" aria-label={t('Scale')}>
      <div className="scale-ticks" style={{ width: px }}>
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="scale-label">
        <span>0</span>
        <span>{formatLength(km, units)}</span>
      </div>
      {!geo.flat && (
        <small>
          {t('at {lat} · N–S: {len} per 100 px', { lat: `${Math.abs(lat).toFixed(0)}°${lat >= 0 ? t('N') : t('S')}`, len: formatLength((geo.kmPerCellY / zoom) * 100, units) })}
        </small>
      )}
    </div>
  );
}
