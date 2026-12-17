import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';
import { N_ } from '../../../i18n/mark';
import { BUILDING_MAX_M, BUILDING_MIN_M, COVER_TONES, FENCE_SHORTEST_M, STOREYS_MAX, isFence, ridgeM, type BuildingFigure, type BuildingShape, type BuildingState, type RoofCover, type RoofKind } from '../../../model/buildings';
import { Fold, Segmented, Select, Slider } from '../../controls/controls';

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

/**
 * A building's shape, folded into three lines that tell what they are set to: its size and turn,
 * its roof, how it stands. `cur`: the shape shown (the picked one's, or the one in hand);
 * `change`: a setting changed (`key` tells the changes that are one step of the history);
 * `ground`: the ground under the one picked, told under its size, and a word where it is steep.
 * A length of fence has only its length and its turn.
 */
export function BuildingShapeFolds({ cur, change, ground }: { cur: BuildingShape; change: (patch: Partial<BuildingShape>, key: string) => void; ground: { drop: number; steep: boolean } | null }) {
  const { t } = useTranslation();
  const m = (v: number) => `${formatNumber(v, v < 10 ? 1 : 0)} ${t('m')}`;
  // (a full round: a church's tower is at one end of it, and it is turned end for end too)
  const deg = (((cur.rot * 180) / Math.PI) % 360 + 360) % 360;
  const turn = <Slider label={t('Turn')} value={deg} min={0} max={359} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => change({ rot: (v * Math.PI) / 180 }, 'rot')} />;
  if (isFence(cur))
    return (
      <Fold id="building-size" title={t('Size and turn')} summary={`${m(cur.w)} · ${Math.round(deg)}°`}>
        <Slider label={t('Length')} value={cur.w} min={FENCE_SHORTEST_M} max={BUILDING_MAX_M} step={0.5} log format={m} onChange={(w) => change({ w }, 'w')} />
        {turn}
      </Fold>
    );
  const label = <T extends string>(list: { value: T; label: string }[], value: T) => t(list.find((o) => o.value === value)?.label ?? '');
  return (
    <>
      <Fold id="building-size" title={t('Size and turn')} summary={`${m(cur.w)} × ${m(cur.d)} · ${Math.round(deg)}°`}>
        <Slider label={t('Length')} value={cur.w} min={BUILDING_MIN_M} max={BUILDING_MAX_M} step={0.5} log format={m} onChange={(w) => change({ w }, 'w')} />
        <Slider label={t('Depth')} value={cur.d} min={BUILDING_MIN_M} max={BUILDING_MAX_M} step={0.5} log format={m} onChange={(d) => change({ d }, 'd')} />
        {turn}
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
      {ground?.steep && <p className="error-text">{t('This ground is steep for a building: it drops more than a quarter of the building’s length. Level a terrace under it with the Flatten brush, or turn it along the slope.')}</p>}
    </>
  );
}
