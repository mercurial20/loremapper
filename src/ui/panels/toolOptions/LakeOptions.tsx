import { formatHeight } from '../../../core/units';
import { brushGroupOf, useEditor } from '../../../store/editorStore';
import { Hint, Segmented, Slider } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { BrushControls } from './BrushControls';

/** The Lake tool: fill a hollow or paint a lake; painting has its depth and its brush. */
export function LakeOptions() {
  const { t } = useTranslation();
  const st = useEditor();
  const group = brushGroupOf('lake');
  return (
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
      {group && <BrushControls group={group} />}
    </>
  );
}
