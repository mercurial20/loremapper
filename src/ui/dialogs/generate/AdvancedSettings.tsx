import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { surfaceAreaKm2, type PlanetSettings } from '../../../core/planet';
import { formatArea, formatHeight } from '../../../core/units';
import { useEditor } from '../../../store/editorStore';
import type { GeneratorInfo } from '../../../terrain/generators/contract';
import { Segmented, Slider, Toggle } from '../../controls/controls';
import { describe } from './describe';
import type { WorldChoices } from './useWorldChoices';
import { WindSettings } from './WindSettings';

interface Props {
  choices: WorldChoices;
  /** The chosen generator: only the settings it answers to are shown. */
  info: GeneratorInfo;
  planet: PlanetSettings | undefined;
}

/** The finer settings of a world, folded away until asked for: land, mountains, hills, climate, wind, rivers. */
export function AdvancedSettings({ choices, info, planet }: Props) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const [open, setOpen] = useState(false);
  const { settings: s, set, preset, map } = choices;
  const mapKm2 = planet ? surfaceAreaKm2(planet) : 510e6;
  const amounts = [
    { value: 'none' as const, label: t('None') },
    { value: 'few' as const, label: t('Few') },
    { value: 'normal' as const, label: t('Normal') },
    { value: 'many' as const, label: t('Many') },
  ];
  return (
    <>
      <button className={'gen-advanced-toggle' + (open ? ' open' : '')} onClick={() => setOpen(!open)}>
        <ChevronDown size={14} /> {t('Advanced settings')}
      </button>
      {open && (
        <div className="gen-advanced">
          {preset.view ? (
            <Slider label={t('Land in view')} value={s.land} min={0.05} max={0.7} onChange={(v) => set('land', v)} format={(v) => `${Math.round(v * 100)}%`} />
          ) : (
            <Slider label={map.flat ? t('Land') : t('Land (true surface area)')} value={s.land} min={0.03} max={0.7} onChange={(v) => set('land', v)} format={(v) => `${Math.round(v * 100)}% · ${formatArea(v * mapKm2, units)}`} />
          )}
          <Slider label={t('Mountain height')} value={s.mountains} min={0} max={1} onChange={(v) => set('mountains', v)} format={(v) => t('up to {h}', { h: formatHeight(v * (planet?.maxElevation ?? 10000) * 0.95, units) })} />
          <Slider label={t('Mountain ranges')} value={s.ranges} min={0} max={1} onChange={(v) => set('ranges', v)} format={(v) => (v < 0.03 ? t('None') : describe(v * 2 - 1, [t('Few'), t('Some'), t('As on Earth'), t('Many'), t('Mostly mountains')]))} />
          {info.mountainAge && <Slider label={t('Mountain age')} value={s.age} min={-1} max={1} onChange={(v) => set('age', v)} format={(v) => describe(v, [t('Young: high and sharp'), t('Younger'), t('As the world has them'), t('Older'), t('Ancient: low and worn')])} />}
          <Slider label={t('Hills')} value={s.hills} min={0} max={1} onChange={(v) => set('hills', v)} format={(v) => describe(v * 2 - 1, [t('Flat plains'), t('Gentle'), t('As on Earth'), t('Hilly'), t('Rugged')])} />
          <Slider label={t('Temperature')} value={s.warmth} min={-1} max={1} onChange={(v) => set('warmth', v)} format={(v) => describe(v, [t('Ice age'), t('Cool'), t('Earth-like'), t('Earth-like'), t('Warm'), t('Hothouse')])} />
          <Slider label={t('Rainfall')} value={s.wetness} min={-1} max={1} onChange={(v) => set('wetness', v)} format={(v) => describe(v, [t('Arid'), t('Dry'), t('Earth-like'), t('Earth-like'), t('Wet'), t('Lush')])} />
          {map.flat && !preset.surface && <WindSettings choices={choices} />}
          <Segmented label={t('Rivers')} value={s.rivers} onChange={(v) => set('rivers', v)} options={amounts} />
          <Toggle label={t('Paint biomes by climate')} checked={s.biomes} onChange={(v) => set('biomes', v)} />
          <Toggle label={t('Scatter named settlements')} checked={s.settlements} onChange={(v) => set('settlements', v)} />
        </div>
      )}
    </>
  );
}
