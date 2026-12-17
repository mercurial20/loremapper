import { nearestOn } from '../../model/drawn/lines';
import { aroundDoc } from '../../model/drawn/around';
import { seenDoc } from '../../model/drawn/seen';
import type { Pt } from '../../model/drawn/types';
import type { Stage } from '../../render/drawn/Stage';
import { useDrawn, type Pick } from '../../store/drawn';
import type { At } from './tool';

/** What lies under the pointer on a drawn map. */

const S = useDrawn.getState;

export const inside = (p: Pt, ring: Pt[]): boolean => {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > p[1] !== by > p[1] && p[0] < ((bx - ax) * (p[1] - ay)) / (by - ay) + ax) is = !is;
  }
  return is;
};

/** What lies under a point of the screen, the uppermost first: names, drawings, lines, settlements. `only`: not the settlements. */
export function pickAt(st: Stage, a: At, only = false): Pick | null {
  const { doc: whole, mpp } = S();
  if (!whole) return null;
  // (what reaches over a planet's edge is picked at either side of it)
  const doc = aroundDoc(seenDoc(whole));
  const own = (id: string) => id.replace(/~+$/, '');
  const on = (kind: 'stamp' | 'label' | 'place', id: string) => {
    const o = st.outline(doc, kind, id);
    return !!o && inside([a.sx, a.sy], o);
  };
  if (doc.view.labels) for (const id in doc.labels) if (on('label', id)) return { kind: 'label', id };
  const near = Object.values(doc.stamps)
    .filter((s) => Math.abs(s.x - a.x) < s.size * 2 && Math.abs(s.y - a.y) < s.size * 1.5 && s.size / mpp > 5)
    .sort((p, q) => q.y - p.y);
  for (const s of near) if (on('stamp', s.id)) return { kind: 'stamp', id: own(s.id) };
  // A generated road ends at the sign, so its pick area would cover it.
  if (!only) for (const p of Object.values(doc.places)) {
    if (!p.settlement || p.buildings.length || p.plots.length || Math.abs(a.x - p.x - p.w / 2) > 48 * mpp || Math.abs(a.y - p.y - p.h / 2) > 48 * mpp) continue;
    if (on('place', p.id)) return { kind: 'place', id: own(p.id) };
  }
  let line: { d: number; id: string } | null = null;
  for (const l of Object.values(doc.lines)) {
    if (l.showAt && mpp > l.showAt) continue;
    if (l.kind === 'border' && !doc.view.borders) continue;
    const reach = Math.max(8 * mpp, l.kind === 'border' || l.kind === 'route' || l.kind === 'slope' ? 0 : l.width / 2);
    const n = nearestOn(l, a.x, a.y, 4 * mpp, reach);
    if (n && (!line || n.d < line.d)) line = { d: n.d, id: own(l.id) };
  }
  // (a road through a town is picked before the town)
  if (line) return { kind: 'line', id: line.id };
  if (only) return null;
  for (const id in doc.places) if (on('place', id)) return { kind: 'place', id };
  return null;
}
