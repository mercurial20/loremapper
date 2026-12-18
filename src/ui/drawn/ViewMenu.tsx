import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import { useSay } from '../../i18n/drawn';
import type { DrawnStyleId, DrawnView, PlaceMark } from '../../model/drawn/types';
import { DRAWN_STYLES, type DrawnStyle } from '../../render/drawn/styles';
import { useDrawn } from '../../store/drawn';
import { Segmented, Slider } from '../controls/controls';

/*
 * How a drawn map is shown, as a world's map has it in its View menu (ui/topbar/ViewMenu.tsx):
 * its style, what is shown on it besides what it holds, and how tall its buildings stand.
 */

const rgb = (c: readonly number[]) => `rgb(${c.join(',')})`;

/** A tiny island drawn in a style's own colours. */
function StyleThumb({ s }: { s: DrawnStyle }) {
  return (
    <svg className="style-thumb" viewBox="0 0 64 36" aria-hidden>
      <rect width="64" height="36" fill={rgb(s.water.color)} />
      <path d="M8 26 C10 14 22 8 34 9 C46 10 58 16 56 25 C54 32 40 33 30 31 C20 30 7 34 8 26 Z" fill="none" stroke={rgb(s.shore.rippleInk)} strokeWidth={0.6} opacity={s.shore.ripples.length ? 0.8 : 0} />
      <path d="M12 25 C14 16 23 12 33 12 C44 12 53 17 52 24 C51 29 40 30 31 28 C22 27 11 31 12 25 Z" fill={rgb(s.land.color)} stroke={s.ink} strokeWidth={Math.min(1.6, s.shore.width * 0.7)} />
      <path d="M30 22 L37 13 L42 19 L46 15 L50 23 Z" fill="none" stroke={s.ink} strokeWidth={0.9} />
    </svg>
  );
}

export function ViewMenu() {
  const { t } = useTranslation();
  const say = useSay();
  const doc = useDrawn((s) => s.doc);
  if (!doc) return null;
  const view = doc.view;
  const { apply, live, commit } = useDrawn.getState();
  const set = (p: Partial<DrawnView>) => apply(t('View'), (d) => ({ ...d, view: { ...d.view, ...p } }));
  const planet = doc.kind === 'planet';
  const current = DRAWN_STYLES[view.style];
  const chip = (label: string, on: boolean, toggle: () => void, title?: string) => (
    <button className={'view-chip' + (on ? ' on' : '')} onClick={toggle} aria-pressed={on} title={title}>
      {on && <Check size={12} />} {label}
    </button>
  );
  return (
    <div className="view-menu">
      <h4>{t('Map style')}</h4>
      <div className="style-tiles">
        {(Object.keys(DRAWN_STYLES) as DrawnStyleId[]).map((id) => {
          const s = DRAWN_STYLES[id];
          return (
            <button
              key={id}
              className={'style-tile' + (view.style === id ? ' on' : '')}
              onClick={() => {
                set({ style: id });
                track('style_changed', { style: id });
              }}
              title={say(s.help)}
              aria-pressed={view.style === id}
            >
              <StyleThumb s={s} />
              <span>{say(s.name)}</span>
            </button>
          );
        })}
      </div>
      <p className="style-desc">{say(current.help)}</p>
      <h4>{t('Show on map')}</h4>
      <div className="view-chips">
        {chip(t('Settlements'), view.marks !== 'off', () => set({ marks: view.marks === 'off' ? 'symbol' : 'off' }), t('A mark where a village, a hamlet or a lone building stands, when its houses are too small to see'))}
        {chip(t('Coastal ripples'), view.ripples !== false, () => set({ ripples: view.ripples === false }))}
        {chip(planet ? t('Lat / long grid') : t('Distance grid'), !!view.grid, () => set({ grid: !view.grid }))}
        {planet && chip(t('Repeat sideways'), view.repeat !== false, () => set({ repeat: view.repeat === false }), t('Only changes how the planet is shown: it stays round and continuous'))}
      </div>
      <div onPointerUp={() => commit(t('Building depth'))} onKeyUp={() => commit(t('Building depth'))}>
        <Slider
          label={t('Building depth')}
          hint={say('Zoom in to see facades. Set to zero for the overhead view.')}
          value={Math.round(view.tilt * 100)}
          min={0}
          max={100}
          step={5}
          format={(v) => (v === 0 ? t('From above') : `${v}%`)}
          onChange={(v) => live((d) => ({ ...d, view: { ...d.view, tilt: v / 100 } }))}
        />
      </div>
      {view.marks !== 'off' && (
        <Segmented
          label={t('Settlements shown as')}
          value={view.marks}
          options={[
            { value: 'symbol', label: t('Symbol') },
            { value: 'drawing', label: say('Drawing') },
          ]}
          onChange={(v) => set({ marks: v as PlaceMark })}
        />
      )}
    </div>
  );
}
