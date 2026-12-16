import { track } from '../../analytics';
import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import { nearestTurn, onSheet } from '../../model/drawn/around';
import { regionAt, thinRing, type Region } from '../../model/drawn/regions';
import type { BiomeStroke, DrawnDoc, DrawnLabel, GroundStroke, Pt } from '../../model/drawn/types';
import { useDrawn } from '../../store/drawn';

/** What may be done with a lake, a sea, an island, a land as one thing, though the map holds only the strokes it came of. */

const S = useDrawn.getState;

/** Picks what lies at a point of the map. */
export function pickRegion(x: number, y: number) {
  const { doc, mpp } = S();
  S().set({ region: doc ? regionAt(doc, x, y, mpp * 2) : null, pick: null });
}

const inRing = ([x, y]: Pt, ring: Pt[]) => ring.reduce((is, [ax, ay], i) => {
  const [bx, by] = ring[(i + 1) % ring.length];
  return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !is : is;
}, false);

const isWater = (r: Region) => r.kind === 'lake' || r.kind === 'sea';
const count = (r: Region, action: 'name' | 'remove' | 'biome') => track('region_changed', { what: isWater(r) ? 'water' : 'land', action });

/** The name that stands in a region, if one does. */
export function nameOf(d: DrawnDoc, r: Region): DrawnLabel | null {
  const look = isWater(r) ? 'water' : 'land';
  return Object.values(d.labels).find((l) => l.look === look && inRing([nearestTurn(d, l.x, r.heart[0]), l.y], r.rings[0]) && !r.rings.slice(1).some((q) => inRing([nearestTurn(d, l.x, r.heart[0]), l.y], q))) ?? null;
}

/** Gives a region a name in its middle, as large as it has room for, or takes up the one it has. */
export function nameRegion(r: Region) {
  const { doc, apply, set } = S();
  if (!doc) return;
  let l = nameOf(doc, r);
  if (!l) {
    const broad = Math.min(r.box.x1 - r.box.x0, Math.sqrt(r.area) * 1.6);
    const made: DrawnLabel = (l = { id: uid('n-'), text: say('New name'), x: onSheet(doc, r.heart[0]), y: r.heart[1], look: isWater(r) ? 'water' : 'land', size: Math.max(broad / 12, doc.w / 400), rot: 0, arc: 0 });
    count(r, 'name');
    apply(say('Name'), (d) => ({ ...d, labels: { ...d.labels, [made.id]: made } }));
  }
  set({ pick: { kind: 'label', id: l.id }, region: null });
}

/** Lays what is given over all of a region and a little past its shore, which is finer than the outline tells. */
function laid(r: Region): { id: string; r: number; pts: Pt[]; ring?: boolean }[] {
  const ring = thinRing(r.rings[0], r.step);
  return [
    { id: uid('s-'), r: r.step * 4, pts: ring, ring: true },
    { id: uid('s-'), r: r.step * 4, pts: [...ring, ring[0]] },
  ];
}

/** A lake is filled in, an island sinks. */
export function removeRegion(r: Region) {
  const kind: GroundStroke['kind'] = isWater(r) ? 'land' : 'water';
  const name = nameOf(S().doc!, r);
  count(r, 'remove');
  S().apply(isWater(r) ? say('Fill in') : say('Sink'), (d) => {
    const labels = { ...d.labels };
    if (name) delete labels[name.id];
    return { ...d, labels, ground: [...d.ground, ...laid(r).map((s): GroundStroke => ({ ...s, kind, rough: 0 }))] };
  });
  S().set({ region: null });
}

/** The whole of an island or a land is painted with a biome; null: what is painted there is rubbed out. */
export function coverRegion(r: Region, biome: string | null) {
  count(r, 'biome');
  S().apply(say('Biome'), (d) => ({ ...d, cover: [...d.cover, ...laid(r).map((s): BiomeStroke => ({ ...s, biome, density: S().hand.density }))] }));
}
