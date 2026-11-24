import { restoreSuppressedPeaks } from '../../../editor/commands';
import { useDoc } from '../../../store/docStore';
import { Hint } from '../../controls/controls';
import { useTranslation } from 'react-i18next';

/** The Peak tool: how peaks are found, and the ones taken off brought back. */
export function PeakOptions() {
  const { t } = useTranslation();
  const peaks = useDoc((s) => s.doc.peaks);
  const suppressed = Object.values(peaks).filter((p) => p.mode === 'suppressed').length;
  return (
    <>
      <Hint>{t('Peaks are detected automatically as the highest point nearby and update as you sculpt.')}</Hint>
      {suppressed > 0 && (
        <button className="btn" onClick={() => restoreSuppressedPeaks()}>
          {t('Restore removed peaks ({n})', { n: suppressed })}
        </button>
      )}
    </>
  );
}

/** The Measure tool: how distances are reckoned. */
export function MeasureOptions() {
  const { t } = useTranslation();
  return <Hint>{t('Distances follow great circles on a sphere of the planet\'s radius, so they stay correct at any latitude and across the date line.')}</Hint>;
}
