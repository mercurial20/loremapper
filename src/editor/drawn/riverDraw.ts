import { track } from '../../analytics';
import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import { groundOf, type Ground } from '../../model/drawn/ground';
import { regionAt } from '../../model/drawn/regions';
import { mouthAt, riverCourses, riverTarget, type RiverNeeds } from '../../model/drawn/riverSnap';
import type { DrawnDoc, DrawnLine, Pt } from '../../model/drawn/types';
import { useDrawn } from '../../store/drawn';
import { riverDefault } from '../../store/drawnSizes';
import { pickAll } from './edit';

/*
 * Rivers drawn by hand: where the one being drawn would run into water is shown at the pointer,
 * and let go it is led there by the rules of model/drawn/riverSnap.ts.
 */

const S = useDrawn.getState;
/** How near water an end must be to be drawn to it, css pixels: as on a world's map. */
const REACH_PX = 24;
/** A tributary begins no broader than this share of the river it runs into. */
const TRIBUTARY = 0.6;

let asked: { ground: DrawnDoc['ground']; base: DrawnDoc['base']; of: Ground } | null = null;
/** The ground as finely as it is seen, kept while neither it nor the scale changes. */
function groundNow(d: DrawnDoc, step: number): Ground {
  if (!asked || asked.ground !== d.ground || asked.base !== d.base || asked.of.step !== step) asked = { ground: d.ground, base: d.base, of: groundOf(d, step) };
  return asked.of;
}

const needs = (d: DrawnDoc, width: number, but?: string): RiverNeeds => {
  const { mpp } = S();
  return { ground: groundNow(d, mpp * 2), isSea: ([x, y]) => regionAt(d, x, y, mpp * 2)?.kind !== 'lake', radius: REACH_PX * mpp, width, but };
};

const widthNow = (d: DrawnDoc) => S().hand.riverM ?? riverDefault(d);

/** Where a river's end at a point would be drawn to; null: nowhere, or it is there. */
export function riverMagnet(x: number, y: number): Pt | null {
  const d = S().doc;
  const near = d && riverTarget(d, [x, y], needs(d, widthNow(d)));
  return near && near.d > 0 ? near.at : null;
}

/** A river's mouth carried to a point: where it comes to lie, and what it runs into. */
export function carriedMouth(l: DrawnLine, x: number, y: number): { at: Pt; into?: string } | null {
  const d = S().doc;
  return d && mouthAt(d, [x, y], needs(d, l.width, l.id));
}

/** Puts a drawn river on the map: one line, or more where it goes through lakes. `free`: just as it was drawn. */
export function layRiver(pts: Pt[], free: boolean) {
  const { doc: d, hand, apply } = S();
  if (!d) return;
  const width = widthNow(d);
  const courses = free ? [{ pts }] : riverCourses(d, pts, needs(d, width));
  const made = courses
    .filter((c) => c.pts.length > 1)
    .map((c): DrawnLine => ({
      id: uid('l-'),
      kind: 'river',
      pts: c.pts,
      width: 'broad' in c && c.broad ? Math.min(width, Math.max(0.5, c.broad * TRIBUTARY)) : width,
      wind: hand.riverWind,
      even: hand.riverEven || ('fromLake' in c && !!c.fromLake),
      ...('into' in c && c.into ? { into: c.into } : {}),
    }));
  if (!made.length) return S().notify(say('A river runs over land: draw it from its spring to the water.'));
  const last = made[made.length - 1];
  track('river_drawn', { into: last.into ? 'river' : (riverTarget(d, last.pts[last.pts.length - 1], needs(d, width))?.kind ?? 'land') });
  apply(say('River'), (doc) => ({ ...doc, lines: { ...doc.lines, ...Object.fromEntries(made.map((l) => [l.id, l])) } }));
  pickAll(made.map((l) => ({ kind: 'line', id: l.id })));
}
