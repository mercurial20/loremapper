import { useEditor } from '../../../store/editorStore';
import { NameGroupPicker, NameStylePreview } from '../NameStyles';
import { Hint } from '../../controls/controls';
import { useTranslation } from 'react-i18next';

/** Label tool: which group new labels join; they take its style. */
export function LabelOptions() {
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
