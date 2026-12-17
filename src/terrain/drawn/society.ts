import type { Culture } from '../../model/styles';
import type { SketchWish } from './wish';

/** The same physical network is costed for different ways of life. Profiles
 * set defaults; individual sliders always win. Distances are in metres. */
export const ERAS = ['wild', 'early', 'antique', 'medieval', 'imperial', 'maritime', 'pastoral', 'industrial', 'modern', 'aftermath'] as const;
export type Era = typeof ERAS[number];

export interface Society {
  era: Era;
  rural: number;
  urban: number;
  roads: number;
  trade: number;
  bridges: number;
  ferries: number;
  power: number;
  frontier: number;
  history: number;
  ruins: number;
  cultures: number;
  tradition: Culture | 'auto';
  /** Optional vocabulary, separated by commas or line breaks. */
  vocabulary: string;
  tributaries: number;
  bends: number;
  lakes: number;
  deltas: number;
  /** Different histories may be laid on the same geography. */
  politics: number;
}

const normal: Society = {
  era: 'medieval', rural: 0.5, urban: 0.5, roads: 0.5, trade: 0.5, bridges: 0.5, ferries: 0.7, power: 0.5, frontier: 0.25,
  history: 0.5, ruins: 0.12, cultures: 5, tradition: 'auto', vocabulary: '', tributaries: 0.5, bends: 0.5, lakes: 0.5, deltas: 0.5, politics: 0,
};

const profiles: Record<Era, Partial<Society>> = {
  wild: { urban: 0, rural: 0.12, roads: 0.08, trade: 0, bridges: 0, ferries: 0.1, frontier: 0.95, history: 0, ruins: 0 },
  early: { urban: 0.18, rural: 0.4, roads: 0.18, trade: 0.22, bridges: 0.1, power: 0.2, frontier: 0.55, history: 0.12 },
  antique: { trade: 0.65, roads: 0.65, bridges: 0.55, power: 0.75, frontier: 0.35 },
  medieval: {},
  imperial: { urban: 0.65, roads: 0.9, trade: 0.8, bridges: 0.8, power: 0.95, frontier: 0.1, history: 0.85 },
  maritime: { urban: 0.75, trade: 1, ferries: 1, power: 0.35, frontier: 0.42, tradition: 'coast' },
  pastoral: { rural: 0.45, urban: 0.18, roads: 0.3, bridges: 0.2, frontier: 0.65, tradition: 'nomad' },
  industrial: { urban: 0.83, roads: 0.85, bridges: 0.88, trade: 0.9, power: 0.72, frontier: 0.12, history: 0.75 },
  modern: { urban: 0.94, rural: 0.68, roads: 1, trade: 1, bridges: 1, power: 0.86, frontier: 0.05, history: 0.9 },
  aftermath: { urban: 0.14, rural: 0.18, roads: 0.17, trade: 0.1, bridges: 0.05, ferries: 0.25, power: 0.12, frontier: 0.85, ruins: 1, history: 1 },
};

export const profile = (era: Era): Society => ({ ...normal, ...profiles[era], era });
export function society(wish: Partial<SketchWish>): Society {
  const era = wish.era && ERAS.includes(wish.era) ? wish.era : 'medieval';
  const s = profile(era);
  for (const k of Object.keys(s) as (keyof Society)[]) {
    const v = wish[k];
    if (typeof v === 'number' && Number.isFinite(v) && typeof s[k] === 'number') {
      Object.assign(s, { [k]: k === 'politics' ? v : k === 'cultures' ? Math.max(1, Math.min(8, Math.round(v))) : Math.max(0, Math.min(1, v)) });
    }
  }
  if (wish.tradition) s.tradition = wish.tradition;
  if (typeof wish.vocabulary === 'string') s.vocabulary = wish.vocabulary;
  return s;
}

export type { Role, Resource, CrossingKind, RoadUse, SettlementInfo } from '../../model/drawn/settlement';
