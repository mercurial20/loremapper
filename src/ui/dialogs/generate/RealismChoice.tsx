import { useTranslation } from 'react-i18next';
import type { Realism } from '../../../terrain/generators/contract';
import { Segmented } from '../../controls/controls';
import { REALISM } from './presets';
import type { GeneratorSays } from './useGeneratorSays';

/**
 * How much work the generator is to put into the map, with how long each level takes. Where the
 * chosen generator makes this map one way whatever is chosen, what it says of that instead.
 */
export function RealismChoice({ value, onChange, says }: { value: Realism; onChange: (r: Realism) => void; says: GeneratorSays }) {
  const { t } = useTranslation();
  const { byRealism, timeAt } = says;
  if (!byRealism.applies)
    return (
      <>
        <h3 className="gen-h">{t(byRealism.title)}</h3>
        <p className="hint">
          {t(byRealism.note)} <b>{timeAt(value)}</b>
        </p>
      </>
    );
  const level = REALISM.find((x) => x.value === value)!;
  return (
    <>
      <h3 className="gen-h">{t('Realism')}</h3>
      <Segmented value={value} onChange={onChange} options={REALISM.map((x) => ({ value: x.value, label: t(x.label), title: `${t(x.desc)} (${timeAt(x.value)})` }))} />
      <p className="hint">
        {t(level.desc)} <b>{timeAt(value)}</b>
        {(value === 'high' || value === 'ultra') && ' — this can take a while; you can cancel it.'}
      </p>
    </>
  );
}
