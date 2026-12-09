import { track } from '../../../analytics';
import { Copy, RefreshCw, Replace, Search, Stamp, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';
import { groundOf, nameSettlement } from '../../../editor/buildings';
import { duplicatePicked, patchPicked, pickedBuildings, removePicked } from '../../../editor/buildingPick';
import { namesOf } from '../../../model/settlements';
import { rebuildSettlement, removeSettlement, wholeOf } from '../../../editor/settlements';
import { BUILDING_MAX_M, BUILDING_MIN_M, COVER_TONES, STOREYS_MAX, kindOf, ridgeM, shapeOf, type BuildingFigure, type BuildingShape, type BuildingState, type RoofCover, type RoofKind } from '../../../model/buildings';
import { BUILDING_GROUPS, findKinds, groupOf, withRecent } from '../../buildingGroups';
import { buildingThumb } from '../../buildingThumb';
import { PlotOptions } from './PlotOptions';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { Fold, Hint, Segmented, Select, Slider, Toggle } from '../../controls/controls';
import { N_ } from '../../../i18n/mark';
import { toolDef } from '../../toolDefs';

/** What a building's plan, state, roof and roofing may be, as the settings name them. */
const FIGURES: { value: 'straight' | BuildingFigure; label: string; title?: string }[] = [
  { value: 'straight', label: N_('Straight') },
  { value: 'skew', label: N_('Crooked'), title: N_('Its corners a little out of true, as in an old house') },
  { value: 'round', label: N_('Round'), title: N_('A round, or an oval where its length and its depth differ') },
];
const STATES: { value: 'whole' | BuildingState; label: string; title?: string }[] = [
  { value: 'whole', label: N_('Whole') },
  { value: 'site', label: N_('Being built'), title: N_('Its walls up, the timbers of its roof bare, a scaffold by it') },
  { value: 'ruin', label: N_('A ruin'), title: N_('What is left of its walls, open to the sky') },
];
const ROOFS: { value: RoofKind; label: string; title?: string }[] = [
  { value: 'gable', label: N_('Gable'), title: N_('Two slopes down from a ridge') },
  { value: 'hip', label: N_('Hipped'), title: N_('Slopes down on all four sides') },
  { value: 'flat', label: N_('Flat') },
  { value: 'dome', label: N_('Dome'), title: N_('A dome over a round building; a rectangle is roofed hipped') },
];
const COVERS: { value: RoofCover; label: string }[] = [
  { value: 'tile', label: N_('Tile') },
  { value: 'thatch', label: N_('Thatch') },
  { value: 'slate', label: N_('Slate') },
  { value: 'shingle', label: N_('Shingle') },
  { value: 'turf', label: N_('Turf') },
  { value: 'canvas', label: N_('Canvas') },
  { value: 'clay', label: N_('Clay') },
  { value: 'plaster', label: N_('Whitewash') },
  { value: 'glaze', label: N_('Glazed tile') },
  { value: 'felt', label: N_('Felt') },
];

/** The kinds lately chosen, kept in this browser: at hand above the pack when the tool is next taken up. */
const RECENT_KEY = 'loremapper.buildingRecent';
function recentKinds(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === 'string' && !!kindOf(k)) : [];
  } catch {
    return [];
  }
}

/** The group of the pack the user turned to, and the kind that was in hand then: it stays open until another kind is in hand, whose group is then shown. */
let turnedTo: { kind: string; group: number } | null = null;

/**
 * The Building tool's settings: the shape of a building (its length along the ridge, its depth,
 * its turn, its storeys, its roof and what covers it). With a building picked they are that
 * building's, changed as they are set, and the ground under it is told: how far it drops across
 * the plan, and whether that is too steep for a house without a terrace. With several picked
 * they show the first one's, and what is set is set for them all: a block of houses is roofed
 * anew at a stroke. A kind chosen in the pack is taken in hand to place, and what is picked is
 * let go of: it is made another kind only when that is asked (Change its kind). With a building
 * in hand they are the shape it is placed with; with nothing in hand the pack alone is shown (see
 * EditorState.buildingInHand).
 *
 * The panel has one scroll, its own, and the settings fit a screen: of the pack's seventy-odd
 * kinds one group is shown at a time (the group of the kind in hand, or the one turned to), with
 * a search by name and the kinds lately chosen above it; the shape's settings are folded into
 * three lines that tell what they are set to; the tool's help is folded at the foot.
 */
export function BuildingOptions() {
  const { t } = useTranslation();
  const shape = useEditor((s) => s.buildingShape);
  const picked = useEditor((s) => s.buildingPick);
  const mode = useEditor((s) => s.buildingMode);
  const inHand = useEditor((s) => s.buildingInHand);
  const wallTowers = useEditor((s) => s.wallTowers);
  const set = useEditor((s) => s.set);
  // (the building's own values, and the ground under it, follow the document)
  useDoc((s) => s.doc.areas);
  const all = picked.length ? pickedBuildings() : [];
  const mine = all[0] ?? null;
  const many = all.length > 1;
  const cur: BuildingShape = mine ? mine.b : shape;
  const whole = mine && !many ? wholeOf(mine.area, mine.b.id) : null;
  const ownName = mine ? namesOf(useDoc.getState().doc.areas[mine.area])[mine.b.id] : undefined;
  // (with one picked, what is set is set for it alone: the next one in hand is not changed by it)
  const change = (patch: Partial<BuildingShape>, key: string) => {
    if (mine) patchPicked(patch, key);
    else set({ buildingShape: { ...shape, ...patch } });
  };
  // (the pack, with one picked, makes it another kind only when asked: else a kind chosen there is taken in hand, and what is picked let go of)
  // (asked for the building picked then: another picked is not changed by it)
  const [retypeFor, setRetypeFor] = useState<string | null>(null);
  const retype = !!mine && retypeFor === mine.b.id;
  const ground = mine && !many ? groundOf(mine.area, mine.b) : null;
  const m = (v: number) => `${formatNumber(v, v < 10 ? 1 : 0)} ${t('m')}`;
  // (a full round: a church's tower is at one end of it, and it is turned end for end too)
  const deg = (((cur.rot * 180) / Math.PI) % 360 + 360) % 360;
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState(recentKinds);
  const [turned, setTurned] = useState(turnedTo);
  const kind = cur.kind ?? 'house';
  const group = turned && turned.kind === kind ? turned.group : groupOf(kind);
  const found = findKinds(query, (id) => t(kindOf(id)?.name ?? id));
  const choose = (id: string, from?: 'kind_search' | 'kind_recent') => {
    const k = kindOf(id);
    if (!k) return;
    // (a kind is placed with its own shape: its size, storeys, roof and figure; the turn stays)
    const shaped = { ...k.shape, figure: k.shape.figure, rot: cur.rot, tone: cur.tone, kind: id === 'house' ? undefined : id };
    if (mine && retype) {
      patchPicked(shaped, 'kind');
      setRetypeFor(null);
    } else set({ buildingShape: { ...shape, ...shaped }, buildingPick: [], buildingInHand: true });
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
    // (the kind in hand, or the picked one's; with nothing in hand none)
    const on = (mine || inHand) && kind === id;
    return (
      <button key={id} type="button" role="option" aria-selected={on} className={on ? 'building-tile active' : 'building-tile'} title={t(k.name)} onClick={() => choose(id, from)}>
        <img src={buildingThumb(id, 44)} alt="" width={44} height={44} draggable={false} />
        <span>{t(k.name)}</span>
      </button>
    );
  };
  const label = <T extends string>(list: { value: T; label: string }[], value: T) => t(list.find((o) => o.value === value)?.label ?? '');
  const help = (
    <Fold id="building-help" title={t('How to use')}>
      <Hint>{t(toolDef('building').help)}</Hint>
      <Hint>{t('To turn it: Shift + mouse wheel, the , and . keys (with Shift: finer), R for a quarter turn.')}</Hint>
    </Fold>
  );
  const modes = (
    <Segmented<'buildings' | 'plots'>
      label={t('Work on')}
      value={mode}
      options={[
        { value: 'buildings', label: t('Buildings') },
        { value: 'plots', label: t('Plots'), title: t('The ground about the buildings: gardens, yards, pens, fields, squares') },
      ]}
      onChange={(v) => set({ buildingMode: v, buildingPick: [], plot: null })}
    />
  );
  if (mode === 'plots')
    return (
      <>
        {modes}
        <PlotOptions />
        {help}
      </>
    );
  return (
    <>
      {modes}
      <Hint>
        {many
          ? t('{n} buildings picked: what you set here changes them all. Drag one to move them, the arrow keys move them by a metre. A click on open ground or Esc lets go of them.', { n: all.length })
          : mine
            ? t('The picked building: what you set here changes it alone. Drag it to move it. A click on open ground or Esc lets go of it; a building chosen below is taken in hand to place.')
            : inHand
              ? t('In hand: each click on open ground places one like this, until you press Esc. A click on a building picks it.')
              : t('Nothing in hand: choose a building below to place it, or click one on the map to pick it.')}
      </Hint>
      {mine && (
        <div className="btn-row">
          {!many && (
            <button type="button" className="btn small" title={t('Take one like it in hand, and place as many as you like')} onClick={() => set({ buildingShape: shapeOf(mine.b), buildingPick: [], buildingInHand: true })}>
              <Stamp size={13} /> {t('Place more like it')}
            </button>
          )}
          <button type="button" className={retype ? 'btn small primary' : 'btn small'} aria-pressed={retype} title={t('Make it another kind: choose the kind in the pack below')} onClick={() => setRetypeFor(retype ? null : mine.b.id)}>
            <Replace size={13} /> {t('Change its kind')}
          </button>
          <button type="button" className="btn small" title={t('A copy beside what is picked, picked in its stead: drag it to where it is wanted (Ctrl/Cmd + D)')} onClick={() => !duplicatePicked() && useEditor.getState().notify(t('No room beside them for a copy: move them, or clear the ground on one side.'), 'error')}>
            <Copy size={13} /> {t('Copy beside')}
          </button>
          <button type="button" className="btn small danger" onClick={() => removePicked()}>
            <Trash2 size={13} /> {many ? t('Remove {n} buildings', { n: all.length }) : t('Remove the building')}
          </button>
        </div>
      )}
      {/* (a wall in hand: it is laid from corner to corner, see buildingWall.ts) */}
      {!mine && inHand && cur.kind === 'wall' && (
        <>
          <Hint>{t('A wall is laid from corner to corner: click where it begins, then each corner in turn. Click a tower, a gatehouse or the end of a wall to join the wall to it. Click the last corner again, or press Enter or Esc, to end it.')}</Hint>
          <Toggle label={t('A tower at each corner')} checked={wallTowers} onChange={(v) => set({ wallTowers: v })} />
        </>
      )}
      {/* (the settlement the building is of, as a whole: taken away or made anew at a stroke) */}
      {whole && whole.buildings.length >= 3 && (
        <div className="field settlement-whole">
          <span>{t('Its settlement: {n} buildings', { n: whole.buildings.length })}</span>
          <div className="row">
            <button type="button" className="btn small" onClick={() => (track('settlement_changed', { action: 'rebuild' }), void rebuildSettlement(whole))} title={t('The settlement is taken away and another is planned where it stood: its plan is shown, to build or to give up (undo brings the old one back)')}>
              <RefreshCw size={13} /> {t('Build anew')}
            </button>
            <button type="button" className="btn small danger" onClick={() => confirm(t('Remove this settlement: its {n} buildings, their plots, its fields and its streets? One step of undo brings it back.', { n: whole.buildings.length })) && (track('settlement_changed', { action: 'remove' }), removeSettlement(whole))} title={t('Take the whole settlement away')}>
              <Trash2 size={13} /> {t('Remove settlement')}
            </button>
          </div>
        </div>
      )}
      {/* (a settlement named by this building, its chief one: the name its mark on the map bears) */}
      {mine && !many && ownName !== undefined && (
        <label className="field">
          <span>{t('Settlement name')}</span>
          <input type="text" value={ownName} onChange={(e) => nameSettlement(mine.area, mine.b.id, e.target.value)} />
        </label>
      )}
      {/* (the pack, each kind a picture of itself: found by its name, among those lately chosen, or in its group) */}
      {mine && retype && <Hint>{t('Choose its new kind below.')}</Hint>}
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
      {(mine || inHand) && (
        <>
          <Fold id="building-size" title={t('Size and turn')} summary={`${m(cur.w)} × ${m(cur.d)} · ${Math.round(deg)}°`}>
            <Slider label={t('Length')} value={cur.w} min={BUILDING_MIN_M} max={BUILDING_MAX_M} step={0.5} log format={m} onChange={(w) => change({ w }, 'w')} />
            <Slider label={t('Depth')} value={cur.d} min={BUILDING_MIN_M} max={BUILDING_MAX_M} step={0.5} log format={m} onChange={(d) => change({ d }, 'd')} />
            <Slider label={t('Turn')} value={deg} min={0} max={359} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => change({ rot: (v * Math.PI) / 180 }, 'rot')} />
            <Slider label={t('Storeys')} value={cur.storeys} min={1} max={STOREYS_MAX} step={1} format={(v) => String(Math.round(v))} onChange={(v) => change({ storeys: Math.round(v) }, 'storeys')} />
            <Segmented<'straight' | BuildingFigure>
              label={t('Figure')}
              value={cur.figure ?? 'straight'}
              options={FIGURES.map((o) => ({ value: o.value, label: t(o.label), title: o.title && t(o.title) }))}
              onChange={(figure) => change({ figure: figure === 'straight' ? undefined : figure }, 'figure')}
            />
            <div className="planet-stats">
              <div>
                <span>{t('Height to the ridge')}</span>
                <b>{m(ridgeM(cur))}</b>
              </div>
              {ground && (
                <div>
                  <span>{t('Ground under it')}</span>
                  <b>{t('drops {drop} across the plan', { drop: m(ground.drop) })}</b>
                </div>
              )}
            </div>
          </Fold>
          <Fold id="building-roof" title={t('Roof')} summary={`${label(ROOFS, cur.roof)} · ${label(COVERS, cur.cover)}`}>
            <Segmented<RoofKind> label={t('Roof')} value={cur.roof} options={ROOFS.map((o) => ({ value: o.value, label: t(o.label), title: o.title && t(o.title) }))} onChange={(roof) => change({ roof }, 'roof')} />
            <Select<RoofCover> label={t('Roofing')} value={cur.cover} options={COVERS.map((o) => ({ value: o.value, label: t(o.label) }))} onChange={(cover) => change({ cover }, 'cover')} />
            <Slider label={t('Roofing tone')} value={(cur.tone ?? 0) + 1} min={1} max={COVER_TONES} step={1} format={(v) => String(Math.round(v))} onChange={(v) => change({ tone: Math.round(v) - 1 }, 'tone')} />
          </Fold>
          <Fold id="building-state" title={t('It stands')} summary={label(STATES, cur.state ?? 'whole')}>
            <Segmented<'whole' | BuildingState>
              value={cur.state ?? 'whole'}
              options={STATES.map((o) => ({ value: o.value, label: t(o.label), title: o.title && t(o.title) }))}
              onChange={(state) => change({ state: state === 'whole' ? undefined : state }, 'state')}
            />
          </Fold>
        </>
      )}
      {ground?.steep && <p className="error-text">{t('This ground is steep for a building: it drops more than a quarter of the building’s length. Level a terrace under it with the Flatten brush, or turn it along the slope.')}</p>}
      {help}
    </>
  );
}
