import { BIOMES } from '../../../core/planet';
import { STYLE_PRESETS } from '../../../render/styles';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { useTranslation } from 'react-i18next';
import { BrushControls } from './BrushControls';

/** The Biome brush: the biome to paint, and the brush. */
export function PaintOptions() {
  const { t } = useTranslation();
  const st = useEditor();
  const style = STYLE_PRESETS[useDoc((s) => s.doc.view.style)];
  return (
    <>
      <div className="biome-grid">
        {BIOMES.map((b, i) => (
          <button key={b.id} className={'biome-swatch' + (st.biome === i ? ' on' : '')} onClick={() => st.set({ biome: i })} title={`${t(b.name)} (${i + 1})`}>
            <i style={{ background: style.biomes[i] }} />
            <span>{t(b.name)}</span>
            <kbd>{i + 1}</kbd>
          </button>
        ))}
      </div>
      <BrushControls group="paint" />
    </>
  );
}
