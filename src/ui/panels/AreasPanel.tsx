import { LogIn, LogOut, Maximize2, Pencil, SquareDashed, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength } from '../../core/units';
import { editor } from '../../editor/Editor';
import { areaLands } from '../../editor/areaLands';
import { gridOf, rectKm } from '../../model/areas';
import type { DetailArea } from '../../model/types';
import { estimateStorage } from '../../persistence/projects';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { deleteArea, enterArea, flyTo, formatBytes, formatCell, renameArea } from '../../editor/areas';
import { PLACE_KINDS } from '../placeKinds';

/** What the open map takes on disk: its raster tiles (stored as they are) and its document. */
function mapBytes(): number {
  const m = editor.model;
  if (!m) return 0;
  let n = 0;
  for (const l of ['height', 'biome', 'fog', 'water', 'relief', 'lake'] as const) for (const t of m.grid(l).tiles.values()) n += t.byteLength;
  return n + JSON.stringify(useDoc.getState().doc).length;
}

function AreaRow({ a }: { a: DetailArea }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const active = useEditor((s) => s.activeArea === a.id);
  const set = useEditor((s) => s.set);
  const inside = useEditor((s) => s.insideArea === a.id);
  const savedAt = useEditor((s) => s.lastSavedAt);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(a.name);
  // what its relief takes on disk, as kept (read again after each save)
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => {
    if (!a.baked) return;
    let live = true;
    void areaLands.bytes(a.id).then((n) => live && setBytes(n));
    return () => {
      live = false;
    };
  }, [a.baked, a.id, savedAt]);
  // (no map yet: while one opens)
  if (!editor.model) return null;
  const geo = editor.model.geo;
  const { wKm, hKm } = rectKm(geo, a);
  const { cellKm } = gridOf(geo, a);
  const finish = () => {
    renameArea(a.id, name);
    setEditing(false);
  };
  return (
    <li className="area-row">
      {editing ? (
        <form
          className="area-rename"
          onSubmit={(e) => {
            e.preventDefault();
            finish();
          }}
        >
          <input
            autoFocus
            onFocus={(e) => e.target.select()}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={finish}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setName(a.name);
                setEditing(false);
              }
            }}
            aria-label={t('Name')}
          />
        </form>
      ) : (
        <button
          className={active ? 'on' : ''}
          onClick={() => {
            set({ activeArea: a.id });
            flyTo(a);
          }}
          title={t('Show on the map')}
        >
          <span className="region-name">
            {a.name}
            <small>
              {/* (what the place is, where it is of a kind) */}
              {a.kind !== 'relief' && `${t(PLACE_KINDS.find((k) => k.value === a.kind)?.label ?? '')} · `}
              {formatLength(wKm, units)} × {formatLength(hKm, units)} · {t('cell {size}', { size: formatCell(cellKm, units) })}
            </small>
          </span>
          {/* (no relief yet, no tiles: an area weighs nothing until it is sculpted) */}
          <span className="region-size">{inside ? t('inside') : a.baked ? (bytes === null ? '…' : formatBytes(bytes)) : t('empty')}</span>
        </button>
      )}
      <button
        className="icon-btn"
        onClick={() => (inside ? set({ insideArea: null, activeArea: a.id }) : enterArea(a.id, 'panel'))}
        aria-label={inside ? t('Leave the area') : t('Work inside the area')}
        title={inside ? t('Leave the area (Esc)') : t('Work inside the area: relief brushes shape its own fine grid')}
      >
        {inside ? <LogOut size={13} /> : <LogIn size={13} />}
      </button>
      {/* (a place on the lattice has its own frame changed; an area made before is grown by a larger place about it) */}
      <button
        className="icon-btn"
        onClick={() => set({ dialog: 'areaExpand', areaExpand: a.id, activeArea: a.id })}
        aria-label={a.lattice ? t('Change size') : t('Expand')}
        title={a.lattice ? t('Change size: the place’s frame is made larger or smaller, what is made in it stays where it is') : t('Expand: a larger place around this one, which stays inside as it is')}
      >
        <Maximize2 size={13} />
      </button>
      <button
        className="icon-btn"
        onClick={() => {
          setName(a.name);
          setEditing(true);
        }}
        aria-label={t('Rename')}
        title={t('Rename')}
      >
        <Pencil size={13} />
      </button>
      <button
        className="icon-btn danger"
        onClick={() => {
          // (a place may hold hours of work, and the button is small: it is asked first)
          const what = a.baked ? t('Delete “{name}”? Everything made in it goes with it: its relief, lakes and painted biomes. Undo brings it back until the map is closed.', { name: a.name }) : t('Delete “{name}”? Nothing was made in it yet.', { name: a.name });
          if (confirm(what)) deleteArea(a.id);
        }}
        aria-label={t('Delete')}
        title={t('Delete')}
      >
        <Trash2 size={13} />
      </button>
    </li>
  );
}

/** The World task's detail areas: each with its size, cell and weight, and the weight of the whole map. */
export function AreasList() {
  const { t } = useTranslation();
  const areas = useDoc((s) => s.doc.areas);
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const list = Object.values(areas).sort((a, b) => a.createdAt - b.createdAt);
  // (worked out again when the areas change; the rest of the map is not watched here)
  const bytes = useMemo(() => (areas ? mapBytes() : 0), [areas]);
  useEffect(() => {
    void estimateStorage().then(setStorage);
  }, [areas]);
  return (
    <>
      {list.length ? (
        <ul className="region-list">
          {list.map((a) => (
            <AreaRow key={a.id} a={a} />
          ))}
        </ul>
      ) : (
        <p className="hint">{t('No detail areas yet. An area is a place with a much finer grid of its own: a city, a battle site, close-up relief.')}</p>
      )}
      {tool !== 'area' && (
        <button className="btn small" onClick={() => setTool('area')}>
          <SquareDashed size={13} /> {t('Place an area')}
        </button>
      )}
      <p className="hint">
        {t('This map: {size}', { size: formatBytes(bytes) })}
        {storage && storage.quota > 0 && (
          <>
            <br />
            {t('Browser storage: {used} of {quota}', { used: formatBytes(storage.usage), quota: formatBytes(storage.quota) })}
          </>
        )}
      </p>
    </>
  );
}
