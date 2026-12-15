import { useTranslation } from 'react-i18next';
import { useEditor } from '../../store/editorStore';
import { MapsList } from './MapsList';
import { Modal } from './Modal';

/** The user's maps, over a world's map. */
export function ProjectsDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const notify = useEditor((s) => s.notify);
  const readOnly = useEditor((s) => s.readOnly);
  const close = () => set({ dialog: null });
  return (
    <Modal title={t('Your maps')} onClose={close} wide>
      <MapsList onNew={readOnly ? undefined : () => set({ dialog: 'newProject' })} onClose={close} onError={(text) => notify(text, 'error')} />
    </Modal>
  );
}
