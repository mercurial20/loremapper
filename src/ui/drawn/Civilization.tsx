import { useSay } from '../../i18n/drawn';
import { ERAS, profile, society, type Society } from '../../terrain/drawn/society';
import { Select, Slider, TextField } from '../controls/controls';
import type { Wished } from './GenerateDrawn';
import { ERA } from './societyWords';
import { usePlaceWords } from './words';

export type Layer = 'all' | 'journey' | 'realm' | 'names';

export function Civilization({ wish, put, layer = 'all' }: { wish: Wished; put: (patch: Partial<Wished>) => void; layer?: Layer }) {
  const say = useSay();
  const words = usePlaceWords();
  const s = society(wish);
  type Amount = Exclude<keyof Society, 'era' | 'vocabulary' | 'tradition' | 'cultures' | 'politics'>;
  const amount = (key: Amount, label: string) => (
    <Slider label={label} value={s[key]} min={0} max={1} step={0.05} format={(v) => Math.round(v * 100) + '%'} onChange={(v) => put({ [key]: v })} />
  );
  const group = (key: Layer, title: string, controls: React.ReactNode) => {
    if (layer !== 'all') return layer === key ? controls : null;
    return <details className="dm-society"><summary>{title}</summary><div className="dm-gen-how">{controls}</div></details>;
  };
  return (
    <>
      {(layer === 'all' || layer === 'journey') && (
        <Select label={say('Era and way of life')} value={s.era} options={ERAS.map((value) => ({ value, label: say(ERA[value]) }))}
          onChange={(era) => put({ ...profile(era), vocabulary: s.vocabulary, politics: s.politics })} />
      )}
      {layer === 'all' && (
        <Select label={say('Settlement detail')} value={wish.detail ?? 'near'} options={[
          { value: 'near', label: say('Build when zooming in') },
          { value: 'none', label: say('Markers only') },
          { value: 'all', label: say('Build every settlement now') },
        ]} onChange={(detail) => put({ detail, build: detail === 'all' })} />
      )}
      {layer === 'all' && wish.build && <p className="hint">{say('Building all settlements can take a long time and greatly increase file size.')}</p>}
      {group('all', say('Rivers and lakes'), <>
        {amount('tributaries', say('Tributaries'))}
        {amount('bends', say('Meanders'))}
        {amount('lakes', say('Lakes'))}
        {amount('deltas', say('River deltas'))}
      </>)}
      {group('all', say('Population and history'), <>
        {amount('rural', say('Village density'))}
        {amount('urban', say('Urbanisation'))}
        {amount('history', say('Age of settlement'))}
        {amount('ruins', say('Ruins'))}
      </>)}
      {group('journey', say('Roads and crossings'), <>
        {amount('roads', say('Road network'))}
        {amount('trade', say('Trade'))}
        {amount('bridges', say('Bridge building'))}
        {amount('ferries', say('Ferries and boats'))}
      </>)}
      {group('realm', say('Power and borders'), <>
        {amount('power', say('Central power'))}
        {amount('frontier', say('Unclaimed land'))}
      </>)}
      {group('names', say('Cultures and names'), <>
        {layer === 'all' && <Select label={say('Culture')} value={s.tradition} options={words.cultures} onChange={(tradition) => put({ tradition })} />}
        {layer === 'all' && s.tradition === 'auto' && <Slider label={say('Cultural regions')} min={1} max={8} step={1} value={s.cultures} onChange={(cultures) => put({ cultures })} />}
        <TextField label={say('Name roots and endings')} value={s.vocabulary} placeholder={say('Bel, Mar, Eld | ton, ley')} onChange={(vocabulary) => put({ vocabulary: vocabulary.slice(0, 3000) })} />
        <p className="hint">{say('Separate roots by commas. Add endings after | or leave the field empty to use local names.')}</p>
      </>)}
    </>
  );
}
