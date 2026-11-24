import { useTranslation } from 'react-i18next';
import { Segmented } from '../../controls/controls';
import { CLIMATE_ZONES } from './presets';

/** A flat map's climate belt: where on an Earth-like world the map would lie. */
export function ClimateZoneChoice({ value, onChange }: { value: string; onChange: (lat: string) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <h3 className="gen-h">{t('Climate')}</h3>
      <Segmented value={value} onChange={onChange} options={CLIMATE_ZONES.map((z) => ({ ...z, label: t(z.label) }))} />
    </>
  );
}
