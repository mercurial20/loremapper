import { track } from '../analytics';
import { BIOMES } from '../core/planet';
import { t } from '../i18n';
import { rectAround, rectKm, type Rect } from '../model/areas';
import { runOf } from '../model/buildingRules';
import { history } from '../model/history';
import { LAND_LEAST_KM, settleLand, type Density, type LandEnv, type LandKind, type LandPlan } from '../model/settleLand';
import { settlementsOf } from '../model/settlements';
import { styleOf, type Culture, type Faith, type Style } from '../model/styles';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { check, createArea, deleteArea, flyTo } from './areas';
import { scaleAt } from './buildings';
import { editor } from './Editor';
import { makeName } from './generation/placeNames';
import { TOWN_META } from './generation/settlements';
import type { TownHistory } from '../model/townHistory';
import { riverLines, waterAt } from './site';
import { generateSettlement } from './village';
import { shown, stoppable, working } from './working';

/*
 * A land of the map settled (see model/settleLand.ts for where and how many): each settlement is
 * given a place of its own and generated in it as one made by hand is (see editor/village.ts),
 * the towns first, so the roads of the land are one net; all of it one step of the history.
 */

/** The settlement marks the world's generator sets (see editor/generation/settlements.ts), and what is built for each. */
const MARKS: Record<string, { kind: LandKind; great?: boolean }> = {
  'builtin:city-capital': { kind: 'town', great: true },
  'builtin:city-fortified': { kind: 'town' },
  'builtin:city-merchant': { kind: 'town' },
  'builtin:village': { kind: 'village' },
  'builtin:castle': { kind: 'castle' },
};

/** A town's history as a mark carries it (JSON, see TOWN_META); none where it carries none or what it carries is not one. */
function historyIn(text: string | undefined): TownHistory | null {
  if (!text) return null;
  try {
    const h = JSON.parse(text) as TownHistory;
    return Array.isArray(h.steps) && h.steps.length && typeof h.cause === 'string' ? h : null;
  } catch {
    return null;
  }
}

/** The longest side of a land settled at once, km. */
export const LAND_MOST_KM = 120;

/** Why a frame cannot be settled, in words; null: it can. */
export function landProblem(r: Rect): string | null {
  const world = editor.model;
  if (!world) return null;
  const { wKm, hKm } = rectKm(world.geo, r);
  if (Math.min(wKm, hKm) < LAND_LEAST_KM) return t('Too small a land: a village with its fields needs some 2 km');
  if (Math.max(wKm, hKm) > LAND_MOST_KM) return t('Too large a land to settle at once: settle it part by part');
  if (r.y < 0 || r.y + r.h > world.H || (!world.geo.wraps && (r.x < 0 || r.x + r.w > world.W))) return t('The frame leaves the map');
  return null;
}

/** Where and what would be built in a land of the map (see settleLand), from the map as it is now. */
export function planLand(r: Rect, density: Density, style: Style = landStyle(r)): LandPlan | null {
  const world = editor.model;
  if (!world || landProblem(r)) return null;
  const doc = useDoc.getState().doc;
  const geo = world.geo;
  // (on a world that goes round, what lies across its seam is brought beside the frame)
  const near = (x: number) => r.x + geo.deltaX(r.x, x);
  const env: LandEnv = {
    frame: r,
    scale: scaleAt(r.y + r.h / 2),
    heightAt: (x, y) => world.heightAt(x, y),
    waterAt: (x, y) => waterAt(null, x, y),
    biomeAt: (x, y) => BIOMES[world.biomeAt(x, y)]?.id,
    rivers: riverLines().map((l) => ({ ...l, pts: l.pts.map(([x, y]): [number, number] => [near(x), y]) })),
    // (what stands: a town by its size, a castle, a monastery or a farm by the place it stands in, the rest villages)
    there: settlementsOf(doc.areas, scaleAt)
      .filter((v) => v.size !== 'building')
      .map((v) => {
        const place = doc.areas[v.id.split('#')[0]]?.kind;
        return { x: near(v.x), y: v.y, kind: v.size === 'town' ? ('town' as const) : place === 'castle' || place === 'monastery' || place === 'farm' ? place : ('village' as const), placeKm: 0.5 };
      }),
    kept: Object.values(doc.areas).map((a) => ({ x: near(a.x), y: a.y, w: a.w, h: a.h })),
    // (a mark the world's generator set says what it is: a city's is a great place, see TOWN_META)
    marks: Object.values(doc.objects)
      .filter((o) => MARKS[o.assetId] && !o.hidden && o.name)
      .map((o) => {
        const sized = o.meta?.[TOWN_META.size];
        const kind = sized === 'village' ? 'village' : MARKS[o.assetId].kind;
        const great = sized ? sized === 'city' || sized === 'metropolis' : MARKS[o.assetId].great;
        return { id: o.id, x: near(o.x), y: o.y, name: o.name!, kind, ...(great ? { great: true } : {}) };
      }),
    seed: `${Math.round(r.x)}-${Math.round(r.y)}-${Math.round(r.w)}-${Math.round(r.h)}`,
  };
  const plan = settleLand(env, density);
  // (a land is one people's: a herding people keeps no castle, no abbey and no lone farm; an abbey is a church's or a temple's)
  const kept = plan.settled.filter((o) => !(style.culture === 'nomad' && o.kind !== 'town' && o.kind !== 'village') && !(o.kind === 'monastery' && style.faith !== 'church' && style.faith !== 'temple'));
  return kept.length === plan.settled.length ? plan : { ...plan, settled: kept };
}

/**
 * Whose a land is (see model/styles.ts): the people and the faith chosen for it, or, of either
 * left open, the people its dry land makes likeliest, taken over the whole frame so that a land
 * is one people's and not a patchwork, and the faith that people mostly keeps. `culture`,
 * `faith`: the choice, auto for left open; not given: as set in the place bar.
 */
export function landStyle(r: Rect, culture: Culture | 'auto' = useEditor.getState().settleCulture, faith: Faith | 'auto' = useEditor.getState().settleFaith): Style {
  const world = editor.model;
  const land: Record<string, number> = {};
  let n = 0;
  if (world)
    for (let j = 0; j < 24; j++)
      for (let i = 0; i < 24; i++) {
        const x = r.x + ((i + 0.5) / 24) * r.w;
        const y = r.y + ((j + 0.5) / 24) * r.h;
        const id = BIOMES[world.biomeAt(x, y)]?.id;
        if (!id || waterAt(null, x, y) !== 'dry') continue;
        land[id] = (land[id] ?? 0) + 1;
        n++;
      }
  for (const id of Object.keys(land)) land[id] /= n;
  return styleOf({ land, wet: 0, riverM: 1e9, stillM: 1e9, slope: 0, reliefM: 0 }, culture === 'auto' ? undefined : culture, faith === 'auto' ? undefined : faith);
}

/** How many of each kind a plan holds. */
export function countsOf(plan: LandPlan): Record<LandKind, number> & { cities: number } {
  const out = { town: 0, village: 0, castle: 0, monastery: 0, farm: 0, cities: 0 };
  for (const o of plan.settled) {
    out[o.kind]++;
    if (o.great) out.cities++;
  }
  return out;
}

/** What settling takes, about: seconds and bytes of memory to a settlement of each kind (measured: a town's ground and fields are painted a metre a cell). */
const SECONDS: Record<LandKind, number> = { town: 3, village: 0.7, castle: 0.7, monastery: 0.7, farm: 0.45 };
const BYTES: Record<LandKind, number> = { town: 10e6, village: 2.6e6, castle: 2.6e6, monastery: 3e6, farm: 1e6 };
const CITY_SECONDS = 9;
const CITY_BYTES = 30e6;

/** What a plan takes to build, about: seconds, and bytes of memory. */
export function costOf(plan: LandPlan): { seconds: number; bytes: number } {
  let seconds = 0;
  let bytes = 0;
  for (const o of plan.settled) {
    seconds += o.great ? CITY_SECONDS : SECONDS[o.kind];
    bytes += o.great ? CITY_BYTES : BYTES[o.kind];
  }
  return { seconds, bytes };
}

/** In so many words, what was made: «2 towns, 31 villages, a castle». */
export function madeText(n: Record<LandKind, number>): string {
  const parts = [
    n.town ? t('towns: {n}', { n: n.town }) : '',
    n.village ? t('villages: {n}', { n: n.village }) : '',
    n.castle ? t('castles: {n}', { n: n.castle }) : '',
    n.monastery ? t('monasteries: {n}', { n: n.monastery }) : '',
    n.farm ? t('lone farms: {n}', { n: n.farm }) : '',
  ];
  return parts.filter(Boolean).join(', ');
}

/** A name for a new settlement of a kind: a castle's as castles are named, a monastery's an abbey's; none that a place of the map bears already (`taken`), where another can be made. */
function nameOf(kind: LandKind, rnd: () => number, taken: Set<string>): string {
  let name = '';
  for (let tries = 0; tries < 12; tries++) {
    const made = makeName(kind === 'castle' ? 'castle' : 'town', rnd);
    name = kind === 'monastery' ? t('{name} Abbey', { name: made }) : made;
    if (!taken.has(name)) break;
  }
  taken.add(name);
  return name;
}

/**
 * A land settled: every settlement of its plan given a place and generated there, one after
 * another, shown as busy the while with a way to call it off (what is made by then is kept). A
 * settlement built for a mark of the map bears the mark's name, and the mark is taken away: the
 * settlement shows its own. One step of the history. Returns how many were made.
 */
export async function settle(r: Rect, density: Density): Promise<number> {
  const st = useEditor.getState();
  const plan = planLand(r, density);
  if (!plan) return 0;
  if (!plan.settled.length) {
    st.notify(t('No one would settle here: there is no dry level land that bears anything, or it is settled already.'), 'error');
    return 0;
  }
  return working(0, async () => {
    const stop = stoppable();
    const geo = editor.model!.geo;
    const label = t('Settle the land');
    const style = landStyle(r);
    const rnd = runOf(`${r.x}-${r.y}-names`);
    const active = st.activeArea;
    const taken = new Set(Object.values(useDoc.getState().doc.areas).map((a) => a.name));
    const made: Record<LandKind, number> = { town: 0, village: 0, castle: 0, monastery: 0, farm: 0 };
    let steps = 0;
    let n = 0;
    for (const o of plan.settled) {
      if (stop.stopped()) break;
      n++;
      await shown(t('Settling the land: {n} of {m}…', { n, m: plan.settled.length }));
      const frame = rectAround(geo, o.x, o.y, o.placeKm, o.placeKm);
      if (check(frame).problem) continue;
      const depth = history.depth;
      const id = createArea(frame, o.name ?? nameOf(o.kind, rnd, taken));
      if (!id) continue;
      // (a mark of the world's generator is built as the town it was planned as: its size, and the history it grew by)
      const mark = o.mark ? useDoc.getState().doc.objects[o.mark] : undefined;
      const sized = mark?.meta?.[TOWN_META.size];
      const size = sized === 'town' || sized === 'city' || sized === 'metropolis' ? sized : o.great ? 'city' : 'town';
      const grewBy = historyIn(mark?.meta?.[TOWN_META.history]);
      const built = await generateSettlement(id, o.kind, undefined, undefined, { quiet: true, fly: false, size, style, ...(grewBy ? { history: grewBy } : {}) });
      if (!built) deleteArea(id);
      else {
        made[o.kind]++;
        if (o.mark)
          useDoc.getState().commit(label, (doc) => {
            const { [o.mark!]: _built, ...objects } = doc.objects;
            return { objects };
          });
      }
      // (all of it is one step: what this settlement added is joined to what was made before)
      steps += Math.max(0, history.depth - depth);
      if (steps > 1) {
        history.joinTop(Math.min(steps, history.depth), label);
        steps = 1;
      }
    }
    useEditor.getState().set({ activeArea: active });
    const count = Object.values(made).reduce((a, b) => a + b, 0);
    if (!count) st.notify(t('Nothing could be built here: the land had no room for a settlement where one was looked for.'), 'error');
    else st.notify(stop.stopped() ? t('Stopped. Made so far: {list}. Undo takes all of it away.', { list: madeText(made) }) : t('The land is settled: {list}, joined by roads. Undo takes all of it away.', { list: madeText(made) }));
    if (count) flyTo(r, 0.9);
    if (count) track('land_settled', { places: count < 10 ? '1-9' : count < 30 ? '10-29' : '30+', density, people: style.culture, faith: style.faith, end: stop.stopped() ? 'stopped' : 'done' });
    return count;
  }).catch((e: unknown) => {
    track('operation_failed', { op: 'settle' });
    throw e;
  });
}

/** The land settled about a town's mark when it is built from its mark, km a side: its own place and its country's villages about it. */
const MARK_LAND_KM = { village: 4, town: 7, city: 10, metropolis: 12 };

/**
 * A town of the world's generator built where its mark stands (see generation/settlements.ts):
 * the land about it settled, the town first as the town it was planned as (its size, the history
 * it grew by), under its mark's name, then the villages of its country about it, joined by roads.
 * One step of the history. Returns how many places were made.
 */
export async function buildMark(id: string): Promise<number> {
  const o = useDoc.getState().doc.objects[id];
  const world = editor.model;
  if (!o || !world) return 0;
  const sized = o.meta?.[TOWN_META.size];
  const size = sized === 'village' || sized === 'town' || sized === 'city' || sized === 'metropolis' ? sized : MARKS[o.assetId]?.great ? 'city' : 'town';
  const km = Math.min(LAND_MOST_KM, MARK_LAND_KM[size]);
  const made = await settle(rectAround(world.geo, o.x, o.y, km, km), 'usual');
  track('mark_built', { size, end: made && !useDoc.getState().doc.objects[id] ? 'done' : 'none' });
  return made;
}
