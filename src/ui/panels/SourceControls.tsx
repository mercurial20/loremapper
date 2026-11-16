import { RefreshCw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatFlow, formatLength } from '../../core/units';
import { editor } from '../../editor/Editor';
import { continueSource, deleteAllSources, deleteSource, detachSource, rerunAllSources, setSourceWidth, sourceAridity, updateSource } from '../../editor/sources';
import { formatNumber, t } from '../../i18n';
import { N_ } from '../../i18n/mark';
import type { PathFeature, SourceEnd, WaterSource } from '../../model/types';
import { sampleSpline } from '../../render/vectorGeometry';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { climateLatAt } from '../../terrain/waterSim';
import { Hint, Select, Slider, TextField, Toggle } from '../controls/controls';
import { widthForFlow } from '../../model/rivers';
import { RiverWidth } from './RiverWidth';

/** Discharges a source can give, m³/s: a brook … a great river. */
const Q_MIN = 0.5;
const Q_MAX = 200_000;

/** Net evaporation in words: what the air takes, or how much more it rains. */
const netEvaporation = (mm: number) => (mm < 0 ? t('rain exceeds it by {mm} mm a year', { mm: formatNumber(-mm) }) : t('{mm} mm a year', { mm: formatNumber(mm) }));

/** A discharge rounded to what the slider can tell apart. */
const roundQ = (q: number) => (q < 10 ? Math.round(q * 10) / 10 : Number(q.toPrecision(2)));

const ENDS: Record<SourceEnd, string> = {
  sea: N_('It reaches the sea'),
  lake: N_('It ends in a lake'),
  'closed-lake': N_('It ends in a lake of its own with no outflow: the climate takes all the water that flows in'),
  marsh: N_('It runs into a marsh and its water is lost there'),
  river: N_('It joins another river'),
  edge: N_('It leaves the map'),
  pit: N_('It sinks into a hollow too large to fill'),
  dry: N_('It dries up on the way'),
};

/** How long a source's rivers are, km. */
function lengthKm(rivers: PathFeature[]): number {
  const geo = editor.model?.geo;
  if (!geo) return 0;
  let len = 0;
  for (const p of rivers) {
    const pts = sampleSpline(p.points, 1, false, 2);
    for (let i = 1; i < pts.length; i++) len += geo.distanceKm(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  }
  return len;
}

/** River tool, sources: the size of new sources, and the source being edited. */
export function SourceControls() {
  const { t } = useTranslation();
  const sources = useDoc((s) => s.doc.sources);
  const paths = useDoc((s) => s.doc.paths);
  const active = useEditor((s) => s.activeSource);
  const q = useEditor((s) => s.sourceQ);
  const units = useEditor((s) => s.units);
  const set = useEditor((s) => s.set);
  const src = active ? sources[active] : undefined;
  const list = Object.values(sources);
  return (
    <>
      <Hint>{t('Click on land to place a source. The river runs downhill, collects water from its catchment and fills deep hollows into lakes. In dry land it can lose its water along the way. Click a source to edit it, drag it to move it; Alt-click or Delete removes it.')}</Hint>
      {!src && <Slider label={t('Spring discharge')} value={q} min={Q_MIN} max={Q_MAX} log onChange={(v) => set({ sourceQ: roundQ(v) })} format={(v) => formatFlow(v, units)} hint={t('Extra water from the spring. The river also collects runoff from the surrounding land. A small spring gives about 1 m³/s.')} />}
      {!src && <SourceWidth />}
      {list.length > 0 && (
        <Select label={t('Source')} value={src ? src.id : ''} onChange={(id) => set({ activeSource: id || null })} options={[{ value: '', label: t('None (place a new one)') }, ...list.map((x) => ({ value: x.id, label: x.name }))]} />
      )}
      {src && <SourceCard key={src.id} src={src} paths={paths} />}
      {list.length > 1 && (
        <div className="btn-row">
          <button className="btn" onClick={rerunAllSources} title={t('Work out again where the water of every source goes, on the ground as it is now')}>
            <RefreshCw size={14} /> {t('Run all again')}
          </button>
          <button className="btn danger" onClick={deleteAllSources} title={t('Remove every source with its rivers and lakes')}>
            <Trash2 size={14} /> {t('Delete all ({n})', { n: list.length })}
          </button>
        </div>
      )}
    </>
  );
}

/** One source: its size and climate, and what its water does. */
export function SourceCard({ src, paths }: { src: WaterSource; paths: Record<string, PathFeature> }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  // settings being dragged, until the source runs with them
  const [draft, setDraft] = useState<{ of: WaterSource; v: Partial<WaterSource> } | null>(null);
  const timer = useRef(0);
  const pending = draft?.of === src ? draft.v : {};
  const model = editor.model;
  if (!model) return null;
  const change = (patch: Partial<Pick<WaterSource, 'q' | 'aridity'>>) => {
    const next = { ...pending, ...patch };
    setDraft({ of: src, v: next });
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => updateSource(src.id, next), 450);
  };
  const v = { ...src, ...pending };
  const rivers = Object.values(paths).filter((p) => p.source === src.id && !p.oxbow);
  const last = rivers[rivers.length - 1];
  const mouthQ = last?.flow?.[last.flow.length - 1];
  const lat = climateLatAt(model.planet, model.geo, src.at[1]);
  const auto = sourceAridity(model, { at: src.at, aridity: null });
  return (
    <>
      <TextField label={t('Name')} value={src.name} onChange={(name) => updateSource(src.id, { name })} />
      <Slider label={src.catchment ? t('Spring discharge') : t('Water')} value={v.q} min={Q_MIN} max={Q_MAX} log onChange={(x) => change({ q: roundQ(x) })} format={(x) => formatFlow(x, units)} hint={src.catchment ? t('Extra water from the spring. The river also collects runoff from the surrounding land. A small spring gives about 1 m³/s.') : t('How much water the source gives. More water carries the river further, makes it wider and fills larger lakes. A brook gives about 1 m³/s, the Thames 65, the Rhine 2,300, the Amazon 200,000')} />
      {!src.catchment && <button className="btn" onClick={() => updateSource(src.id, { catchment: true })}>{t('Collect runoff from the land')}</button>}
      <SourceWidth src={v} />
      <Toggle
        label={t('Climate from the latitude')}
        checked={v.aridity === null}
        onChange={(on) => change({ aridity: on ? null : auto })}
        hint={t('How much water the air takes from lakes and rivers, less the rain: least in the wet tropics and the cool middle latitudes, most in the dry belts around 25° of latitude')}
      />
      {v.aridity === null ? (
        <div className="kv">
          <span>{t('Evaporation')}</span>
          <b>{t('{what} (latitude {lat}°)', { what: netEvaporation(auto), lat: formatNumber(Math.round(Math.abs(lat))) })}</b>
        </div>
      ) : (
        <Slider label={t('Evaporation')} value={v.aridity} min={-1500} max={3000} step={10} onChange={(x) => change({ aridity: Math.round(x / 10) * 10 })} format={netEvaporation} hint={t('Net evaporation from open water (what the air takes, less the rain that falls on it). Lakes grow until they lose to it all that flows in; where it rains more, they overflow.')} />
      )}
      <Toggle
        label={t('Cuts through what rises across it')}
        checked={!!src.cuts}
        onChange={(cuts) => updateSource(src.id, { cuts })}
        hint={t('Ground raised across its rivers later: on, they keep their course and cut a gorge through it, as rivers older than the hills they cross do; off, the water is dammed into a lake and finds another way. Turning it on cuts their beds and valleys into the ground now.')}
      />
      <Hint>{t(ENDS[src.made.end])}</Hint>
      {src.made.end !== 'sea' && src.made.end !== 'river' && (
        <button className="btn" onClick={() => continueSource(src.id)} title={t('Calculate again without water losses from the stopped reach onwards')}>
          {t('Continue to the sea')}
        </button>
      )}
      <div className="kv">
        <span>{t('Length')}</span>
        <b>{formatLength(lengthKm(rivers), units)}</b>
      </div>
      {mouthQ !== undefined && (
        <div className="kv">
          <span>{t('At the mouth')}</span>
          <b>{formatFlow(mouthQ, units)}</b>
        </div>
      )}
      {src.made.lakes.length > 0 && (
        <div className="kv">
          <span>{t('Lakes')}</span>
          <b>{formatNumber(src.made.lakes.length)}</b>
        </div>
      )}
      <div className="btn-row">
        <button className="btn" onClick={() => detachSource(src.id)} title={t('Keep the rivers and lakes as they are, as ordinary ones you can reshape; the source goes')}>
          {t('Keep as rivers')}
        </button>
        <button className="btn danger" onClick={() => deleteSource(src.id)} title={t('Remove the source with its rivers and lakes')}>
          <Trash2 size={14} /> {t('Delete')}
        </button>
      </div>
    </>
  );
}

/** Width of a new or selected source, kept when it is run again. */
export function SourceWidth({ src }: { src?: WaterSource }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const q = useEditor((s) => s.sourceQ);
  const next = useEditor((s) => s.sourceWidthM);
  const paths = useDoc((s) => s.doc.paths);
  const widthM = src ? src.widthM : next;
  const peak = src ? Object.values(paths).filter((p) => p.source === src.id && p.flow).reduce((q, p) => p.flow!.reduce((q, f) => Math.max(q, f), q), src.q) : q;
  const automatic = widthForFlow(peak, 1) * 1000;
  const change = (m: number | null) => src ? setSourceWidth(src.id, m) : useEditor.getState().set({ sourceWidthM: m });
  return (
    <>
      <Select
        label={t('River size')}
        value={widthM === undefined ? 'saved' : widthM === null ? 'flow' : 'manual'}
        options={[
          { value: 'flow', label: !src || src.catchment ? t('From the terrain') : t('From discharge') },
          { value: 'manual', label: t('Set manually') },
          ...(widthM === undefined ? [{ value: 'saved', label: t('Saved width') }] : []),
        ]}
        onChange={(mode) => mode !== 'saved' && change(mode === 'flow' ? null : automatic)}
      />
      {widthM === null ? (
        <div className="kv">
          <span>{t('Width from discharge')}</span>
          <b>{formatLength(automatic / 1000, units)}</b>
        </div>
      ) : widthM !== undefined ? (
        <RiverWidth value={widthM} onChange={change} />
      ) : (
        <button className="btn" onClick={() => change(null)}>{t('True width')}</button>
      )}
    </>
  );
}

/** In a river's card: the source it flows from. */
export function RiverSource({ id }: { id: string }) {
  const { t } = useTranslation();
  const src = useDoc((s) => s.doc.sources[id]);
  if (!src) return null;
  return (
    <div className="kv">
      <span>{t('Flows from')}</span>
      <b>
        <button
          className="btn ghost small"
          onClick={() => {
            useEditor.getState().set({ riverMode: 'source', activeSource: id });
            useEditor.getState().setTool('river');
          }}
          title={t('Edit the source: how much water it gives, where it is')}
        >
          {src.name}
        </button>
      </b>
    </div>
  );
}
