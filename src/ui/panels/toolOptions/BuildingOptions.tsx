import { track } from '../../../analytics';
import { Copy, RefreshCw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';
import { groundOf, nameSettlement } from '../../../editor/buildings';
import { duplicatePicked, patchPicked, pickedBuildings, removePicked } from '../../../editor/buildingPick';
import { namesOf } from '../../../model/settlements';
import { rebuildSettlement, removeSettlement, wholeOf } from '../../../editor/settlements';
import { BUILDING_MAX_M, BUILDING_MIN_M, COVER_TONES, STOREYS_MAX, kindOf, ridgeM, type BuildingFigure, type BuildingShape, type BuildingState, type RoofCover, type RoofKind } from '../../../model/buildings';
import { BUILDING_GROUPS } from '../../buildingGroups';
import { buildingThumb } from '../../buildingThumb';
import { PlotOptions } from './PlotOptions';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { Hint, Segmented, Select, Slider, Toggle } from '../../controls/controls';

/**
 * The Building tool's settings: the shape of a building (its length along the ridge, its depth,
 * its turn, its storeys, its roof and what covers it). With a building picked they are that
 * building's, changed as they are set, and the ground under it is told: how far it drops across
 * the plan, and whether that is too steep for a house without a terrace. With several picked
 * they show the first one's, and what is set is set for them all: a block of houses is roofed
 * anew, or made another kind, at a stroke. With none picked they are the shape the next one is
 * placed with. A building just placed is not picked (see
 * buildingTool.ts): choosing the next one's kind here changes nothing that stands.
 */
export function BuildingOptions() {
  const { t } = useTranslation();
  const shape = useEditor((s) => s.buildingShape);
  const picked = useEditor((s) => s.buildingPick);
  const mode = useEditor((s) => s.buildingMode);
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
  const change = (patch: Partial<BuildingShape>, key: string) => {
    set({ buildingShape: { ...shape, ...patch } });
    if (mine) patchPicked(patch, key);
  };
  const ground = mine && !many ? groundOf(mine.area, mine.b) : null;
  const m = (v: number) => `${formatNumber(v, v < 10 ? 1 : 0)} ${t('m')}`;
  // (a full round: a church's tower is at one end of it, and it is turned end for end too)
  const deg = (((cur.rot * 180) / Math.PI) % 360 + 360) % 360;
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
      </>
    );
  return (
    <>
      {modes}
      <Hint>
        {many
          ? t('{n} buildings picked: what you set here changes them all. Drag one to move them, the arrow keys move them by a metre; Esc lets go of them.', { n: all.length })
          : mine
            ? t('The picked building: what you set here changes it, and the next one placed is like it. Esc lets go of it.')
            : t('The next building: what you set here is what the next click places. Nothing that stands is changed.')}
      </Hint>
      {mine && (
        <div className="btn-row">
          <button type="button" className="btn small" title={t('A copy beside what is picked, picked in its stead: drag it to where it is wanted (Ctrl/Cmd + D)')} onClick={() => !duplicatePicked() && useEditor.getState().notify(t('No room beside them for a copy: move them, or clear the ground on one side.'), 'error')}>
            <Copy size={13} /> {t('Copy beside')}
          </button>
          <button type="button" className="btn small danger" onClick={() => removePicked()}>
            <Trash2 size={13} /> {many ? t('Remove {n} buildings', { n: all.length }) : t('Remove the building')}
          </button>
        </div>
      )}
      {!mine && <Hint>{t('To pick several: Shift + click each, or Ctrl/Cmd + drag a frame about them.')}</Hint>}
      {/* (a wall in hand: it is laid from corner to corner, see buildingWall.ts) */}
      {!mine && cur.kind === 'wall' ? (
        <>
          <Hint>{t('A wall is laid from corner to corner: click where it begins, then each corner in turn. Click a tower, a gatehouse or the end of a wall to join the wall to it. Click the last corner again, or press Enter or Esc, to end it.')}</Hint>
          <Toggle label={t('A tower at each corner')} checked={wallTowers} onChange={(v) => set({ wallTowers: v })} />
        </>
      ) : (
        <Hint>{t('To turn it: Shift + mouse wheel, the , and . keys (with Shift: finer), R for a quarter turn.')}</Hint>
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
      {/* (the pack, each kind a picture of itself: what is looked for is found by its look) */}
      <div className="building-pack" role="listbox" aria-label={t('Kind')}>
        {BUILDING_GROUPS.map((g) => (
          <div key={g.title} className="building-group">
            <div className="building-group-title">{t(g.title)}</div>
            <div className="building-tiles">
              {g.kinds.map((id) => {
                const k = kindOf(id);
                if (!k) return null;
                const on = (cur.kind ?? 'house') === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    className={on ? 'building-tile active' : 'building-tile'}
                    title={t(k.name)}
                    // (a kind is placed with its own shape: its size, storeys, roof and figure; the turn stays)
                    onClick={() => change({ ...k.shape, figure: k.shape.figure, rot: cur.rot, tone: cur.tone, kind: id === 'house' ? undefined : id }, 'kind')}
                  >
                    <img src={buildingThumb(id, 44)} alt="" width={44} height={44} draggable={false} />
                    <span>{t(k.name)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <Slider label={t('Length')} value={cur.w} min={BUILDING_MIN_M} max={BUILDING_MAX_M} step={0.5} log format={m} onChange={(w) => change({ w }, 'w')} />
      <Slider label={t('Depth')} value={cur.d} min={BUILDING_MIN_M} max={BUILDING_MAX_M} step={0.5} log format={m} onChange={(d) => change({ d }, 'd')} />
      <Slider label={t('Turn')} value={deg} min={0} max={359} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => change({ rot: (v * Math.PI) / 180 }, 'rot')} />
      <Slider label={t('Storeys')} value={cur.storeys} min={1} max={STOREYS_MAX} step={1} format={(v) => String(Math.round(v))} onChange={(v) => change({ storeys: Math.round(v) }, 'storeys')} />
      <Segmented<'straight' | BuildingFigure>
        label={t('Figure')}
        value={cur.figure ?? 'straight'}
        options={[
          { value: 'straight', label: t('Straight') },
          { value: 'skew', label: t('Crooked'), title: t('Its corners a little out of true, as in an old house') },
          { value: 'round', label: t('Round'), title: t('A round, or an oval where its length and its depth differ') },
        ]}
        onChange={(figure) => change({ figure: figure === 'straight' ? undefined : figure }, 'figure')}
      />
      <Segmented<'whole' | BuildingState>
        label={t('It stands')}
        value={cur.state ?? 'whole'}
        options={[
          { value: 'whole', label: t('Whole') },
          { value: 'site', label: t('Being built'), title: t('Its walls up, the timbers of its roof bare, a scaffold by it') },
          { value: 'ruin', label: t('A ruin'), title: t('What is left of its walls, open to the sky') },
        ]}
        onChange={(state) => change({ state: state === 'whole' ? undefined : state }, 'state')}
      />
      <Segmented<RoofKind>
        label={t('Roof')}
        value={cur.roof}
        options={[
          { value: 'gable', label: t('Gable'), title: t('Two slopes down from a ridge') },
          { value: 'hip', label: t('Hipped'), title: t('Slopes down on all four sides') },
          { value: 'flat', label: t('Flat') },
          { value: 'dome', label: t('Dome'), title: t('A dome over a round building; a rectangle is roofed hipped') },
        ]}
        onChange={(roof) => change({ roof }, 'roof')}
      />
      <Select<RoofCover>
        label={t('Roofing')}
        value={cur.cover}
        options={[
          { value: 'tile', label: t('Tile') },
          { value: 'thatch', label: t('Thatch') },
          { value: 'slate', label: t('Slate') },
          { value: 'shingle', label: t('Shingle') },
          { value: 'turf', label: t('Turf') },
          { value: 'canvas', label: t('Canvas') },
          { value: 'clay', label: t('Clay') },
          { value: 'plaster', label: t('Whitewash') },
          { value: 'glaze', label: t('Glazed tile') },
          { value: 'felt', label: t('Felt') },
        ]}
        onChange={(cover) => change({ cover }, 'cover')}
      />
      <Slider label={t('Roofing tone')} value={(cur.tone ?? 0) + 1} min={1} max={COVER_TONES} step={1} format={(v) => String(Math.round(v))} onChange={(v) => change({ tone: Math.round(v) - 1 }, 'tone')} />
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
      {ground?.steep && <p className="error-text">{t('This ground is steep for a building: it drops more than a quarter of the building’s length. Level a terrace under it with the Flatten brush, or turn it along the slope.')}</p>}
    </>
  );
}
