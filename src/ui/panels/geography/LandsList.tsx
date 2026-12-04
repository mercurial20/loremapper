import { LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { defaultName, kindLabel, regionName } from '../../../editor/geography/names';
import { ensureGeography, freshGeography } from '../../../editor/geography/current';
import { formatArea } from '../../../core/units';
import { showAreaLake } from '../../../editor/areaLakes';
import { showRegion } from '../../../editor/geography/inspect';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import type { RegionInfo } from '../../../terrain/geography';
import { Hint, Segmented } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';
import { UnitsToggle } from './RegionInspector';

/** Every landmass (or body of water), largest first. */
export function LandsList() {
  const { t } = useTranslation();
  const geography = useEditor((s) => s.geography);
  const busy = useEditor((s) => s.geoBusy);
  const units = useEditor((s) => s.units);
  const inspect = useEditor((s) => s.inspect);
  const names = useDoc((s) => s.doc.regionNames);
  const areas = useDoc((s) => s.doc.areas);
  const [tab, setTab] = useState<'land' | 'water'>('land');
  const [showSmall, setShowSmall] = useState(false);
  useEffect(() => {
    void ensureGeography();
  });
  if (!geography) {
    return (
      <p className="hint">
        <LoaderCircle className="spin" size={13} /> {t('Measuring the map…')}
      </p>
    );
  }
  const g = freshGeography();
  const count = (k: RegionInfo['kind']) => geography.land.filter((r) => r.kind === k).length;
  const list = tab === 'land' ? geography.land : geography.water;
  const small = (r: RegionInfo) => r.kind === 'islet' || r.kind === 'lake';
  const shown = list.filter((r) => showSmall || !small(r));
  const hidden = list.length - shown.length;
  return (
    <>
      <p className="hint">
        {t('Continents: {n}', { n: count('continent') })} · {t('Islands: {n}', { n: count('island') })} · {t('Islets: {n}', { n: count('islet') })}
        <br />
        {t('Land {pct}% · {area}', { pct: formatNumber((geography.landKm2 / geography.mapKm2) * 100, 1), area: formatArea(geography.landKm2, units) })}
        {busy && (
          <>
            {' '}
            <LoaderCircle className="spin" size={11} />
          </>
        )}
      </p>
      <div className="grid2">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'land', label: t('Land') },
            { value: 'water', label: t('Water') },
          ]}
        />
        <UnitsToggle compact />
      </div>
      <ul className="region-list">
        {shown.map((r) => {
          const on = inspect?.land === r.land && inspect.id === r.id;
          const name = (g && regionName(g, r, names)?.name) || defaultName(geography, r);
          return (
            <li key={`${r.land}-${r.id}`}>
              <button className={on ? 'on' : ''} onClick={() => showRegion(r)} title={t('Show on the map')}>
                <span className="region-name">
                  {name}
                  <small>{kindLabel(r.kind)}</small>
                </span>
                <span className="region-size">{formatArea(r.areaKm2, units)}</span>
              </button>
            </li>
          );
        })}
        {/* the lakes made in detail areas: on their areas' own grids, known to the world by what it keeps of them */}
        {tab === 'water' &&
          Object.values(areas).flatMap((area) =>
            (area.lakes ?? []).map((lake) => (
              <li key={`area-${area.id}-${lake.id}`}>
                <button onClick={() => void showAreaLake(area.id, lake)} title={t('Show on the map')}>
                  <span className="region-name">
                    {lake.name || t('Lake in {area}', { area: area.name })}
                    <small>{kindLabel('lake')}</small>
                  </span>
                  <span className="region-size">{formatArea(lake.areaKm2, units)}</span>
                </button>
              </li>
            )),
          )}
      </ul>
      {hidden > 0 && (
        <button className="btn small" onClick={() => setShowSmall(true)}>
          {tab === 'land' ? t('Show smaller islets ({n})', { n: hidden }) : t('Show smaller lakes ({n})', { n: hidden })}
        </button>
      )}
      <Hint>{useEditor.getState().readOnly ? t('Tap land or water on the map to see its size.') : t('Use the Info tool (I): point at land or water to see its name and size, click it for the full card.')}</Hint>
    </>
  );
}
