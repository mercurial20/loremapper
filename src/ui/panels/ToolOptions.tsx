import { CloudFog, Dices, Eye, Sun, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAssets } from '../../assets/library';
import { formatHeight, formatLength } from '../../core/units';
import { brushRange } from '../format';
import { BIOMES } from '../../core/planet';
import { restoreSuppressedPeaks } from '../../editor/commands';
import { bakeRange, deleteRange, updateRange } from '../../editor/ranges';
import { editor } from '../../editor/Editor';
import { areaLands } from '../../editor/areaLands';
import { areaRate } from '../../editor/areaLand';
import type { BorderFollow } from '../../model/borderRoute';
import { TERRITORY_TYPES, TERRITORY_TYPE_LABELS, type BorderStyle, type MountainRange, type RoadStyle, type TerritoryType } from '../../model/types';
import { STYLE_PRESETS } from '../../render/styles';
import { useDoc } from '../../store/docStore';
import { brushGroupOf, TERRAIN_PRESETS, useEditor, type BrushGroup, type TerrainPreset } from '../../store/editorStore';
import { raiseRate, type BrushParams } from '../../terrain/brushes';
import { pushTileChange } from '../../tools/ToolController';
import { WIDTH_VARIATION } from '../../terrain/rangeUplift';
import { ICON_SHARE_MAX, ICON_SHARE_MIN, mapSpan, PATH_SHARE_MAX, PATH_SHARE_MIN } from '../../model/names';
import { NameGroupPicker, NameStylePreview } from './NameStyles';
import { ALL_TOOLS } from '../toolDefs';
import { SourceControls } from './SourceControls';
import { RiverWidth } from './RiverWidth';
import { AlphaBadge, ColorField, Hint, MeasureField, Segmented, Select, Slider, Toggle } from '../controls/controls';
import { useTranslation } from 'react-i18next';

/** The map's shorter side, km (what path widths are a share of). */
const pathSpanKm = () => (editor.model ? mapSpan(editor.model.W, editor.model.H) * editor.model.geo.kmPerCellY : 1000);

const SWATCHES = ['#b5452f', '#2f5d9a', '#3f8f5a', '#c79a2e', '#7a4aa0', '#2a8a8a', '#8f3a5c', '#5a5a5a'];
/** (the dark reds and browns of a political map, and black) */
const BORDER_SWATCHES = ['#5a2a22', '#8a2e2e', '#2b2016', '#1f3550', '#4b3a2a', '#000000'];
const PATH_SWATCHES = ['#4f86ad', '#2e5f86', '#6aa5c8', '#7a5532', '#4b3a2a', '#9a7b52', '#8a2e2e', '#2b2016'];

/** Kind-of-land presets for the raise brush: plains by default. */
function TerrainPresets() {
  const { t } = useTranslation();
  const preset = useEditor((s) => s.terrainPreset);
  const units = useEditor((s) => s.units);
  const b = useEditor((s) => s.brushes.terrain);
  const pick = (id: Exclude<TerrainPreset, 'custom'>) => {
    // presets without a ceiling clear it explicitly (setBrush merges)
    useEditor.getState().setBrush('terrain', { ceiling: undefined, ceilingVar: undefined, ...TERRAIN_PRESETS[id].params });
    useEditor.getState().set({ terrainPreset: id });
  };
  const current = preset === 'custom' ? null : TERRAIN_PRESETS[preset];
  const presetHint = (id: Exclude<TerrainPreset, 'custom'>) => {
    const c = TERRAIN_PRESETS[id].params.ceiling;
    return TERRAIN_PRESETS[id].hint(c === undefined ? '' : formatHeight(c, units));
  };
  return (
    <div className="terrain-presets">
      <Segmented
        label={t('Land to build')}
        value={preset}
        onChange={(v) => v !== 'custom' && pick(v)}
        options={[
          ...(Object.keys(TERRAIN_PRESETS) as Exclude<TerrainPreset, 'custom'>[]).map((id) => ({ value: id, label: t(TERRAIN_PRESETS[id].label), title: presetHint(id) })),
          ...(preset === 'custom' ? [{ value: 'custom' as const, label: t('Custom') }] : []),
        ]}
      />
      <Hint>
        {current ? presetHint(preset as Exclude<TerrainPreset, 'custom'>) : b.ceiling !== undefined ? t('Your own settings, levelling off near {h}.', { h: formatHeight(b.ceiling, units) }) : t('Your own settings.')}
      </Hint>
    </div>
  );
}

/** Settings of the mountain range being drawn (lines mode); applied a moment after the last change. */
function RangeLines() {
  const { t } = useTranslation();
  const ranges = useDoc((s) => s.doc.ranges);
  const active = useEditor((s) => s.activeRange);
  const units = useEditor((s) => s.units);
  const set = useEditor((s) => s.set);
  const r = active ? ranges[active] : undefined;
  const [draft, setDraft] = useState<Partial<MountainRange>>({});
  const timer = useRef(0);
  useEffect(() => setDraft({}), [active, r]);
  const change = (patch: Partial<MountainRange>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    clearTimeout(timer.current);
    if (r) timer.current = window.setTimeout(() => updateRange(r.id, next), 500);
  };
  const v = r ? { ...r, ...draft } : null;
  const cellKm = editor.model?.geo.kmPerCellY ?? 1;
  const list = Object.values(ranges);
  return (
    <>
      <Hint>{t('Draw the crest of a range: drag, or click points and double-click / Enter to finish. Start or end a line on a crest to branch off it. When you let go, rivers carve the range into ridges and valleys.')}</Hint>
      {list.length > 0 && (
        <Select label={t('Range')} value={active && ranges[active] ? active : ''} onChange={(id) => set({ activeRange: id || null })} options={[{ value: '', label: t('None (draw a new one)') }, ...list.map((x) => ({ value: x.id, label: x.name }))]} />
      )}
      {v && r && (
        <>
          {r.lines[0]?.from?.range && ranges[r.lines[0].from.range] && <Hint>{t('A branch of {name}: it started out like it, and can be changed on its own.', { name: ranges[r.lines[0].from.range].name })}</Hint>}
          <Slider label={t('Highest peaks')} value={v.heightM} min={300} max={9000} log onChange={(x) => change({ heightM: Math.round(x / 10) * 10 })} format={(x) => formatHeight(x, units)} />
          <Slider label={t('Width')} value={v.widthKm} min={Math.max(2, 8 * cellKm)} max={Math.max(50, 600 * cellKm)} log onChange={(x) => change({ widthKm: Math.round(x * 10) / 10 })} format={(x) => formatLength(x, units)} />
          <Slider
            label={t('Irregularity')}
            value={v.irregularity}
            min={0}
            max={1}
            onChange={(x) => change({ irregularity: x })}
            format={(x) => `${Math.round(x * 100)}%`}
            hint={t('How much the crest wanders and the summits gather in groups, with saddles between them')}
          />
          <Slider
            label={t('Asymmetry')}
            value={v.asymmetry}
            min={-1}
            max={1}
            onChange={(x) => change({ asymmetry: Math.abs(x) < 0.05 ? 0 : x })}
            format={(x) => (x > 0 ? t('steep on the left') : x < 0 ? t('steep on the right') : t('even'))}
            hint={t('One flank short and steep, the other long; left and right as you drew the crest')}
          />
          <Slider
            label={t('Width varies')}
            value={v.widthVariation ?? WIDTH_VARIATION}
            min={0}
            max={1}
            onChange={(x) => change({ widthVariation: x })}
            format={(x) => `±${Math.round((Math.exp(x * 1.4) - 1) * 100)}%`}
            hint={t('How much the range widens and narrows along its length; where it is wider it is lower, and comes down to the land around through foothills')}
          />
          <div className="btn-row">
            <button className="btn" onClick={() => updateRange(r.id, { ...draft, seed: Math.floor(Math.random() * 1e9) })} title={t('The same range, carved another way')}>
              <Dices size={14} /> {t('Another variant')}
            </button>
          </div>
          <div className="btn-row">
            <button className="btn" onClick={() => bakeRange(r.id)} title={t('Keep these mountains as plain terrain to sculpt with the brushes; the range stops being editable as lines')}>
              {t('Bake into terrain')}
            </button>
            <button className="btn danger" onClick={() => deleteRange(r.id)} title={t('Remove the range and its mountains; the land under it stays')}>
              <Trash2 size={14} /> {t('Delete')}
            </button>
          </div>
        </>
      )}
    </>
  );
}

/** Raise tool: build land directly, or paint uplift that rivers carve into mountains. */
function RaiseMethod() {
  const { t } = useTranslation();
  const method = useEditor((s) => s.raiseMethod);
  const peak = useEditor((s) => s.upliftPeak);
  const units = useEditor((s) => s.units);
  const set = useEditor((s) => s.set);
  return (
    <>
      <div className="terrain-presets">
        <Segmented
          label={t('Method')}
          value={method}
          onChange={(v) => set({ raiseMethod: v })}
          options={[
            { value: 'classic', label: t('Classic'), title: t('Build land directly, with the kind of land you pick') },
            {
              value: 'erosion',
              label: (
                <>
                  {t('Erosion')}
                  <AlphaBadge tip={t('A new tool that is still being tested: it may work unstably or not quite right.')} />
                </>
              ),
              title: t('Paint where mountains rise; rivers carve them into ridges and valleys'),
            },
          ]}
        />
        {method === 'erosion' && (
          <>
            <Slider label={t('Highest peaks')} value={peak} min={300} max={9000} log onChange={(v) => set({ upliftPeak: Math.round(v / 10) * 10 })} format={(v) => formatHeight(v, units)} />
            <Hint>{t('Paint where the mountains rise. When you let go, rivers carve them into ridges and branching valleys, as erosion shapes real ranges. Wider strokes make wider ranges.')}</Hint>
          </>
        )}
      </div>
      {method === 'classic' && <TerrainPresets />}
    </>
  );
}

function BrushControls({ group, showOpacity = true }: { group: BrushGroup; showOpacity?: boolean }) {
  const { t } = useTranslation();
  const b = useEditor((s) => s.brushes[group]);
  const tool = useEditor((s) => s.tool);
  // moving a slider of the raise brush turns its preset into "custom"
  const setBrush = (g: BrushGroup, p: Partial<BrushParams>) => {
    useEditor.getState().setBrush(g, p);
    if (g === 'terrain' && tool === 'raise' && !('radiusKm' in p && Object.keys(p).length === 1)) useEditor.getState().set({ terrainPreset: 'custom' });
  };
  const units = useEditor((s) => s.units);
  // painting uplift has no ragged edges or stroke cap: the rivers shape it
  const uplift = useEditor((s) => tool === 'raise' && group === 'terrain' && s.raiseMethod === 'erosion');
  useDoc((s) => s.meta);
  // (inside a detail area the relief brushes are of its scale)
  const insideArea = useEditor((s) => s.insideArea);
  const geo = (group === 'terrain' && insideArea && areaLands.inside?.model.geo) || editor.model?.geo;
  const range = geo ? brushRange(geo, group) : { min: 5, max: 6000 };
  const inArea = group === 'terrain' && !!insideArea;
  return (
    <>
      {tool === 'raise' && group === 'terrain' && !inArea && <RaiseMethod />}
      {group === 'terrain' && !inArea && <AreaUnderWorld />}
      <Slider
        label={t('Radius')}
        value={Math.min(range.max, Math.max(range.min, b.radiusKm))}
        min={range.min}
        max={range.max}
        log
        onChange={(v) => setBrush(group, { radiusKm: v })}
        format={(v) => formatLength(v, units)}
        hint={t('[ and ] keys, or Alt + mouse wheel')}
      />
      <Slider
        label={t('Strength')}
        value={b.strength}
        min={0.01}
        max={1}
        onChange={(v) => setBrush(group, { strength: v })}
        format={(v) => (tool === 'raise' || tool === 'lower' || tool === 'ridge' ? t('{h} per dab', { h: formatHeight(raiseRate(v) * (inArea ? areaRate(b.radiusKm) : 1), units) }) : `${Math.round(v * 100)}%`)}
        hint={t('Shift + [ / ]')}
      />
      <Slider label={t('Falloff (softness)')} value={b.falloff} min={0} max={1} onChange={(v) => setBrush(group, { falloff: v })} format={(v) => `${Math.round(v * 100)}%`} />
      {(tool === 'raise' || tool === 'lower') && !uplift && (
        <Slider
          label={t('Edge roughness')}
          value={b.roughness ?? 0}
          min={0}
          max={1}
          onChange={(v) => setBrush(group, { roughness: v })}
          format={(v) => (v < 0.02 ? t('smooth') : `${Math.round(v * 100)}%`)}
          hint={t('Ragged, natural coastlines instead of round brush blobs')}
        />
      )}
      {showOpacity && !uplift && (
        <Slider
          label={tool === 'raise' || tool === 'lower' || tool === 'ridge' ? t('Stroke cap (opacity)') : t('Opacity')}
          value={b.opacity}
          min={0.02}
          max={1}
          onChange={(v) => setBrush(group, { opacity: v })}
          format={(v) => (tool === 'raise' || tool === 'lower' || tool === 'ridge' ? (v >= 0.99 ? t('no limit') : `±${formatHeight(v * 21000, units)}`) : `${Math.round(v * 100)}%`)}
          hint={t('The most a single stroke can change: build plateaus with a low cap.')}
        />
      )}
    </>
  );
}

function FogControls() {
  const { t } = useTranslation();
  const fogMode = useEditor((s) => s.fogMode);
  const fogPreview = useEditor((s) => s.fogPreview);
  const set = useEditor((s) => s.set);
  const fillFog = (value: number) => {
    const m = editor.model;
    if (!m) return;
    const change = m.replaceLayer('fog', null, value);
    pushTileChange(change, value ? t('Cover map with fog') : t('Clear all fog'), m);
  };
  return (
    <>
      <Segmented
        value={fogMode}
        onChange={(v) => set({ fogMode: v })}
        options={[
          { value: 'hide', label: <><CloudFog size={14} /> {t('Hide')}</>, title: t('Paint fog over unexplored land') },
          { value: 'reveal', label: <><Sun size={14} /> {t('Reveal')}</>, title: t('Clear fog from explored areas') },
        ]}
      />
      <BrushControls group="fog" />
      <Hint>{t('Opacity sets fog density — paint at 50% for haze players can partly see through. Hold Shift/Alt to invert.')}</Hint>
      <div className="btn-row">
        <button className="btn" onClick={() => fillFog(255)}>{t('Cover entire map')}</button>
        <button className="btn" onClick={() => fillFog(0)}>{t('Clear all fog')}</button>
      </div>
      <Toggle label={t('See through fog (editor)')} checked={fogPreview} onChange={(v) => set({ fogPreview: v })} hint={t('Show hidden content dimmed. Turn off to preview exactly what players see.')} />
      {!fogPreview && (
        <Hint>
          <Eye size={12} /> {t('Player view: fogged areas are fully opaque.')}
        </Hint>
      )}
    </>
  );
}

/** Label tool: which group new labels join; they take its style. */
function LabelToolGroup() {
  const { t } = useTranslation();
  const group = useEditor((s) => s.labelDefaults.group);
  const set = useEditor((s) => s.set);
  return (
    <>
      <NameGroupPicker label={t('Style group')} value={group} onChange={(v) => set({ labelDefaults: { group: v } })} />
      <NameStylePreview group={group} />
      <Hint>{t('Click the map to write a label. It takes the style of its group; change the group’s style in “Names on the map”, or any property on the label itself.')}</Hint>
    </>
  );
}

function ObjectToolControls() {
  const { t } = useTranslation();
  const { assetId, stamp, set, activeObjectLayer, units } = useEditor();
  const layers = useDoc((s) => s.doc.objectLayers);
  // sizes are on the map: a share of its shorter side, shown in km
  const model = editor.model;
  const spanKm = model ? mapSpan(model.W, model.H) * model.geo.kmPerCellY : 1000;
  const assets = useAssets((s) => s.assets);
  const a = assets.find((x) => x.id === assetId);
  return (
    <>
      <div className="asset-current">
        {a ? (
          <>
            <img src={a.url} alt="" />
            <div>
              <b>{t(a.name)}</b>
              <small>{t(a.category)}</small>
            </div>
          </>
        ) : (
          <div className="empty">{t('No asset chosen')}</div>
        )}
        <button className="btn" onClick={() => set({ assetPanelOpen: true })}>
          {t('Library…')}
        </button>
      </div>
      <Segmented
        value={stamp.mode}
        onChange={(v) => set({ stamp: { ...stamp, mode: v } })}
        options={[
          { value: 'single', label: t('Single'), title: t('Click to place one object') },
          { value: 'stamp', label: t('Stamp brush'), title: t('Drag to place many') },
        ]}
      />
      <Select
        label={t('Place on layer')}
        value={activeObjectLayer}
        options={layers.map((l) => ({ value: l.id, label: t(l.name) + (l.locked ? ' ' + t('(locked)') : '') }))}
        onChange={(v) => set({ activeObjectLayer: v })}
      />
      <Slider label={t('Size on the map')} value={stamp.share} min={ICON_SHARE_MIN} max={ICON_SHARE_MAX} log onChange={(v) => set({ stamp: { ...stamp, share: v } })} format={(v) => formatLength(v * spanKm, units)} hint={t('[ and ] keys')} />
      {stamp.mode === 'stamp' && (
        <>
          <Slider label={t('Spacing')} value={stamp.spacingShare} min={ICON_SHARE_MIN} max={ICON_SHARE_MAX} log onChange={(v) => set({ stamp: { ...stamp, spacingShare: v } })} format={(v) => formatLength(v * spanKm, units)} />
          <Slider label={t('Random scale')} value={stamp.randomScale} min={0} max={0.9} onChange={(v) => set({ stamp: { ...stamp, randomScale: v } })} format={(v) => `±${Math.round(v * 100)}%`} />
          <Slider label={t('Random rotation')} value={stamp.randomRotation} min={0} max={180} step={1} onChange={(v) => set({ stamp: { ...stamp, randomRotation: v } })} format={(v) => `±${Math.round(v)}°`} />
          <Toggle label={t('Random mirroring')} checked={stamp.randomFlip} onChange={(v) => set({ stamp: { ...stamp, randomFlip: v } })} />
        </>
      )}
      <Hint>{t('Every object is placed at this size on the map, whatever the zoom. Resize one with the handles on its corners and sides. Drag assets straight from the library onto the map, too.')}</Hint>
    </>
  );
}

export function ToolOptions() {
  const { t } = useTranslation();
  const st = useEditor();
  const tool = st.tool;
  const def = ALL_TOOLS.find((t) => t.id === tool);
  const group = brushGroupOf(tool);
  const style = STYLE_PRESETS[useDoc((s) => s.doc.view.style)];
  const peaks = useDoc((s) => s.doc.peaks);
  const suppressed = Object.values(peaks).filter((p) => p.mode === 'suppressed').length;
  return (
    <div className="tool-options">
      {def && <Hint>{t(def.help)}</Hint>}
      {tool === 'paint' && (
        <div className="biome-grid">
          {BIOMES.map((b, i) => (
            <button key={b.id} className={'biome-swatch' + (st.biome === i ? ' on' : '')} onClick={() => st.set({ biome: i })} title={`${t(b.name)} (${i + 1})`}>
              <i style={{ background: style.biomes[i] }} />
              <span>{t(b.name)}</span>
              <kbd>{i + 1}</kbd>
            </button>
          ))}
        </div>
      )}
      {tool === 'flatten' && (
        <>
          <Segmented
            label={t('Target height')}
            value={st.flattenMode}
            onChange={(v) => st.set({ flattenMode: v })}
            options={[
              { value: 'sample', label: t('Under cursor') },
              { value: 'fixed', label: t('Fixed') },
            ]}
          />
          {st.flattenMode === 'fixed' && (
            <MeasureField label={t('Height above sea level')} kind="height" value={st.flattenHeight} min={-11000} max={10000} step={{ metric: 50, imperial: 100 }} onChange={(v) => st.set({ flattenHeight: v })} />
          )}
        </>
      )}
      {tool === 'erase' && (
        <div className="checks">
          <Toggle label={t('Painted biomes')} checked={st.eraseTargets.biomes} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, biomes: v } })} />
          <Toggle label={t('Objects')} checked={st.eraseTargets.objects} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, objects: v } })} />
          <Toggle label={t('River & road points')} checked={st.eraseTargets.paths} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, paths: v } })} />
          <Toggle label={t('Labels')} checked={st.eraseTargets.labels} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, labels: v } })} />
        </div>
      )}
      {tool === 'lake' && (
        <>
          <Segmented
            label={t('Make a lake')}
            value={st.lakeMode}
            onChange={(v) => st.set({ lakeMode: v })}
            options={[
              { value: 'fill', label: t('Fill a hollow'), title: t('Click a hollow: water fills it up to where it would spill over') },
              { value: 'paint', label: t('Paint'), title: t('Paint a lake where you want it; its bed is cut below the water') },
            ]}
          />
          <Hint>
            {st.lakeMode === 'fill'
              ? t('Click in a hollow: water rises to the lowest point of its rim, so the shore follows the land. Click a lake to select it; Shift or Alt click removes it.')
              : t('Paint the lake: its shore follows your brush and its bed is cut below the water, deepest in the middle. Painting on from a lake extends it; a click selects it. Shift or Alt removes water.')}
          </Hint>
          {st.lakeMode === 'paint' && (
            <Slider label={t('Deepest point')} value={st.lakeDepth} min={2} max={600} log onChange={(v) => st.set({ lakeDepth: Math.round(v) })} format={(v) => formatHeight(v, st.units)} />
          )}
        </>
      )}
      {tool === 'river' && (
        <Segmented
          label={t('Make a river')}
          value={st.riverMode === 'source' ? 'source' : 'path'}
          onChange={(v) => st.set({ riverMode: v })}
          options={[
            { value: 'path', label: t('Draw'), title: t('Draw the river where you want it') },
            {
              value: 'source',
              label: (
                <>
                  {t('From a source')}
                  <AlphaBadge tip={t('A new tool that is still being tested: it may work unstably or not quite right.')} />
                </>
              ),
              title: t('Place a source and let its water find the way: rivers and lakes follow the land'),
            },
          ]}
        />
      )}
      {tool === 'river' && st.riverMode === 'source' && <SourceControls />}
      {tool === 'river' && st.riverMode !== 'source' && (
        <>
          <Hint>{t('End a river at the sea, a lake or another river and it joins it: the mouth opens into the water. A river keeps its width below the rivers that join it, unless you set it to widen in its panel. Drawn from the mouth upstream, it is turned around.')}</Hint>
          <Toggle
            label={t('Carve a valley')}
            checked={st.riverCarve}
            onChange={(v) => st.set({ riverCarve: v })}
            hint={t('The river cuts its bed until it runs downhill all the way to its mouth; valley sides settle to the slopes of the hills around, and lowland rivers get a floodplain. One undo removes it with the river.')}
          />
        </>
      )}
      {tool === 'ridge' && (
        <Segmented
          label={t('Build ranges')}
          value={st.rangeMode}
          onChange={(v) => st.set({ rangeMode: v })}
          options={[
            { value: 'brush', label: t('Brush'), title: t('Drag along a line to build a jagged mountain range with summits and spurs.') },
            {
              value: 'lines',
              label: (
                <>
                  {t('Lines')}
                  <AlphaBadge tip={t('A new tool that is still being tested: it may work unstably or not quite right.')} />
                </>
              ),
              title: t('Draw crest lines and branch them; rivers carve the range, and you can reshape it later'),
            },
          ]}
        />
      )}
      {tool === 'ridge' && st.rangeMode === 'lines' && <RangeLines />}
      {tool === 'fog' ? <FogControls /> : group && <BrushControls group={group} />}
      {tool === 'ridge' && st.rangeMode === 'brush' && <Hint>{t('Tip: drag slowly along the spine of the range; repeat strokes to push summits towards 10,000 m.')}</Hint>}
      {(tool === 'raise' || tool === 'lower') && <Hint>{t('Raising is boosted below sea level so new land emerges quickly from the deep ocean floor.')}</Hint>}
      {tool === 'object' && <ObjectToolControls />}
      {((tool === 'river' && st.riverMode === 'path') || tool === 'road' || tool === 'border') && (
        <>
          {tool === 'river' ? (
            <RiverWidth value={st.pathDefaults.river.widthM} onChange={(widthM) => st.set({ pathDefaults: { ...st.pathDefaults, river: { ...st.pathDefaults.river, widthM } } })} />
          ) : (
            <Slider
              label={t('Width on the map')}
              value={st.pathDefaults[tool].share}
              min={PATH_SHARE_MIN}
              max={PATH_SHARE_MAX}
              log
              onChange={(v) => st.set({ pathDefaults: { ...st.pathDefaults, [tool]: { ...st.pathDefaults[tool], share: v } } })}
              format={(v) => formatLength(v * pathSpanKm(), st.units)}
            />
          )}
          <Hint>
            {tool === 'river'
              ? t('New rivers are this wide on the map, whatever the zoom; one joining another river starts narrower than it. Change a river’s width after in its panel.')
              : tool === 'border'
                ? t('New borders are this wide on the map, whatever the zoom.')
                : t('New roads are this wide on the map, whatever the zoom.')}
          </Hint>
          <ColorField
            label={t('Colour')}
            value={st.pathDefaults[tool].color}
            swatches={tool === 'border' ? BORDER_SWATCHES : PATH_SWATCHES}
            onChange={(v) => st.set({ pathDefaults: { ...st.pathDefaults, [tool]: { ...st.pathDefaults[tool], color: v } } })}
          />
          {tool === 'border' ? (
            <>
              <Select<RoadStyle>
                label={t('Line style')}
                value={st.pathDefaults.border.style}
                options={[
                  { value: 'dashed', label: t('Dashed') },
                  { value: 'solid', label: t('Solid') },
                  { value: 'dotted', label: t('Dotted') },
                  { value: 'double', label: t('Double') },
                ]}
                onChange={(v) => st.set({ pathDefaults: { ...st.pathDefaults, border: { ...st.pathDefaults.border, style: v } } })}
              />
              <Segmented<BorderFollow>
                label={t('Lead the line')}
                value={st.pathDefaults.border.follow}
                onChange={(v) => st.set({ pathDefaults: { ...st.pathDefaults, border: { ...st.pathDefaults.border, follow: v } } })}
                options={[
                  { value: 'free', label: t('As drawn'), title: t('The border runs exactly where you draw it') },
                  { value: 'ridge', label: t('Along a crest'), title: t('Between your points the border climbs to the crest of the mountains and follows it') },
                  { value: 'river', label: t('Along a river'), title: t('Between your points the border takes the nearest river and follows it') },
                ]}
              />
              {st.pathDefaults.border.follow === 'ridge' && <Hint>{t('Click a few points along the mountains: between them the border finds the crest itself. Rough strokes will do.')}</Hint>}
              {st.pathDefaults.border.follow === 'river' && <Hint>{t('Click a point near the river where the border meets it and one where it leaves: between them it follows the water.')}</Hint>}
              <Hint>{t('End a border at the shore or on another border. Then, with the Territory tool, fill the land between borders: neighbours share the line, with no gaps and no overlaps.')}</Hint>
            </>
          ) : tool === 'road' ? (
            <Select<RoadStyle>
              label={t('Line style')}
              value={st.pathDefaults.road.style}
              options={[
                { value: 'dashed', label: t('Dashed track') },
                { value: 'solid', label: t('Paved') },
                { value: 'dotted', label: t('Footpath (dotted)') },
                { value: 'double', label: t('Highway (double)') },
              ]}
              onChange={(v) => st.set({ pathDefaults: { ...st.pathDefaults, road: { ...st.pathDefaults.road, style: v } } })}
            />
          ) : (
            <Toggle label={t('Taper from source to mouth')} checked={st.pathDefaults.river.taper} onChange={(v) => st.set({ pathDefaults: { ...st.pathDefaults, river: { ...st.pathDefaults.river, taper: v } } })} />
          )}
        </>
      )}
      {tool === 'territory' && (
        <>
          <Segmented<'draw' | 'fill'>
            label={t('Make a territory')}
            value={st.territoryDefaults.method}
            onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, method: v } })}
            options={[
              { value: 'draw', label: t('Draw'), title: t('Draw the outline yourself') },
              { value: 'fill', label: t('Fill between borders'), title: t('Click land: it becomes a realm as far as the borders and the shore') },
            ]}
          />
          {st.territoryDefaults.method === 'fill' && <Hint>{t('Click land: it is filled as far as the borders around it and the shore. Move a border after, and the realms on both sides follow it.')}</Hint>}
          <Select<TerritoryType>
            label={t('Type')}
            value={st.territoryDefaults.type}
            options={TERRITORY_TYPES.map((x) => ({ value: x, label: t(TERRITORY_TYPE_LABELS[x]) }))}
            onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, type: v } })}
          />
          <ColorField label={t('Colour')} value={st.territoryDefaults.color} swatches={SWATCHES} onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, color: v } })} />
          {st.territoryDefaults.method === 'draw' && (
            <Select<BorderStyle>
              label={t('Border')}
              value={st.territoryDefaults.borderStyle}
              options={[
                { value: 'dashed', label: t('Dashed') },
                { value: 'solid', label: t('Solid') },
                { value: 'dotted', label: t('Dotted') },
                { value: 'double', label: t('Double') },
              ]}
              onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, borderStyle: v } })}
            />
          )}
          <Toggle label={t('Add to the selected realm')} checked={st.territoryDefaults.piece} onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, piece: v } })} />
          {st.territoryDefaults.piece && <Hint>{t('What you draw becomes one more piece of the selected territory’s realm, an island of it for one: the same name and colours.')}</Hint>}
        </>
      )}
      {tool === 'label' && (
        <>
          <LabelToolGroup />
        </>
      )}
      {tool === 'peak' && (
        <>
          <Hint>{t('Peaks are detected automatically as the highest point nearby and update as you sculpt.')}</Hint>
          {suppressed > 0 && (
            <button className="btn" onClick={() => restoreSuppressedPeaks()}>
              {t('Restore removed peaks ({n})', { n: suppressed })}
            </button>
          )}
        </>
      )}
      {tool === 'measure' && <Hint>{t('Distances follow great circles on a sphere of the planet\'s radius, so they stay correct at any latitude and across the date line.')}</Hint>}
      {tool === 'area' && <AreaToolControls />}
    </div>
  );
}

/** Sizes an area is often placed at (km): a fort or battle site, a town, a city, a great city. */
const AREA_SIZES = [0.5, 1, 5, 20];

function AreaToolControls() {
  const { t } = useTranslation();
  const size = useEditor((s) => s.areaSize);
  const units = useEditor((s) => s.units);
  const set = useEditor((s) => s.set);
  const square = Math.abs(size.wKm - size.hKm) < 1e-6;
  const current = square ? AREA_SIZES.find((k) => Math.abs(k - size.wKm) < 1e-6) : undefined;
  return (
    <>
      <Segmented
        label={t('Frame: {w} × {h}', { w: formatLength(size.wKm, units), h: formatLength(size.hKm, units) })}
        value={current === undefined ? '' : String(current)}
        options={AREA_SIZES.map((k) => ({ value: String(k), label: formatLength(k, units) }))}
        onChange={(v) => set({ areaSize: { wKm: Number(v), hKm: Number(v) } })}
      />
    </>
  );
}


/** What a relief brush on the world does to the detail areas it goes over (shown while the map has areas with relief). */
function AreaUnderWorld() {
  const { t } = useTranslation();
  const any = useDoc((s) => Object.values(s.doc.areas).some((a) => a.baked));
  const mode = useEditor((s) => s.areaUnderWorld);
  const set = useEditor((s) => s.set);
  if (!any) return null;
  return (
    <Segmented
      label={t('Detail areas under the brush')}
      value={mode}
      options={[
        { value: 'keep', label: t('Keep their detail'), title: t('The detail sculpted in an area rides on the new land, as it was') },
        { value: 'reset', label: t('Reset them'), title: t('The detail sculpted in an area goes where the brush changed the land') },
      ]}
      onChange={(v) => set({ areaUnderWorld: v })}
    />
  );
}
