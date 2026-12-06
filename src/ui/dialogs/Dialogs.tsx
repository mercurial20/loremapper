import { useTranslation } from 'react-i18next';
import { useEditor } from '../../store/editorStore';
import { ExportDialog } from './export/ExportDialog';
import { GenerateDialog } from './generate/GenerateDialog';
import { PlanetDialog } from './PlanetDialog';
import { AreaDialog } from './AreaDialog';
import { ExpandAreaDialog } from './ExpandAreaDialog';
import { LandDialog } from './LandDialog';
import { ProjectsDialog } from './ProjectsDialog';
import { ShareDialog } from './ShareDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { WhatsNewDialog } from './WhatsNewDialog';
import { NewMapFlow } from '../newMap/NewMapFlow';
import { Modal } from './Modal';

/** The dialog that is open, if any: one at a time, by its name in the editor's state. */
function NewMapDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const close = () => set({ dialog: null });
  return (
    <Modal title={t('New map')} wide onClose={close}>
      <NewMapFlow onCancel={close} onCreated={close} />
    </Modal>
  );
}

export function Dialogs() {
  const dialog = useEditor((s) => s.dialog);
  switch (dialog) {
    case 'projects':
      return <ProjectsDialog />;
    case 'export':
      return <ExportDialog />;
    case 'generate':
      return <GenerateDialog />;
    case 'planet':
      return <PlanetDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'newProject':
      return <NewMapDialog />;
    case 'share':
      return <ShareDialog />;
    case 'whatsNew':
      return <WhatsNewDialog />;
    case 'area':
      return <AreaDialog />;
    case 'areaExpand':
      return <ExpandAreaDialog />;
    case 'land':
      return <LandDialog />;
    default:
      return null;
  }
}
