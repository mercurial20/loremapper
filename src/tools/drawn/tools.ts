import { hash2, simplifyPath, uid } from '../../core/math';
import { plotAt } from '../../editor/drawn/build';
import { changedAll, freePicks, movedThings, pickAll, withThing } from '../../editor/drawn/edit';
import { caughtEnds, catchRoad } from '../../editor/drawn/roadSnap';
import { pickRegion } from '../../editor/drawn/region';
import { session } from '../../editor/drawn/session';
import { addOutline, askPlace, enterPlace, framed, keepPlan, PLACE_LEAST_M, PLACE_MOST_M, planSketch, tryAt } from '../../editor/drawn/settle';
import { say } from '../../i18n/drawn';
import { nearestOn } from '../../model/drawn/lines';
import { seenDoc } from '../../model/drawn/seen';
import type { Box, DrawnDoc, DrawnLabel, DrawnLine, Pt, Stamp } from '../../model/drawn/types';
import type { Stage } from '../../render/drawn/Stage';
import { HOUSES_FROM } from '../../render/drawn/mass';
import { picksOf, useDrawn, type DrawnTool, type Pick } from '../../store/drawn';
import { riverDefault, sizeLimits, sizeNow, type HandSize } from '../../store/drawnSizes';
import type { Grip } from '../../render/drawn/Stage';
import { build, carry, houseAt, letGo, pressHouse, pressPlot } from './build';
import { CLICK_PX, type At, type Tool } from './tool';

/*
 * The hand on a drawn map. Each tool answers the pointer going down, moving and going up, in
 * metres of the map and in pixels of the screen; a stroke is shown as it is drawn and becomes one
 * step when the pointer is let go.
 */

const S = useDrawn.getState;
const mpp = () => S().mpp;

/** The points a hand went through between two moves, `step` metres apart, the last of them `to`: a fast hand sends few. */
function between(from: At | null, to: At, step: number): At[] {
  if (!from) return [to];
  const n = Math.min(200, Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / step)));
  return Array.from({ length: n }, (_, i) => {
    const k = (i + 1) / n;
    return { ...to, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
  });
}

// ------------------------------------------------------------------ brushes

/** A brush: each move makes its stroke longer. */
function brush(step: () => string, lay: (d: DrawnDoc, id: string, pts: Pt[], r: number, a: At) => DrawnDoc): Tool {
  let id = '';
  let pts: Pt[] = [];
  let r = 1;
  return {
    down(a) {
      id = uid('s-');
      r = sizeNow(S(), 'brushM');
      pts = [[a.x, a.y]];
      S().live((d) => lay(d, id, pts, r, a));
    },
    drag(a) {
      const last = pts[pts.length - 1];
      if (Math.hypot(a.x - last[0], a.y - last[1]) < Math.max(r * 0.09, 1.5 * mpp())) return;
      pts = [...pts, [a.x, a.y]];
      S().live((d) => lay(d, id, pts, r, a));
    },
    up() {
      S().commit(step());
    },
  };
}

/** An array with its last element replaced when it is the one being made, else with a new one. */
const last = <T extends { id: string }>(list: T[], v: T): T[] => (list[list.length - 1]?.id === v.id ? [...list.slice(0, -1), v] : [...list, v]);

const ground = (kind: 'land' | 'water') =>
  brush(() => (kind === 'land' ? say('Land') : say('Water')), (d, id, pts, r, a) => {
    // (Shift turns the brush about: land into water and back)
    const k = a.shift ? (kind === 'land' ? 'water' : 'land') : kind;
    return { ...d, ground: last(d.ground, { id, kind: k, r, pts, rough: S().hand.rough }) };
  });

const biome = brush(() => say('Biome'), (d, id, pts, r, a) => {
  const { hand } = S();
  const what = a.shift ? null : hand.biome;
  if (!what && !d.cover.length) return d;
  return { ...d, cover: last(d.cover, { id, biome: what, r, pts, density: hand.density }) };
});

const erase = brush(() => say('Eraser'), (d, id, pts, r, a) => {
  const { hand } = S();
  let out = d;
  if (hand.eraseBiomes && d.cover.length) out = { ...out, cover: last(d.cover, { id, biome: null, r, pts, density: 1 }) };
  if (hand.eraseStamps) {
    const [px, py] = pts[pts.length - 2] ?? [a.x, a.y];
    const way = between({ ...a, x: px, y: py }, a, r * 0.5);
    const gone = Object.values(d.stamps).filter((s) => !s.locked && way.some((q) => Math.hypot(s.x - q.x, s.y - s.size * 0.25 - q.y) < r));
    if (gone.length) {
      const stamps = { ...d.stamps };
      for (const s of gone) delete stamps[s.id];
      out = { ...out, stamps };
    }
  }
  return out;
});

// ------------------------------------------------------------------ mountains

/** Land forms scattered under the brush, each clear of those that stand there: a range is drawn as one line is. */
const mountains: Tool = (() => {
  let seed = 0;
  let was: At | null = null;
  const sow = (a: At) => {
    const { hand } = S();
    const size = sizeNow(S(), 'mountainM');
    const R = sizeNow(S(), 'brushM');
    const role = session.pack.art.roles.get(hand.mountain);
    const wide = size * (role?.variants[0]?.aspect ?? 1.5);
    S().live((d) => {
      const stamps = { ...d.stamps };
      const near = Object.values(stamps).filter((s) => Math.hypot(s.x - a.x, s.y - a.y) < R + wide * 2);
      let n = 0;
      const tries = Math.min(40, 4 + Math.round((R / (wide * 0.4)) ** 2 * 3));
      for (let k = 0; k < tries; k++) {
        const t = hash2(++seed, 5) * Math.PI * 2;
        const q = Math.sqrt(hash2(seed, 9)) * Math.max(0, R - wide * 0.15);
        const x = a.x + Math.cos(t) * q;
        const y = a.y + Math.sin(t) * q * 0.85 + size * 0.3;
        if (x < 0 || y < 0 || x > d.w || y > d.h) continue;
        // (the farther from the brush's middle the lower: a range falls away to its sides)
        const own = size * (0.72 + 0.4 * hash2(seed, 21)) * (1 - 0.34 * (q / Math.max(R, 1e-6)));
        if (near.some((s) => Math.hypot((s.x - x) / 1.15, (s.y - y) * 2) < (s.size * 1.5 + wide * (own / size)) * 0.235)) continue;
        const v: Stamp = { id: uid('m-'), art: hand.mountain, variant: Math.floor(hash2(seed, 33) * 1000), x, y, size: own };
        // (a drawing's light falls from the upper left, so none is turned about)
        stamps[v.id] = v;
        near.push(v);
        n++;
      }
      return n ? { ...d, stamps } : d;
    });
  };
  return {
    down(a) {
      seed = Math.floor(Math.random() * 1e6);
      sow(a);
      was = a;
    },
    drag(a) {
      for (const p of between(was, a, sizeNow(S(), 'brushM') * 0.5)) sow(p);
      was = a;
    },
    up() {
      S().commit(say('Mountains'));
    },
  };
})();

// ------------------------------------------------------------------ drawings

const stamp: Tool = (() => {
  let at: Pt | null = null;
  const put = (a: At) => {
    const { hand } = S();
    // (each a little its own, as far as the hand allows)
    const some = () => Math.random() * 2 - 1;
    const rot = hand.stampTurn * some();
    const v: Stamp = {
      id: uid('d-'),
      art: hand.stamp,
      variant: Math.floor(Math.random() * 1000),
      x: a.x,
      y: a.y,
      size: sizeNow(S(), 'stampM') * (1 + hand.stampVary * some()),
      ...(Math.abs(rot) > 0.01 ? { rot } : {}),
      ...(hand.stampMirror && Math.random() < 0.5 ? { flip: true } : {}),
    };
    at = [a.x, a.y];
    S().live((d) => withThing(d, 'stamp', v));
  };
  return {
    down: put,
    drag(a) {
      const { hand } = S();
      const aspect = session.pack.art.roles.get(hand.stamp)?.variants[0]?.aspect ?? 1;
      const gap = sizeNow(S(), 'stampM') * aspect * Math.max(0.25, hand.stampGap);
      if (!at) return;
      const [x, y] = at;
      for (const p of between({ ...a, x, y }, a, gap / 8)) if (Math.hypot(p.x - at[0], (p.y - at[1]) * 1.4) >= gap) put(p);
    },
    up() {
      S().commit(say('Drawing'));
    },
  };
})();

// ------------------------------------------------------------------ lines

/**
 * A river, a road, a border: drawn with one sweep, or laid point by point with clicks and ended
 * with a double click or Enter. A border that comes back to its beginning holds a realm.
 */
function line(step: () => string, make: (pts: Pt[], closed: boolean) => Omit<DrawnLine, 'id' | 'pts'>, rings = false, caught = false): Tool {
  /** Shows what a road would be drawn to; Alt: nothing. */
  const feel = (a: At) => {
    if (!caught) return;
    const magnet = a.alt ? null : (catchRoad(a.x, a.y)?.at ?? null);
    if (magnet || S().magnet) S().set({ magnet });
  };
  let free = false;
  let from: At | null = null;
  let sweep = false;
  const end = () => {
    let pts = S().line ?? [];
    useDrawn.setState({ line: null });
    if (pts.length < 2) return;
    const m = mpp();
    // (no bend of it is sharper than its breadth can take)
    const { width } = make(pts, false);
    pts = simplifyPath(pts, Math.max(1.6 * m, caught ? width * 0.3 : 0));
    const a = pts[0];
    const b = pts[pts.length - 1];
    const closed = rings && pts.length > 3 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 16 * m;
    if (closed) pts = pts.slice(0, -1);
    if (pts.length < 2) return;
    if (caught && !free) pts = caughtEnds(pts);
    S().set({ magnet: null });
    const v: DrawnLine = { id: uid('l-'), pts, ...make(pts, closed) };
    S().apply(step(), (d) => withThing(d, 'line', v));
  };
  return {
    down(a) {
      from = a;
      sweep = false;
      free = a.alt;
      const had = S().line;
      if (had?.length && rings && had.length > 2) {
        const [x, y] = had[0];
        if (Math.hypot(a.x - x, a.y - y) < 12 * mpp()) {
          useDrawn.setState({ line: [...had, [x, y]] });
          from = null;
          return end();
        }
      }
      useDrawn.setState({ line: [...(had ?? []), [a.x, a.y]] });
    },
    drag(a) {
      if (!from) return;
      feel(a);
      free = a.alt;
      if (!sweep && Math.hypot(a.sx - from.sx, a.sy - from.sy) < 7) return;
      sweep = true;
      const had = S().line ?? [];
      const l = had[had.length - 1];
      if (!l || Math.hypot(a.x - l[0], a.y - l[1]) > 2.5 * mpp()) useDrawn.setState({ line: [...had, [a.x, a.y]] });
    },
    up() {
      if (sweep) end();
      from = null;
      sweep = false;
    },
    hover: feel,
    leave: () => S().magnet && S().set({ magnet: null }),
    twice: end,
    finish: end,
  };
}

const river = line(
  () => say('River'),
  () => {
    const { hand } = S();
    return { kind: 'river', width: hand.riverM ?? riverDefault(S().doc!), wind: hand.riverWind, even: hand.riverEven };
  },
);
const road = line(
  () => say('Road'),
  () => {
    const { roadM, roadWind, roadRank } = S().hand;
    return { kind: 'road', width: roadM, wind: roadWind, ...(roadRank === 'road' ? {} : { rank: roadRank }) };
  },
  false,
  true,
);
const route = line(
  () => say('Route'),
  () => ({ kind: 'route', width: 0, wind: S().hand.roadWind, color: S().hand.routeColor }),
);
const border = line(
  () => say('Border'),
  (_, closed) => {
    const { borderColor, borderDash, borderFill } = S().hand;
    return { kind: 'border', width: S().doc!.w / 350, wind: 0.25, closed, color: borderColor, ...(borderDash === 'mixed' ? {} : { dash: borderDash }), ...(closed ? { fill: borderFill } : {}) };
  },
  true,
);

// ------------------------------------------------------------------ places and names

/** A new place: a click sets its frame down, or the frame is drawn; its name is asked for and the pointer is free again. */
const place: Tool = (() => {
  let from: At | null = null;
  return {
    down: (a) => void (from = a),
    drag(a) {
      if (!from || Math.hypot(a.sx - from.sx, a.sy - from.sy) < 8) return;
      S().set({ frame: { x0: Math.min(a.x, from.x), y0: Math.min(a.y, from.y), x1: Math.max(a.x, from.x), y1: Math.max(a.y, from.y) } });
    },
    up(a) {
      from = null;
      const f = S().frame;
      S().set({ frame: null });
      if (f && Math.min(f.x1 - f.x0, f.y1 - f.y0) < PLACE_LEAST_M) return S().notify(say('That is too small for a place: come nearer, or draw it larger.'), 'error');
      // (a frame drawn from afar may be a country broad: a place is as large as a settlement and its land)
      const [w, h] = f ? [Math.min(f.x1 - f.x0, PLACE_MOST_M), Math.min(f.y1 - f.y0, PLACE_MOST_M)] : [S().hand.placeM, S().hand.placeM];
      const [x, y] = f ? [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2] : [a.x, a.y];
      askPlace({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
    },
  };
})();

/** While a settlement is generated: a click chooses its site, a stroke draws its ground, and a drag with neither moves the map. */
const settle: Tool = (() => {
  let from: At | null = null;
  let went = false;
  return {
    down(a) {
      from = a;
      went = false;
      if (S().sketch) S().set({ line: [[a.x, a.y]] });
    },
    drag(a, st) {
      if (S().sketch) {
        const had = S().line ?? [];
        const l = had[had.length - 1];
        if (!l || Math.hypot(a.x - l[0], a.y - l[1]) > 3 * mpp()) S().set({ line: [...had, [a.x, a.y]] });
        return;
      }
      if (!from || (!went && Math.hypot(a.sx - from.sx, a.sy - from.sy) < CLICK_PX)) return;
      went = true;
      st.pan(a.sx - from.sx, a.sy - from.sy);
      from = a;
    },
    up(a, st) {
      from = null;
      const { sketch, line: stroke, sites, busy } = S();
      if (sketch) {
        S().set({ line: null });
        if (stroke?.length) addOutline(stroke);
        return;
      }
      if (went || busy) return;
      const offered = sites?.find((o) => {
        const [x, y] = st.toScreen(...o.at);
        return Math.hypot(x - a.sx, y - a.sy) < 18;
      });
      tryAt(offered?.at ?? [a.x, a.y]);
    },
    finish() {
      if (S().sketch) planSketch();
      else if (S().trial) keepPlan();
    },
  };
})();

const label: Tool = {
  up(a) {
    const { hand } = S();
    const v: DrawnLabel = { id: uid('n-'), text: say('New name'), x: a.x, y: a.y, look: hand.look, size: sizeNow(S(), 'labelM'), rot: 0, arc: 0 };
    S().apply(say('Name'), (d) => withThing(d, 'label', v));
    useDrawn.setState({ pick: { kind: 'label', id: v.id } });
  },
};

// ------------------------------------------------------------------ picking

const inside = (p: Pt, ring: Pt[]): boolean => {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > p[1] !== by > p[1] && p[0] < ((bx - ax) * (p[1] - ay)) / (by - ay) + ax) is = !is;
  }
  return is;
};

/** What lies under a point of the screen, the uppermost first: names, drawings, settlements, lines. `only`: not the settlements. */
export function pickAt(st: Stage, a: At, only = false): Pick | null {
  const whole = S().doc;
  if (!whole) return null;
  const doc = seenDoc(whole);
  const on = (kind: 'stamp' | 'label' | 'place', id: string) => {
    const o = st.outline(doc, kind, id);
    return !!o && inside([a.sx, a.sy], o);
  };
  if (doc.view.labels) for (const id in doc.labels) if (on('label', id)) return { kind: 'label', id };
  const near = Object.values(doc.stamps)
    .filter((s) => Math.abs(s.x - a.x) < s.size * 2 && Math.abs(s.y - a.y) < s.size * 1.5 && s.size / mpp() > 5)
    .sort((p, q) => q.y - p.y);
  for (const s of near) if (on('stamp', s.id)) return { kind: 'stamp', id: s.id };
  let line: { d: number; id: string } | null = null;
  for (const l of Object.values(doc.lines)) {
    if (l.kind === 'border' && !doc.view.borders) continue;
    const reach = Math.max(8 * mpp(), l.kind === 'border' || l.kind === 'route' ? 0 : l.width / 2);
    const n = nearestOn(l, a.x, a.y, 4 * mpp(), reach);
    if (n && (!line || n.d < line.d)) line = { d: n.d, id: l.id };
  }
  // (a road through a town is picked before the town)
  if (line) return { kind: 'line', id: line.id };
  if (only) return null;
  for (const id in doc.places) if (on('place', id)) return { kind: 'place', id };
  return null;
}

const select: Tool = (() => {
  let from: At | null = null;
  let was: DrawnDoc | null = null;
  let point = -1;
  let panning = false;
  /** Where the pointer went down on nothing: let go there, it picks the ground itself. */
  let bare: At | null = null;
  /** A handle of what is picked is held; or a frame is drawn, with Shift, about what is to be picked. */
  let grip: Grip | null = null;
  let net = false;
  /** Near enough to see houses, a click picks them; what is picked already is carried with a drag, the rest of a town moves the map. */
  const built = (a: At): boolean => {
    const { build: h, mpp: m, setBuild, pick } = S();
    if (1 / m < HOUSES_FROM) return false;
    const over = pick && pick.kind !== 'place' && pickAt(session.stage!, a);
    const house = over ? null : houseAt(a);
    if (house) {
      const mine = h.picked.some((r) => r.id === house.b.id);
      pressHouse(a, house);
      if (!mine && !a.shift) letGo();
      panning = !mine;
    } else {
      const plot = pickAt(session.stage!, a, true) ? null : plotAt(a.x, a.y);
      if (!plot) {
        if (h.picked.length || h.plot) setBuild({ picked: [], plot: null });
        return false;
      }
      const mine = h.plot?.id === plot.p.id;
      pressPlot(a, plot);
      if (!mine) letGo();
      panning = !mine;
    }
    useDrawn.setState({ pick: null });
    return true;
  };
  /** With Shift: a thing is added to those picked, or let go of; on empty ground a frame is begun. */
  const gather = (a: At, st: Stage) => {
    const p = pickAt(st, a);
    if (!p) return void (net = true);
    const had = picksOf(S());
    pickAll(had.some((q) => q.id === p.id) ? had.filter((q) => q.id !== p.id) : [...had, p]);
    from = null;
  };
  /** What stands within the frame is picked, with what was. */
  const caught = () => {
    const { frame: f, doc } = S();
    S().set({ frame: null });
    if (!f || !doc) return;
    const in_ = (x: number, y: number) => x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1;
    const d = seenDoc(doc);
    const had = picksOf(S());
    const all: Pick[] = [
      ...Object.values(d.stamps).flatMap((v): Pick[] => (in_(v.x, v.y) ? [{ kind: 'stamp', id: v.id }] : [])),
      ...Object.values(d.labels).flatMap((v): Pick[] => (d.view.labels && in_(v.x, v.y) ? [{ kind: 'label', id: v.id }] : [])),
      ...Object.values(d.places).flatMap((v): Pick[] => (in_(v.x + v.w / 2, v.y + v.h / 2) ? [{ kind: 'place', id: v.id }] : [])),
      ...Object.values(d.lines).flatMap((v): Pick[] => (!v.place && v.pts.every(([x, y]) => in_(x, y)) ? [{ kind: 'line', id: v.id }] : [])),
    ];
    pickAll([...had, ...all.filter((p) => !had.some((q) => q.id === p.id))]);
  };
  /** A handle is pulled: the thing grows with it, turns after it, or its frame is drawn out. */
  const pull = (a: At, st: Stage) => {
    const d0 = was!;
    const { of, what, heart } = grip!;
    if (of.kind === 'place') {
      const p = d0.places[of.id];
      const [cx, cy] = [what === 'nw' || what === 'sw' ? p.x + p.w : p.x, what === 'nw' || what === 'ne' ? p.y + p.h : p.y];
      const b: Box = { x0: Math.min(cx, a.x), y0: Math.min(cy, a.y), x1: Math.max(cx, a.x), y1: Math.max(cy, a.y) };
      if (b.x1 - b.x0 > PLACE_MOST_M || b.y1 - b.y0 > PLACE_MOST_M) return;
      return S().live((d) => withThing(d, 'place', framed(p, b)));
    }
    const [hx, hy] = heart;
    if (what === 'turn') {
      const rot = Math.atan2(a.sy - hy, a.sx - hx) + Math.PI / 2;
      // (with Shift by fifteen degrees; and upright is easily found again)
      const step = Math.PI / 12;
      const at = a.shift ? Math.round(rot / step) * step : Math.abs(Math.sin(rot)) < 0.05 && Math.cos(rot) > 0 ? 0 : rot;
      return S().live(() => changedAll(d0, [of], () => ({ rot: Math.atan2(Math.sin(at), Math.cos(at)) })));
    }
    const k = Math.hypot(a.sx - hx, a.sy - hy) / Math.max(4, Math.hypot(from!.sx - hx, from!.sy - hy));
    S().live(() => changedAll(d0, [of], (v) => ({ size: Math.max(st.cam.mpp * 3, (v as Stamp).size * k) })));
  };
  return {
    down(a, st) {
      const { pick, doc } = S();
      from = a;
      was = doc;
      point = -1;
      panning = false;
      bare = null;
      grip = null;
      net = false;
      S().set({ region: null });
      const free = pick && doc ? freePicks() : [];
      if (free.length === 1 && picksOf(S()).length === 1) {
        grip = st.grips(doc!, free[0]).find((g) => Math.hypot(g.at[0] - a.sx, g.at[1] - a.sy) < 10) ?? null;
        if (grip) return;
      }
      if (a.shift && 1 / mpp() < HOUSES_FROM) return gather(a, st);
      if (pick?.kind === 'line' && doc?.lines[pick.id] && free.length === 1) {
        const pts = doc.lines[pick.id].pts;
        point = pts.findIndex((p) => {
          const [x, y] = st.toScreen(...p);
          return Math.hypot(x - a.sx, y - a.sy) < 9;
        });
        if (point >= 0) return;
      }
      if (built(a)) return;
      const p = pickAt(st, a);
      // (one of several that are picked: they are all taken by it)
      if (p && picksOf(S()).some((q) => q.id === p.id)) return;
      useDrawn.setState({ pick: p, group: null });
      // (empty ground, or a town come near: the map itself is moved)
      const town = p?.kind === 'place' && doc && (doc.places[p.id].w / mpp() > 260);
      if (!p || town) panning = true;
      if (!p) bare = a;
    },
    drag(a, st) {
      if (!from || !was) return;
      if (net) {
        S().set({ frame: { x0: Math.min(a.x, from.x), y0: Math.min(a.y, from.y), x1: Math.max(a.x, from.x), y1: Math.max(a.y, from.y) } });
        return;
      }
      if (grip) return pull(a, st);
      if (panning) {
        st.pan(a.sx - from.sx, a.sy - from.sy);
        from = a;
        return;
      }
      if (carry(a)) return;
      const { pick } = S();
      if (!pick || (Math.hypot(a.sx - from.sx, a.sy - from.sy) < 4 && !S().before)) return;
      const d0 = was;
      const at = from;
      if (point >= 0 && pick.kind === 'line') {
        const l = d0.lines[pick.id];
        const ends = l.kind === 'road' && (point === 0 || point === l.pts.length - 1);
        const magnet = ends && !a.alt ? (catchRoad(a.x, a.y, l.id)?.at ?? null) : null;
        S().set({ magnet });
        S().live((d) => withThing(d, 'line', { ...l, pts: l.pts.map((p, i): Pt => (i === point ? (magnet ?? [a.x, a.y]) : p)) }));
      } else {
        const free = freePicks();
        if (free.length) S().live(() => movedThings(d0, free, a.x - at.x, a.y - at.y));
      }
    },
    up(a) {
      if (net) {
        net = false;
        from = null;
        return caught();
      }
      if (!letGo()) S().commit(grip ? say('Size and turn') : say('Move'));
      grip = null;
      if (S().magnet) S().set({ magnet: null });
      if (bare && Math.hypot(a.sx - bare.sx, a.sy - bare.sy) < CLICK_PX) pickRegion(a.x, a.y);
      from = null;
    },
    escape() {
      const { build: h, setBuild } = S();
      net = false;
      grip = null;
      if (S().region) {
        S().set({ region: null });
        return true;
      }
      if (!h.picked.length && !h.plot) return false;
      setBuild({ picked: [], plot: null });
      return true;
    },
    twice(a, st) {
      const { pick, doc } = S();
      if (!doc) return;
      if (pick?.kind === 'place') {
        if (S().inside !== pick.id) enterPlace(pick.id);
        return;
      }
      if (pick?.kind !== 'line') return;
      // a point more on the line, or one less where there is one
      const l = doc.lines[pick.id];
      const i = l.pts.findIndex((p) => Math.hypot(...((([x, y]) => [x - a.sx, y - a.sy])(st.toScreen(...p)) as Pt)) < 9);
      if (i >= 0) {
        if (l.pts.length > (l.closed ? 3 : 2)) S().apply(say('Point'), (d) => withThing(d, 'line', { ...l, pts: l.pts.filter((_, k) => k !== i) }));
        return;
      }
      const n = nearestOn(l, a.x, a.y, 4 * mpp(), 10 * mpp());
      if (n) S().apply(say('Point'), (d) => withThing(d, 'line', { ...l, pts: [...l.pts.slice(0, n.i + 1), [a.x, a.y], ...l.pts.slice(n.i + 1)] }));
    },
  };
})();

const pan: Tool = (() => {
  let from: At | null = null;
  return {
    down: (a) => void (from = a),
    drag(a, st) {
      if (from) st.pan(a.sx - from.sx, a.sy - from.sy);
      from = a;
    },
  };
})();

const measure: Tool = {
  down(a) {
    useDrawn.setState((s) => ({ measure: [...(s.measure ?? []), [a.x, a.y]] }));
  },
  twice() {
    useDrawn.setState({ measure: null });
  },
};

export const DRAWN_TOOLS: Record<DrawnTool, Tool> = { select, pan, erase, measure, land: ground('land'), water: ground('water'), mountains, river, biome, road, route, border, place, build, stamp, label };

const SIZED: Partial<Record<DrawnTool, HandSize>> = { land: 'brushM', water: 'brushM', biome: 'brushM', erase: 'brushM', mountains: 'brushM', stamp: 'stampM', label: 'labelM' };
/** Makes the hand `k` times as large, as far as the view allows. False: the tool has no size. */
export function resizeHand(k: number): boolean {
  const s = S();
  const key = SIZED[s.tool];
  if (!key) return false;
  const [least, most] = sizeLimits(s, key);
  s.setHand({ [key]: Math.min(most, Math.max(least, sizeNow(s, key) * k)) });
  return true;
}

/** The tool that has the pointer: while a settlement is generated it is for that alone. */
export const toolNow = (): Tool => {
  const { tool, sites, trial, sketch } = S();
  return tool === 'select' && (sites || trial || sketch) ? settle : DRAWN_TOOLS[tool];
};
