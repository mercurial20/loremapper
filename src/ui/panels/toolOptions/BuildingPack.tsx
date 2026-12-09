import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../../analytics';
import { kindOf } from '../../../model/buildings';
import { BUILDING_GROUPS, findKinds, groupOf, withRecent } from '../../buildingGroups';
import { buildingThumb } from '../../buildingThumb';
import { Hint } from '../../controls/controls';

/** The kinds lately chosen, kept in this browser: at hand above the pack when it is next shown. */
const RECENT_KEY = 'loremapper.buildingRecent';
function recentKinds(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === 'string' && !!kindOf(k)) : [];
  } catch {
    return [];
  }
}

/** The group of the pack the user turned to, and the kind that was marked then: it stays open until another kind is marked, whose group is then shown. */
let turnedTo: { kind: string; group: number } | null = null;

/**
 * The pack of buildings, each kind a picture of itself: found by its name, among the kinds lately
 * chosen, or in its group, one group shown at a time (the group of the kind `marked`, or the one
 * turned to). `marked`: the kind shown as chosen (the one in hand, or the picked one's; null:
 * none); `onChoose`: a kind chosen. The Building tool takes it in hand with it, or makes the
 * buildings picked that kind; Select, the latter.
 */
export function BuildingPack({ marked, onChoose }: { marked: string | null; onChoose: (kind: string) => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState(recentKinds);
  const [turned, setTurned] = useState(turnedTo);
  const kind = marked ?? 'house';
  const group = turned && turned.kind === kind ? turned.group : groupOf(kind);
  const found = findKinds(query, (id) => t(kindOf(id)?.name ?? id));
  const choose = (id: string, from?: 'kind_search' | 'kind_recent') => {
    if (!kindOf(id)) return;
    onChoose(id);
    const next = withRecent(recent, id);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // (no storage: the kinds lately chosen are kept while the panel is open)
    }
    if (from) track('building_edit', { action: from });
  };
  const tile = (id: string, from?: 'kind_search' | 'kind_recent') => {
    const k = kindOf(id);
    if (!k) return null;
    const on = marked === id;
    return (
      <button key={id} type="button" role="option" aria-selected={on} className={on ? 'building-tile active' : 'building-tile'} title={t(k.name)} onClick={() => choose(id, from)}>
        <img src={buildingThumb(id, 44)} alt="" width={44} height={44} draggable={false} />
        <span>{t(k.name)}</span>
      </button>
    );
  };
  return (
    <>
      <div className="search-field">
        <Search size={14} />
        <input
          value={query}
          onChange={(e) => {
            if (!query && e.target.value) track('building_edit', { action: 'kind_search' });
            setQuery(e.target.value);
          }}
          placeholder={t('Find a building')}
          aria-label={t('Find a building')}
        />
        {query && (
          <button type="button" className="icon-btn small" onClick={() => setQuery('')} aria-label={t('Clear')}>
            <X size={13} />
          </button>
        )}
      </div>
      {query.trim() ? (
        found.length ? (
          <div className="building-tiles" role="listbox" aria-label={t('Kind')}>
            {found.map((id) => tile(id))}
          </div>
        ) : (
          <Hint>{t('No building by that name.')}</Hint>
        )
      ) : (
        <div className="building-pack">
          {recent.length > 0 && (
            <>
              <div className="building-group-title">{t('Lately chosen')}</div>
              <div className="building-tiles" role="listbox" aria-label={t('Lately chosen')}>
                {recent.map((id) => tile(id, 'kind_recent'))}
              </div>
            </>
          )}
          <div className="chip-row" role="tablist" aria-label={t('Kind')}>
            {BUILDING_GROUPS.map((g, i) => (
              <button
                key={g.title}
                type="button"
                role="tab"
                aria-selected={i === group}
                className={'chip' + (i === group ? ' on' : '')}
                onClick={() => {
                  turnedTo = { kind, group: i };
                  setTurned(turnedTo);
                }}
              >
                {t(g.title)}
              </button>
            ))}
          </div>
          <div className="building-tiles" role="listbox" aria-label={t(BUILDING_GROUPS[group].title)}>
            {BUILDING_GROUPS[group].kinds.map((id) => tile(id))}
          </div>
        </div>
      )}
    </>
  );
}
