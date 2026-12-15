import { hash2, simplifyPath, uid } from '../../core/math';
import { plotAt } from '../../editor/drawn/build';
import { movedThing, withThing } from '../../editor/drawn/edit';
import { session } from '../../editor/drawn/session';
import { addOutline, keepPlan, placeSide, planSketch, tryAt } from '../../editor/drawn/settle';
import { say } from '../../i18n/drawn';
import { nearestOn } from '../../model/drawn/lines';
import type { DrawnDoc, DrawnLabel, DrawnLine, Pt, Stamp } from '../../model/drawn/types';
import type { Stage } from '../../render/drawn/Stage';
import { coreBox, HOUSES_FROM } from '../../render/drawn/mass';
import { useDrawn, type DrawnTool, type Pick } from '../../store/drawn';
import { build, carry, houseAt, letGo, pressHouse, pressPlot } from './build';
import type { At, Tool } from './tool';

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
      r = S().hand.brushPx * mpp();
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
    const gone = Object.values(d.stamps).filter((s) => way.some((q) => Math.hypot(s.x - q.x, s.y - s.size * 0.25 - q.y) < r));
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
    const size = hand.mountainPx * mpp();
    const R = hand.brushPx * mpp();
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
      for (const p of between(was, a, S().hand.brushPx * mpp() * 0.5)) sow(p);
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
    const v: Stamp = { id: uid('d-'), art: hand.stamp, variant: Math.floor(Math.random() * 1000), x: a.x, y: a.y, size: hand.stampPx * mpp() };
    at = [a.x, a.y];
    S().live((d) => withThing(d, 'stamp', v));
  };
  return {
    down: put,
    drag(a) {
      const { hand } = S();
      const aspect = session.pack.art.roles.get(hand.stamp)?.variants[0]?.aspect ?? 1;
      const gap = hand.stampPx * mpp() * aspect * Math.max(0.25, hand.stampGap);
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
function line(step: () => string, make: (pts: Pt[], closed: boolean) => Omit<DrawnLine, 'id' | 'pts'>, rings = false): Tool {
  let from: At | null = null;
  let sweep = false;
  const end = () => {
    let pts = S().line ?? [];
    useDrawn.setState({ line: null });
    if (pts.length < 2) return;
    const m = mpp();
    pts = simplifyPath(pts, 1.6 * m);
    const a = pts[0];
    const b = pts[pts.length - 1];
    const closed = rings && pts.length > 3 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 16 * m;
    if (closed) pts = pts.slice(0, -1);
    if (pts.length < 2) return;
    const v: DrawnLine = { id: uid('l-'), pts, ...make(pts, closed) };
    S().apply(step(), (d) => withThing(d, 'line', v));
  };
  return {
    down(a) {
      from = a;
      sweep = false;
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
    twice: end,
    finish: end,
  };
}

const river = line(
  () => say('River'),
  () => {
    const { hand } = S();
    return { kind: 'river', width: hand.riverPx * mpp(), wind: hand.riverWind, even: hand.riverEven };
  },
);
const road = line(
  () => say('Road'),
  () => ({ kind: 'road', width: S().hand.roadM, wind: S().hand.roadWind }),
);
const border = line(
  () => say('Border'),
  (_, closed) => ({ kind: 'border', width: 9 * mpp(), wind: 0.25, closed, color: S().hand.borderColor }),
  true,
);

// ------------------------------------------------------------------ places and names

const place: Tool = (() => {
  let from: At | null = null;
  return {
    down(a) {
      from = a;
      if (S().sketch) useDrawn.setState({ line: [[a.x, a.y]] });
    },
    drag(a) {
      // (its ground is drawn round with the button held, of any shape)
      if (S().sketch) {
        const had = S().line ?? [];
        const l = had[had.length - 1];
        if (!l || Math.hypot(a.x - l[0], a.y - l[1]) > 3 * mpp()) useDrawn.setState({ line: [...had, [a.x, a.y]] });
        return;
      }
      if (!from || Math.hypot(a.sx - from.sx, a.sy - from.sy) < 8) return;
      useDrawn.setState({ frame: { x0: Math.min(a.x, from.x), y0: Math.min(a.y, from.y), x1: Math.max(a.x, from.x), y1: Math.max(a.y, from.y) } });
    },
    up(a) {
      from = null;
      if (S().sketch) {
        const stroke = S().line;
        useDrawn.setState({ line: null });
        if (stroke?.length) addOutline(stroke);
        return;
      }
      const f = S().frame;
      useDrawn.setState({ frame: null });
      const side = placeSide(S().wish);
      // (a frame drawn from afar may be a country broad: a settlement in it is as large as settlements are)
      if (f && f.x1 - f.x0 > 120 && f.y1 - f.y0 > 120) {
        const w = Math.min(f.x1 - f.x0, side * 2);
        const h = Math.min(f.y1 - f.y0, side * 2);
        const [x, y] = [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2];
        void tryAt([x, y], { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
      } else void tryAt([a.x, a.y]);
    },
    finish() {
      if (S().sketch) planSketch();
      else keepPlan();
    },
  };
})();

const label: Tool = {
  up(a) {
    const { hand } = S();
    const v: DrawnLabel = { id: uid('n-'), text: say('New name'), x: a.x, y: a.y, look: hand.look, size: hand.labelPx * mpp(), rot: 0, arc: 0 };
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
  const { doc } = S();
  if (!doc) return null;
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
    const reach = Math.max(8 * mpp(), l.kind === 'border' ? 0 : l.width / 2);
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
  return {
    down(a, st) {
      const { pick, doc } = S();
      from = a;
      was = doc;
      point = -1;
      panning = false;
      if (pick?.kind === 'line' && doc?.lines[pick.id]) {
        const pts = doc.lines[pick.id].pts;
        point = pts.findIndex((p) => {
          const [x, y] = st.toScreen(...p);
          return Math.hypot(x - a.sx, y - a.sy) < 9;
        });
        if (point >= 0) return;
      }
      if (built(a)) return;
      const p = pickAt(st, a);
      useDrawn.setState({ pick: p });
      // (empty ground, or a town come near: the map itself is moved)
      const town = p?.kind === 'place' && doc && (doc.places[p.id].w / mpp() > 260);
      if (!p || town) panning = true;
    },
    drag(a, st) {
      if (!from || !was) return;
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
        S().live((d) => withThing(d, 'line', { ...l, pts: l.pts.map((p, i): Pt => (i === point ? [a.x, a.y] : p)) }));
      } else S().live(() => movedThing(d0, pick, a.x - at.x, a.y - at.y));
    },
    up() {
      if (!letGo()) S().commit(say('Move'));
      from = null;
    },
    escape() {
      const { build: h, setBuild } = S();
      if (!h.picked.length && !h.plot) return false;
      setBuild({ picked: [], plot: null });
      return true;
    },
    twice(a, st) {
      const { pick, doc } = S();
      if (!doc) return;
      if (pick?.kind === 'place') {
        const p = doc.places[pick.id];
        st.fly(coreBox(p));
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

export const DRAWN_TOOLS: Record<DrawnTool, Tool> = { select, pan, erase, measure, land: ground('land'), water: ground('water'), mountains, river, biome, road, border, place, build, stamp, label };
