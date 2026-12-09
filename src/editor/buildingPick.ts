import { uid } from '../core/math';
import { t } from '../i18n';
import { buildingsOf, corners, roundTurn, type Building } from '../model/buildings';
import type { Refusal } from '../model/buildingRules';
import { plotsOf, type Plot } from '../model/plots';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { patchBuildings, placeAt, removeBuildings, scaleAt, updatePlot, whyNot, withAll, withAllPlots, type BuildingRef } from './buildings';

/*
 * What the Building tool has picked, and what is done to it as one: the buildings picked are
 * changed, moved, turned, made again beside themselves and taken away together, each a step of
 * the history. One building picked is the plain case of it.
 */

/** A picked building: the place it stands in, and the building. */
export interface Picked {
  area: string;
  b: Building;
}

/** The buildings picked with the Building tool or Select, those that are still there. */
export function pickedBuildings(): Picked[] {
  const areas = useDoc.getState().doc.areas;
  const out: Picked[] = [];
  for (const p of useEditor.getState().buildingPick) {
    const b = buildingsOf(areas[p.area])[p.id];
    if (b) out.push({ area: p.area, b });
  }
  return out;
}

/** The first of the buildings picked: the one whose shape the tool's options show. */
export function pickedBuilding(): Picked | null {
  return pickedBuildings()[0] ?? null;
}

/** The plot picked with the Building tool or Select, if it is still there. */
export function pickedPlot(): { area: string; p: Plot } | null {
  const pick = useEditor.getState().plot;
  const p = pick ? plotsOf(useDoc.getState().doc.areas[pick.area])[pick.id] : undefined;
  return pick && p ? { area: pick.area, p } : null;
}

const ref = (p: Picked): BuildingRef => ({ area: p.area, id: p.b.id });
/** The key under which the changes of one kind to what is picked are one step of the history. */
const keyOf = (picked: Picked[], what: string) => `pick-${picked[0]?.b.id}-${picked.length}-${what}`;

/** Every building picked given the same change (see patchBuildings): `key` tells the changes that are one step of the history, as a slider's. */
export function patchPicked(patch: Partial<Omit<Building, 'id'>>, key: string) {
  const picked = pickedBuildings();
  patchBuildings(picked.length > 1 ? t('Change buildings') : t('Change a building'), picked.map((p) => ({ ...ref(p), patch })), keyOf(picked, key));
}

/**
 * Why buildings moved together may not stand as they are (null: they may): each is asked as a
 * building set down by hand is (see whyNot), those moved with it not being in its way, nor
 * itself where it stood.
 */
export function mayStand(list: Building[], but: ReadonlySet<string> = new Set(list.map((b) => b.id))): Refusal | null {
  for (const b of list) {
    const no = whyNot(b, [], undefined, but);
    if (no) return no;
  }
  return null;
}

/** The buildings picked moved to where they are told (and turned, where told), their plots with them: `key` tells the moves that are one step of the history, as a drag's. */
export function movePicked(to: (BuildingRef & { x: number; y: number; rot?: number })[], key: string) {
  patchBuildings(
    to.length > 1 ? t('Move buildings') : t('Move a building'),
    to.map(({ area, id, x, y, rot }) => ({ area, id, patch: rot === undefined ? { x, y } : { x, y, rot } })),
    key,
  );
}

/** The middle of buildings, in the world's cells: of the box about their middles. */
function middleOf(list: Building[]): [number, number] {
  const xs = list.map((b) => b.x);
  const ys = list.map((b) => b.y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/**
 * What the Building tool has in hand turned by an angle (radians, towards the south as the map's
 * y grows): the plot picked; the building picked; several picked, as one about their middle,
 * each keeping its place among the rest; with none picked, the shape the next one is placed
 * with. All the turns of what is picked in a row are one step of the history. Several are not
 * turned into what stands about them: false, they stay.
 */
export function turnInHand(by: number): boolean {
  const st = useEditor.getState();
  // (the plot picked or in hand: in the Building tool at work on plots, or the plot Select picked)
  if (st.tool === 'building' ? st.buildingMode === 'plots' : !!st.plot) {
    const mine = pickedPlot();
    const rot = roundTurn((mine ? mine.p.rot : st.plotShape.rot) + by);
    st.set({ plotShape: { ...st.plotShape, rot } });
    if (mine) updatePlot(mine.area, mine.p.id, { rot }, `plot-${mine.p.id}-rot`);
    return true;
  }
  const picked = pickedBuildings();
  if (picked.length <= 1) {
    const rot = roundTurn((picked[0]?.b.rot ?? st.buildingShape.rot) + by);
    st.set({ buildingShape: { ...st.buildingShape, rot } });
    if (picked.length) patchPicked({ rot }, 'rot');
    return true;
  }
  const [cx, cy] = middleOf(picked.map((p) => p.b));
  const s = scaleAt(cy);
  const c = Math.cos(by);
  const n = Math.sin(by);
  const to = picked.map((p) => {
    const mx = (p.b.x - cx) * s.mx;
    const my = (p.b.y - cy) * s.my;
    return { ...ref(p), x: cx + (mx * c - my * n) / s.mx, y: cy + (mx * n + my * c) / s.my, rot: roundTurn(p.b.rot + by) };
  });
  if (mayStand(to.map((m, i) => ({ ...picked[i].b, x: m.x, y: m.y, rot: m.rot })))) return false;
  movePicked(to, keyOf(picked, 'turn'));
  return true;
}

/** The buildings picked moved by so many metres east and south, if they may stand there: false, they stay. */
export function nudgePicked(eastM: number, southM: number): boolean {
  const picked = pickedBuildings();
  if (!picked.length) return false;
  const to = picked.map((p) => {
    const s = scaleAt(p.b.y);
    return { ...ref(p), x: p.b.x + eastM / s.mx, y: p.b.y + southM / s.my };
  });
  if (mayStand(to.map((m, i) => ({ ...picked[i].b, x: m.x, y: m.y })))) return false;
  movePicked(to, keyOf(picked, 'nudge'));
  return true;
}

/** The buildings picked taken away, their own plots with them. */
export function removePicked() {
  removeBuildings(useEditor.getState().buildingPick);
}

/**
 * The buildings picked made again beside themselves: copies of them and of their own plots, set
 * to the east of them, or to the south, the west or the north, the first of these where all of
 * them may stand in a place; the copies are picked in their stead, to be moved to where they
 * are wanted. A copy is of no generated settlement: it was set down by hand. Returns how many
 * were made (0: there is no room on any side).
 */
export function duplicatePicked(): number {
  const picked = pickedBuildings();
  if (!picked.length) return 0;
  const s = scaleAt(middleOf(picked.map((p) => p.b))[1]);
  // (the box about their plans, metres)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { b } of picked)
    for (const [x, y] of corners(b, s)) {
      x0 = Math.min(x0, x * s.mx);
      x1 = Math.max(x1, x * s.mx);
      y0 = Math.min(y0, y * s.my);
      y1 = Math.max(y1, y * s.my);
    }
  const gap = 2;
  for (const [dx, dy] of [[x1 - x0 + gap, 0], [0, y1 - y0 + gap], [-(x1 - x0 + gap), 0], [0, -(y1 - y0 + gap)]]) {
    const idOf = new Map(picked.map((p) => [p.b.id, uid('bld-')]));
    const copies = picked.map(({ b }): Building => {
      const { set: _set, ...own } = b;
      return { ...own, id: idOf.get(b.id)!, x: b.x + dx / s.mx, y: b.y + dy / s.my };
    });
    if (!copies.every((b) => placeAt(b.x, b.y)) || mayStand(copies, new Set())) continue;
    const plots: Plot[] = [];
    const areas = useDoc.getState().doc.areas;
    for (const area of new Set(picked.map((p) => p.area)))
      for (const q of Object.values(plotsOf(areas[area]))) {
        if (!q.house || !idOf.has(q.house)) continue;
        const { set: _set, ...own } = q;
        plots.push({ ...own, id: uid('plot-'), house: idOf.get(q.house)!, x: q.x + dx / s.mx, y: q.y + dy / s.my });
      }
    useDoc.getState().commit(copies.length > 1 ? t('Copy buildings') : t('Copy a building'), (doc) => ({ areas: withAllPlots(withAll(doc.areas, copies), plots) }));
    useEditor.getState().set({ buildingPick: copies.map((b) => ({ area: placeAt(b.x, b.y)!.id, id: b.id })) });
    return copies.length;
  }
  return 0;
}
