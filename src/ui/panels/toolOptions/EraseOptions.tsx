import { useEditor } from '../../../store/editorStore';
import { Toggle } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { BrushControls } from './BrushControls';

/** The Eraser: what it takes away, and the brush. */
export function EraseOptions() {
  const { t } = useTranslation();
  const st = useEditor();
  return (
    <>
      <div className="checks">
        <Toggle label={t('Painted biomes')} checked={st.eraseTargets.biomes} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, biomes: v } })} />
        <Toggle label={t('Objects')} checked={st.eraseTargets.objects} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, objects: v } })} />
        <Toggle label={t('River points')} checked={st.eraseTargets.paths} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, paths: v } })} />
        <Toggle label={t('Road & border points')} checked={st.eraseTargets.roads} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, roads: v } })} />
        <Toggle label={t('Labels')} checked={st.eraseTargets.labels} onChange={(v) => st.set({ eraseTargets: { ...st.eraseTargets, labels: v } })} />
      </div>
      <BrushControls group="erase" />
    </>
  );
}
