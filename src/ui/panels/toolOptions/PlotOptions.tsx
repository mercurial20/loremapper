import { Stamp, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';
import { N_ } from '../../../i18n/mark';
import { removePlot, updatePlot } from '../../../editor/buildings';
import { pickedPlot } from '../../../editor/buildingPick';
import type { Plot, PlotUse } from '../../../model/plots';
import { useDoc } from '../../../store/docStore';
import { setSnap, useEditor } from '../../../store/editorStore';
import { Hint, Select, Slider } from '../../controls/controls';
import { PlotSnap } from './SnapToggles';

/** What a plot may be, as the tool names it. */
export const PLOT_USES: { value: PlotUse; label: string }[] = [
  { value: 'garden', label: N_('Kitchen garden') },
  { value: 'orchard', label: N_('Orchard') },
  { value: 'pen', label: N_('Pen') },
  { value: 'yard', label: N_('Yard') },
  { value: 'court', label: N_('Paved court') },
  { value: 'paddock', label: N_('Paddock') },
  { value: 'strip', label: N_('Field strip') },
  { value: 'green', label: N_('Green') },
  { value: 'square', label: N_('Paved square') },
  { value: 'woodyard', label: N_('Woodyard') },
  { value: 'apiary', label: N_('Apiary') },
  { value: 'racks', label: N_('Drying racks') },
  { value: 'jetty', label: N_('Jetty') },
  { value: 'churchyard', label: N_('Churchyard') },
  { value: 'cloister', label: N_('Cloister garden') },
  { value: 'pleasance', label: N_('Pleasure garden') },
  { value: 'vineyard', label: N_('Vineyard') },
  { value: 'fair', label: N_('Fairground') },
];
const CROPS = [N_('Ripe grain'), N_('Ploughland'), N_('Fallow'), N_('Young corn'), N_('Stubble'), N_('Hay meadow')];

export type PlotShape = Omit<Plot, 'id' | 'x' | 'y' | 'house' | 'set'>;

/** A plot's use, its crop where it is a field strip, its size and its turn: `cur` as it is, `change` a setting changed (`key` tells the changes that are one step of the history). */
export function PlotShapeFields({ cur, change, uses = true }: { cur: PlotShape; change: (patch: Partial<PlotShape>, key: string) => void; uses?: boolean }) {
  const { t } = useTranslation();
  const m = (v: number) => `${formatNumber(v, v < 10 ? 1 : 0)} ${t('m')}`;
  const deg = (((cur.rot * 180) / Math.PI) % 180 + 180) % 180;
  return (
    <>
      {uses && <Select<PlotUse> label={t('Use')} value={cur.use} options={PLOT_USES.map((u) => ({ value: u.value, label: t(u.label) }))} onChange={(use) => change({ use }, 'use')} />}
      {cur.use === 'strip' && <Select label={t('Crop')} value={String(cur.crop ?? 0)} options={CROPS.map((c, i) => ({ value: String(i), label: t(c) }))} onChange={(v) => change({ crop: Number(v) }, 'crop')} />}
      <Slider label={t('Length')} value={cur.w} min={2} max={260} step={0.5} log format={m} onChange={(w) => change({ w }, 'w')} />
      <Slider label={t('Depth')} value={cur.d} min={2} max={260} step={0.5} log format={m} onChange={(d) => change({ d }, 'd')} />
      <Slider label={t('Turn')} value={deg} min={0} max={179} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => change({ rot: (v * Math.PI) / 180 }, 'rot')} />
    </>
  );
}

/**
 * The plot picked, with the Building tool or Select: its settings, changed as they are set (not
 * the next plot's), one like it taken in hand, or it taken away. `where`: in which; with Select,
 * one like it is taken in hand with the Building tool, at work on plots.
 */
export function PickedPlot({ where }: { where: 'tool' | 'select' }) {
  const { t } = useTranslation();
  useEditor((s) => s.plot);
  useDoc((s) => s.doc.areas);
  const mine = pickedPlot();
  if (!mine) return null;
  // (one like it: its use, crop, size and turn, not the house or the settlement it is of)
  const { id: _id, x: _x, y: _y, house: _house, set: _set, ...shape } = mine.p;
  const more = () => {
    useEditor.getState().set({ plotShape: shape, plot: null, plotInHand: true, buildingMode: 'plots' });
    if (where === 'select') useEditor.getState().setTool('building');
  };
  return (
    <>
      <Hint>{t('The picked plot: what you set here changes it. Drag it to move it; Delete removes it. A click on open ground or Esc lets go of it.')}</Hint>
      <div className="btn-row">
        <button type="button" className="btn small" title={where === 'tool' ? t('Take one like it in hand, and lay as many as you like') : t('Take one like it in hand with the Building tool, and lay as many as you like')} onClick={more}>
          <Stamp size={13} /> {t('Lay more like it')}
        </button>
        <button type="button" className="btn small danger" onClick={() => removePlot(mine.area, mine.p.id)}>
          <Trash2 size={13} /> {t('Remove plot')}
        </button>
      </div>
      <PlotShapeFields cur={mine.p} change={(patch, key) => updatePlot(mine.area, mine.p.id, patch, `plot-${mine.p.id}-${key}`)} />
    </>
  );
}

/**
 * The Building tool at work on plots: the ground about the buildings (gardens, yards, pens,
 * fields, squares), in the three states the buildings have (see EditorState.plotInHand). A use
 * chosen takes a plot of it in hand: each click on open ground of a place lays one, and the
 * settings are the next one's. A plot picked: the settings are its own (see PickedPlot). Nothing
 * in hand: the uses alone, and a click only picks.
 */
export function PlotOptions() {
  const { t } = useTranslation();
  const shape = useEditor((s) => s.plotShape);
  const inHand = useEditor((s) => s.plotInHand);
  const picked = useEditor((s) => s.plot);
  const snapPlots = useEditor((s) => s.snap.plots);
  const set = useEditor((s) => s.set);
  useDoc((s) => s.doc.areas);
  const snap = <PlotSnap on={snapPlots} change={(v) => setSnap('plots', v)} />;
  if (picked && pickedPlot())
    return (
      <>
        <PickedPlot where="tool" />
        {snap}
      </>
    );
  return (
    <>
      <Hint>{inHand ? t('In hand: each click on open ground of a place lays a plot like this (Alt + click: over another plot), until you press Esc. A click on a plot picks it.') : t('Nothing in hand: choose a use below to lay plots of it, or click a plot on the map to pick it.')}</Hint>
      <div className="chip-row" role="listbox" aria-label={t('Use')}>
        {PLOT_USES.map((u) => {
          const on = inHand && shape.use === u.value;
          return (
            <button key={u.value} type="button" role="option" aria-selected={on} className={'chip' + (on ? ' on' : '')} onClick={() => set({ plotShape: { ...shape, use: u.value }, plotInHand: true })}>
              {t(u.label)}
            </button>
          );
        })}
      </div>
      {inHand && <PlotShapeFields cur={shape} uses={false} change={(patch) => set({ plotShape: { ...shape, ...patch } })} />}
      {snap}
    </>
  );
}
