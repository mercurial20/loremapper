import { Mountain } from 'lucide-react';
import { useState } from 'react';
import { exportHeightmap } from '../../../editor/export/heightmap';
import { useDoc } from '../../../store/docStore';
import { Segmented } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';
import type { RunExport } from './ExportDialog';

/** The relief as a greyscale picture, for game engines and 3D tools. */
export function HeightmapExport({ shown, run }: { shown: boolean; run: RunExport }) {
  const { t } = useTranslation();
  const meta = useDoc((s) => s.meta);
  const [bits, setBits] = useState<'16' | '8'>('16');
  const [hmWidth, setHmWidth] = useState(meta?.planet.gridWidth ?? 4096);
  const flat = meta?.planet.mapType === 'flat';
  if (!shown) return null;
  return (
    <div className="export-body">
      <Segmented
        label={t('Bit depth')}
        value={bits}
        onChange={setBits}
        options={[
          { value: '16', label: t('16-bit (recommended)') },
          { value: '8', label: t('8-bit') },
        ]}
      />
      <Segmented
        label={t('Width')}
        value={String(hmWidth)}
        onChange={(v) => setHmWidth(Number(v))}
        options={[1024, 2048, meta?.planet.gridWidth ?? 4096].filter((v, i, a) => a.indexOf(v) === i).map((w) => ({ value: String(w), label: `${w}px` }))}
      />
      <p className="hint">
        {flat ? t('Whole map, top-down at a uniform scale.') : t('Whole planet, equirectangular.')}{' '}
        {t('Black = {lo} m, white = {hi} m (range is in the file name and PNG metadata; heights are always stored in metres). 16-bit avoids terracing.', {
          lo: formatNumber(meta?.planet.minElevation ?? 0),
          hi: formatNumber((meta?.planet.seaLevel ?? 0) + (meta?.planet.maxElevation ?? 10000)),
        })}
      </p>
      <div className="btn-row end">
        <button className="btn primary" onClick={() => run(() => exportHeightmap(bits === '16' ? 16 : 8, hmWidth), { format: 'heightmap' })}>
          <Mountain size={14} /> {t('Export heightmap')}
        </button>
      </div>
    </div>
  );
}
