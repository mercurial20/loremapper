import { Copy, FolderOpen, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { editor } from '../../editor/Editor';
import { importProject } from '../../editor/export/projectFile';
import { deleteProject, duplicateProject, estimateStorage, listProjects, renameProject, type ProjectSummary } from '../../persistence/projects';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { Modal } from './Modal';
import { useTranslation } from 'react-i18next';
import { formatNumber, getLocale } from '../../i18n';
import { DrawnMapCards } from '../drawn/MapCards';

function Thumb({ blob }: { blob?: Blob }) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return url ? <img src={url} alt="" /> : <div className="thumb-empty" />;
}

export function ProjectsDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const notify = useEditor((s) => s.notify);
  const current = useDoc((s) => s.meta?.id);
  const readOnly = useEditor((s) => s.readOnly);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const close = () => set({ dialog: null });
  const refresh = async () => {
    await editor.saveNow();
    const [list, est] = await Promise.all([listProjects(), estimateStorage()]);
    setProjects(list);
    setStorage(est);
  };
  useEffect(() => {
    let alive = true;
    editor
      .saveNow()
      .then(() => Promise.all([listProjects(), estimateStorage()]))
      .then(([list, est]) => {
        if (!alive) return;
        setProjects(list);
        setStorage(est);
      });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Modal title={t('Your maps')} onClose={close} wide>
      <div className="projects-head">
        {!readOnly && (
          <button className="btn primary" onClick={() => set({ dialog: 'newProject' })}>
            <Plus size={14} /> {t('New map')}
          </button>
        )}
        <button className="btn" onClick={() => fileRef.current?.click()}>
          <Upload size={14} /> {t('Import project file…')}
        </button>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".loremap,.fantasymap,.zip,application/zip"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              await importProject(f);
              close();
            } catch (err) {
              notify(err instanceof Error ? err.message : String(err), 'error');
            }
          }}
        />
        <span className="spacer" />
        {storage && (
          <small className="muted">
            {t('Browser storage: {used} MB used of {quota} GB', { used: formatNumber(storage.usage / 1e6, 1), quota: formatNumber(storage.quota / 1e9, 1) })}
          </small>
        )}
      </div>
      <div className="project-grid">
        {!readOnly && <DrawnMapCards />}
        {projects.map((p) => (
          <div key={p.id} className={'project-card' + (p.id === current ? ' current' : '')}>
            <button
              className="project-thumb"
              onClick={async () => {
                close();
                if (p.id !== current) await editor.openProject(p.id);
              }}
              title={t('Open')}
            >
              <Thumb blob={p.thumbnail} />
            </button>
            <div className="project-info">
              <b>{p.name}</b>
              <small>
                {p.id === current ? t('Open now') + ' · ' : ''}
                {t('edited {date}', { date: new Date(p.updatedAt).toLocaleString(getLocale()) })}
              </small>
            </div>
            <div className="project-actions">
              <button
                className="icon-btn small"
                title={t('Open')}
                onClick={async () => {
                  close();
                  if (p.id !== current) await editor.openProject(p.id);
                }}
              >
                <FolderOpen size={14} />
              </button>
{!readOnly && (
                <>
              <button
                className="icon-btn small"
                title={t('Rename')}
                onClick={async () => {
                  const n = prompt(t('Rename map'), p.name);
                  if (!n?.trim()) return;
                  if (p.id === current) useDoc.getState().setMeta({ name: n.trim() });
                  else await renameProject(p.id, n.trim());
                  await refresh();
                }}
              >
                <Pencil size={14} />
              </button>
              <button
                className="icon-btn small"
                title={t('Duplicate')}
                onClick={async () => {
                  await duplicateProject(p.id, p.name + ' copy');
                  await refresh();
                }}
              >
                <Copy size={14} />
              </button>
              <button
                className="icon-btn small danger"
                title={t('Delete')}
                onClick={async () => {
                  if (!confirm(t('Delete “{name}” permanently? Export it first if you want a backup.', { name: p.name }))) return;
                  await deleteProject(p.id);
                  if (p.id === current) {
                    const rest = (await listProjects()).filter((x) => x.id !== p.id);
                    if (rest[0]) await editor.openProject(rest[0].id);
                    else {
                      close();
                      editor.closeMap();
                      return;
                    }
                  }
                  await refresh();
                }}
              >
                <Trash2 size={14} />
              </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
