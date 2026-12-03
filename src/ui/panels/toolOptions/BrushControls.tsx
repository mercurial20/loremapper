import { formatHeight, formatLength } from '../../../core/units';
import { brushLimits } from '../../../editor/brushSize';
import { areaRate } from '../../../terrain/areaLand';
import { useDoc } from '../../../store/docStore';
import { TERRAIN_PRESETS, type TerrainPreset } from '../../../store/terrainPresets';
import { useEditor } from '../../../store/editorStore';
import type { BrushGroup } from '../../../store/tools';
import { useViewInfo } from '../../../store/viewInfo';
import { raiseRate, type BrushParams } from '../../../terrain/brushes';
import { AlphaBadge, Hint, Segmented, Slider } from '../../controls/controls';
import { useTranslation } from 'react-i18next';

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

/** A brush's settings: radius, strength, softness and what its group adds. */
export function BrushControls({ group, showOpacity = true }: { group: BrushGroup; showOpacity?: boolean }) {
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
  // (and of the view's scale: the brush's ring is kept on the screen, see editor/brushSize.ts)
  useViewInfo((s) => s.zoom);
  useViewInfo((s) => s.viewW);
  useViewInfo((s) => s.viewH);
  const range = brushLimits(group);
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
