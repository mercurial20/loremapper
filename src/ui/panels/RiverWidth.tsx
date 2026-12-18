import { useTranslation } from 'react-i18next';
import { formatLength, KM_PER_MI } from '../../core/units';
import { RIVER_SIZES } from '../../model/riverSizes';
import { useEditor } from '../../store/editorStore';
import { MeasureField, Select } from '../controls/controls';

const SIZES = RIVER_SIZES;

/** A river's ground width: presets and exact input in m/km or ft/mi. */
export function RiverWidth({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const large = value >= (units === 'imperial' ? 0.2 * KM_PER_MI * 1000 : 1000);
  const divisor = large ? 1000 : 1;
  const preset = SIZES.find((s) => Math.abs(s.m - value) < 1e-6);
  return (
    <>
      <Select
        label={t('River size')}
        value={preset ? String(preset.m) : 'custom'}
        options={[
          ...SIZES.map((s) => ({ value: String(s.m), label: t('{size} · {width}', { size: t(s.label), width: formatLength(s.m / 1000, units) }) })),
          ...(!preset ? [{ value: 'custom', label: t('Custom') }] : []),
        ]}
        onChange={(v) => v !== 'custom' && onChange(Number(v))}
      />
      <MeasureField label={t('Width')} kind={large ? 'length' : 'height'} value={value / divisor} min={0.01 / divisor} step={{ metric: large ? 0.01 : 1, imperial: large ? 0.01 : 1 }} onChange={(v) => onChange(v * divisor)} />
    </>
  );
}
