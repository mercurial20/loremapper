import { Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GENERATORS, generatorInfo } from '../../../terrain/generators/catalog';
import type { GeneratorId, GeneratorInfo } from '../../../terrain/generators/contract';
import { Segmented } from '../../controls/controls';

/**
 * Which generator makes the world: the generators there are, one of them chosen; one that is on
 * trial is marked so. Under the choice, what a generator not chosen offers this map (`offers`),
 * taken with a click.
 */
export function GeneratorChoice({ value, onChange, offers }: { value: GeneratorId; onChange: (id: GeneratorId) => void; offers: { generator: GeneratorInfo; note: string }[] }) {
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
      {offers.map(({ generator: g, note }) => (
        <button key={g.id} className="gen-offer" onClick={() => onChange(g.id)}>
          <Sparkles size={16} />
          <span className="gen-offer-text">
            <b>{t(g.name)}</b> {g.alpha && <span className="alpha-badge static">{t('alpha')}</span>}
            <small>{t(note)}</small>
          </span>
          <span className="gen-offer-go">{t('Try it')}</span>
        </button>
      ))}
    </>
  );
}
