import { useTranslation } from 'react-i18next';
import { Slider } from '../../controls/controls';
import { describe } from './describe';
import type { WorldChoices } from './useWorldChoices';

/** A flat map's prevailing wind: where it blows from, how hard, how moist and how warm its air. */
export function WindSettings({ choices }: { choices: WorldChoices }) {
  const { t } = useTranslation();
  const { settings: s, set, windFrom } = choices;
  const quarters = [t('North'), t('Northeast'), t('East'), t('Southeast'), t('South'), t('Southwest'), t('West'), t('Northwest')];
  return (
    <>
      <Slider label={t('Wind from')} value={windFrom} min={0} max={345} step={15} onChange={(v) => set('windFrom', v)} format={(v) => quarters[Math.round(v / 45) % 8]} />
      <Slider label={t('Wind strength')} value={s.windStrength} min={0} max={1} onChange={(v) => set('windStrength', v)} format={(v) => describe(v * 2 - 1, [t('Calm'), t('Moderate'), t('Strong')])} />
      <Slider label={t('Wind humidity')} value={s.windHumidity} min={-1} max={1} onChange={(v) => set('windHumidity', v)} format={(v) => describe(v, [t('Dry air'), t('Usual'), t('Moist air')])} />
      <Slider label={t('Wind temperature')} value={s.windTemp} min={-1} max={1} onChange={(v) => set('windTemp', v)} format={(v) => describe(v, [t('Cold air'), t('Usual'), t('Warm air')])} />
    </>
  );
}
