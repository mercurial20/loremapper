import { useTranslation } from 'react-i18next';
import { PresetGlyph } from './PresetGlyph';
import { presetsFor, type Preset } from './presets';
import type { MapKind } from './useWorldChoices';

/** The kinds of world to choose from: those that replace the whole map, those that add land in view, and a line about the one chosen. */
export function PresetPicker({ map, chosen, onChoose }: { map: MapKind; chosen: Preset; onChoose: (p: Preset) => void }) {
  const { t } = useTranslation();
  const { world, inView } = presetsFor(map);
  const card = (p: Preset) => (
    <button key={p.id} className={'preset-card' + (p.id === chosen.id ? ' on' : '')} onClick={() => onChoose(p)} title={t(p.desc)}>
      <PresetGlyph blobs={p.glyph} view={p.view} surface={p.surface} />
      <span>{t(p.label)}</span>
    </button>
  );
  return (
    <>
      <h3 className="gen-h">
        {map.flat ? t('Whole map') : t('Whole planet')} <small>{t('replaces the map')}</small>
      </h3>
      <div className="preset-grid">{world.map(card)}</div>
      <h3 className="gen-h">
        {t('In the current view')} <small>{t('adds to the map')}</small>
      </h3>
      <div className="preset-grid two">{inView.map(card)}</div>
      <p className="hint">{t(chosen.desc)}</p>
    </>
  );
}
