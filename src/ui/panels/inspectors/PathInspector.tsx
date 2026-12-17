import { formatLength } from '../../../core/units';
import { areaLakeAt, areaLakeInfo, areaLakeRecord } from '../../../editor/areaLakes';
import { updateFeature } from '../../../editor/commands';
import { editor } from '../../../editor/Editor';
import type { NameStyleKey, PathFeature, RoadStyle, RoadClass, RoadSurface } from '../../../model/types';
import { mapSpan, PATH_SHARE_MAX, PATH_SHARE_MIN, pathNameGroup, pathNameStyle } from '../../../model/names';
import { ownStylePatch } from '../../../editor/names';
import { ItemNameStyle } from '../NameStyles';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { useViewInfo } from '../../../store/viewInfo';
import { pathLine } from '../../../model/curves';
import { ColorField, Hint, MeasureField, Select, Slider, TextField, Toggle } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { t } from '../../../i18n';
import { riverEnd, tributaries } from '../../../terrain/waterLinks';
import { RiverSource, SourceWidth } from '../SourceControls';
import { RiverWidth } from '../RiverWidth';
import { widthForFlow } from '../../../model/rivers';
import { ROAD_CLASS_M, ROAD_MAX_M, ROAD_MIN_M, roadClass, roadSurface, roadWidthM } from '../../../model/roads';
import { nameAt } from '../../../editor/geography/names';
import { Actions } from './Actions';
import { geo, longSide } from './shared';

/** A river, a road or a border: its name, its kind and look, its width, and for a river where it ends and how its land is cut. */
export function PathInspector({ p }: { p: PathFeature }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const zoom = useViewInfo((s) => s.zoom);
  const upd = (patch: Partial<PathFeature>, key: string) => updateFeature('path', p.id, patch, t('Edit path'), `${key}:${p.id}`);
  const g = geo();
  const doc = useDoc((s) => s.doc);
  // where it flows changes with the lakes and the coast as well
  useEditor((s) => s.lakeRev);
  useEditor((s) => s.geography);
  const tribs = p.kind === 'river' ? tributaries(useDoc.getState().doc.paths, p.id) : [];
  const span = editor.model ? mapSpan(editor.model.W, editor.model.H) : 1000;
  let len = 0;
  const pts = pathLine(p, 1, 2);
  for (let i = 1; i < pts.length; i++) len += g.distanceKm(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  return (
    <>
      <TextField label={t('Name')} value={p.name} placeholder={p.kind === 'river' ? t('e.g. River Ael') : p.kind === 'border' ? t('e.g. The Northern March') : t('e.g. King’s Road')} onChange={(v) => upd({ name: v }, 'name')} />
      {p.name.trim() && !p.oxbow && (
        <>
          <Toggle label={t('Show name on map')} checked={p.showName ?? true} onChange={(v) => upd({ showName: v }, 'showname')} />
          {(p.showName ?? true) && (
            <>
              <Slider label={t('Name along it')} value={p.nameAt ?? 0.5} min={0.05} max={0.95} step={0.01} onChange={(v) => upd({ nameAt: v }, 'nameat')} format={(v) => `${Math.round(v * 100)}%`} hint={t('Or drag the name along it on the map.')} />
              <ItemNameStyle
                group={pathNameGroup(doc, p).id}
                onGroup={(id) => upd({ nameGroup: id }, 'namegroup')}
                style={pathNameStyle(doc, p, longSide())}
                own={Object.keys(p.nameStyle ?? {}) as NameStyleKey[]}
                onSet={(k, v) => upd({ nameStyle: ownStylePatch(p.nameStyle, k, v) }, 'ns-' + k)}
                onReset={(k) => upd({ nameStyle: ownStylePatch(p.nameStyle, k, undefined) }, 'ns-' + k)}
                onResetAll={() => upd({ nameStyle: undefined }, 'ns-all')}
                sample={p.name}
              />
            </>
          )}
        </>
      )}
      <div className="kv">
        <span>{t('Length')}</span>
        <b>{formatLength(len, units)}</b>
      </div>
      {p.kind === 'river' && p.source && doc.sources[p.source] && !p.oxbow ? (
        <SourceWidth src={doc.sources[p.source]} />
      ) : p.kind === 'river' && p.physicalWidth ? (
        <RiverWidth value={p.width * g.kmPerCellY * 1000} onChange={(m) => upd({ width: m / (g.kmPerCellY * 1000) }, 'width')} />
      ) : (
        <Slider
          label={p.kind === 'river' && tribs.length > 0 && !p.flow && p.widenBelowTributaries ? t('Width at the mouth') : t('Width')}
          value={p.width}
          min={Math.min(p.width, PATH_SHARE_MIN * span)}
          max={Math.max(p.width, PATH_SHARE_MAX * span)}
          log
          onChange={(v) => upd({ width: v }, 'width')}
          format={(v) => `${formatLength(v * g.kmPerCellY, units)} · ${(v * zoom).toFixed(1)} px`}
          hint={p.kind === 'river' && tribs.length > 0 && !p.flow && p.widenBelowTributaries ? t('How wide the river is where it ends, its tributaries’ water included; above them it is narrower.') : undefined}
        />
      )}
      {p.kind === 'river' && !p.physicalWidth && !(p.source && doc.sources[p.source]) && (
        <button className="btn" onClick={() => upd({ width: p.flow?.length === p.points.length ? widthForFlow(Math.max(...p.flow), g.kmPerCellY) : p.width, physicalWidth: true }, 'width')}>
          {t('True width')}
        </button>
      )}
      {p.kind === 'river' ? (
        // a river is the map's water, so it has no colour of its own
        <>
          {p.source && <RiverSource id={p.source} />}
          {p.oxbow ? (
            <Hint>{t('An oxbow lake: a loop the river once made, cut off when it broke through the neck, standing water beside it now.')}</Hint>
          ) : (
            <div className="kv">
              <span>{t('Flows into')}</span>
              <b>{flowsInto(p)}</b>
            </div>
          )}
          {tribs.length > 0 && (
            <div className="kv">
              <span>{t('Tributaries')}</span>
              <b>{tribs.map((x) => x.name || t('unnamed')).join(', ')}</b>
            </div>
          )}
        </>
      ) : (
        <ColorField
          label={t('Colour')}
          value={p.color}
          swatches={p.kind === 'border' ? ['#5a2a22', '#8a2e2e', '#2b2016', '#1f3550', '#4b3a2a', '#000000'] : ['#7a5532', '#4b3a2a', '#9a7b52', '#8a2e2e', '#2d2216', '#5c6b73']}
          onChange={(v) => upd({ color: v }, 'color')}
        />
      )}
      {p.kind === 'border' ? (
        <>
          <Select<RoadStyle>
            label={t('Line style')}
            value={p.style}
            options={[
              { value: 'dashed', label: t('Dashed') },
              { value: 'solid', label: t('Solid') },
              { value: 'dotted', label: t('Dotted') },
              { value: 'double', label: t('Double') },
            ]}
            onChange={(v) => upd({ style: v }, 'style')}
          />
          <Hint>{t('The realms filled on both sides share this line: move it, and they follow. It shows and hides with the Territories layer.')}</Hint>
        </>
      ) : p.kind === 'road' ? (
        <>
          <Select<RoadStyle>
            label={t('Line style from afar')}
            value={p.style}
            options={[
              { value: 'dashed', label: t('Dashed track') },
              { value: 'solid', label: t('Paved') },
              { value: 'dotted', label: t('Footpath (dotted)') },
              { value: 'double', label: t('Highway (double)') },
            ]}
            onChange={(v) => upd({ style: v }, 'style')}
          />
          {/* what the road is, close up: its class, its true width, what it is paved with */}
          <Select<RoadClass>
            label={t('Class')}
            value={roadClass(p)}
            options={[
              { value: 'trail', label: t('Trail') },
              { value: 'road', label: t('Road') },
              { value: 'highway', label: t('Highway') },
            ]}
            // (a new class brings its own width, unless one was set by hand)
            onChange={(v) => upd({ roadClass: v, ...(p.widthM === undefined || p.widthM === ROAD_CLASS_M[roadClass(p)] ? { widthM: undefined } : {}) }, 'class')}
          />
          <MeasureField label={t('True width')} kind="height" value={roadWidthM(p)} min={ROAD_MIN_M} max={ROAD_MAX_M} step={{ metric: 0.5, imperial: 1 }} onChange={(v) => upd({ widthM: v }, 'widthM')} />
          <Select<RoadSurface>
            label={t('Surface')}
            value={roadSurface(p)}
            options={[
              { value: 'stone', label: t('Stone') },
              { value: 'gravel', label: t('Gravel') },
              { value: 'dirt', label: t('Dirt') },
              { value: 'asphalt', label: t('Asphalt') },
            ]}
            onChange={(v) => upd({ surface: v }, 'surface')}
          />
          <Hint>{t('From afar a road is a line no thicker than its class allows (trails fade out first); close up, once it is a few pixels wide, it is drawn as itself, as wide as it truly is.')}</Hint>
          <Toggle label={t('Straight from point to point')} hint={t('A corner at each of its points, the road straight between them; off, a smooth curve through them')} checked={!!p.corners} onChange={(v) => upd({ corners: v || undefined }, 'corners')} />
        </>
      ) : (
        // a river from a source is as wide as the water it carries, and runs the way the water does
        <>
          {!p.source && !p.oxbow && !p.flow && (
            <Toggle
              label={t('Follow the land')}
              checked={!!p.followLand}
              onChange={(followLand) => upd({ followLand }, 'followLand')}
              hint={t('When the terrain changes, the river looks for a lower route around new obstacles.')}
            />
          )}
          {!p.flow && <Toggle label={t('Taper from source to mouth')} checked={p.taper} onChange={(v) => upd({ taper: v }, 'taper')} />}
          {tribs.length > 0 && (
            <Toggle
              label={t('Widen below tributaries')}
              checked={p.widenBelowTributaries === true}
              onChange={(v) => upd({ widenBelowTributaries: v || undefined }, 'widen')}
              hint={t('Off: the river keeps its width whatever joins it. On: it widens below each tributary, and its width is the width at its mouth.')}
            />
          )}
        </>
      )}
      {!p.source && (
        <button className="btn" onClick={() => updateFeature('path', p.id, { points: p.points.slice().reverse() }, t('Reverse path'))}>
          {t('Reverse direction')}
        </button>
      )}
      <Hint>{t('Drag the control points to reshape. Double-click the line to add a point; Alt-click a point to delete it.')}</Hint>
      <Actions locked={p.locked} hidden={p.hidden} onLock={() => upd({ locked: !p.locked }, 'lock')} onHide={() => upd({ hidden: !p.hidden }, 'hide')} />
    </>
  );
}

/** Where a river ends, in words (read off the map: a lake removed since leaves it on land). */
function flowsInto(p: PathFeature): string {
  const model = editor.model;
  const paths = useDoc.getState().doc.paths;
  if (!model) return '';
  const end = riverEnd(model, paths, p);
  if (end.kind === 'river') return paths[end.id].name || t('another river');
  const lake = areaLakeAt(...p.points[p.points.length - 1]);
  if (lake) {
    const info = areaLakeInfo(lake);
    return (info && areaLakeRecord(lake, info)?.record.name) || t('a lake');
  }
  if (end.kind === 'sea') return nameAt(p.points[p.points.length - 1][0], p.points[p.points.length - 1][1]) ?? t('the sea');
  if (end.kind === 'lake') return nameAt((end.cell % model.W) + 0.5, Math.floor(end.cell / model.W) + 0.5) ?? t('a lake');
  return t('nowhere (it ends on land)');
}
