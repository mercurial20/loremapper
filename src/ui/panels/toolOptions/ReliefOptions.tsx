import { useEditor } from '../../../store/editorStore';
import { Hint, MeasureField, Segmented } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { BrushControls } from './BrushControls';

/** Raise and Lower: the brush, and why land comes up fast out of the sea. */
export function RaiseLowerOptions() {
  const { t } = useTranslation();
  const lowland = useEditor((s) => s.lowland);
  const set = useEditor((s) => s.set);
  return (
    <>
      <BrushControls group="terrain" />
      <Segmented
        label={t('Land lowered under sea level')}
        value={lowland}
        options={[
          { value: 'water', label: t('Fills with water'), title: t('Water stands in any ground under sea level, in the middle of a continent too') },
          { value: 'dry', label: t('Stays dry'), title: t('Ground lowered under sea level where no sea or lake reaches it stays dry land, like the shores of the Caspian. Lowered down to the water, it floods') },
        ]}
        onChange={(v) => set({ lowland: v })}
      />
      <Hint>{t('Raising is boosted below sea level so new land emerges quickly from the deep ocean floor.')}</Hint>
    </>
  );
}

/** Smooth: the brush alone. */
export function SmoothOptions() {
  return <BrushControls group="terrain" />;
}

/** Flatten: to the height under the cursor or to a set one, and the brush. */
export function FlattenOptions() {
  const { t } = useTranslation();
  const st = useEditor();
  return (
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
      <BrushControls group="terrain" />
    </>
  );
}
