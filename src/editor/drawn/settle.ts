import { track, type EventProps } from '../../analytics';
import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import { groundField } from '../../model/drawn/fields';
import { builtBox, FLAT, isOf, wishOf, withoutSettled } from '../../model/drawn/places';
import { boxOf, PLAIN_WISH, union, type Box, type DrawnPlace, type PlaceWish, type Pt, type Settled } from '../../model/drawn/types';
import { isEncampment, isStead } from '../../model/steads';
import { acrossM, DRAWN_ACROSS_M, DRAWN_AREA_M2, drawnAny, drawnAreaM2, isMarkKind, outlineOf, type DrawKind, type DrawnSize, type Territory } from '../../model/territory';
import { useDrawn, withPlan, type Plan } from '../../store/drawn';
import { makeName } from '../generation/placeNames';
import { countSettlement } from './counted';
import type { PlanRefusal } from './plan.worker';
import { session } from './session';

/*
 * Places of a drawn map and what is generated in them, the way a world's map has it. A place is
 * made first: a frame with a name. One enters it, says what is to stand there and is offered
 * sites, or points at one's own, or draws its ground by hand; a plan is shown, others may be
 * looked through, and nothing is built until the user says so: then it is one step. A plan is
 * never a part of the map (see store/drawn.ts, Trial): it is only shown with it.
 */

/** A settlement's frame, metres a side. */
export const placeSide = (w: Pick<PlaceWish, 'what' | 'size'>): number => (w.what === 'town' ? (w.size === 'metropolis' ? 6400 : w.size === 'city' ? 4200 : 2600) : w.what === 'village' || isEncampment(w.what) ? 1700 : w.what === 'camp' ? 1500 : 1200);
/** The least and the most a place's frame may be, metres a side. */
export const PLACE_LEAST_M = 100;
export const PLACE_MOST_M = 20000;
/** The sides a place is made at by a click, as on a world's map (ui/panels/toolOptions/AreaOptions.tsx), in km. */
export const PLACE_SIDES_KM = [0.5, 1, 5, 10];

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

const about = ([x, y]: Pt, w: number, h = w): Box => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
const middle = (p: DrawnPlace): Pt => [p.x + p.w / 2, p.y + p.h / 2];
const here = (): DrawnPlace | undefined => S().doc?.places[S().inside ?? ''];

export const nameFor = (w: Pick<PlaceWish, 'what'>) => makeName(w.what === 'castle' || w.what === 'fort' ? 'castle' : 'town');

// ------------------------------------------------------------------ places

/** A frame was laid for a new place: its name is asked for, and it is made when that is told. */
export function askPlace(box: Box) {
  S().set({ asking: box, dialog: 'place' });
}

/** The place made. The pointer does not carry the next one: Select is taken up, and the way in is offered. */
export function makePlace(name: string, box: Box, wish: Pick<PlaceWish, 'what' | 'size'>) {
  const place: DrawnPlace = { ...PLAIN_WISH, ...wish, id: uid('p-'), name: name.trim() || nameFor(wish), x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0, settled: [], buildings: [], plots: [] };
  S().apply(say('New place'), (d) => ({ ...d, places: { ...d.places, [place.id]: place } }));
  S().setTool('select');
  S().set({ dialog: null, asking: null, pick: { kind: 'place', id: place.id }, offer: place.id });
}

/** Into a place: its bar is shown and the view brought to it. `via`: which way in was taken. */
export function enterPlace(id: string, via: EventProps<'place_entered'>['via']) {
  const p = S().doc?.places[id];
  if (!p) return;
  track('place_entered', { via });
  asked++;
  S().setTool('select');
  S().set({ inside: id, offer: null, busy: null, wish: wishOf(p), task: 'places', panelOpen: true, pick: null });
  session.stage?.fly({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
}
export function leavePlace() {
  const { inside } = S();
  dropPlan();
  S().setTool('select');
  S().setBuild({ picked: [], plot: null });
  S().set({ inside: null, pick: inside ? { kind: 'place', id: inside } : null });
}

/** A place's frame changed: it holds at least what is built in it. */
export function framed(p: DrawnPlace, box: Box): DrawnPlace {
  const b = p.buildings.length ? builtBox(p) : null;
  const [x0, y0] = [Math.min(box.x0, b ? b.x0 - 10 : Infinity), Math.min(box.y0, b ? b.y0 - 10 : Infinity)];
  const [x1, y1] = [Math.max(box.x1, b ? b.x1 + 10 : -Infinity), Math.max(box.y1, b ? b.y1 + 10 : -Infinity)];
  return { ...p, x: x0, y: y0, w: Math.max(PLACE_LEAST_M, x1 - x0), h: Math.max(PLACE_LEAST_M, y1 - y0) };
}

// ------------------------------------------------------------------ a settlement in a place

/** The settlement to be laid out in the place: the one that is laid out anew, or one more. */
function next(p: DrawnPlace): Settled {
  const { wish, anew, trial } = S();
  const had = trial?.plans[trial.at]?.one ?? p.settled.find((s) => s.id === anew);
  if (had) return { ...had, ...wish };
  let n = p.settled.length;
  const id = () => (n ? `${p.id}+${n}` : p.id);
  while (p.settled.some((s) => s.id === id()) || p.buildings.some(isOf(id()))) n++;
  return { ...wish, id: id(), seed: Math.floor(Math.random() * 1e6) };
}

/** Asks the planner; null: something else was asked since, or the place was left. */
async function ask(place: DrawnPlace, one: Settled, kind: 'linked' | 'sites', text: string) {
  const { doc } = S();
  if (!doc) return null;
  const mine = ++asked;
  S().set({ busy: text });
  const answer = await session.plan(doc, place, one, kind);
  if (mine !== asked) return null;
  S().set({ busy: null });
  return answer;
}

/** Sites for what is to be generated, to choose from; a point of one's own does as well. `step`: what it is counted as; null: they are looked for again, for another wish. */
export async function offerSites(step: 'offered' | 'another_place' | null = 'offered') {
  const p = here();
  if (!p) return;
  const { anew } = S();
  if (step) track('settlement_plan', { action: step });
  S().setTool('select');
  S().set({ pick: null, anew });
  S().setBuild({ picked: [], plot: null });
  const answer = await ask(p, next(p), 'sites', say('Looking over the ground…'));
  if (!answer) return;
  if (!answer.sites?.length) S().notify(p.buildings.length ? say('There is no more room for it in this place. Click where it is to stand all the same, or make the place larger.') : say('There is no good site for it in this place: it needs dry ground of some hundreds of metres. Click where it is to stand all the same, draw some land, or make the place larger.'), 'error');
  S().set({ sites: answer.sites ?? [], sketch: null, trial: null });
  session.stage?.fly({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
}

/** Lays a settlement out and shows it; `add`: beside the plans that were shown for it. */
async function lay(place: DrawnPlace, one: Settled, o: { add?: boolean; look?: boolean } = {}): Promise<void> {
  const answer = await ask(place, one, 'linked', say('Laying out…'));
  if (!answer) return;
  const { trial, anew } = S();
  if (!answer.plan) return S().notify(answer.refused ? REFUSED[answer.refused]() : say('It could not be laid out: try another plan.'), 'error');
  const plans: Plan[] = o.add && trial ? [...trial.plans, answer.plan] : [answer.plan];
  S().set({ trial: { plans, at: plans.length - 1, anew }, sketch: null, sites: null });
  // (a harbour was asked for, and the ground gave none: that is said, not passed over)
  if ((one.form === 'harbour' || one.ground?.harbour) && !answer.plan.place.plots.some((q) => q.use === 'jetty' && isOf(one.id)(q))) S().notify(say('No harbour came of it: there is no broad water within reach of it. Set it nearer the shore.'), 'error');
  if (o.look !== false) look(answer.plan);
}

/** Brings a plan into view, unless it is seen well as it is. */
function look({ place, one, around }: Plan) {
  const st = session.stage;
  if (!st) return;
  const b = [{ ...place, buildings: place.buildings.filter(isOf(one.id)) }, ...(around ?? []).map((q) => q.place)].map(builtBox).reduce((a, c) => union(a, c));
  const [x0, y0] = st.toScreen(b.x0, b.y0);
  const [x1, y1] = st.toScreen(b.x1, b.y1);
  const side = Math.max(x1 - x0, y1 - y0);
  if (side > 220 && x0 > -20 && y0 > 30 && x1 < st.width + 20 && y1 < st.height + 20) return;
  const pad = Math.max(40, (b.x1 - b.x0) * 0.16);
  st.fly({ x0: b.x0 - pad, y0: b.y0 - pad * 1.3, x1: b.x1 + pad, y1: b.y1 + pad });
}

const within = (p: DrawnPlace, [x, y]: Pt) => x >= p.x && y >= p.y && x <= p.x + p.w && y <= p.y + p.h;

/** A settlement planned about a point of the place. */
export function tryAt(at: Pt) {
  const p = here();
  if (!p) return;
  if (!within(p, at)) return S().notify(say('Click within the place: a settlement is generated in the place you are in.'), 'error');
  track('settlement_plan', { action: S().sites?.some((o) => o.at === at) ? 'site_offered' : 'site_own' });
  const { ground: _ground, ...one } = next(p);
  void lay(p, { ...one, at });
}

/** One of the place's settlements laid out anew, where it stands: another plan of it is shown, and what it is may be changed. */
export function layAnew(id: string) {
  const p = here();
  const one = p?.settled.find((s) => s.id === id);
  if (!p || !one) return;
  track('settlement_changed', { action: 'rebuild' });
  S().setTool('select');
  S().setBuild({ picked: [], plot: null });
  S().set({ anew: id, wish: wishOf(one), pick: null });
  void lay(p, { ...one, seed: one.seed + 1 });
}

/** Another plan of the same ground, by chance; those looked at stay at hand. */
export function anotherPlan() {
  const { trial } = S();
  const had = trial?.plans[trial.at];
  const p = here();
  if (!had || !p) return;
  track('settlement_plan', { action: 'another_plan' });
  void lay(placeOf(p, had), { ...had.one, seed: trial!.plans[trial!.plans.length - 1].one.seed + 1 }, { add: true, look: false });
}
/** The place as it is, with the frame its plan has (ground drawn past the frame makes it wider). */
const placeOf = (p: DrawnPlace, { place: q }: Plan): DrawnPlace => ({ ...p, x: q.x, y: q.y, w: q.w, h: q.h });

/** The plan before or after the one shown. */
export function turnPlan(by: 1 | -1) {
  const { trial, set } = S();
  if (trial) set({ trial: { ...trial, at: Math.max(0, Math.min(trial.plans.length - 1, trial.at + by)) } });
}

/** What it is asked to be changed: of the place while nothing stands there, and of the plan that is shown, which is laid out anew. */
export function askFor(patch: Partial<PlaceWish>) {
  const { wish, trial, sites, set, apply } = S();
  // (a form is of a village or of a town: another kind has others)
  const now: PlaceWish = { ...wish, ...patch, ...(patch.what && patch.what !== wish.what ? { form: 'auto' } : {}) };
  set({ wish: now });
  const p = here();
  if (!p) return;
  // (a larger town wants a larger place: its frame grows about its middle; a country's villages stand outside it)
  const side = placeSide(now);
  const grown = (patch.what || patch.size) && Math.min(p.w, p.h) < side ? framed(p, about(middle(p), Math.max(p.w, side), Math.max(p.h, side))) : p;
  if (!p.settled.length || grown !== p) apply(say('Place'), (d) => ({ ...d, places: { ...d.places, [p.id]: { ...grown, ...(p.settled.length ? {} : now) } } }), `wish-${p.id}`);
  const had = trial?.plans[trial.at];
  if (had) void lay(grown, { ...had.one, ...now });
  else if (sites) void offerSites(null);
}

/** The plan shown is built: one step. One stays in the place, to go on by hand or to generate another. */
export function keepPlan() {
  const { trial, apply, set } = S();
  const plan = trial?.plans[trial.at];
  const p = here();
  if (!plan || !p) return;
  const place = { ...plan.place, name: p.name, symbol: p.symbol, sign: p.sign, mark: p.mark };
  apply(trial.anew ? say('Laid out anew') : say('A settlement built'), (d) => withPlan(d, { ...plan, place }));
  set({ trial: null, sketch: null, sites: null, anew: null });
  track('settlement_plan', { action: 'build' });
  countSettlement(plan.one);
  S().notify(say('{name} is built: {n} buildings. Any of them can be changed by hand.', { name: place.name, n: place.buildings.filter(isOf(plan.one.id)).length }));
}

export function dropPlan() {
  asked++;
  S().set({ trial: null, sketch: null, sites: null, anew: null, busy: null, line: null });
}

/** The user gives up what was being planned. */
export function giveUp() {
  track('settlement_plan', { action: 'cancel' });
  dropPlan();
}

/** One of a place's settlements taken away, with the villages of its country. */
export function removeSettled(place: string, id: string) {
  track('settlement_changed', { action: 'remove' });
  S().apply(say('Settlement removed'), (d) => withoutSettled(d, place, id));
  S().setBuild({ picked: [], plot: null });
}

// ------------------------------------------------------------------ its ground drawn by hand

export const drawnSizeOf = (w: Pick<PlaceWish, 'what' | 'size'>): DrawnSize => (w.what === 'town' ? w.size : isStead(w.what) ? 'stead' : 'village');

/** Begins drawing the ground, or goes back to a plan's, or gives it up. */
export function sketchGround(on: boolean) {
  const { trial, set } = S();
  // (given up, one is back at the plan it was drawn over, or at the sites)
  const had = trial?.plans[trial.at]?.one.ground ?? here()?.settled.find((o) => o.id === S().anew)?.ground;
  set({ sketch: on ? { built: [], fields: [], ...had, kind: 'built' } : null, line: null });
}

/** A harbour's mark finds the shore within this, metres. */
const HARBOUR_REACH_M = 400;

/** The dry ground by the water nearest a point; null: there is no shore within reach. */
function shoreNear([x, y]: Pt, reach: number): Pt | null {
  const { doc } = S();
  if (!doc) return null;
  const step = reach / 60;
  const n = 123;
  const g = { x0: x - 61 * step, y0: y - 61 * step, step, nx: n, ny: n };
  const f = groundField(doc, g, { reach: step * 3, riverFrom: 2 });
  let best: { at: Pt; d: number } | null = null;
  for (let j = 1; j < n - 1; j++)
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i;
      if (f[k] < 0 || !(f[k - 1] < 0 || f[k + 1] < 0 || f[k - n] < 0 || f[k + n] < 0)) continue;
      const at: Pt = [g.x0 + i * step, g.y0 + j * step];
      const d = Math.hypot(at[0] - x, at[1] - y);
      if (d <= reach && (!best || d < best.d)) best = { at, d };
    }
  return best?.at ?? null;
}

export function sketchKind(kind: DrawKind) {
  const { sketch, set } = S();
  if (sketch) set({ sketch: { ...sketch, kind } });
}

/** A stroke on the ground being drawn: an outline more, a wall, or the mark of a part of a town. */
export function addOutline(stroke: Pt[]) {
  const { sketch, wish, set, notify, mpp } = S();
  if (!sketch) return;
  if (isMarkKind(sketch.kind)) {
    let at = stroke[stroke.length - 1];
    if (sketch.kind === 'harbour') {
      // (a harbour is where land and water meet: the mark goes to the shore that is nearest)
      const shore = shoreNear(at, Math.max(HARBOUR_REACH_M, 60 * mpp));
      if (!shore) return notify(say('There is no shore near there: mark the harbour by the water.'), 'error');
      at = shore;
    }
    track('settlement_plan', { action: 'mark', mark: sketch.kind });
    return set({ sketch: { ...sketch, [sketch.kind]: at } });
  }
  const outline = outlineOf(stroke, FLAT, 6 * mpp, sketch.kind === 'wall' ? 120 : 30);
  if (!outline) return notify(say('Draw round the ground with the button held: a closed outline some tens of metres across at the least. Come nearer if it is too small to draw.'), 'error');
  if (sketch.kind === 'wall') {
    track('settlement_plan', { action: 'mark', mark: 'wall' });
    return set({ sketch: { ...sketch, wall: outline } });
  }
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
  const { sketch, wish, doc } = S();
  if (!sketch || !doc || !drawnAny(sketch)) return;
  const { built, fields } = sketch;
  track('settlement_plan', { action: 'site_drawn', ...(built.length || fields.length ? { ground: built.length && fields.length ? 'both' : built.length ? 'built' : 'fields' } : {}) });
  const { kind: _kind, ...ground }: { kind: DrawKind } & Territory = sketch;
  const marks = [ground.centre, ground.citadel, ground.harbour].filter((p): p is Pt => !!p);
  let box: Box | null = null;
  for (const ring of [...ground.built, ...ground.fields, ...(ground.wall ? [ground.wall] : []), ...marks.map((p) => [p])]) box = union(box, boxOf(ring));
  const p = here();
  if (!p) return;
  // (ground drawn past the place's frame makes it wider, with a round of fields about it unless they were drawn)
  const pad = ground.fields.length && ground.built.length ? 60 : placeSide(wish) * 0.2;
  const b = box!;
  const frame = framed(p, { x0: Math.min(p.x, b.x0 - pad), y0: Math.min(p.y, b.y0 - pad), x1: Math.max(p.x + p.w, b.x1 + pad), y1: Math.max(p.y + p.h, b.y1 + pad) });
  void lay(frame, { ...next(p), ground, at: ground.built.length ? undefined : (ground.centre ?? [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]) });
}
