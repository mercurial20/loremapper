import { Copy, FolderOpen, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import '../../styles/drawn.css';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { wantsHomeScreen } from '../../device';
import { copyMap, deleteMap, keepOpened, listMaps, openedMap, openFile, openMap, renameMap, type MapEntry, type MapKind } from '../../editor/maps';
import { formatNumber, getLocale } from '../../i18n';
import { useSay } from '../../i18n/drawn';
import { estimateStorage } from '../../persistence/projects';
import { Segmented } from '../controls/controls';
import { FileButton } from '../drawn/common';

function Thumb({ blob }: { blob?: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = blob ? URL.createObjectURL(blob) : null;
    setUrl(u);
    return () => void (u && URL.revokeObjectURL(u));
  }, [blob]);
  return url ? <img src={url} alt="" /> : <div className="thumb-empty" />;
}

const FILES = '.loremap,.loredraw,.fantasymap,.zip,application/zip';

/**
 * Every map kept in the browser, worlds and drawn ones in one list, each with a mark of its kind.
 * The same list opens over a map of either kind. `onNew` absent: there are only maps to look at.
 */
export function MapsList({ onNew, onClose, onError }: { onNew?: () => void; onClose?: () => void; onError: (text: string) => void }) {
  const { t } = useTranslation();
  const say = useSay();
  const [maps, setMaps] = useState<MapEntry[]>([]);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  // (an iPhone's or iPad's browser forgets a site not visited for a week: said where the maps are listed)
  const [homeScreen] = useState(() => wantsHomeScreen(navigator, matchMedia('(display-mode: standalone)').matches));
  const [only, setOnly] = useState<MapKind | 'all'>('all');
  const [working, setWorking] = useState(false);
  const readOnly = !onNew;
  const refresh = useCallback(async () => {
    await keepOpened();
    const [list, est] = await Promise.all([listMaps(), estimateStorage()]);
    // (a phone shows worlds only: drawn maps have no view of their own for it yet)
    setMaps(readOnly ? list.filter((m) => m.kind === 'world') : list);
    setStorage(est);
  }, [readOnly]);
  const tell = useCallback((e: unknown) => onError(e instanceof Error ? e.message : String(e)), [onError]);
  useEffect(() => {
    refresh().catch(tell);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** One thing at a time, and what went wrong is told. */
  const run = async (f: () => Promise<unknown>) => {
    if (working) return;
    setWorking(true);
    try {
      await f();
    } catch (e) {
      tell(e);
    } finally {
      setWorking(false);
    }
  };
  const current = openedMap();
  const open = (m: MapEntry) =>
    void run(async () => {
      await openMap(m);
      onClose?.();
    });
  const count = (k: MapKind) => maps.filter((m) => m.kind === k).length;
  const both = count('world') > 0 && count('drawn') > 0;
  const shown = both && only !== 'all' ? maps.filter((m) => m.kind === only) : maps;
  return (
    <>
      <div className="projects-head">
        {onNew && (
          <button className="btn primary" onClick={onNew}>
            <Plus size={14} /> {t('New map')}
          </button>
        )}
        <FileButton
          className="btn"
          accept={FILES}
          onFile={(f) =>
            void run(async () => {
              await openFile(f);
              onClose?.();
            })
          }
        >
          <Upload size={14} /> {t('Import project file…')}
        </FileButton>
        <span className="spacer" />
        {storage && (
          <small className="muted">
            {t('Browser storage: {used} MB used of {quota} GB', { used: formatNumber(storage.usage / 1e6, 1), quota: formatNumber(storage.quota / 1e9, 1) })}
          </small>
        )}
      </div>
      {homeScreen && <p className="hint home-screen-note">{t('On an iPhone or iPad, add Loremapper to the Home Screen (Share, then Add to Home Screen). Safari may delete the maps of a site not opened for a week; the maps of a Home Screen app are kept.')}</p>}
      {both && (
        <Segmented<MapKind | 'all'>
          value={only}
          options={[
            { value: 'all', label: `${say('All maps')} ${maps.length}` },
            { value: 'world', label: `${say('Worlds')} ${count('world')}` },
            { value: 'drawn', label: `${say('Drawn maps')} ${count('drawn')}` },
          ]}
          onChange={setOnly}
        />
      )}
      <div className="project-grid">
        {shown.map((m) => (
          <div key={m.id} className={'project-card' + (m.id === current ? ' current' : '')}>
            <button className="project-thumb" onClick={() => open(m)} title={t('Open')}>
              <Thumb blob={m.thumb} />
              <span className={'dm-badge ' + m.kind}>{m.kind === 'world' ? say('World') : say('Drawn map')}</span>
            </button>
            <div className="project-info">
              <b>{m.name}</b>
              <small>
                {m.id === current ? t('Open now') + ' · ' : ''}
                {t('edited {date}', { date: new Date(m.updatedAt).toLocaleString(getLocale()) })}
              </small>
            </div>
            <div className="project-actions">
              <button className="icon-btn small" title={t('Open')} onClick={() => open(m)}>
                <FolderOpen size={14} />
              </button>
              {!readOnly && (
                <>
                  <button
                    className="icon-btn small"
                    title={t('Rename')}
                    onClick={() => {
                      const n = prompt(t('Rename map'), m.name)?.trim();
                      if (n) void run(() => renameMap(m, n).then(refresh));
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button className="icon-btn small" title={t('Duplicate')} onClick={() => void run(() => copyMap(m).then(refresh))}>
                    <Copy size={14} />
                  </button>
                  <button
                    className="icon-btn small danger"
                    title={t('Delete')}
                    onClick={() => {
                      if (!confirm(t('Delete “{name}” permanently? Export it first if you want a backup.', { name: m.name }))) return;
                      void run(async () => ((await deleteMap(m)) ? refresh() : onClose?.()));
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
    </>
  );
}
