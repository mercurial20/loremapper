import { BIOMES } from '../core/planet';
import { formatArea, formatHeight, formatLatLon, formatLength, formatPosition } from '../core/units';
import { editor } from '../editor/Editor';
import { defaultName, kindLabel, regionName } from '../editor/geography/names';
import { freshGeography, regionAt } from '../editor/geography/current';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { useDrawProbes, useFineInfo, useViewInfo } from '../store/viewInfo';
import { formatNumber } from '../i18n';
import { useTranslation } from 'react-i18next';

/** Info tool: name, kind and size of the landmass or water body under the cursor. */
/** The land or water of the cell under the pointer, where the map draws the same there (on a cape past the land's cells, or an islet no cell holds, nothing is said). */
function RegionUnderCursor({ x, y, land }: { x: number; y: number; land: boolean }) {
  const { t } = useTranslation();
  const tool = useEditor((s) => s.tool);
  const geography = useEditor((s) => s.geography);
  const busy = useEditor((s) => s.geoBusy);
  const units = useEditor((s) => s.units);
  const names = useDoc((s) => s.doc.regionNames);
  if (tool !== 'select') return null;
  const g = freshGeography();
  if (!g || !geography) return <span className="sb-item muted">{busy ? t('Measuring lands and seas…') : ''}</span>;
  const r = regionAt(g, x, y);
  if (!r || r.land !== land) return null;
  const name = regionName(g, r, names)?.name || defaultName(geography, r);
  return (
    <span className={'sb-item region ' + (r.land ? 'land' : 'sea')}>
      <b>{name}</b>
      {name.startsWith(kindLabel(r.kind)) || r.kind === 'ocean' ? '' : ` · ${kindLabel(r.kind)}`} · {formatArea(r.areaKm2, units)}
    </span>
  );
}

/**
 * The fine land's switch (an experiment): on, the shore close up is drawn from fine tiles of data;
 * beside it the level in view, a fine cell's breadth, and what the tiles cost.
 */
function FineLandSwitch() {
  const { t } = useTranslation();
  const fine = useFineInfo();
  const units = useEditor((s) => s.units);
  return (
    <button
      className={'sb-item sb-fine' + (fine.on ? ' on' : '')}
      onClick={() => useFineInfo.setState({ on: !fine.on })}
      title={t('An experiment. On: close up, the shore is drawn from fine tiles of data, and what is picked and the height under the pointer are read from the same tiles. Off: the map draws the shore\'s detail itself, as before.')}
    >
      {fine.on
        ? fine.level
          ? t('Fine land: level {level} · cell {cell} · {tiles} tiles · {ms} ms a tile · {mb} MB', { level: fine.level, cell: formatLength(fine.cellM / 1000, units), tiles: fine.tiles, ms: fine.tileMs.toFixed(1), mb: fine.megabytes.toFixed(0) })
          : t('Fine land: on (zoom in)')
        : t('Fine land: off')}
    </button>
  );
}

/** Which drawings the land's things are drawn with close up (an experiment): gouache, or the simple pen and wash. */
function CoverSetSwitch() {
  const { t } = useTranslation();
  const set = useDrawProbes((s) => s.coverSet);
  return (
    <button
      className="sb-item sb-fine on"
      onClick={() => useDrawProbes.setState({ coverSet: set === 'gouache' ? 'ink' : 'gouache' })}
      title={t('An experiment. The look of trees and other things close up: gouache (leaves in dabs of paint), or the simple one (washes under a pen line).')}
    >
      {set === 'gouache' ? t('Close-up look: gouache') : t('Close-up look: simple')}
    </button>
  );
}

/** The switch of "cover by zoom" (an experiment): a forest's glades from the middle distance, trees of their true size close up. */
function CoverDetailSwitch() {
  const { t } = useTranslation();
  const on = useDrawProbes((s) => s.coverDetail);
  return (
    <button
      className={'sb-item sb-fine' + (on ? ' on' : '')}
      onClick={() => useDrawProbes.setState({ coverDetail: !on })}
      title={t('An experiment. On: a forest shows its glades as you come closer, and close up its tree symbols give way to trees of their true size, each at its own place. Off: as before.')}
    >
      {on ? t('Trees by zoom: on') : t('Trees by zoom: off')}
    </button>
  );
}

/** The switch of "relief first" (an experiment): under forest and snow the land's form is shaded more strongly. */
function CoverReliefSwitch() {
  const { t } = useTranslation();
  const on = useDrawProbes((s) => s.coverRelief);
  return (
    <button
      className={'sb-item sb-fine' + (on ? ' on' : '')}
      onClick={() => useDrawProbes.setState({ coverRelief: !on })}
      title={t('An experiment. On: under forest and snow the slope\'s light and shade are stronger, and tree crowns give way to them on slopes. Off: as before.')}
    >
      {on ? t('Relief under cover: on') : t('Relief under cover: off')}
    </button>
  );
}

/** The switch of the rivers' running current (an experiment). */
function WaterFlowSwitch() {
  const { t } = useTranslation();
  const on = useDrawProbes((s) => s.waterFlow);
  return (
    <button
      className={'sb-item sb-fine' + (on ? ' on' : '')}
      onClick={() => useDrawProbes.setState({ waterFlow: !on })}
      title={t('An experiment. On: close up, a river’s current runs downstream; the map is then drawn again and again while a river is in view. Off: the water stands still.')}
    >
      {on ? t('River current: on') : t('River current: off')}
    </button>
  );
}

export function StatusBar() {
  const { t } = useTranslation();
  const cursor = useEditor((s) => s.cursor);
  const stats = useEditor((s) => s.landStats);
  const zoom = useViewInfo((s) => s.zoom);
  const meta = useDoc((s) => s.meta);
  const units = useEditor((s) => s.units);
  const readOnly = useEditor((s) => s.readOnly);
  const model = editor.model;
  const geo = model?.geo;
  const kmPerPx = geo ? geo.kmPerCellY / zoom : 0;
  // (by the shore, within a metre of the sea's level, heights are told to a tenth)
  const fine = cursor && Math.abs(cursor.elevation) < 1 ? 1 : 0;
  // (dry lowland: land under the sea's level, where the map draws no water)
  const dry = !!cursor && cursor.dry && cursor.lake === null;
  return (
    <footer className="statusbar">
      {cursor ? (
        <>
          <span className="sb-item mono">{geo?.flat ? formatPosition(...geo.posKm(cursor.x, cursor.y), units) : formatLatLon(cursor.lat, cursor.lon)}</span>
          <span className={'sb-item ' + (cursor.elevation >= 0 || dry ? 'land' : 'sea')}>
            {cursor.elevation >= 0
              ? '▲ ' + t('{h} a.s.l.', { h: formatHeight(cursor.elevation, units, fine) })
              : dry
                ? '▲ ' + t('{h} below sea level', { h: formatHeight(-cursor.elevation, units, fine) })
                : '▼ ' + t('{h} deep', { h: formatHeight(-cursor.elevation, units, fine) })}
          </span>
          {cursor.lake !== null && model ? (
            <span className="sb-item sea">
              {t('Lake: level {level}, {depth} deep', { level: formatHeight(cursor.lake - model.seaLevel, units), depth: formatHeight(cursor.lake - model.seaLevel - cursor.elevation, units) })}
            </span>
          ) : (
            <span className="sb-item">{cursor.elevation >= 0 || dry ? (cursor.biome >= 0 ? t(BIOMES[cursor.biome].name) : t('Unpainted land')) : t('Water')}</span>
          )}
          {cursor.fog > 0.02 && <span className="sb-item">{t('Fog {n}%', { n: Math.round(cursor.fog * 100) })}</span>}
          <RegionUnderCursor x={cursor.x} y={cursor.y} land={cursor.lake === null && (cursor.elevation >= 0 || dry)} />
        </>
      ) : (
        <span className="sb-item muted">{readOnly ? t('Tap the map to see what is there') : t('Move over the map to inspect elevation and coordinates')}</span>
      )}
      <span className="spacer" />
      {!readOnly && <CoverSetSwitch />}
      {!readOnly && <CoverDetailSwitch />}
      {!readOnly && <CoverReliefSwitch />}
      {!readOnly && <WaterFlowSwitch />}
      {!readOnly && <FineLandSwitch />}
      {stats && meta && (
        <span className="sb-item" title={geo?.flat ? t('Land share of the whole map') : t('Measured on the sphere: each cell is weighted by its true surface area')}>
          {stats.areaKm2 > 0
            ? t('Land {pct}% · {area} · highest {h}', { pct: formatNumber(stats.fraction * 100, 1), area: formatArea(stats.areaKm2, units), h: formatHeight(Math.max(0, stats.highest), units) })
            : t('All water — raise land or use Generate')}
        </span>
      )}
      <span className="sb-item mono sb-scale" title={t('Ground distance per screen pixel (north–south)')}>1 px ≈ {formatLength(kmPerPx, units)}</span>
      {meta && (
        <span className="sb-item muted" title={geo?.flat ? t('Flat map') : t('Planet')}>
          {geo?.flat
            ? `${formatLength(geo.W * geo.cellKm, units)} × ${formatLength(geo.H * geo.cellKm, units)}`
            : `R ${formatLength(meta.planet.radiusKm, units)}`}{' '}
          · {meta.planet.gridWidth}×{meta.planet.gridHeight}
        </span>
      )}
    </footer>
  );
}
