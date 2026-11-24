import { brushGroupOf, useEditor } from '../../../store/editorStore';
import { AlphaBadge, Hint, Segmented } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { BrushControls } from './BrushControls';
import { RangeLines } from './RangeLines';

/** The Mountain range tool: built with a brush, or drawn as crest lines that rivers carve. */
export function RangeOptions() {
  const { t } = useTranslation();
  const st = useEditor();
  const group = brushGroupOf('ridge');
  return (
    <>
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
      {st.rangeMode === 'lines' && <RangeLines />}
      {group && <BrushControls group={group} />}
      {st.rangeMode === 'brush' && <Hint>{t('Tip: drag slowly along the spine of the range; repeat strokes to push summits towards 10,000 m.')}</Hint>}
    </>
  );
}
