import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import { builtBox, FLAT, withPlace } from '../../model/drawn/places';
import { boxOf, union, type Box, type DrawnPlace, type PlaceWish, type Pt } from '../../model/drawn/types';
import { isStead } from '../../model/steads';
import { acrossM, DRAWN_ACROSS_M, DRAWN_AREA_M2, drawnAny, drawnAreaM2, isMarkKind, outlineOf, type DrawKind, type DrawnSize, type Territory } from '../../model/territory';
import { useDrawn, type Plan } from '../../store/drawn';
import { makeName } from '../generation/placeNames';
import type { PlanRefusal } from './plan.worker';
import { session } from './session';

/*
 * A settlement generated, the way a world's map has it: its plan is shown where it would stand
 * and nothing is built until the user says so. They look, change what it is asked to be and see
 * it laid out anew, go through other plans of the same ground and back, set it elsewhere, or draw
 * its ground by hand; then have it built, as one step. A plan is never a part of the map (see
 * store/drawn.ts, Trial): it is only shown with it.
 */

/** A settlement's frame, metres a side, when it is set by a click. */
export const placeSide = (w: Pick<PlaceWish, 'what' | 'size'>): number => (w.what === 'town' ? (w.size === 'metropolis' ? 6400 : w.size === 'city' ? 4200 : 2600) : w.what === 'village' ? 1700 : w.what === 'camp' ? 1500 : 1200);

const S = useDrawn.getState;
/** Counts what was asked: an answer that comes after the next was asked is passed over. */
let asked = 0;

const REFUSED: Record<PlanRefusal, () => string> = {
  water: () => say('There is no room for it here: it needs dry ground. Draw some land first, or set it elsewhere.'),
  room: () => say('It does not fit the ground drawn: draw it larger, on dry land.'),
  ground: () => say('The ground drawn holds no dry land: draw it on land.'),
  centre: () => say('The middle is marked too far from the ground drawn: mark it on it.'),
  harbour: () => say('The harbour is marked too far from the ground drawn: mark it by the water near it.'),
};

/** Lays a settlement out and shows it; `add`: beside the plans that were shown for it. */
async function lay(place: DrawnPlace, o: { add?: boolean; anew?: boolean; look?: boolean } = {}): Promise<boolean> {
  const { doc } = S();
  if (!doc) return false;
  const mine = ++asked;
  S().set({ busy: say('Laying out…') });
  const answer = await session.plan(doc, place);
  if (mine !== asked) return false;
  S().set({ busy: null });
  const { trial, tool } = S();
  if (tool !== 'place') return false;
  if (!answer.plan) {
    S().notify(answer.refused ? REFUSED[answer.refused]() : say('It could not be laid out: try another plan.'), 'error');
    return false;
  }
  const plans: Plan[] = o.add && trial ? [...trial.plans, answer.plan] : [answer.plan];
  S().set({ trial: { plans, at: plans.length - 1, anew: o.anew ?? trial?.anew ?? false }, sketch: null });
  if (o.look !== false) look(answer.plan.place);
  return true;
}

/** Brings a settlement into view, unless it is seen well as it is. */
function look(p: DrawnPlace) {
  const st = session.stage;
  if (!st) return;
  const b = builtBox(p);
  const [x0, y0] = st.toScreen(b.x0, b.y0);
  const [x1, y1] = st.toScreen(b.x1, b.y1);
  const side = Math.max(x1 - x0, y1 - y0);
  if (side > 220 && x0 > -20 && y0 > 30 && x1 < st.width + 20 && y1 < st.height + 20) return;
  const pad = Math.max(40, (b.x1 - b.x0) * 0.16);
  st.fly({ x0: b.x0 - pad, y0: b.y0 - pad * 1.3, x1: b.x1 + pad, y1: b.y1 + pad });
}

const named = (w: PlaceWish) => makeName(w.what === 'castle' || w.what === 'fort' ? 'castle' : 'town');

/** A settlement about a point, or within a frame drawn for it: its plan is shown. */
export function tryAt(at: Pt, frame?: Box) {
  const { wish, trial } = S();
  const had = trial?.plans[trial.at]?.place;
  const side = placeSide(wish);
  const box = frame ?? { x0: at[0] - side / 2, y0: at[1] - side / 2, x1: at[0] + side / 2, y1: at[1] + side / 2 };
  // (another place for the same settlement: it keeps its name, and is the same one if it stands on the map)
  const { ground: _ground, ...rest } = had ?? { id: uid('p-'), name: named(wish) };
  return lay({ ...rest, ...wish, x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0, at, seed: Math.floor(Math.random() * 1e6), buildings: [], plots: [] }, { look: true });
}

/** Another plan of the same ground, by chance; those looked at stay at hand. */
export function anotherPlan() {
  const { trial } = S();
  const had = trial?.plans[trial.at]?.place;
  return had ? lay({ ...had, seed: had.seed + trial!.plans.length + 1 }, { add: true, look: false }) : Promise.resolve(false);
}

/** The plan before or after the one shown. */
export function turnPlan(by: 1 | -1) {
  const { trial, set } = S();
  if (trial) set({ trial: { ...trial, at: Math.max(0, Math.min(trial.plans.length - 1, trial.at + by)) } });
}

/** What it is asked to be changed: of the next settlement, and of the plan that is shown, which is laid out anew. */
export function askFor(patch: Partial<PlaceWish>) {
  const { wish, trial, set } = S();
  // (a form is of a village or of a town: another kind has others)
  const next: PlaceWish = { ...wish, ...patch, ...(patch.what && patch.what !== wish.what ? { form: 'auto' } : {}) };
  set({ wish: next });
  const had = trial?.plans[trial.at]?.place;
  if (!had) return;
  const side = placeSide(next);
  const [x, y] = had.at ?? [had.x + had.w / 2, had.y + had.h / 2];
  // (its frame grows with it, but not where it was drawn)
  const grown = had.ground || had.w >= side ? {} : { x: x - side / 2, y: y - side / 2, w: side, h: side };
  void lay({ ...had, ...next, ...grown });
}

/** The plan shown is built: one step. */
export function keepPlan() {
  const { trial, apply } = S();
  const plan = trial?.plans[trial.at];
  if (!plan) return;
  const { place, streets } = plan;
  apply(trial.anew ? say('Laid out anew') : say('New place'), (d) => withPlace(d, trial.anew && d.places[place.id] ? { ...place, name: d.places[place.id].name, symbol: d.places[place.id].symbol } : place, streets));
  S().set({ trial: null, sketch: null });
  S().setTool('select');
  S().set({ pick: { kind: 'place', id: place.id } });
  S().notify(say('{name} is built: {n} buildings. Any of them can be changed by hand.', { name: place.name, n: place.buildings.length }));
}

export function dropPlan() {
  asked++;
  S().set({ trial: null, sketch: null, busy: null, line: null });
}

/** A settlement of the map laid out anew where it stands: its plan is shown, and the one that is there goes only if it is built. */
export function layAnew(id: string) {
  const p = S().doc?.places[id];
  if (!p) return;
  S().setTool('place');
  const { what, size, form, walls, farms, culture, faith } = p;
  S().set({ wish: { what, size, form, walls, farms, culture, faith }, trial: null });
  void lay({ ...p, seed: p.seed + 1 }, { anew: true });
}

// ------------------------------------------------------------------ its ground drawn by hand

export const drawnSizeOf = (w: Pick<PlaceWish, 'what' | 'size'>): DrawnSize => (w.what === 'town' ? w.size : isStead(w.what) ? 'stead' : 'village');

/** Begins drawing the ground, or goes back to a plan's, or gives it up. */
export function sketchGround(on: boolean) {
  const { trial, set } = S();
  const had = trial?.plans[trial.at]?.place.ground;
  set({ sketch: on ? { built: [], fields: [], ...had, kind: 'built' } : null, trial: on ? trial : null, line: null });
}

export function sketchKind(kind: DrawKind) {
  const { sketch, set } = S();
  if (sketch) set({ sketch: { ...sketch, kind } });
}

/** A stroke on the ground being drawn: an outline more, a wall, or the mark of a part of a town. */
export function addOutline(stroke: Pt[]) {
  const { sketch, wish, set, notify, mpp } = S();
  if (!sketch) return;
  if (isMarkKind(sketch.kind)) return set({ sketch: { ...sketch, [sketch.kind]: stroke[stroke.length - 1] } });
  const outline = outlineOf(stroke, FLAT, 6 * mpp, sketch.kind === 'wall' ? 120 : 30);
  if (!outline) return notify(say('Draw round the ground with the button held: a closed outline some tens of metres across at the least. Come nearer if it is too small to draw.'), 'error');
  if (sketch.kind === 'wall') return set({ sketch: { ...sketch, wall: outline } });
  const list = [...sketch[sketch.kind], outline];
  if (sketch.kind === 'built') {
    const most = DRAWN_ACROSS_M[drawnSizeOf(wish)];
    const mostM2 = DRAWN_AREA_M2[drawnSizeOf(wish)] ?? Infinity;
    if (acrossM(list, FLAT) > most || drawnAreaM2(list, FLAT) > mostM2) return notify(say('That is too large: built ground for this is at most {km} km across. Draw it smaller, or choose a larger town.', { km: most / 1000 }), 'error');
  }
  set({ sketch: { ...sketch, [sketch.kind]: list } });
}

/** Takes away what was drawn last of the kind being drawn. */
export function dropOutline() {
  const { sketch, set } = S();
  if (!sketch) return;
  if (sketch.kind === 'built' || sketch.kind === 'fields') return set({ sketch: { ...sketch, [sketch.kind]: sketch[sketch.kind].slice(0, -1) } });
  const { [sketch.kind]: _gone, ...rest } = sketch;
  set({ sketch: rest });
}

/** The settlement laid out on the ground drawn. */
export function planSketch() {
  const { sketch, wish, trial, doc } = S();
  if (!sketch || !doc || !drawnAny(sketch)) return;
  const { kind: _kind, ...ground }: { kind: DrawKind } & Territory = sketch;
  const marks = [ground.centre, ground.citadel, ground.harbour].filter((p): p is Pt => !!p);
  let box: Box | null = null;
  for (const ring of [...ground.built, ...ground.fields, ...(ground.wall ? [ground.wall] : []), ...marks.map((p) => [p])]) box = union(box, boxOf(ring));
  // (with a round of fields about it, unless they were drawn)
  const side = placeSide(wish);
  const pad = ground.fields.length && ground.built.length ? 120 : side * 0.35;
  const b = box!;
  const had = trial?.plans[trial.at]?.place;
  void lay({ ...(had ?? { id: uid('p-'), name: named(wish) }), ...wish, ground, at: ground.built.length ? undefined : (ground.centre ?? [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]), x: b.x0 - pad, y: b.y0 - pad, w: b.x1 - b.x0 + 2 * pad, h: b.y1 - b.y0 + 2 * pad, seed: had?.seed ?? Math.floor(Math.random() * 1e6), buildings: [], plots: [] });
}
