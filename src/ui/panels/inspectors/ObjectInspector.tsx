import { ArrowDown, ArrowUp, BringToFront, FlipHorizontal2, Plus, RotateCcw, SendToBack, X } from 'lucide-react';
import { useAssets } from '../../../assets/library';
import { formatPlace } from '../../format';
import { reorderObjects, updateObjects } from '../../../editor/commands';
import type { NameStyleKey, MapObject } from '../../../model/types';
import { objectSize } from '../../../assets/objectGeometry';
import { objectNameGroup, objectNameStyle } from '../../../model/names';
import { ownStylePatch } from '../../../editor/names';
import { ItemNameStyle } from '../NameStyles';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { Hint, MeasureField, NumberField, Select, Slider, TextField, Toggle } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { Actions } from './Actions';
import { buildMark } from '../../../editor/settleLand';
import { TOWN_META } from '../../../editor/generation/settlements';
import type { TownHistory } from '../../../model/townHistory';
import { historyText } from '../../townHistoryText';
import { geo, longSide, sig } from './shared';

/** What a town's mark set by the world's generator says of it (see TOWN_META): its size, its realm, how it grew; and a way to build it. */
function TownPart({ o }: { o: MapObject }) {
  const { t } = useTranslation();
  const realm = useDoc((s) => (o.meta[TOWN_META.realm] ? s.doc.territories[o.meta[TOWN_META.realm]]?.name : undefined));
  const busy = useEditor((s) => !!s.busy);
  const size = o.meta[TOWN_META.size];
  if (!size) return null;
  let history: TownHistory | null = null;
  try {
    history = o.meta[TOWN_META.history] ? (JSON.parse(o.meta[TOWN_META.history]) as TownHistory) : null;
  } catch {
    history = null;
  }
  const label: Record<string, string> = { village: t('Village'), town: t('Market town'), city: t('City'), metropolis: t('Great city') };
  return (
    <div className="town-part">
      <div className="kv">
        <span>{t('Settlement')}</span>
        <b>{label[size] ?? size}</b>
      </div>
      {realm && (
        <div className="kv">
          <span>{t('Realm')}</span>
          <b>{realm}</b>
        </div>
      )}
      {history && <Hint>{historyText(history, t).join(' ')}</Hint>}
      <button className="btn small" disabled={busy} onClick={() => void buildMark(o.id)} title={t('Build this settlement where its mark stands, as it was planned, with the villages of its country about it')}>
        {t('Build it')}
      </button>
    </div>
  );
}

/** The properties a mark of the world's generator carries for itself, not shown among the custom ones. */
const OWN_META = new Set<string>(Object.values(TOWN_META));

function MetaEditor({ o }: { o: MapObject }) {
  const { t } = useTranslation();
  const entries = Object.entries(o.meta).filter(([k]) => !OWN_META.has(k));
  const own = Object.fromEntries(Object.entries(o.meta).filter(([k]) => OWN_META.has(k)));
  const setMeta = (meta: Record<string, string>) => updateObjects([o.id], { meta: { ...meta, ...own } }, t('Edit metadata'), 'meta:' + o.id);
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

/** One placed symbol: its name, description and custom properties, its artwork's proportions, its order among the others, and what can be done to it. */
export function ObjectInspector({ o }: { o: MapObject }) {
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
      <TownPart o={o} />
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

/** Several placed symbols picked together: what can be set for all of them at once. */
export function MultiObjectInspector({ ids }: { ids: string[] }) {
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
