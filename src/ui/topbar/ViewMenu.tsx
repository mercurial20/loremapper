import { Check } from 'lucide-react';
import type { StylePresetId } from '../../model/types';
import { STYLE_PRESETS } from '../../render/styles';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { useDrawProbes } from '../../store/viewInfo';
import { formatHeight } from '../../core/units';
import { editor } from '../../editor/Editor';
import { Segmented, Slider } from '../controls/controls';
import { track } from '../../analytics';
import { useTranslation } from 'react-i18next';
import { ProjectionControls } from './ProjectionControls';

/** A tiny island drawn in a style's own colours. */
function StyleThumb({ s }: { s: (typeof STYLE_PRESETS)[StylePresetId] }) {
  const land = (t: number) => s.land.reduce((c, [at, col]) => (at <= t ? col : c), s.land[0][1]);
  const water = (t: number) => s.water.reduce((c, [at, col]) => (at <= t ? col : c), s.water[0][1]);
  return (
    <svg className="style-thumb" viewBox="0 0 64 36" aria-hidden>
      <rect width="64" height="36" fill={water(0.6)} />
      <path d="M8 26 C10 14 22 8 34 9 C46 10 58 16 56 25 C54 32 40 33 30 31 C20 30 7 34 8 26 Z" fill={water(0.05)} />
      <path d="M12 25 C14 16 23 12 33 12 C44 12 53 17 52 24 C51 29 40 30 31 28 C22 27 11 31 12 25 Z" fill={land(0.01)} stroke={s.coastInk} strokeWidth={Math.min(1.6, s.coastWidth * 0.55)} />
      <path d="M17 24 C20 19 26 17 30 19 C33 21 28 25 22 26 Z" fill={s.biomes[1]} />
      <path d="M30 22 L37 13 L42 19 L46 15 L50 23 Z" fill={land(0.5)} />
      <path d="M35 15.5 L37 13 L39 15.5 Z M44.6 16.6 L46 15 L47.3 16.8 Z" fill={land(1)} />
    </svg>
  );
}

export function ViewMenu() {
  const { t } = useTranslation();
  const view = useDoc((s) => s.doc.view);
  const setView = useDoc((s) => s.setView);
  const units = useEditor((s) => s.units);
  const rise = useDrawProbes((s) => s.buildingRise);
  useDoc((s) => s.meta);
  const flat = !!editor.model?.geo.flat;
  const current = STYLE_PRESETS[view.style] ?? STYLE_PRESETS.parchment;
  const chip = (label: string, on: boolean, toggle: () => void, title?: string) => (
    <button className={'view-chip' + (on ? ' on' : '')} onClick={toggle} aria-pressed={on} title={title}>
      {on && <Check size={12} />} {label}
    </button>
  );
  return (
    <div className="view-menu">
      <h4>{t('Map style')}</h4>
      <div className="style-tiles">
        {(Object.keys(STYLE_PRESETS) as StylePresetId[]).map((id) => {
          const s = STYLE_PRESETS[id];
          return (
            <button key={id} className={'style-tile' + (view.style === id ? ' on' : '')} onClick={() => {
                setView({ style: id });
                track('style_changed', { style: id });
              }}
              title={t(s.description)}
              aria-pressed={view.style === id}
            >
              <StyleThumb s={s} />
              <span>{t(s.name)}</span>
            </button>
          );
        })}
      </div>
      <p className="style-desc">{t(current.description)}</p>
      {!flat && <ProjectionControls />}
      <h4>{t('Relief')}</h4>
      <Slider label={t('Hill shading')} value={view.hillshade} min={0} max={2} step={0.05} onChange={(v) => setView({ hillshade: v })} format={(v) => `${Math.round(v * 100)}%`} />
      <Slider
        label={t('Biome edges')}
        value={view.biomeSoftness ?? 0.7}
        min={0}
        max={1}
        step={0.05}
        onChange={(v) => setView({ biomeSoftness: v })}
        format={(v) => (v < 0.2 ? t('Crisp') : v < 0.5 ? t('Natural') : v < 0.8 ? t('Soft') : t('Very soft'))}
      />
      <h4>{t('Show on map')}</h4>
      <div className="view-chips">
        {chip(t('Contours'), view.contours, () => setView({ contours: !view.contours }), t('Contour lines'))}
        {chip(t('Height colours'), view.heightOverlay, () => setView({ heightOverlay: !view.heightOverlay }), t('Hypsometric tints by elevation'))}
        {chip(t('Peaks'), view.showPeaks, () => setView({ showPeaks: !view.showPeaks }), t('Peak markers with their heights'))}
        {chip(t('Settlements'), view.settlements !== 'off', () => setView({ settlements: view.settlements === 'off' ? 'symbol' : 'off' }), t('A mark where a village, a hamlet or a lone building stands, when its houses are too small to see'))}
        {chip(t('Coastal ripples'), view.coastRipples, () => setView({ coastRipples: !view.coastRipples }))}
        {chip(flat ? t('Distance grid') : t('Lat / long grid'), view.graticule, () => setView({ graticule: !view.graticule }))}
        {!flat && chip(t('Repeat sideways'), view.repeat !== false, () => setView({ repeat: view.repeat === false }), t('Only changes how the planet is shown: it stays round and continuous'))}
      </div>
      {view.contours && (
        <Segmented
          label={t('Contour interval')}
          value={String(view.contourInterval)}
          options={['100', '250', '500', '1000', '2000'].map((v) => ({
            value: v,
            label: units === 'imperial' ? formatHeight(Number(v), units) : `${Number(v) >= 1000 ? Number(v) / 1000 + 'k' : v}`,
          }))}
          onChange={(v) => setView({ contourInterval: Number(v) })}
        />
      )}
      <Slider
        label={t('Building depth')}
        hint={t('Zoom in to see facades. Set to zero for the original overhead view. Saved in this browser for this map.')}
        value={Math.round(rise * 100)}
        min={0}
        max={100}
        step={5}
        format={(v) => v === 0 ? t('From above') : `${v}%`}
        onChange={(v) => useDrawProbes.setState({ buildingRise: v / 100 })}
      />
      {view.settlements !== 'off' && (
        <Segmented
          label={t('Settlements shown as')}
          value={view.settlements ?? 'symbol'}
          options={[
            { value: 'symbol', label: t('Symbol') },
            { value: 'building', label: t('Chief building') },
          ]}
          onChange={(v) => setView({ settlements: v as 'symbol' | 'building' })}
        />
      )}
      {view.showPeaks && (
        <Slider label={t('Show peaks above')} value={view.peakMinElevation} min={300} max={9000} step={100} onChange={(v) => setView({ peakMinElevation: v })} format={(v) => formatHeight(v, units)} />
      )}
    </div>
  );
}
