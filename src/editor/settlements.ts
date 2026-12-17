import { t } from '../i18n';
import { buildingsOf, isFence, withBuildings, type Building } from '../model/buildings';
import { plotsOf, withPlots } from '../model/plots';
import { namesOf, settlementsOf, withName, type Settlement } from '../model/settlements';
import { openGroundOf, steadOf } from '../model/steads';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { history } from '../model/history';
import { roadLines, scaleAt } from './buildings';
import { clearGround, previewSettlement } from './village';

/*
 * A settlement as a whole: all that stands and lies together as one village or town (its
 * buildings, their plots and its fields, its streets and the roads led from it), to be taken
 * away at a stroke or made anew. What was generated bears a mark of its making (see
 * Building.set) and is told by it exactly; what was made before the marks, or by hand, is told
 * by where it lies: the buildings standing together, the plots of those houses and the fields
 * nearer this settlement than any other, the streets that keep within it.
 */

export interface Whole {
  area: string;
  settlement: Settlement;
  buildings: string[];
  /** How many of them are buildings, and not fences. */
  count: number;
  plots: string[];
  paths: string[];
}

/** The settlement a building is of, as a whole (see the file's head); null: the building is not there. */
export function wholeOf(areaId: string, buildingId: string): Whole | null {
  const doc = useDoc.getState().doc;
  const area = doc.areas[areaId];
  if (!area) return null;
  const all = settlementsOf({ [areaId]: area }, scaleAt);
  const settlement = all.find((v) => v.members.includes(buildingId));
  if (!settlement) return null;
  const bs = buildingsOf(area);
  // (a building that bears the mark of its making: the whole is what bears that mark, that and no more, though
  // another settlement stand so near that the two are told as one, a farm by a camp, a village under a castle)
  const own = bs[buildingId]?.set;
  const mine = new Set(own ? [] : settlement.members);
  // (the marks of making among its buildings: what bears one of them is its own, wherever it lies)
  const sets = new Set<string>(own ? [own] : []);
  for (const id of mine) if (bs[id]?.set) sets.add(bs[id].set!);
  for (const b of Object.values(bs)) if (b.set && sets.has(b.set)) mine.add(b.id);
  const s = scaleAt(settlement.y);
  const far = (x: number, y: number, v: { x: number; y: number }) => Math.hypot((x - v.x) * s.mx, (y - v.y) * s.my);
  const plots: string[] = [];
  for (const p of Object.values(plotsOf(area))) {
    if (p.set ? sets.has(p.set) : p.house ? mine.has(p.house) : far(p.x, p.y, settlement) < settlement.reachM + 760 && all.every((v) => v === settlement || far(p.x, p.y, v) >= far(p.x, p.y, settlement))) plots.push(p.id);
  }
  const paths: string[] = [];
  for (const path of Object.values(doc.paths)) {
    if (path.kind !== 'road') continue;
    if (path.settlement ? sets.has(path.settlement) : path.id.startsWith('v-') && path.points.every((q) => far(q[0], q[1], settlement) < settlement.reachM + 90)) paths.push(path.id);
  }
  return { area: areaId, settlement, buildings: [...mine], count: [...mine].filter((id) => bs[id] && !isFence(bs[id])).length, plots, paths };
}

/**
 * A settlement taken away whole: its buildings, plots, fields, streets and roads, and the
 * ground painted for it given back to what grew there (see clearGround), as one step of the
 * history.
 */
export async function removeSettlement(w: Whole): Promise<void> {
  const label = t('Remove a settlement');
  const was = useDoc.getState().doc;
  const gone = new Set(w.buildings);
  const lots = new Set(w.plots);
  const roads = new Set(w.paths);
  // (what stood and lay there, for its ground)
  const buildings = Object.values(buildingsOf(was.areas[w.area])).filter((b) => gone.has(b.id));
  const plots = Object.values(plotsOf(was.areas[w.area])).filter((p) => lots.has(p.id));
  const streets = roadLines().filter((r) => roads.has(r.id));
  const depth = history.depth;
  useDoc.getState().commit(label, (doc) => {
    const area = doc.areas[w.area];
    if (!area) return {};
    let next = withBuildings(area, Object.fromEntries(Object.entries(buildingsOf(area)).filter(([id]) => !gone.has(id))) as Record<string, Building>);
    next = withPlots(next, Object.fromEntries(Object.entries(plotsOf(next)).filter(([id]) => !lots.has(id))));
    for (const id of Object.keys(namesOf(next))) if (gone.has(id)) next = withName(next, id, '');
    return { areas: { ...doc.areas, [w.area]: next }, paths: Object.fromEntries(Object.entries(doc.paths).filter(([id]) => !roads.has(id))) };
  });
  useEditor.getState().set({ buildingPick: [] });
  // (with the ground it kept open beside: the field between two camps)
  await clearGround(w.area, w.settlement, buildings, [...plots, ...openGroundOf(buildings, scaleAt(w.settlement.y))], streets, label);
  // (the two are one act: undone and done again together)
  if (history.depth === depth + 2) history.joinTop(2, label);
}

/**
 * A settlement made anew where it stands: taken away, and another planned about the same
 * middle and shown (see previewSettlement), to be built or given up. Given up, the old one is
 * back with one step of undo.
 */
export async function rebuildSettlement(w: Whole): Promise<void> {
  // (what stands alone is built anew as what it is: a farm as a farm, two camps as two camps; see model/steads.ts)
  const all = buildingsOf(useDoc.getState().doc.areas[w.area]);
  const stead = steadOf(w.buildings.map((id) => all[id]).filter((b) => b && !isFence(b)));
  const town = !stead && (w.settlement.size === 'town' || w.settlement.size === 'city');
  if (town) useEditor.getState().set({ townSize: w.settlement.count > 1500 ? 'metropolis' : w.settlement.count > 700 ? 'city' : 'town' });
  const at: [number, number] = stead ? [stead.x, stead.y] : [w.settlement.x, w.settlement.y];
  await removeSettlement(w);
  await previewSettlement(w.area, stead ? stead.kind : town ? 'town' : 'village', at, Math.floor(Math.random() * 1000) + 1);
}
