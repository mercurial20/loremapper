import { earth } from './earth';
import { NoPiece } from './pieces';
import { readJobs, type TileFetch } from './tiles';
import { earthSized } from '../earthSize';
import type { Progress } from '../../contract';
import { PLAN_CELLS } from './constants';
import type { Draft, EarthOptions, EngineResult, GenParams } from './params';
import { stages } from './stages';

/**
 * Generate a world (or land inside a region). `progress` reports stages for
 * the busy indicator.
 */
export function generate(p: GenParams, progress: Progress = () => {}): EngineResult {
  const run = stages(p, progress, null);
  let r = run.next();
  while (!r.done) r = run.next(undefined);
  return r.value;
}

/** Is a map of these settings one whose land is laid of pieces of the real Earth, the Earth's library being at hand? */
export const fromEarth = (p: GenParams): boolean => !!earth() && earthSized(p);

/**
 * A map whose land is the real Earth's: whole pieces of it, found to fit the map's own geography
 * (its plan: where land and sea lie, how high the land stands), sewn, and read at the map's cells
 * from open elevation tiles (`fetchTile`: see tiles.ts). Its climate, lakes, rivers and land
 * cover are then worked out on that land. Where a map is not of that kind (see `fromEarth`), or
 * the tiles cannot be had, the map is the generator's own, as `generate` makes it.
 */
export async function generateOnEarth(p: GenParams, progress: Progress, fetchTile: TileFetch, options: EarthOptions = {}): Promise<EngineResult> {
  const e = earth();
  if (!e || !fromEarth(p)) return generate(p, progress);
  // the plan: the generator's own map of these settings, as it would be at PLAN_CELLS cells
  const k = PLAN_CELLS / Math.max(p.W, p.H);
  const even = (v: number) => Math.max(32, Math.round((v * k) / 2) * 2);
  let from: Draft | null = null;
  const plan = stages({ ...p, W: even(p.W), H: even(p.H), flat: { ...p.flat!, cellKm: p.flat!.cellKm! / k }, realism: 'easy', rivers: 0, biomes: false, region: null }, (stage, f) => progress(stage, f), { options, draft: (d) => (from = d) });
  for (let r = plan.next(); !r.done; r = plan.next(undefined));
  if (!from) return generate(p, progress);
  try {
    const run = stages(p, progress, { options, from });
    let r = run.next();
    while (!r.done) r = run.next(await readJobs(e, r.value, fetchTile, (f) => progress('Reading the land', f)));
    return r.value;
  } catch (err) {
    // (no piece of the Earth fits some part of this map's plan: the land is the generator's own)
    if (err instanceof NoPiece) return generate(p, progress);
    throw err;
  }
}
