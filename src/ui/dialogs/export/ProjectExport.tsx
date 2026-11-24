import { FileArchive } from 'lucide-react';
import { useState } from 'react';
import { exportProject } from '../../../editor/export/projectFile';
import { useDoc } from '../../../store/docStore';
import { Toggle } from '../../controls/controls';
import { assetLibrary } from '../../../assets/library';
import { Trans, useTranslation } from 'react-i18next';
import type { RunExport } from './ExportDialog';

/** The whole map as one file, to keep or to carry to another computer. */
export function ProjectExport({ shown, run }: { shown: boolean; run: RunExport }) {
  const { t } = useTranslation();
  const meta = useDoc((s) => s.meta);
  // the tracing picture may be left out of the file
  const reference = useDoc((s) => s.doc.reference);
  const [projectReference, setProjectReference] = useState(true);
  const referenceBytes = reference ? (assetLibrary.referenceBlob(reference.assetId)?.size ?? 0) : 0;
  const referenceMb = referenceBytes ? `${(referenceBytes / 1e6).toFixed(referenceBytes < 1e7 ? 1 : 0)} MB` : '';
  if (!shown) return null;
  return (
    <div className="export-body">
      <p>
        <Trans
          i18nKey="Saves <b>{name}</b> as a single <code>.loremap</code> file (a zip archive) containing the elevation, biome and fog tiles, every object, path, territory, label and peak, plus the image files of custom assets it uses. Import it from <i>Maps → Import project file</i> on any browser."
          values={{ name: meta?.name ?? '' }}
          components={{ b: <b />, code: <code />, i: <i /> }}
        />
      </p>
      <p className="hint">{t('Your work is already saved automatically in this browser — use this for backups and moving between computers.')}</p>
      {reference && (
        <Toggle
          label={t('Include reference image') + (referenceMb ? ` (${referenceMb})` : '')}
          checked={projectReference}
          onChange={setProjectReference}
          hint={t('Leave it out to make a smaller file; the map in this browser keeps its picture')}
        />
      )}
      <div className="btn-row end">
        <button className="btn primary" onClick={() => run(() => exportProject({ includeReference: projectReference }), { format: 'project' })}>
          <FileArchive size={14} /> {t('Export project')}
        </button>
      </div>
    </div>
  );
}
