import { ArrowDown, ArrowUp, BringToFront, Copy, FlipHorizontal2, Link2, Lock, LockOpen, Plus, RotateCcw, SendToBack, Trash2, Eye, EyeOff, Unlink, X } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useAssets } from '../../assets/library';
import { formatHeight, formatLength } from '../../core/units';
import { formatPlace } from '../format';
import {
  annotatePeak,
  combineRealm,
  deleteRefs,
  duplicateRefs,
  removePeak,
  reorderObjects,
  separatePieces,
  updateFeature,
  updateObjects,
} from '../../editor/commands';
import { editor } from '../../editor/Editor';
import { defaultName, ensureGeography, formatArea, freshGeography, landInside, regionName } from '../../editor/geography';
import type { Geography } from '../../terrain/geography';
import {
  TERRITORY_TYPES,
  TERRITORY_TYPE_LABELS,
  type BorderStyle,
  type MapLabel,
  type NameStyleKey,
  type PeakAnnotation,
  type MapObject,
  type PathFeature,
  type RoadStyle,
  type RoadClass,
  type RoadSurface,
  type Territory,
  type TerritoryType,
  type Vec2,
} from '../../model/types';
import { namedPieces, realmList, realmPieces } from '../../model/realms';
import { objectSize } from '../../model/geometry';
import { labelGroup, labelOwn, labelStyle, mapLong, mapSpan, PATH_SHARE_MAX, PATH_SHARE_MIN, objectNameGroup, objectNameStyle, pathNameGroup, pathNameStyle, peakNameGroup, peakNameStyle } from '../../model/names';
import { labelResetPatch, labelStylePatch, ownStylePatch } from '../../editor/names';
import { ItemNameStyle } from './NameStyles';
import { useDoc } from '../../store/docStore';
import { useEditor, useViewInfo } from '../../store/editorStore';
import { fixedOutline, outlineCurve, sampleSpline } from '../../render/vectorGeometry';
import { retraceNow } from '../../editor/regions';
import { ColorField, Hint, MeasureField, NumberField, Select, Slider, TextField, Toggle } from '../controls/controls';
import { useTranslation } from 'react-i18next';
import { t } from '../../i18n';
import { riverEnd, tributaries } from '../../editor/waterLinks';
import { RiverSource, SourceWidth } from './SourceControls';
import { RiverWidth } from './RiverWidth';
import { widthForFlow } from '../../model/rivers';
import { ROAD_CLASS_M, ROAD_MAX_M, ROAD_MIN_M, roadClass, roadSurface, roadWidthM } from '../../model/roads';
import { nameAt } from '../../editor/geography';

const SWATCHES = ['#b5452f', '#2f5d9a', '#3f8f5a', '#c79a2e', '#7a4aa0', '#2a8a8a', '#8f3a5c', '#5a5a5a'];

function geo() {
  return editor.model!.geo;
}

/** Three significant digits: a size typed in, not a float's tail. */
const sig = (v: number) => Number(v.toPrecision(3));

/** The map's longer side, cells (what automatic name sizes are a share of). */
function longSide() {
  return editor.model ? mapLong(editor.model.W, editor.model.H) : 2048;
}

function Actions({ locked, hidden, onLock, onHide }: { locked: boolean; hidden: boolean; onLock: () => void; onHide: () => void }) {
  const { t } = useTranslation();
  const sel = useEditor((s) => s.selection);
  return (
    <div className="btn-row">
      <button className="btn" onClick={() => duplicateRefs(sel, 12 / editor.zoom)} title={t('Duplicate (Ctrl+D)')}>
        <Copy size={14} /> {t('Duplicate')}
      </button>
      <button className={'icon-btn' + (hidden ? ' on' : '')} onClick={onHide} title={hidden ? t('Show') : t('Hide')}>
        {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
      <button className={'icon-btn' + (locked ? ' on' : '')} onClick={onLock} title={locked ? t('Unlock') : t('Lock')}>
        {locked ? <Lock size={16} /> : <LockOpen size={16} />}
      </button>
      <button className="icon-btn danger" onClick={() => deleteRefs(sel)} title={t('Delete (Del)')}>
        <Trash2 size={16} />
      </button>
    </div>
  );
}

function MetaEditor({ o }: { o: MapObject }) {
  const { t } = useTranslation();
  const entries = Object.entries(o.meta);
  const setMeta = (meta: Record<string, string>) => updateObjects([o.id], { meta }, t('Edit metadata'), 'meta:' + o.id);
  return (
    <div className="meta-editor">
      <div className="meta-head">
        <span>{t('Custom properties')}</span>
        <button
          className="icon-btn small"
          title={t('Add property')}
          onClick={() => {
            let k = 'property';
            let i = 1;
            while (k in o.meta) k = `property ${++i}`;
            setMeta({ ...o.meta, [k]: '' });
          }}
        >
          <Plus size={14} />
        </button>
      </div>
      {entries.length === 0 && <Hint>{t('Add key–value notes such as population, ruler or founding year.')}</Hint>}
      {entries.map(([k, v], i) => (
        <div className="meta-row" key={i}>
          <input
            value={k}
            onChange={(e) => {
              const next: Record<string, string> = {};
              for (const [kk, vv] of entries) next[kk === k ? e.target.value : kk] = vv;
              setMeta(next);
            }}
          />
          <input value={v} onChange={(e) => setMeta({ ...o.meta, [k]: e.target.value })} />
          <button
            className="icon-btn small"
            onClick={() => {
              const next = { ...o.meta };
              delete next[k];
              setMeta(next);
            }}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

function ObjectInspector({ o }: { o: MapObject }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const assets = useAssets((s) => s.assets);
  const a = assets.find((x) => x.id === o.assetId);
  const layers = useDoc((s) => s.doc.objectLayers);
  const selAsset = useEditor((s) => s.assetId);
  const upd = (patch: Partial<MapObject>, key: string) => updateObjects([o.id], patch, t('Edit object'), `${key}:${o.id}`);
  const g = geo();
  const doc = useDoc((s) => s.doc);
  const { w, h } = objectSize(o);
  const L = longSide();
  return (
    <>
      <div className="asset-current">
        {a ? <img src={a.url} alt="" /> : <div className="missing">?</div>}
        <div>
          <b>{a ? t(a.name) : t('Missing asset')}</b>
          <small>{a ? t(a.category) : t('The original artwork was deleted')}</small>
        </div>
        {selAsset && selAsset !== o.assetId && (
          <button className="btn small" onClick={() => upd({ assetId: selAsset }, 'asset')} title={t('Swap artwork to the asset selected in the library')}>
            {t('Swap')}
          </button>
        )}
      </div>
      <TextField label={t('Name')} value={o.name} placeholder={t('e.g. Kingsford')} onChange={(v) => upd({ name: v }, 'name')} />
      {o.name.trim() && (
        <>
          <Toggle label={t('Show name on map')} checked={o.showName ?? true} onChange={(v) => upd({ showName: v }, 'showname')} />
          {(o.showName ?? true) && (
            <>
              <div className="name-place">
                <Hint>{t('Drag the name on the map to move it.')}</Hint>
                {o.nameOffset && (
                  <button className="btn small" onClick={() => upd({ nameOffset: undefined }, 'nameoffset')}>
                    <RotateCcw size={13} /> {t('Under the symbol')}
                  </button>
                )}
              </div>
            <ItemNameStyle
              group={objectNameGroup(doc, o).id}
              onGroup={(id) => upd({ nameGroup: id }, 'namegroup')}
              style={objectNameStyle(doc, o, L)}
              own={Object.keys(o.nameStyle ?? {}) as NameStyleKey[]}
              onSet={(k, v) => upd({ nameStyle: ownStylePatch(o.nameStyle, k, v) }, 'ns-' + k)}
              onReset={(k) => upd({ nameStyle: ownStylePatch(o.nameStyle, k, undefined) }, 'ns-' + k)}
              onResetAll={() => upd({ nameStyle: undefined }, 'ns-all')}
              sample={o.name}
            />
            </>
          )}
        </>
      )}
      <TextField label={t('Description')} value={o.description} multiline onChange={(v) => upd({ description: v }, 'desc')} />
      <div className="kv">
        <span>{t('Location')}</span>
        <b>{formatPlace(g, o.x, o.y, units)}</b>
      </div>
      <div className="grid2">
        <MeasureField label={t('Width')} kind="length" value={sig(w * g.kmPerCellY)} min={0.01} step={{ metric: 1, imperial: 1 }} onChange={(v) => upd({ scale: v / g.kmPerCellY / o.size }, 'size')} />
        <MeasureField label={t('Height')} kind="length" value={sig(h * g.kmPerCellY)} min={0.01} step={{ metric: 1, imperial: 1 }} onChange={(v) => upd({ stretch: ((o.stretch ?? 1) * (v / g.kmPerCellY)) / h }, 'height')} />
      </div>
      <div className="grid2">
        <NumberField label={t('Rotation')} value={o.rotation} suffix="°" step={5} onChange={(v) => upd({ rotation: v }, 'rot')} />
        {o.stretch !== undefined && Math.abs(o.stretch - 1) > 0.005 ? (
          <button className="btn small align-end" onClick={() => upd({ stretch: undefined }, 'stretch')} title={t('Give the artwork back its own proportions')}>
            {t('Restore proportions')}
          </button>
        ) : (
          <span />
        )}
      </div>
      <Hint>{t('Drag a corner to resize, a side to stretch; Shift: free, Alt: from the centre.')}</Hint>
      <Slider label={t('Opacity')} value={o.opacity} min={0} max={1} onChange={(v) => upd({ opacity: v }, 'opacity')} format={(v) => `${Math.round(v * 100)}%`} />
      <Select label={t('Layer')} value={o.layerId} options={layers.map((l) => ({ value: l.id, label: t(l.name) }))} onChange={(v) => updateObjects([o.id], { layerId: v }, t('Move to layer'))} />
      <div className="btn-row">
        <button className="icon-btn" title={t('Bring to front')} onClick={() => reorderObjects([o.id], 'front')}>
          <BringToFront size={16} />
        </button>
        <button className="icon-btn" title={t('Bring forward (Ctrl+])')} onClick={() => reorderObjects([o.id], 'forward')}>
          <ArrowUp size={16} />
        </button>
        <button className="icon-btn" title={t('Send backward (Ctrl+[)')} onClick={() => reorderObjects([o.id], 'backward')}>
          <ArrowDown size={16} />
        </button>
        <button className="icon-btn" title={t('Send to back')} onClick={() => reorderObjects([o.id], 'back')}>
          <SendToBack size={16} />
        </button>
        <button className={'icon-btn' + (o.flipX ? ' on' : '')} title={t('Mirror')} onClick={() => updateObjects([o.id], { flipX: !o.flipX }, t('Mirror'))}>
          <FlipHorizontal2 size={16} />
        </button>
        <span className="z-ind">z {o.z}</span>
      </div>
      <MetaEditor o={o} />
      <Actions
        locked={o.locked}
        hidden={o.hidden}
        onLock={() => updateObjects([o.id], { locked: !o.locked }, o.locked ? t('Unlock') : t('Lock'))}
        onHide={() => updateObjects([o.id], { hidden: !o.hidden }, o.hidden ? t('Show') : t('Hide'))}
      />
    </>
  );
}

function MultiObjectInspector({ ids }: { ids: string[] }) {
  const { t } = useTranslation();
  // select the stable map, derive the list during render (a fresh array from the selector would loop)
  const objects = useDoc((s) => s.doc.objects);
  const objs = ids.map((id) => objects[id]).filter(Boolean);
  const layers = useDoc((s) => s.doc.objectLayers);
  if (!objs.length) return null;
  const allLocked = objs.every((o) => o.locked);
  const allHidden = objs.every((o) => o.hidden);
  return (
    <>
      <Hint>{t('Objects selected: {n}.', { n: objs.length })}</Hint>
      <Slider label={t('Opacity')} value={objs[0].opacity} min={0} max={1} onChange={(v) => updateObjects(ids, { opacity: v }, t('Edit objects'), 'multi-opacity')} format={(v) => `${Math.round(v * 100)}%`} />
      <Slider label={t('Scale')} value={objs[0].scale} min={0.05} max={20} log onChange={(v) => updateObjects(ids, { scale: v }, t('Edit objects'), 'multi-scale')} format={(v) => `${v.toFixed(2)}×`} />
      <Select label={t('Layer')} value={objs[0].layerId} options={layers.map((l) => ({ value: l.id, label: t(l.name) }))} onChange={(v) => updateObjects(ids, { layerId: v }, t('Move to layer'))} />
      <div className="btn-row">
        <button className="icon-btn" title={t('Bring to front')} onClick={() => reorderObjects(ids, 'front')}>
          <BringToFront size={16} />
        </button>
        <button className="icon-btn" title={t('Send to back')} onClick={() => reorderObjects(ids, 'back')}>
          <SendToBack size={16} />
        </button>
      </div>
      <Actions
        locked={allLocked}
        hidden={allHidden}
        onLock={() => updateObjects(ids, { locked: !allLocked }, t('Lock'))}
        onHide={() => updateObjects(ids, { hidden: !allHidden }, t('Hide'))}
      />
    </>
  );
}

function PathInspector({ p }: { p: PathFeature }) {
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
  const pts = sampleSpline(p.points, 1, false, 2);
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
        </>
      ) : (
        // a river from a source is as wide as the water it carries, and runs the way the water does
        <>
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

function TerritoryLand({ t: terr }: { t: Territory }) {
  const { t } = useTranslation();
  const geography = useEditor((s) => s.geography);
  const units = useEditor((s) => s.units);
  const names = useDoc((s) => s.doc.regionNames);
  useEffect(() => {
    void ensureGeography();
  });
  const g = geography ? freshGeography() : null;
  const land = useMemo(() => (g ? landInside(g, outlineCurve(terr, 1, 2), (y) => geo().cellAreaKm2(y)) : null), [g, terr.points]);
  if (!land || !g || !geography) return null;
  const parts = [...land.byRegion.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, km2]) => `${regionName(g, g.land[id], names)?.name || defaultName(geography, g.land[id])} ${Math.round((km2 / Math.max(1, land.km2)) * 100)}%`);
  return (
    <>
      <div className="kv">
        <span>{t('Land inside')}</span>
        <b>{formatArea(land.km2, units)}</b>
      </div>
      {parts.length > 0 && (
        <div className="kv">
          <span>{t('Covers')}</span>
          <b>{parts.join(', ')}</b>
        </div>
      )}
    </>
  );
}

/** Land inside an outline, kept while neither the outline nor the land changes. */
const landKm2Cache = new WeakMap<Vec2[], { g: Geography; km2: number }>();
function landKm2(g: Geography, points: Vec2[]): number {
  const hit = landKm2Cache.get(points);
  if (hit && hit.g === g) return hit.km2;
  const km2 = landInside(g, outlineCurve({ points }, 1, 2), (y) => geo().cellAreaKm2(y)).km2;
  landKm2Cache.set(points, { g, km2 });
  return km2;
}

/** The realm a territory is a piece of: which one, how many pieces, their land together. */
function TerritoryRealm({ t: terr }: { t: Territory }) {
  const { t } = useTranslation();
  const territories = useDoc((s) => s.doc.territories);
  const geography = useEditor((s) => s.geography);
  const units = useEditor((s) => s.units);
  const pieces = realmPieces(territories, terr);
  const many = pieces.length > 1;
  const g = geography ? freshGeography() : null;
  // every realm but this territory standing alone
  const others = realmList(territories).filter((r) => r.piece.id !== terr.id || many);
  const own = many ? (others.find((r) => r.piece.realm === terr.realm)?.piece.id ?? '') : '';
  if (!others.length) return null;
  return (
    <>
      <Select<string>
        label={t('Part of')}
        value={own}
        options={[
          { value: '', label: t('A realm of its own') },
          ...others.map((r) => ({ value: r.piece.id, label: (r.piece.name || t('Unnamed territory')) + (r.pieces > 1 ? ` (${r.pieces})` : '') })),
        ]}
        onChange={(v) => {
          if (v === own) return;
          if (v) combineRealm([terr.id], v);
          else separatePieces([terr.id]);
        }}
      />
      {many && (
        <>
          <div className="kv">
            <span>{t('Pieces of the realm')}</span>
            <b>{pieces.length}</b>
          </div>
          {g && (
            <div className="kv">
              <span>{t('Land in all pieces')}</span>
              <b>{formatArea(pieces.reduce((sum, p) => sum + landKm2(g, p.points), 0), units)}</b>
            </div>
          )}
          <button className="btn" onClick={() => useEditor.getState().select(pieces.map((p) => ({ kind: 'territory' as const, id: p.id })))}>
            {t('Select all pieces')}
          </button>
          <Hint>{t('The name, type, colours, border and notes are the same for every piece. Each piece has its own name on the map: shown always, never, or only where the piece lies far from the rest.')}</Hint>
        </>
      )}
    </>
  );
}

function TerritoryInspector({ t: terr }: { t: Territory }) {
  const { t } = useTranslation();
  const zoom = useViewInfo((s) => s.zoom);
  const units = useEditor((s) => s.units);
  const upd = (patch: Partial<Territory>, key: string) => updateFeature('territory', terr.id, patch, t('Edit territory'), `${key}:${terr.id}`);
  const territories = useDoc((s) => s.doc.territories);
  const nameShown = terr.autoName ? namedPieces(territories).has(terr.id) : terr.showLabel;
  const g = geo();
  // area on the sphere: sum cell areas inside the polygon would be costly; use per-row trapezoids
  const pts = outlineCurve(terr, 1, 4);
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [x1, y1] = pts[j];
    const [x2, y2] = pts[i];
    const kx = (g.kmPerCellX((y1 + y2) / 2));
    area += (x1 * y2 - x2 * y1) * kx * g.kmPerCellY;
  }
  area = Math.abs(area) / 2;
  return (
    <>
      <TextField label={t('Name')} value={terr.name} onChange={(v) => upd({ name: v }, 'name')} />
      <Select<TerritoryType> label={t('Type')} value={terr.type} options={TERRITORY_TYPES.map((x) => ({ value: x, label: t(TERRITORY_TYPE_LABELS[x]) }))} onChange={(v) => upd({ type: v }, 'type')} />
      <div className="kv">
        <span>{t('Area inside the border')}</span>
        <b>{formatArea(area, units)}</b>
      </div>
      <TerritoryLand t={terr} />
      <TerritoryRealm t={terr} />
      <ColorField label={t('Fill colour')} value={terr.color} swatches={SWATCHES} onChange={(v) => upd({ color: v }, 'color')} />
      <Slider label={t('Fill opacity')} value={terr.fillOpacity} min={0} max={0.9} onChange={(v) => upd({ fillOpacity: v }, 'fill')} format={(v) => `${Math.round(v * 100)}%`} />
      {terr.seed && (
        <>
          <Hint>{t('Filled between borders: its edge is the border lines around it and the shore. Move a border, and it follows.')}</Hint>
          <div className="grid2">
            <button className="btn" onClick={retraceNow} title={t('Fit it again to the borders and the shore as they are now')}>
              {t('Trace again')}
            </button>
            <button className="btn" onClick={() => updateFeature('territory', terr.id, { seed: undefined }, t('Free the outline'))} title={t('Keep the outline as it is now and stop following the borders')}>
              {t('Free the outline')}
            </button>
          </div>
        </>
      )}
      <Toggle
        label={t('A line of its own around it')}
        checked={!terr.fillOnly}
        onChange={(v) => upd({ fillOnly: !v || undefined }, 'fillonly')}
        hint={terr.fillOnly ? t('Off: only the fill is drawn; the lines between realms are the borders drawn with the Border tool.') : undefined}
      />
      {!terr.fillOnly && (
      <>
      <ColorField label={t('Border colour')} value={terr.borderColor} swatches={['#2b2016', '#5a1f14', '#1f3550', '#2a4d30', '#ffffff']} onChange={(v) => upd({ borderColor: v }, 'bcolor')} />
      <div className="grid2">
        <Select<BorderStyle>
          label={t('Border')}
          value={terr.borderStyle}
          options={[
            { value: 'solid', label: t('Solid') },
            { value: 'dashed', label: t('Dashed') },
            { value: 'dotted', label: t('Dotted') },
            { value: 'double', label: t('Double') },
          ]}
          onChange={(v) => upd({ borderStyle: v }, 'bstyle')}
        />
        <NumberField label={t('Width')} value={terr.borderWidth} min={0.5} max={12} step={0.5} suffix="px" onChange={(v) => upd({ borderWidth: v }, 'bw')} />
      </div>
      </>
      )}
      {terr.realm ? (
        <>
          <Select<'auto' | 'show' | 'hide'>
            label={t('Name on the map')}
            value={terr.autoName ? 'auto' : terr.showLabel ? 'show' : 'hide'}
            options={[
              { value: 'auto', label: t('When far from the rest') },
              { value: 'show', label: t('Always') },
              { value: 'hide', label: t('Never') },
            ]}
            onChange={(v) => upd({ autoName: v === 'auto', showLabel: v === 'show' }, 'showlabel')}
          />
          {terr.autoName && <Hint>{nameShown ? t('This piece carries the name now: it lies far from the realm’s other names, or another realm is closer.') : t('No name here now: the realm’s name stands close enough.')}</Hint>}
        </>
      ) : (
        <Toggle label={t('Show name on map')} checked={terr.showLabel} onChange={(v) => upd({ showLabel: v }, 'showlabel')} />
      )}
      {nameShown && (
        <>
          <Slider label={t('Name size')} value={terr.labelSize * zoom} min={6} max={200} log onChange={(v) => upd({ labelSize: v / zoom }, 'lsize')} format={(v) => `${Math.round(v)} px`} />
          {terr.labelPos && (
            <button className="btn" onClick={() => upd({ labelPos: null }, 'lpos')}>
              {t('Re-centre name')}
            </button>
          )}
        </>
      )}
      <TextField label={t('Notes')} value={terr.description} multiline onChange={(v) => upd({ description: v }, 'desc')} />
      <Hint>
        {fixedOutline(terr)
          ? t('Drag the gold handle to move the name. An outline this detailed has no corners to drag.')
          : t('Drag corner handles to reshape, the gold handle to move the name. Double-click the border to add a corner; Alt-click a corner to remove it.')}
      </Hint>
      <Actions locked={terr.locked} hidden={terr.hidden} onLock={() => upd({ locked: !terr.locked }, 'lock')} onHide={() => upd({ hidden: !terr.hidden }, 'hide')} />
    </>
  );
}

function LabelInspector({ l }: { l: MapLabel }) {
  const { t } = useTranslation();
  const focus = useEditor((s) => s.focusLabel);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus !== l.id) return;
    useEditor.getState().set({ focusLabel: null });
    // defer past the pointer event that created the label
    setTimeout(() => {
      ref.current?.focus();
      ref.current?.select();
    }, 0);
  }, [focus, l.id]);
  const upd = (patch: Partial<MapLabel>, key: string) => updateFeature('label', l.id, patch, t('Edit label'), `${key}:${l.id}`);
  const doc = useDoc((s) => s.doc);
  const own = labelOwn(l);
  return (
    <>
      {l.anchor && (
        <div className="linked-note">
          <Link2 size={14} />
          <span>{l.anchor.land ? t('Names this land: it goes with it.') : t('Names this water: it goes with it.')} {l.anchor.syncText ? t('The text follows its name.') : ''}</span>
          <button className="btn small" onClick={() => updateFeature('label', l.id, { anchor: undefined }, t('Unlink label'))} title={t('Make it a free label that stays even if the land or water is gone')}>
            <Unlink size={13} /> {t('Unlink')}
          </button>
        </div>
      )}
      <TextField label={t('Text')} value={l.text} multiline ref={ref} onChange={(v) => upd(l.anchor?.syncText ? { text: v, anchor: { ...l.anchor, syncText: false } } : { text: v }, 'text')} />
      <ItemNameStyle
        group={labelGroup(doc, l).id}
        onGroup={(id) => upd({ group: id }, 'group')}
        style={labelStyle(doc, l, longSide())}
        own={own}
        onSet={(k, v) => upd(labelStylePatch(l, k, v), 'ls-' + k)}
        onReset={(k) => upd(labelResetPatch(l, [k]), 'ls-' + k)}
        onResetAll={() => upd(labelResetPatch(l), 'ls-all')}
        sample={l.text}
      />
      <div className="grid2">
        <NumberField label={t('Rotation')} value={l.rotation} suffix="°" step={5} onChange={(v) => upd({ rotation: v }, 'rot')} />
        <NumberField label={t('Spacing')} value={Math.round(l.letterSpacing * 100)} suffix="%" step={2} onChange={(v) => upd({ letterSpacing: v / 100 }, 'ls')} />
      </div>
      <Slider label={t('Curve')} value={l.curve} min={-1} max={1} step={0.02} onChange={(v) => upd({ curve: Math.abs(v) < 0.03 ? 0 : v }, 'curve')} format={(v) => (v === 0 ? t('straight') : `${Math.round(v * 100)}%`)} />
      <Slider label={t('Opacity')} value={l.opacity} min={0} max={1} onChange={(v) => upd({ opacity: v }, 'opacity')} format={(v) => `${Math.round(v * 100)}%`} />
      <Actions locked={l.locked} hidden={l.hidden} onLock={() => upd({ locked: !l.locked }, 'lock')} onHide={() => upd({ hidden: !l.hidden }, 'hide')} />
    </>
  );
}

function PeakInspector({ id }: { id: string }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const peak = useEditor((s) => s.peaks.find((p) => p.id === id));
  const doc = useDoc((s) => s.doc);
  if (!peak) return <Hint>{t('This peak no longer exists — the terrain changed.')}</Hint>;
  const g = geo();
  const ann = peak.annotationId ? doc.peaks[peak.annotationId] : undefined;
  // (a peak given a style is remembered, as a named one is; the selection follows it)
  const annotateKeep = (patch: Partial<PeakAnnotation>) => {
    const annId = annotatePeak(peak, patch);
    if (!peak.annotationId) useEditor.getState().select([{ kind: 'peak', id: annId }]);
  };
  return (
    <>
      <TextField label={t('Name')} value={peak.name} placeholder={t('e.g. Mount Varr')} onChange={(v) => {
        const annId = annotatePeak(peak, { name: v });
        if (!peak.annotationId) useEditor.getState().select([{ kind: 'peak', id: annId }]);
      }} />
      <div className="kv">
        <span>{t('Elevation')}</span>
        <b>{formatHeight(peak.elevation, units)}</b>
      </div>
      <div className="kv">
        <span>{t('Location')}</span>
        <b>{formatPlace(g, peak.x, peak.y, units)}</b>
      </div>
      <div className="kv">
        <span>{t('Status')}</span>
        <b>{peak.designated ? t('Designated (always shown)') : t('Detected automatically')}</b>
      </div>
      <ItemNameStyle
        group={peakNameGroup(doc, ann).id}
        onGroup={(id) => annotateKeep({ nameGroup: id })}
        style={peakNameStyle(doc, ann, longSide())}
        own={Object.keys(ann?.nameStyle ?? {}) as NameStyleKey[]}
        onSet={(k, v) => annotateKeep({ nameStyle: ownStylePatch(ann?.nameStyle, k, v) })}
        onReset={(k) => annotateKeep({ nameStyle: ownStylePatch(ann?.nameStyle, k, undefined) })}
        onResetAll={() => annotateKeep({ nameStyle: undefined })}
        sample={peak.name || formatHeight(peak.elevation, units)}
      />
      <Hint>{t('The height updates live as you sculpt. Designated peaks follow the summit if it moves slightly.')}</Hint>
      <div className="btn-row">
        {!peak.designated && (
          <button className="btn" onClick={() => {
            const annId = annotatePeak(peak, {});
            useEditor.getState().select([{ kind: 'peak', id: annId }]);
          }}>
            {t('Mark as significant')}
          </button>
        )}
        <button className="btn danger" onClick={() => {
          removePeak(peak.id);
          useEditor.getState().select([]);
        }}>
          <Trash2 size={14} /> {t('Remove peak')}
        </button>
      </div>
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
  if (end.kind === 'sea') return nameAt(p.points[p.points.length - 1][0], p.points[p.points.length - 1][1]) ?? t('the sea');
  if (end.kind === 'lake') return nameAt((end.cell % model.W) + 0.5, Math.floor(end.cell / model.W) + 0.5) ?? t('a lake');
  return t('nowhere (it ends on land)');
}

/** Area inside an outline, in cells (to tell the larger of two). */
function outlineArea(pts: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(a) / 2;
}

export function SelectionInspector() {
  const { t } = useTranslation();
  const sel = useEditor((s) => s.selection);
  const doc = useDoc((s) => s.doc);
  if (!sel.length) return null;
  if (sel.length > 1) {
    const objIds = sel.filter((r) => r.kind === 'object').map((r) => r.id);
    if (objIds.length === sel.length) return <MultiObjectInspector ids={objIds} />;
    // territories alone: they can be the pieces of one realm
    const terrs = sel.every((r) => r.kind === 'territory') ? sel.map((r) => doc.territories[r.id]).filter((x): x is Territory => !!x) : [];
    const oneRealm = terrs.length > 1 && !!terrs[0].realm && terrs.every((x) => x.realm === terrs[0].realm);
    return (
      <>
        <Hint>{t('Items selected: {n}. Drag to move them together.', { n: sel.length })}</Hint>
        {terrs.length > 1 && (
          <div className="btn-row">
            {!oneRealm && (
              <button
                className="btn"
                title={t('The pieces take the name, colours and border of the largest one')}
                onClick={() => combineRealm(terrs.map((x) => x.id), terrs.reduce((a, b) => (outlineArea(b.points) > outlineArea(a.points) ? b : a)).id)}
              >
                {t('Combine into one realm')}
              </button>
            )}
            {terrs.some((x) => x.realm) && (
              <button className="btn" onClick={() => separatePieces(terrs.map((x) => x.id))}>
                {t('Separate from realm')}
              </button>
            )}
          </div>
        )}
        <div className="btn-row">
          <button className="btn" onClick={() => duplicateRefs(sel, 12 / editor.zoom)}>
            <Copy size={14} /> {t('Duplicate')}
          </button>
          <button className="btn danger" onClick={() => deleteRefs(sel)}>
            <Trash2 size={14} /> {t('Delete')}
          </button>
        </div>
      </>
    );
  }
  const r = sel[0];
  if (r.kind === 'object' && doc.objects[r.id]) return <ObjectInspector o={doc.objects[r.id]} />;
  if (r.kind === 'path' && doc.paths[r.id]) return <PathInspector p={doc.paths[r.id]} />;
  if (r.kind === 'territory' && doc.territories[r.id]) return <TerritoryInspector t={doc.territories[r.id]} />;
  if (r.kind === 'label' && doc.labels[r.id]) return <LabelInspector l={doc.labels[r.id]} />;
  if (r.kind === 'peak') return <PeakInspector id={r.id} />;
  return null;
}
