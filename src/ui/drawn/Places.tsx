import { track } from '../../analytics';
import { LocateFixed, LogIn, LogOut, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatBytes } from '../../editor/areas';
import { useMapWeight } from './weight';
import { session } from '../../editor/drawn/session';
import { enterPlace, layAnew, leavePlace, removeSettled } from '../../editor/drawn/settle';
import { useSay } from '../../i18n/drawn';
import { isFence, isWall, isWallJoint, type Building } from '../../model/buildings';
import { byName } from '../../model/placeList';
import { isOf } from '../../model/drawn/places';
import type { DrawnPlace, PlaceWish } from '../../model/drawn/types';
import { coreBox } from '../../render/drawn/mass';
import { useDrawn } from '../../store/drawn';
import { Part } from './common';
import { ROLE } from './societyWords';
import { usePlaceWords } from './words';

/** The places of the map in the panel: all of them, with what stands in each, and what is asked of a settlement. */

/** What is built, in words: buildings, and apart from them walls with their towers and gates. */
export function useBuiltWords() {
  const say = useSay();
  return (list: readonly Building[]): string => {
    let walls = 0;
    let n = 0;
    // (a fence is not counted)
    for (const b of list)
      if (isWall(b) || isWallJoint(b)) walls++;
      else if (!isFence(b)) n++;
    if (!n && !walls) return say('empty');
    return [n && say('{n} buildings', { n }), walls && say('walls and towers: {n}', { n: walls })].filter(Boolean).join(' · ');
  };
}

/** What a settlement is called by what it is: "Town", "City". */
export function useKindWord() {
  const w = usePlaceWords();
  return (v: Pick<PlaceWish, 'what' | 'size'>): string => ((v.what === 'town' ? w.sizes.find((o) => o.value === v.size) : w.kinds.find((o) => o.value === v.what))?.label ?? '').split(',')[0];
}

/** The settlements that stand in a place: each may be laid out anew or taken away by itself. */
function Settlements({ p }: { p: DrawnPlace }) {
  const say = useSay();
  const built = useBuiltWords();
  const kind = useKindWord();
  const busy = useDrawn((s) => s.busy);
  const anew = useDrawn((s) => s.anew);
  if (!p.settled.length) return null;
  return (
    <ul className="dm-settled" aria-label={say('Settlements here')}>
      {p.settled.map((s) => (
        <li key={s.id} className={anew === s.id ? 'on' : ''}>
          <span>
            <b>{kind(s)}</b>
            <small>{built(p.buildings.filter(isOf(s.id)))}</small>
          </span>
          <button className="icon-btn small" onClick={() => session.stage?.fly(coreBox({ ...p, buildings: p.buildings.filter(isOf(s.id)) }))} title={say('Come near')} aria-label={say('Come near')}>
            <LocateFixed size={13} />
          </button>
          <button className="icon-btn small" disabled={!!busy} onClick={() => layAnew(s.id)} title={say('Lay it out anew: other plans are shown, what stands now goes only if you build one of them')} aria-label={say('Lay it out anew')}>
            <RefreshCw size={13} />
          </button>
          <button className="icon-btn small danger" onClick={() => confirm(say('Take this settlement away? The place stays, and Undo brings it back.')) && removeSettled(p.id, s.id)} title={say('Take it away')} aria-label={say('Take it away')}>
            <Trash2 size={13} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What the map weighs and how much of the browser's storage is taken, under the list as on a world's map. */
function MapWeight() {
  const { t } = useTranslation();
  const told = useMapWeight(useDrawn((s) => s.doc));
  if (!told) return null;
  return (
    <p className="hint">
      {t('This map: {size}', { size: formatBytes(told.bytes) })}
      {told.storage && told.storage.quota > 0 && ` · ${t('Browser storage: {used} of {quota}', { used: formatBytes(told.storage.usage), quota: formatBytes(told.storage.quota) })}`}
    </p>
  );
}

/** So many places are found by looking; more, by their names. */
const SEARCH_FROM = 8;

export function PlaceList() {
  const say = useSay();
  const built = useBuiltWords();
  const places = useDrawn((s) => s.doc?.places);
  const pick = useDrawn((s) => s.pick);
  const inside = useDrawn((s) => s.inside);
  const [limit, setLimit] = useState(60);
  const kind = useKindWord();
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState<string | null>(null);
  const { t } = useTranslation();
  // (by name, as a world's map lists its places)
  const all = Object.values(places ?? {}).sort((a, b) => byName.compare(a.name, b.name));
  /** What a place is, as the chips over the list tell it: what stands in it, or «Other». */
  const kindOf = (p: DrawnPlace) => (p.settled.length ? kind(p) : t('Other'));
  const kinds = new Map<string, number>();
  for (const p of all) kinds.set(kindOf(p), (kinds.get(kindOf(p)) ?? 0) + 1);
  const ofKind = only && kinds.has(only) ? only : null;
  if (!all.length)
    return (
      <Part title={say('Places on the map')}>
        <p className="hint">{say('No places yet. A place is where a town, a village or a battle site stands, drawn down to its houses. Take “New place” above and click the map.')}</p>
        <MapWeight />
      </Part>
    );
  const q = query.trim().toLocaleLowerCase();
  const list = all.filter((p) => (!ofKind || kindOf(p) === ofKind) && (!q || p.name.toLocaleLowerCase().includes(q) || (p.settlement && say(ROLE[p.settlement.role]).toLocaleLowerCase().includes(q))));
  const show = (p: DrawnPlace) => {
    const s = useDrawn.getState();
    // (to look at a place is to take nothing in hand; the place one is in stays entered)
    s.setTool('select');
    s.set({ pick: { kind: 'place', id: p.id } });
    session.stage?.fly(p.buildings.length ? coreBox(p) : { x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
  };
  return (
    <Part title={`${say('Places on the map')} · ${all.length}`}>
      {all.length > SEARCH_FROM && (
        <div className="search-field">
          <Search size={14} />
          <input
            value={query}
            onChange={(e) => {
              if (!query && e.target.value) track('places_list', { action: 'search' });
              setLimit(60);
              setQuery(e.target.value);
            }}
            placeholder={t('Search {n} places', { n: all.length })} aria-label={t('Search places')} />
          {query && (
            <button type="button" className="icon-btn small" onClick={() => setQuery('')} aria-label={say('Clear')}>
              <X size={13} />
            </button>
          )}
        </div>
      )}
      {kinds.size > 1 && (
        <div className="chip-row">
          <button className={'chip' + (ofKind ? '' : ' on')} onClick={() => setOnly(null)}>
            {t('All')} {all.length}
          </button>
          {[...kinds].sort(([a], [b]) => (a === t('Other') ? 1 : b === t('Other') ? -1 : byName.compare(a, b))).map(([k, n]) => (
            <button key={k} className={'chip' + (ofKind === k ? ' on' : '')} onClick={() => (track('places_list', { action: 'filter' }), setLimit(60), setOnly(ofKind === k ? null : k))}>
              {k} {n}
            </button>
          ))}
        </div>
      )}
      <ul className="dm-list">
        {list.slice(0, limit).map((p) => (
          <li key={p.id} className={inside === p.id ? 'here' : ''}>
            <div>
              <button className={'dm-row' + (pick?.id === p.id || inside === p.id ? ' on' : '')} onClick={() => show(p)} onDoubleClick={() => enterPlace(p.id, 'panel')} title={say('Click to show on the map, double-click to work inside')}>
                <b>{p.name || kind(p)}</b>
                <small>{p.settlement ? say(ROLE[p.settlement.role]) + ' · ≈ ' + p.settlement.people.toLocaleString() : built(p.buildings)}</small>
              </button>
              <button className="icon-btn small" onClick={() => (inside === p.id ? leavePlace() : enterPlace(p.id, 'panel'))} title={inside === p.id ? say('Leave') : say('Enter')} aria-label={inside === p.id ? say('Leave') : say('Enter')}>
                {inside === p.id ? <LogOut size={14} /> : <LogIn size={14} />}
              </button>
            </div>
            {inside === p.id && <Settlements p={p} />}
          </li>
        ))}
      </ul>
      {limit < list.length && <button className="btn small" onClick={() => setLimit(limit + 60)}>{say('Show more')} · {list.length - limit}</button>}
      {!list.length && <p className="hint">{say('Nothing is called that.')}</p>}
      <MapWeight />
    </Part>
  );
}
