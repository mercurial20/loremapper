/*
 * How a town came to be as large as it is. No town was laid out at its size: it grew, from a
 * village to a market town, to a city, to a great city, and each stage left its mark on it. A
 * town that was walled as a market town and outgrew its wall has its old wall within it, or the
 * ring street where the wall stood once it was pulled down (the Ringstraße of Vienna, the
 * boulevards of Paris and Moscow); a town that grew out of a village has a crooked old middle, and
 * one founded as a town at once by a lord or by merchants (the bastides of the south of France,
 * the towns of the German east, a harbour or a mine's town) a straight one. And towns did not grow
 * evenly: one on a trade route or by a harbour, or over a mine, may have passed through a stage
 * in a generation, never walled at it; one living by its fields grew slowly through them all.
 *
 * A town's history is drawn by its own chances from what it lives by (see historyOf), and its
 * planner builds what it tells (see model/town.ts).
 */

import type { TownSize } from './town';

/** The stages a town grows through, the first a village. */
export type Stage = 'village' | TownSize;
export const STAGES: readonly Stage[] = ['village', 'town', 'city', 'metropolis'];

/** How fast a town grew from one stage into the next: a leap passed through the stage before in a generation, and left nothing of it. */
export type Tempo = 'slow' | 'steady' | 'fast' | 'leap';

/** What made a town grow most. */
export type Cause = 'fields' | 'trade' | 'harbour' | 'mines' | 'lord';

/** What a town's history is drawn by: what it lives by and where it stands, each 0 to 1. */
export interface Growers {
  /** A road through it, a river crossing: trade by land. */
  road: number;
  /** A harbour on broad water. */
  harbour: number;
  /** Good ploughland about it. */
  fields: number;
  /** Ore in hills about it: rock and steep relief. */
  mines: number;
}

export interface TownHistory {
  /** How it began: grown out of a village, or founded as a town at once. */
  founded: 'village' | 'planted';
  /** Each stage after the village it came to, and how fast it grew into it. */
  steps: { to: TownSize; tempo: Tempo }[];
  /** What made it grow most. */
  cause: Cause;
  /**
   * The walls of the stages it passed through and outgrew, the innermost first: standing within the town, pulled down (a
   * ring street where the wall stood, its gates left standing in the street here and there), or never built (it grew
   * through the stage too fast, or was not walled then). The wall of the stage it is at is its own (see model/town.ts).
   */
  walls: { stage: TownSize; wall: 'standing' | 'razed' }[];
  /** Whether it grew into its last stage fast: then it is more likely to have built a new town, a planned quarter of its own. */
  boomed: boolean;
}

/** How likely each tempo is, before what the town lives by is weighed: slow, steady, fast, a leap. */
const TEMPO_BASE: Record<Tempo, number> = { slow: 0.25, steady: 0.45, fast: 0.2, leap: 0.1 };
/** How likely a town that stayed at a stage was walled at it; and how likely a wall it outgrew was pulled down (more after a fast growth, which wanted the ground). */
const WALLED_AT = 0.75;
const RAZED = { slow: 0.25, steady: 0.35, fast: 0.6, leap: 0.7 };

/** What made a town grow most, of what it lives by, a harbour aside: the strongest (a lord's will where none is strong). */
function causeBesidesHarbour(grow: Growers): Cause {
  const causes: [Cause, number][] = [
    ['trade', grow.road],
    ['mines', grow.mines * 1.2],
    ['fields', grow.fields * 0.8],
    ['lord', 0.3],
  ];
  return causes.reduce((best, c) => (c[1] > best[1] ? c : best))[0];
}

/**
 * A town's history once its plan has shown it could have no harbour (its street came down to no shore it could
 * lay a quay along): what made it grow is what it lives by besides. How it grew, and what was left of its walls,
 * stay as the town was laid out by them.
 */
export function withoutHarbour(h: TownHistory, grow: Growers): TownHistory {
  return h.cause === 'harbour' ? { ...h, cause: causeBesidesHarbour(grow) } : h;
}

/** A town's history, by what it lives by: its chances drawn by `rnd`, its own (so the plan's chances are not moved by it). */
export function historyOf(size: TownSize, grow: Growers, rnd: () => number): TownHistory {
  const trade = Math.max(grow.road, grow.harbour);
  // (what made it grow: the strongest of them, by chance among those near as strong; a lord's will where none is strong)
  const causes: [Cause, number][] = [
    ['harbour', grow.harbour * 1.1],
    ['trade', grow.road],
    ['mines', grow.mines * 1.2],
    ['fields', grow.fields * 0.8],
    ['lord', 0.3],
  ];
  const top = Math.max(...causes.map(([, w]) => w));
  const near = causes.filter(([, w]) => w >= top * 0.8);
  const cause = near[Math.floor(rnd() * near.length)][0];
  // (trade, a harbour and a mine make a town grow by leaps; its fields, slowly and through every stage)
  const boom = cause === 'harbour' || cause === 'trade' ? 0.5 + 0.5 * trade : cause === 'mines' ? 0.6 + 0.4 * grow.mines : cause === 'lord' ? 0.4 : 0;
  const calm = cause === 'fields' ? 0.5 + 0.5 * grow.fields : 0.15;
  const weights: Record<Tempo, number> = {
    slow: TEMPO_BASE.slow * (1 + 1.5 * calm) * (1 - 0.6 * boom),
    steady: TEMPO_BASE.steady,
    fast: TEMPO_BASE.fast * (1 + 1.5 * boom) * (1 - 0.5 * calm),
    leap: TEMPO_BASE.leap * (1 + 2.5 * boom) * (1 - 0.7 * calm),
  };
  const tempo = (): Tempo => {
    const all = Object.values(weights).reduce((a, b) => a + b, 0);
    let r = rnd() * all;
    for (const [t, w] of Object.entries(weights) as [Tempo, number][]) if ((r -= w) <= 0) return t;
    return 'steady';
  };
  const to = STAGES.slice(1, STAGES.indexOf(size) + 1) as TownSize[];
  const steps = to.map((stage) => ({ to: stage, tempo: tempo() }));
  // (founded as a town: by a lord, by merchants on a trade route, over a mine; it never was a village, it leapt to a town)
  const planted = rnd() < Math.min(0.75, 0.12 + (cause === 'lord' ? 0.3 : 0) + 0.3 * trade + 0.4 * grow.mines - 0.2 * grow.fields) || steps[0].tempo === 'leap';
  if (planted) steps[0].tempo = 'leap';
  // (the walls of the stages it outgrew: a stage it stayed at, not one it leapt out of in a generation)
  const walls: TownHistory['walls'] = [];
  for (let k = 0; k + 1 < steps.length; k++) {
    const next = steps[k + 1].tempo;
    const walledAt = rnd() < WALLED_AT;
    const razed = rnd() < RAZED[next];
    if (next === 'leap' || !walledAt) continue;
    walls.push({ stage: steps[k].to, wall: razed ? 'razed' : 'standing' });
  }
  const last = steps[steps.length - 1].tempo;
  return { founded: planted ? 'planted' : 'village', steps, cause, walls, boomed: last === 'fast' || last === 'leap' };
}
