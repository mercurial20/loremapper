import { Copy, FolderOpen, Trash2 } from 'lucide-react';
import '../../styles/drawn.css';
import { useCallback, useEffect, useState } from 'react';
import { goToDrawn } from '../../editor/drawn/address';
import { session } from '../../editor/drawn/session';
import { useSay } from '../../i18n/drawn';
import { getLocale } from '../../i18n';
import { duplicateDrawn, listDrawn, type DrawnSummary } from '../../persistence/drawnMaps';

export function Thumb({ blob }: { blob?: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = blob ? URL.createObjectURL(blob) : null;
    setUrl(u);
    return () => void (u && URL.revokeObjectURL(u));
  }, [blob]);
  return url ? <img src={url} alt="" /> : <div className="thumb-empty" />;
}

/** The drawn maps kept in the browser, as cards in the list of maps. `current`: the open one. */
export function DrawnMapCards({ current, onGone }: { current?: string; onGone?: () => void }) {
  const say = useSay();
  const [maps, setMaps] = useState<DrawnSummary[]>([]);
  const refresh = useCallback(() => void listDrawn().then(setMaps), []);
  useEffect(refresh, [refresh]);
  return (
    <>
      {maps.map((p) => (
        <div key={p.id} className={'project-card' + (p.id === current ? ' current' : '')}>
          <button className="project-thumb" onClick={() => p.id !== current && goToDrawn(p.id)} title={say('Open')}>
            <Thumb blob={p.thumb} />
            <span className="dm-badge">{say('Drawn map')}</span>
          </button>
          <div className="project-info">
            <b>{p.name}</b>
            <small>
              {p.id === current ? say('Open now') + ' · ' : ''}
              {new Date(p.updatedAt).toLocaleString(getLocale())}
            </small>
          </div>
          <div className="project-actions">
            <button className="icon-btn small" title={say('Open')} onClick={() => p.id !== current && goToDrawn(p.id)}>
              <FolderOpen size={14} />
            </button>
            <button className="icon-btn small" title={say('Duplicate')} onClick={() => void duplicateDrawn(p.id, say('{name} copy', { name: p.name })).then(refresh)}>
              <Copy size={14} />
            </button>
            <button
              className="icon-btn small danger"
              title={say('Delete')}
              onClick={async () => {
                if (!confirm(say('Delete “{name}” for good?', { name: p.name }))) return;
                await session.remove(p.id);
                if (p.id === current) onGone?.();
                refresh();
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
