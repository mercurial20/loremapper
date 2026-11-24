import { useTranslation } from 'react-i18next';
import { GENERATORS, generatorInfo } from '../../../terrain/generators/catalog';
import type { GeneratorId } from '../../../terrain/generators/contract';
import { Segmented } from '../../controls/controls';

/** Which generator makes the world: the generators there are, one of them chosen; one that is on trial is marked so. */
export function GeneratorChoice({ value, onChange }: { value: GeneratorId; onChange: (id: GeneratorId) => void }) {
  const { t } = useTranslation();
  const options = GENERATORS.map((g) => ({
    value: g.id,
    title: t(g.about),
    label: (
      <>
        {t(g.name)} {g.alpha && <span className="alpha-badge static">{t('alpha')}</span>}
      </>
    ),
  }));
  return (
    <>
      <h3 className="gen-h">{t('Generator')}</h3>
      <Segmented value={value} onChange={onChange} options={options} />
      <p className="hint">{t(generatorInfo(value).about)}</p>
    </>
  );
}
