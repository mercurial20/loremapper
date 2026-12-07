import type { PlotUse } from './plots';
import type { Surroundings } from './site';

/*
 * What a settlement lives by, told from what lies about it (see model/site.ts). A village in the
 * forest is of hunters, woodcutters and bee-keepers and ploughs little; one on the steppe keeps
 * herds and sows grain; one on fertile land gardens and ploughs all it can; one by a lake fishes.
 * Each way of living is a share from 0 to 1, and a village has several: what it builds and how
 * its land is used follows from them (model/village.ts).
 */

export interface Economy {
  /** Ploughing: common fields, gardens, granaries, a mill. */
  arable: number;
  /** Herds: pens, paddocks, byres, meadows mown for hay. */
  herds: number;
  /** The forest: hunters' lodges, woodyards, charcoal, bees, smokehouses. */
  forest: number;
  /** The water: boats, jetties, nets drying. */
  fishing: number;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** What a settlement with this about it lives by. */
export function economyOf(about: Surroundings): Economy {
  const { forest = 0, grass = 0, farm = 0, steppe = 0, desert = 0, swamp = 0, snow = 0, rock = 0 } = about.land;
  const barren = desert + snow + rock + swamp;
  // (hill land is grazed, not ploughed)
  const hilly = clamp(about.slope / 0.1);
  // (a lake a few minutes' walk off is fished; one at the door is lived by, and less is ploughed)
  const fishing = about.stillM < 300 ? 1 : about.stillM < 700 ? 0.6 : about.riverM < 250 ? 0.4 : 0;
  return {
    arable: clamp(0.35 + 0.65 * farm + 0.25 * grass + 0.1 * steppe - 0.45 * forest - 0.7 * barren - 0.5 * hilly - (fishing >= 1 ? 0.2 : 0), 0.08),
    herds: clamp(0.15 + 0.75 * steppe + 0.25 * grass + 0.35 * hilly + 0.2 * desert - 0.1 * forest),
    forest: clamp(1.2 * forest),
    fishing,
  };
}

/** A village of mixed farming on open grass: what is planned where nothing is known of the land about. */
export const MIXED: Economy = { arable: 0.6, herds: 0.4, forest: 0, fishing: 0 };

/** How likely a house's own plot is to be of each use (they add to 1). */
export function plotChances(e: Economy): [PlotUse, number][] {
  const raw: [PlotUse, number][] = [
    ['garden', 0.22 + 0.5 * e.arable * e.arable + 0.1 * e.arable],
    ['orchard', Math.max(0, 0.04 + 0.3 * e.arable * e.arable - 0.06 * e.herds)],
    ['pen', 0.12 + 0.6 * e.herds],
    ['woodyard', 0.32 * e.forest],
    ['apiary', 0.03 + 0.16 * e.forest],
    ['racks', 0.14 * e.forest + 0.3 * e.fishing],
  ];
  const sum = raw.reduce((a, [, v]) => a + v, 0);
  return raw.map(([use, v]) => [use, v / sum]);
}

/**
 * How likely a furlong of the common fields is to bear each crop (see Plot.crop: 0 ripe grain, 1
 * ploughland, 2 fallow, 3 young corn, 4 stubble, 5 a meadow mown for hay); they add to 1. The
 * steppe is sown with grain and mown; fertile land is cropped hard and rested little.
 */
export function cropChances(e: Economy): number[] {
  const raw = [1 + 0.8 * e.herds, 1, 1.1 - 0.6 * e.arable, 0.9 + 0.5 * e.herds, 0.7, 0.25 + 2.2 * e.herds * (1 - 0.5 * e.arable)];
  const sum = raw.reduce((a, v) => a + v, 0);
  return raw.map((v) => v / sum);
}

/** How much of the round about the village is taken into its fields (the rest is left as it grew), and how far the round reaches, as a share of a ploughing village's. */
export const tilledShare = (e: Economy): number => clamp(0.2 + 0.85 * e.arable + 0.25 * e.herds, 0.2, 1);
export const fieldsReach = (e: Economy): number => clamp(0.5 + 0.55 * e.arable + 0.2 * e.herds, 0.5, 1);

/** One of several, each as likely as its number says; `chance`: 0 to 1. */
export function pick<T>(of: [T, number][], chance: number): T {
  let left = chance * of.reduce((a, [, v]) => a + v, 0);
  for (const [value, share] of of) if ((left -= share) < 0) return value;
  return of[of.length - 1][0];
}
