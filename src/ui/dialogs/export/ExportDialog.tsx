import { FileArchive, Image, Mountain } from 'lucide-react';
import { useState } from 'react';
import { useEditor } from '../../../store/editorStore';
import { Modal } from '../Modal';
import { shouldOfferShare } from '../../share';
import { track, type EventProps } from '../../../analytics';
import { useTranslation } from 'react-i18next';
import { HeightmapExport } from './HeightmapExport';
import { ImageExport } from './ImageExport';
import { ProjectExport } from './ProjectExport';

export type RunExport = (fn: () => Promise<void>, done: EventProps<'map_exported'>, offerShare?: boolean) => Promise<void>;

/**
 * The Export dialog: three things a map can be sent out as, a tab each. The tabs stay mounted while
 * the dialog is open, so what was set in one is there when one comes back to it.
 */
export function ExportDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const notify = useEditor((s) => s.notify);
  const [tab, setTab] = useState<'image' | 'height' | 'project'>('image');
  const close = () => set({ dialog: null });
  const run: RunExport = async (fn, done, offerShare = false) => {
    close();
    try {
      await fn();
      track('map_exported', done);
      if (offerShare && shouldOfferShare()) set({ dialog: 'share' });
    } catch (e) {
      notify(t('Export failed: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error');
      track('operation_failed', { op: 'export' });
    }
  };
  return (
    <Modal title={t('Export')} onClose={close} wide>
      <div className="export-tabs">
        <button className={tab === 'image' ? 'on' : ''} onClick={() => setTab('image')}>
          <Image size={18} />
          <b>{t('Map image')}</b>
          <small>{t('Flattened PNG for sharing or printing — cannot be edited again.')}</small>
        </button>
        <button className={tab === 'height' ? 'on' : ''} onClick={() => setTab('height')}>
          <Mountain size={18} />
          <b>{t('Heightmap')}</b>
          <small>{t('Greyscale elevation for game engines and 3D tools.')}</small>
        </button>
        <button className={tab === 'project' ? 'on' : ''} onClick={() => setTab('project')}>
          <FileArchive size={18} />
          <b>{t('Editable project')}</b>
          <small>{t('Everything — terrain, objects, fog, your custom assets. Re-import to keep editing.')}</small>
        </button>
      </div>
      <ImageExport shown={tab === 'image'} run={run} />
      <HeightmapExport shown={tab === 'height'} run={run} />
      <ProjectExport shown={tab === 'project'} run={run} />
    </Modal>
  );
}
