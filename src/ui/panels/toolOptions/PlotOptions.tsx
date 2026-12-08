import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';
import { N_ } from '../../../i18n/mark';
import { removePlot, updatePlot } from '../../../editor/buildings';
import { pickedPlot } from '../../../editor/buildingPick';
import type { PlotUse } from '../../../model/plots';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { Hint, Select, Slider } from '../../controls/controls';

/** What a plot may be, as the tool names it. */
const USES: { value: PlotUse; label: string }[] = [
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

/**
 * The Building tool at work on plots: the ground about the buildings (gardens, yards, pens,
 * fields, squares). With a plot picked its settings are that plot's, changed as they are set;
 * with none they are what the next plot laid is.
 */
export function PlotOptions() {
  const { t } = useTranslation();
  const shape = useEditor((s) => s.plotShape);
  const picked = useEditor((s) => s.plot);
  const set = useEditor((s) => s.set);
  useDoc((s) => s.doc.areas);
  const mine = picked ? pickedPlot() : null;
  const cur = mine ? mine.p : shape;
  const change = (patch: Partial<typeof shape>, key: string) => {
    set({ plotShape: { ...shape, ...patch } });
    if (mine) updatePlot(mine.area, mine.p.id, patch, `plot-${mine.p.id}-${key}`);
  };
  const m = (v: number) => `${formatNumber(v, v < 10 ? 1 : 0)} ${t('m')}`;
  const deg = (((cur.rot * 180) / Math.PI) % 180 + 180) % 180;
  return (
    <>
      <Hint>{mine ? t('The picked plot: what you set here changes it. Drag it to move it; Delete removes it.') : t('Click a plot to pick it, or open ground of a place to lay a new one of the kind set here (Alt + click: over another plot).')}</Hint>
      <Select<PlotUse> label={t('Use')} value={cur.use} options={USES.map((u) => ({ value: u.value, label: t(u.label) }))} onChange={(use) => change({ use }, 'use')} />
      {cur.use === 'strip' && <Select label={t('Crop')} value={String(cur.crop ?? 0)} options={CROPS.map((c, i) => ({ value: String(i), label: t(c) }))} onChange={(v) => change({ crop: Number(v) }, 'crop')} />}
      <Slider label={t('Length')} value={cur.w} min={2} max={260} step={0.5} log format={m} onChange={(w) => change({ w }, 'w')} />
      <Slider label={t('Depth')} value={cur.d} min={2} max={260} step={0.5} log format={m} onChange={(d) => change({ d }, 'd')} />
      <Slider label={t('Turn')} value={deg} min={0} max={179} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => change({ rot: (v * Math.PI) / 180 }, 'rot')} />
      {mine && (
        <button type="button" className="btn small danger" onClick={() => removePlot(mine.area, mine.p.id)}>
          <Trash2 size={13} /> {t('Remove plot')}
        </button>
      )}
    </>
  );
}
