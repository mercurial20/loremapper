import { List, Type } from 'lucide-react';
import { editor } from '../../../editor/Editor';
import { defaultName, kindLabel, labelRegion, regionLabel, regionName, setRegionName } from '../../../editor/geography/names';
import { formatArea, formatLength as formatDistance, formatHeight } from '../../../core/units';
import { freshGeography } from '../../../editor/geography/current';
import { realmsOn } from '../../../editor/geography/realms';
import { setUnits } from '../../../store/editorStore';
import { formatLength } from '../../../core/units';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import type { RegionInfo } from '../../../terrain/geography';
import { Hint, Segmented, TextField } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';

const lat = (y: number) => {
  const H = editor.model?.H ?? 1;
  const d = 90 - (y / H) * 180;
  return `${Math.abs(d).toFixed(0)}°${d >= 0 ? 'N' : 'S'}`;
};

/** Metric (km, m) or imperial (mi, ft) for every size shown in the geography panels. */
export function UnitsToggle({ compact }: { compact?: boolean }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  return (
    <Segmented
      value={units}
      onChange={setUnits}
      options={[
        { value: 'metric', label: compact ? t('Metric') : t('Metric · km, m'), title: t('Kilometres, square kilometres and metres') },
        { value: 'imperial', label: compact ? t('Imperial') : t('Imperial · mi, ft'), title: t('Miles, square miles and feet') },
      ]}
    />
  );
}

/** Facts about the landmass or body of water the user clicked. */
export function RegionInspector({ r }: { r: RegionInfo }) {
  const { t } = useTranslation();
  const readOnly = useEditor((s) => s.readOnly);
  const geography = useEditor((s) => s.geography)!;
  const units = useEditor((s) => s.units);
  const peaks = useEditor((s) => s.peaks);
  const names = useDoc((s) => s.doc.regionNames);
  useDoc((s) => s.doc.territories);
  const g = freshGeography();
  // (an islet or a pond the map draws and none of its cells holds: it is measured, not yet named)
  const small = r.id < 0;
  const pinned = g && !small ? regionName(g, r, names) : null;
  const placeholder = small ? kindLabel(r.kind) : defaultName(geography, r);
  useDoc((s) => s.doc.labels);
  const onMap = !small && !!regionLabel(r);
  const share = r.land ? r.areaKm2 / Math.max(1, geography.landKm2) : r.areaKm2 / geography.mapKm2;
  const peak = r.land ? peaks.find((p) => p.name && Math.hypot(p.x - r.extremeX, p.y - r.extremeY) < 6) : undefined;
  const W = editor.model?.W ?? 1;
  const flat = !!editor.model?.geo.flat;
  const cellKm = editor.model?.geo.cellKm ?? 1;
  // (a small body's size on the ground: a cell's height, and its breadth at that latitude)
  const geo = editor.model?.geo;
  const downKm = geo?.kmPerCellY ?? 1;
  const acrossKm = geo ? geo.cellAreaKm2(Math.floor(r.cy)) / downKm : 1;
  const lonSpan = Math.min(360, ((r.x1 - r.x0) / W) * 360);
  const realms = g && r.land && !small ? realmsOn(g, r) : [];
  return (
    <>
      {readOnly || small ? (
        <h4 className="viewer-title">{pinned?.name || placeholder}</h4>
      ) : (
        <TextField label={t('Name')} value={pinned?.name ?? ''} placeholder={placeholder} onChange={(v) => setRegionName(r, v)} />
      )}
      <div className="region-area">
        <b>{formatArea(r.areaKm2, units)}</b>
        <span>
          {r.land ? t('{pct}% of all land', { pct: formatNumber(share * 100, share < 0.01 ? 2 : 1) }) : t('{pct}% of the planet', { pct: formatNumber(share * 100, share < 0.01 ? 2 : 1) })}
        </span>
      </div>
      <UnitsToggle />
      <div className="kv">
        <span>{t('Type')}</span>
        <b>{kindLabel(r.kind)}</b>
      </div>
      <div className="kv">
        <span>{t('Coastline')}</span>
        <b>≈ {formatDistance(r.coastKm, units)}</b>
      </div>
      {/* (an islet or a pond of the drawn shore has no ground of its own in the map's cells: no heights to tell) */}
      {!small && (
        <>
          <div className="kv">
            <span>{r.land ? t('Highest point') : t('Deepest point')}</span>
            <b>
              {formatHeight(Math.abs(r.extreme), units)}
              {peak ? ` · ${peak.name}` : ''}
            </b>
          </div>
          <div className="kv">
            <span>{r.land ? t('Mean elevation') : t('Mean depth')}</span>
            <b>{formatHeight(Math.abs(r.mean), units)}</b>
          </div>
        </>
      )}
      {r.kind !== 'ocean' && (
        <div className="kv">
          <span>{flat || small ? t('Extent') : t('Spans')}</span>
          <b>
            {small
              ? `${formatLength((r.x1 - r.x0) * acrossKm, units)} × ${formatLength((r.y1 - r.y0) * downKm, units)}`
              : flat
              ? `${formatLength((r.x1 - r.x0) * cellKm, units)} × ${formatLength((r.y1 - r.y0) * cellKm, units)}`
              : `${lat(r.y0)} – ${lat(r.y1)} · ${lonSpan.toFixed(0)}° of longitude`}
          </b>
        </div>
      )}
      {realms.length > 0 && (
        <div className="kv">
          <span>{t('Realms')}</span>
          <b>{realms.join(', ')}</b>
        </div>
      )}
      <div className="btn-row">
        {!readOnly && !small && (
          <button className="btn small" onClick={() => labelRegion(r, pinned?.name || placeholder)} title={onMap ? t('Select the name written on the map') : t('Write the name on the map: it follows the name and goes with the land or water it names')}>
            <Type size={13} /> {onMap ? t('Name on the map') : t('Write name on map')}
          </button>
        )}
        <button
          className="btn small"
          onClick={() => {
            const st = useEditor.getState();
            st.set({ geoListOpen: true });
            // in the editor the list is in the World task's panel
            if (!st.readOnly) st.set({ task: 'world', taskPanelOpen: true });
          }}
        >
          <List size={13} /> {t('All lands & seas')}
        </button>
      </div>
      <Hint>{t('Areas are measured on the sphere. The coastline length depends on the map\'s resolution, like real coastlines.')}</Hint>
    </>
  );
}
