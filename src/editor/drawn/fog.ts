import { track } from '../../analytics';
import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import { fogAt, NO_FOG, withFog } from '../../model/drawn/fog';
import { broadWay, lineBox } from '../../model/drawn/lines';
import type { DrawnDoc, FogStroke, Pt } from '../../model/drawn/types';
import type { Stage } from '../../render/drawn/Stage';
import { picksOf, useDrawn, type Pick } from '../../store/drawn';
import { kindOf } from './counted';
import { session } from './session';

/** The fog of war beside its brush: over the whole map at once, over a thing, and whether it is seen through. */

const S = useDrawn.getState;

/** The map covered with fog, or all of it cleared. */
export function fillFog(on: boolean) {
  S().apply(on ? say('Cover map with fog') : say('Clear all fog'), (d) => {
    const was = d.fog ?? NO_FOG;
    if (!was.strokes.length && was.all === (on ? 1 : 0)) return d;
    return { ...d, fog: on ? { all: 1, strokes: [] } : undefined, view: on ? { ...d.view, fog: true } : d.view };
  });
}

/** The map as the players see it: without its secrets, and the fog as thick as it is. Else the map maker's, who sees through it. */
export function showPlayers(players: boolean) {
  S().apply(say('Display'), (d) => ({ ...d, view: { ...d.view, players } }), 'players');
}

/** How far past a thing its fog reaches, css pixels of the view it is covered in: from afar a thing is drawn larger than it is. */
const MARGIN_PX = 16;
/** Its edge is soft, so that it looks like fog and not like a patch. */
const SOFT = 0.85;

/** The fog a thing asks for: what it takes up on the map, and on the screen now. */
function strokesOver(d: DrawnDoc, p: Pick, st: Stage): FogStroke[] {
  const margin = MARGIN_PX * st.cam.mpp;
  const one = (pts: Pt[], r: number, ring: boolean): FogStroke => ({ id: uid('f-'), hide: true, r, pts, dense: 1, soft: SOFT, ...(ring ? { ring } : {}) });
  if (p.kind === 'line') {
    const l = d.lines[p.id];
    if (!l) return [];
    const r = Math.max(l.width, l.width / 2 + margin);
    // (as it is drawn: it bends between its points)
    const runs = broadWay(l, lineBox(l), r * 0.3, true) ?? [];
    return l.closed ? [one(runs.flatMap((run) => run.pts), r, true)] : runs.map((run) => one(run.pts, r, false));
  }
  const seen = st.outline(d, p.kind, p.id)?.map(([x, y]) => st.toMap(x, y));
  const out = seen ? [one(seen, margin, true)] : [];
  const v = p.kind === 'place' ? d.places[p.id] : undefined;
  if (v) out.push(one([[v.x, v.y], [v.x + v.w, v.y], [v.x + v.w, v.y + v.h], [v.x, v.y + v.h]], Math.max(margin, v.w * 0.08), true));
  return out;
}

/** Lays fog over what is picked, as one step. The fog is shown, so that what was done is seen. */
export function coverPicked() {
  const { doc, apply, notify } = S();
  const st = session.stage;
  const list = picksOf(S());
  if (!doc || !st || !list.length) return;
  const strokes = list.flatMap((p) => strokesOver(doc, p, st)).filter((s) => s.pts.some(([x, y]) => fogAt(doc, x, y) < 0.98));
  if (!strokes.length) return notify(say('The fog already covers it'));
  apply(say('Cover with fog'), (d) => ({ ...withFog(d, strokes), view: { ...d.view, fog: true } }));
  track('fog_cover', { kind: kindOf(doc, list) });
  notify(say('Covered with fog: the players’ map shows fog there'));
}
