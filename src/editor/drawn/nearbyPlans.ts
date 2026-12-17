import { say } from '../../i18n/drawn';
import { nearestTurn } from '../../model/drawn/around';
import type { DrawnDoc, DrawnPlace, Plan, StreetPlan } from '../../model/drawn/types';
import { drawnPlans } from '../../persistence/drawnPlans';
import type { Stage, ViewGoal } from '../../render/drawn/Stage';
import { useDrawn, withPlan } from '../../store/drawn';
import { neighbourhood, planKey, planLocal } from './buildGenerated';
import { planner } from './planner';

const BUILD_MPP = 9;
const WARM_MPP = 32;
const IDLE_MS = 240;
const RECENT = 12;

type State = ReturnType<typeof useDrawn.getState>;
const ready = (s: State) => s.doc?.view.places && !s.doc.view.players && !s.planet && !s.before && !s.trial && !s.busy && !s.dialog && !s.asking && !s.anew && !s.sketch && !s.frame && !s.line;
const empty = (p: DrawnPlace) => p.settlement?.pending && !p.locked && !p.hidden && !p.settled.length && !p.buildings.length && !p.plots.length;

/** Pick the destination even if already built. Otherwise standing over a
 * finished town would silently build the next one, then the next. */
export function destinations(doc: DrawnDoc, v: ViewGoal, inside: string | null) {
  const hw = v.w * v.mpp / 2;
  const hh = v.h * v.mpp / 2;
  const reach = 0.9 * Math.min(hw, hh);
  let target = inside ? doc.places[inside] : undefined;
  let best = Infinity;
  let aimed = false;
  const near: { p: DrawnPlace; visible: boolean; distance: number }[] = [];
  for (const p of Object.values(doc.places)) {
    if (p.hidden) continue;
    const x = nearestTurn(doc, p.x + p.w / 2, v.x);
    const y = p.y + p.h / 2;
    const dx = Math.abs(x - v.x);
    const dy = Math.abs(y - v.y);
    if (dx > hw * 2 + p.w / 2 || dy > hh * 2 + p.h / 2) continue;
    const distance = Math.hypot(dx, dy);
    const visible = dx <= hw + p.w / 2 && dy <= hh + p.h / 2;
    if (empty(p)) near.push({ p, visible, distance });
    if (inside || !visible) continue;
    const focus = v.focus;
    const hit = !!focus && Math.abs(x - focus[0]) <= p.w / 2 && Math.abs(y - focus[1]) <= p.h / 2;
    if (!hit && (aimed || distance > Math.max(reach, p.w / 2))) continue;
    const d = hit ? Math.hypot(x - focus[0], y - focus[1]) : distance;
    if ((hit && !aimed) || d < best) {
      target = p;
      best = d;
      aimed = hit;
    }
  }
  near.sort((a, b) => Number(b.visible) - Number(a.visible) || a.distance - b.distance);
  return { target, near: near.map(({ p }) => p).filter((p) => p !== target) };
}

interface Ticket {
  inputs: string;
  plan?: Plan | null;
  draft?: StreetPlan;
}

interface Lane {
  worker: ReturnType<typeof planner>;
  busy?: Ticket;
}

/** One live request per neighbourhood. Only an actual visit may change the
 * document. Predictions, off-screen replies and cache hits are just plans. */
export function nearbyPlans(stage: Pick<Stage, 'preview'>, cache = drawnPlans, make = planner, cores = navigator.hardwareConcurrency || 4) {
  const front: Lane = { worker: make() };
  const back: Lane | undefined = cores >= 6 ? { worker: make() } : undefined;
  const neighbours = back ? 3 : cores >= 4 ? 1 : 0;
  const tried = new WeakSet<DrawnPlace>();
  const recent = new Map<string, Ticket>();
  let camera: ViewGoal | undefined;
  let active: DrawnPlace | undefined;
  let showing: DrawnPlace | undefined;
  let picture: StreetPlan | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let warming = false;
  let closed = false;
  let scheduled = false;
  let last: DrawnDoc | null = null;
  let streets = new Set<string>();

  function show(p?: DrawnPlace, draft?: StreetPlan) {
    if (showing === p && picture === draft) return;
    showing = p;
    picture = draft;
    stage.preview(p, draft);
  }

  function schedule() {
    if (scheduled || closed) return;
    scheduled = true;
    queueMicrotask(refresh);
  }

  function view(v: ViewGoal) {
    camera = v;
    warming = false;
    clearTimeout(idle);
    if (neighbours && v.mpp <= WARM_MPP) idle = setTimeout(() => {
      warming = true;
      schedule();
    }, IDLE_MS);
    schedule();
  }

  function changed(s: State, prev: State) {
    if (s.doc !== prev.doc || s.inside !== prev.inside || ready(s) !== ready(prev)) schedule();
  }

  function start(lane: Lane, doc: DrawnDoc, p: DrawnPlace, local: DrawnDoc, ticket: Ticket) {
    lane.busy = ticket;
    const valid = () => !closed && lane.busy === ticket;
    const progress = (draft: StreetPlan) => {
      if (!valid()) return;
      ticket.draft = draft;
      if (active === p) schedule();
    };
    async function work() {
      const saved = await cache.read(doc.id, p.id, ticket.inputs);
      if (!valid()) return;
      if (saved) {
        ticket.plan = saved;
        return;
      }
      const plan = await planLocal((d, place, one, kind) => lane.worker.plan(d, place, one, kind, progress), local, p, doc.seed);
      if (!valid()) return;
      ticket.plan = plan;
      if (plan && recent.get(p.id) === ticket) cache.write(doc.id, p.id, ticket.inputs, plan);
    }
    void work().catch((error) => {
      if (!valid()) return;
      console.error('settlement', error);
      ticket.plan = null;
    }).finally(() => {
      if (!valid()) return;
      lane.busy = undefined;
      ticket.draft = undefined;
      schedule();
    });
  }

  // A changed document need not mean a different neighbourhood. Compare
  // the exact local inputs once, never on every frame of the same zoom.
  let checked = new WeakSet<Ticket>();
  function request(doc: DrawnDoc, p: DrawnPlace, urgent: boolean) {
    let ticket = recent.get(p.id);
    let local: DrawnDoc | undefined;
    if (ticket && !checked.has(ticket)) {
      local = neighbourhood(doc, p);
      if (ticket.inputs !== planKey(local, p)) ticket = undefined;
    }
    if (!ticket) {
      const lane = urgent ? front : (back ?? front);
      if (lane.busy) {
        if (!urgent) return;
        lane.worker.stop();
        for (const [id, entry] of recent) if (entry === lane.busy) recent.delete(id);
      }
      local ??= neighbourhood(doc, p);
      ticket = { inputs: planKey(local, p) };
      start(lane, doc, p, local, ticket);
    }
    checked.add(ticket);
    recent.delete(p.id);
    recent.set(p.id, ticket);
    for (const [id, t] of recent) {
      if (recent.size <= RECENT) break;
      if (t.plan !== undefined) recent.delete(id);
    }
    return ticket;
  }

  function refresh() {
    scheduled = false;
    if (closed || !camera) return;
    const s = useDrawn.getState();
    const { doc, inside } = s;
    const v = camera;
    if (!doc || !ready(s) || (!inside && v.mpp > WARM_MPP)) {
      active = undefined;
      show();
      return;
    }
    if (last !== doc) checked = new WeakSet();
    if (last?.lines !== doc.lines) {
      streets = new Set();
      for (const line of Object.values(doc.lines)) if (line.place) streets.add(line.place);
    }
    last = doc;
    const allowed = (p: DrawnPlace) => empty(p) && !tried.has(p) && !streets.has(p.id);
    const { target, near } = destinations(doc, v, inside);
    active = target && allowed(target) ? target : undefined;
    const queued = near.filter(allowed).slice(0, neighbours);
    const visiting = !!inside || v.mpp <= BUILD_MPP;
    const visible = !!inside || v.now.mpp <= BUILD_MPP;
    if (showing && (showing !== target || doc.places[showing.id] !== showing || !visiting)) show();
    if (active && visiting) {
      const p = active;
      const ticket = request(doc, p, true)!;
      const made = ticket.plan;
      if (made && visible) {
        tried.add(p);
        s.apply(say('Build the settlement'), (d) => withPlan(d, made));
        show(made.place, { streets: made.streets.map((l) => ({ pts: l.pts, main: !!l.main, width: l.width })), buildings: made.place.buildings });
        return;
      }
      if (ticket.draft && visible) show(p, ticket.draft);
      else if (showing === p) show();
      if (!back && made === undefined) return;
    } else if (active) queued.unshift(active);
    if (!warming) return;
    for (const p of queued.slice(0, neighbours)) {
      request(doc, p, false);
      if ((back ?? front).busy) break;
    }
  }

  function stop() {
    closed = true;
    clearTimeout(idle);
    front.worker.stop();
    back?.worker.stop();
    recent.clear();
    show();
  }
  return { view, changed, stop };
}
