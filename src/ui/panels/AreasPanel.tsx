import { ArrowLeft, LogIn, LogOut, Maximize2, Pencil, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength } from '../../core/units';
import { editor } from '../../editor/Editor';
import { areaLands } from '../../editor/areaLands';
import { track } from '../../analytics';
import { gridOf, rectKm } from '../../model/areas';
import { buildingsOf } from '../../model/buildings';
import { historiesOf } from '../../model/settlements';
import { historyText } from '../townHistoryText';
import { PLACE_PORTION, listPlaces, placeKinds, shownCount } from '../../model/placeList';
import type { AreaKind, DetailArea } from '../../model/types';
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

/** What a place is, as its row and its card tell it; a place of no kind tells nothing. */
const kindLabel = (kind: AreaKind) => (kind === 'relief' ? '' : (PLACE_KINDS.find((k) => k.value === kind)?.label ?? ''));

/**
 * The place picked, told once and in full: its name, what it is, its size, its cell and its
 * weight, and what is done to a place (entered or left, its frame changed, renamed, deleted).
 * The rows of the list have none of this: they are names to pick from.
 */
function PlaceCard({ a }: { a: DetailArea }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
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
  const kind = kindLabel(a.kind);
  // (the histories of its towns that still have their chief building)
  const standing = buildingsOf(a);
  const stories = Object.entries(historiesOf(a))
    .filter(([chief]) => standing[chief])
    .map(([, h]) => historyText(h, t));
  const finish = () => {
    renameArea(a.id, name);
    setEditing(false);
  };
  return (
    <div className="place-card">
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
        <button className="place-card-name" onClick={() => flyTo(a)} title={t('Show on the map')}>
          {a.name}
        </button>
      )}
      <small>
        {kind && `${t(kind)} · `}
        {formatLength(wKm, units)} × {formatLength(hKm, units)} · {t('cell {size}', { size: formatCell(cellKm, units) })}
        {/* (no relief yet, no tiles: a place weighs nothing until it is sculpted) */}
        {' · '}
        {a.baked && bytes === null ? '…' : a.baked || a.water ? formatBytes((bytes ?? 0) + (a.water?.data.length ?? 0)) : t('empty')}
      </small>
      {stories.map((lines, k) => (
        <p key={k} className="place-history" title={t('How the town grew, as it was planned: each stage it passed through left its mark on it')}>
          {lines.join(' ')}
        </p>
      ))}
      <div className="place-card-actions">
        <button
          className={'btn small' + (inside ? '' : ' primary')}
          onClick={() => (inside ? set({ insideArea: null, activeArea: a.id }) : enterArea(a.id, 'panel'))}
          title={inside ? t('Leave the place (Esc)') : t('Work inside the place: relief brushes shape its own fine grid')}
        >
          {inside ? <LogOut size={13} /> : <LogIn size={13} />} {inside ? t('Leave') : t('Enter')}
        </button>
        {/* (a place on the lattice has its own frame changed; an area made before is grown by a larger place about it) */}
        <button
          className="btn small"
          onClick={() => set({ dialog: 'areaExpand', areaExpand: a.id, activeArea: a.id })}
          title={a.lattice ? t('Change size: the place’s frame is made larger or smaller, what is made in it stays where it is') : t('Expand: a larger place around this one, which stays inside as it is')}
        >
          <Maximize2 size={13} /> {a.lattice ? t('Size') : t('Expand')}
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
            // (a place may hold hours of work: it is asked first)
            const what = a.baked || a.water ? t('Delete “{name}”? Everything made in it goes with it: its relief, lakes and painted biomes. Undo brings it back until the map is closed.', { name: a.name }) : t('Delete “{name}”? Nothing was made in it yet.', { name: a.name });
            if (confirm(what)) deleteArea(a.id);
          }}
          aria-label={t('Delete')}
          title={t('Delete')}
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}

/** What the list was narrowed to and how far it was shown: kept while the app is open, so the list comes back as it was left when a tool is put down. */
const kept: { query: string; kind: AreaKind | null; portions: number } = { query: '', kind: null, portions: 1 };

/**
 * The Places task with no tool of its own in hand: the place picked, told in full, and the list
 * of the map's places to pick from, found by name and by kind, a portion at a time (see
 * model/placeList.ts). A click on a name picks the place and shows it on the map; a double
 * click enters it. One scroll: the panel's.
 */
export function PlacesBrowser() {
  const { t } = useTranslation();
  const areas = useDoc((s) => s.doc.areas);
  const picked = useEditor((s) => s.insideArea ?? s.activeArea);
  const insideId = useEditor((s) => s.insideArea);
  const set = useEditor((s) => s.set);
  const [query, setQuery] = useState(kept.query);
  const [kind, setKind] = useState(kept.kind);
  const [portions, setPortions] = useState(kept.portions);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    Object.assign(kept, { query, kind, portions });
  }, [query, kind, portions]);
  const total = Object.keys(areas).length;
  const kinds = useMemo(() => placeKinds(areas), [areas]);
  // (a kind whose last place is gone: all kinds are shown again)
  const ofKind = kind && kinds.has(kind) ? kind : null;
  const list = useMemo(() => listPlaces(areas, { query, kind: ofKind }), [areas, query, ofKind]);
  const shown = shownCount(list, portions, picked);
  // (worked out again when the places change; the rest of the map is not watched here)
  const bytes = useMemo(() => (areas ? mapBytes() : 0), [areas]);
  useEffect(() => {
    void estimateStorage().then(setStorage);
  }, [areas]);
  const card = picked ? areas[picked] : undefined;
  const narrow = (next: { query?: string; kind?: AreaKind | null }) => {
    if (next.query !== undefined) {
      // (told once for a search, not for every letter of it)
      if (!query && next.query) track('places_list', { action: 'search' });
      setQuery(next.query);
    }
    if (next.kind !== undefined) {
      if (next.kind) track('places_list', { action: 'filter' });
      setKind(next.kind);
    }
    setPortions(1);
  };
  if (!total) return <p className="hint">{t('No places yet. A place has a much finer grid of its own: a city, a battle site, close-up relief. Take “New place” above and click the map.')}</p>;
  return (
    <>
      {card ? <PlaceCard key={card.id} a={card} /> : <p className="hint">{t('Click a place to see it on the map; double-click to work inside it.')}</p>}
      {/* (a handful of places are all in sight: nothing to search) */}
      {total > 8 && (
        <div className="search-field">
          <Search size={14} />
          <input value={query} onChange={(e) => narrow({ query: e.target.value })} placeholder={t('Search {n} places', { n: total })} aria-label={t('Search places')} />
          {query && (
            <button className="icon-btn small" onClick={() => narrow({ query: '' })} aria-label={t('Clear')}>
              <X size={13} />
            </button>
          )}
        </div>
      )}
      {kinds.size > 1 && (
        <div className="chip-row">
          <button className={'chip' + (ofKind ? '' : ' on')} onClick={() => narrow({ kind: null })}>
            {t('All')} {total}
          </button>
          {/* (the places of no kind come last, as «Other») */}
          {[...PLACE_KINDS.filter((k) => k.value !== 'relief'), ...PLACE_KINDS.filter((k) => k.value === 'relief')]
            .filter((k) => kinds.has(k.value))
            .map((k) => (
              <button key={k.value} className={'chip' + (ofKind === k.value ? ' on' : '')} onClick={() => narrow({ kind: ofKind === k.value ? null : k.value })}>
                {k.value === 'relief' ? t('Other') : t(k.label)} {kinds.get(k.value)}
              </button>
            ))}
        </div>
      )}
      {list.length ? (
        <ul className="place-list">
          {list.slice(0, shown).map((a) => (
            <li key={a.id}>
              <button
                className={a.id === picked ? 'on' : ''}
                onClick={() => {
                  set({ activeArea: a.id });
                  flyTo(a);
                }}
                onDoubleClick={() => insideId !== a.id && enterArea(a.id, 'panel')}
                title={t('Click to show on the map, double-click to work inside')}
              >
                <span>{a.name}</span>
                <small>{insideId === a.id ? t('inside') : kindLabel(a.kind) && t(kindLabel(a.kind))}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{t('No place by that name.')}</p>
      )}
      {shown < list.length && (
        <button
          className="btn small"
          onClick={() => {
            track('places_list', { action: 'more' });
            setPortions(Math.ceil(shown / PLACE_PORTION) + 1);
          }}
        >
          {t('Show {n} more of {rest}', { n: Math.min(PLACE_PORTION, list.length - shown), rest: list.length - shown })}
        </button>
      )}
      <p className="hint">
        {t('This map: {size}', { size: formatBytes(bytes) })}
        {storage && storage.quota > 0 && ` · ${t('Browser storage: {used} of {quota}', { used: formatBytes(storage.usage), quota: formatBytes(storage.quota) })}`}
      </p>
    </>
  );
}

/**
 * The Places task with one of its tools in hand: the list is folded into this one line, so the
 * panel is the tool's settings alone. The line tells how many places there are and which is
 * picked, and brings the list back (the tool is put down for Select).
 */
export function PlacesBack() {
  const { t } = useTranslation();
  const total = useDoc((s) => Object.keys(s.doc.areas).length);
  const picked = useEditor((s) => s.insideArea ?? s.activeArea);
  const name = useDoc((s) => (picked ? s.doc.areas[picked]?.name : undefined));
  const setTool = useEditor((s) => s.setTool);
  return (
    <button
      className="places-back"
      onClick={() => {
        track('places_list', { action: 'back' });
        setTool('select');
      }}
      title={t('Back to the list of places (the tool is put down)')}
    >
      <ArrowLeft size={14} />
      <span>{t('All places ({n})', { n: total })}</span>
      {name && <small>{name}</small>}
    </button>
  );
}
