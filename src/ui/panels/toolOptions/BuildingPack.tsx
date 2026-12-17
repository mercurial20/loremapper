import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../../analytics';
import { kindOf } from '../../../model/buildings';
import { CULTURES, CULTURE_NAMES, type Culture } from '../../../model/styles';
import { groupsFor, findKinds, groupOf, withRecent } from '../../buildingGroups';
import { buildingThumb } from '../../buildingThumb';
import { Hint, Select } from '../../controls/controls';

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
export function BuildingPack({ marked, onChoose, thumb = buildingThumb }: { marked: string | null; onChoose: (kind: string) => void; thumb?: (id: string, size: number) => string }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState(recentKinds);
  const [turned, setTurned] = useState(turnedTo);
  const kind = marked ?? 'house';
  const [culture, setCulture] = useState<Culture | 'all'>('all');
  const groups = groupsFor(culture);
  const visibleRecent = recent.filter((id) => groups[groupOf(id)].kinds.includes(id));
  const requested = turned && turned.kind === kind ? turned.group : groupOf(kind);
  const group = groups[requested].kinds.length ? requested : 0;
  const found = findKinds(query, (id) => t(kindOf(id)?.name ?? id));
  const choose = (id: string, from?: 'kind_search' | 'kind_recent') => {
    if (!kindOf(id)) return;
    if (from && !groups[groupOf(id)].kinds.includes(id)) setCulture('all');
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
        <img src={thumb(id, 44)} alt="" width={44} height={44} draggable={false} />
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
      {!query.trim() && (
        <Select<Culture | 'all'> label={t('Architecture')} value={culture} onChange={setCulture}
          options={[{ value: 'all', label: t('All traditions') }, ...CULTURES.map((value) => ({ value, label: t(CULTURE_NAMES[value]) }))]} />
      )}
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
          {visibleRecent.length > 0 && (
            <>
              <div className="building-group-title">{t('Lately chosen')}</div>
              <div className="building-tiles" role="listbox" aria-label={t('Lately chosen')}>
                {visibleRecent.map((id) => tile(id, 'kind_recent'))}
              </div>
            </>
          )}
          <div className="chip-row" role="tablist" aria-label={t('Kind')}>
            {groups.map((g, i) => g.kinds.length > 0 && (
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
          {(groups[group].sections ?? [groups[group]]).map((section) => (
            <div key={section.title}>
              {groups[group].sections && <div className="building-group-title">{t(section.title)}</div>}
              <div className="building-tiles" role="listbox" aria-label={t(section.title)}>
                {section.kinds.map((id) => tile(id))}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
