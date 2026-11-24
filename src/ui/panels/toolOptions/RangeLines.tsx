import { Dices, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatHeight, formatLength } from '../../../core/units';
import { bakeRange, deleteRange, updateRange } from '../../../editor/ranges';
import { editor } from '../../../editor/Editor';
import { type MountainRange } from '../../../model/types';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { WIDTH_VARIATION } from '../../../terrain/rangeUplift';
import { Hint, Select, Slider } from '../../controls/controls';
import { useTranslation } from 'react-i18next';

/** Settings of the mountain range being drawn (lines mode); applied a moment after the last change. */
export function RangeLines() {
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
