import { track } from '../../analytics';
import type { DrawnDoc } from '../../model/drawn/types';
import type { FreshMap } from '../../persistence/drawnMaps';
import { scaleOf } from '../../terrain/drawn/scale';
import type { SketchWish } from '../../terrain/drawn/wish';

/*
 * What is counted of drawn maps (see analytics.ts): never anything of a map itself, only what
 * kind it is and which of the fixed choices it was made with.
 */

const yes = (v: boolean) => (v ? 'yes' : 'no');

/** A map opened. One just made or read in from a file is told of now: the page that did it was left at once. */
export function countOpened(doc: DrawnDoc, fresh: FreshMap | undefined) {
  if (!fresh) return track('drawn_opened');
  if (fresh === 'imported') return track('drawn_imported');
  const planet = doc.kind === 'planet';
  track('drawn_created', { kind: planet ? 'planet' : 'flat', size: scaleOf(doc.w, doc.h, planet).id, start: fresh });
  if (fresh === 'generate') countGenerated(doc, false);
}

/** A map generated: `anew`, over what an open one had. */
export function countGenerated(doc: DrawnDoc, anew: boolean) {
  const { world, shape } = (doc.wish ?? {}) as Partial<SketchWish>;
  const built = Object.values(doc.places).some((p) => p.settled.length > 0);
  track('drawn_generated', { world, shape, size: scaleOf(doc.w, doc.h, doc.kind === 'planet').id, built: yes(built), anew: yes(anew) });
}
