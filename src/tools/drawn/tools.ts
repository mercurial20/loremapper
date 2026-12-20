import { hash2, uid } from '../../core/math';
import { withThing } from '../../editor/drawn/edit';
import { session } from '../../editor/drawn/session';
import { addOutline, askPlace, keepPlan, PLACE_LEAST_M, PLACE_MOST_M, planSketch, tryAt } from '../../editor/drawn/settle';
import { t } from '../../i18n';
import { say } from '../../i18n/drawn';
import { NO_FOG } from '../../model/drawn/fog';
import { landformOf, withLandforms } from '../../model/drawn/landforms';
import { isLocked } from '../../model/drawn/layers';
import type { DrawnDoc, DrawnLabel, DrawnLayer, DrawnLine, Pt, Stamp } from '../../model/drawn/types';
import { useDrawn, type DrawnTool } from '../../store/drawn';
import { sizeLimits, sizeNow, type HandSize } from '../../store/drawnSizes';
import { border, river, road, route, slope } from './lineTool';
import { build } from './build';
import { select } from './selectTool';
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

const fog = brush(() => say('Fog of war'), (d, id, pts, r, a) => {
  const { hand } = S();
  const was = d.fog ?? NO_FOG;
  return {
    ...d,
    fog: { ...was, strokes: last(was.strokes, { id, hide: hand.fogHide !== (a.shift || a.alt), r, pts, dense: hand.fogDense, soft: hand.fogSoft }) },
    // (what is being done is to be seen)
    view: d.view.fog ? d.view : { ...d.view, fog: true },
  };
});

/** What the Eraser takes, as a world's does (tools/brushTool.ts): painted biomes, drawings, the points of rivers, of roads and borders, and names; nothing locked or hidden, nor on a locked layer, nor a settlement's streets. */
const erase = brush(() => say('Eraser'), (d, id, pts, r, a) => {
  const { hand } = S();
  let out = d;
  if (hand.eraseBiomes && !isLocked(d, 'biomes') && d.cover.length) out = { ...out, cover: last(d.cover, { id, biome: null, r, pts, density: 1 }) };
  const [px, py] = pts[pts.length - 2] ?? [a.x, a.y];
  const way = between({ ...a, x: px, y: py }, a, r * 0.5);
  const under = (x: number, y: number) => way.some((q) => Math.hypot(x - q.x, y - q.y) < r);
  if (hand.eraseStamps) {
    const gone = Object.values(d.stamps).filter((s) => !s.locked && under(s.x, s.y - s.size * 0.25));
    if (gone.length) {
      const stamps = { ...d.stamps };
      for (const s of gone) delete stamps[s.id];
      out = { ...out, stamps };
    }
  }
  // (rivers by one switch, roads, routes and borders by another; the points under the brush go, and a line left with fewer than two goes with them)
  const ofLines = (l: DrawnLine) =>
    !l.locked && !l.hidden && !l.place && (l.kind === 'river' ? hand.eraseRivers && !isLocked(d, 'rivers') : (l.kind === 'road' || l.kind === 'route' ? !isLocked(d, 'roads') : l.kind === 'border') && hand.eraseRoads);
  const touched = Object.values(out.lines).filter((l) => ofLines(l) && l.pts.some(([x, y]) => under(x, y)));
  if (touched.length) {
    const lines = { ...out.lines };
    for (const l of touched) {
      const keep = l.pts.filter(([x, y]) => !under(x, y));
      if (keep.length < 2) delete lines[l.id];
      else lines[l.id] = { ...l, pts: keep };
    }
    out = { ...out, lines };
  }
  if (hand.eraseLabels) {
    const gone = Object.values(out.labels).filter((l) => !l.locked && !l.hidden && under(l.x, l.y));
    if (gone.length) {
      const labels = { ...out.labels };
      for (const l of gone) delete labels[l.id];
      out = { ...out, labels };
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
        if ((d.kind !== 'planet' && (x < 0 || x > d.w)) || y < 0 || y > d.h) continue;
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
    // (a crater is dug into the ground and is no picture on it)
    const form = landformOf(v);
    S().live((d) => (form ? withLandforms(d, [form]) : withThing(d, 'stamp', v)));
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

/** As on a world's map: clicks lay a line, its lengths written along it; Enter or a double click ends it, and it stays until the next click. */
const measure: Tool = {
  // (a distance is measured by taps: a finger dragged moves the map)
  holds: () => false,
  down(a) {
    useDrawn.setState((s) => {
      const had = s.measureDone ? [] : (s.measure ?? []);
      // (the second click of a double click is the same point)
      const last = had[had.length - 1];
      if (last && Math.hypot(last[0] - a.x, last[1] - a.y) < CLICK_PX * mpp()) return s;
      return { measure: [...had, [a.x, a.y]], measureDone: false };
    });
  },
  twice() {
    useDrawn.setState({ measureDone: true });
  },
  finish() {
    useDrawn.setState({ measureDone: true });
  },
};

export const DRAWN_TOOLS: Record<DrawnTool, Tool> = { select, pan, erase, measure, land: ground('land'), water: ground('water'), lake: ground('water'), mountains, slope, river, biome, road, route, border, place, build, stamp, label, fog };

const SIZED: Partial<Record<DrawnTool, HandSize>> = { land: 'brushM', water: 'brushM', biome: 'brushM', fog: 'brushM', erase: 'brushM', mountains: 'brushM', stamp: 'stampM', label: 'labelM', slope: 'slopeM' };
/** Makes the hand `k` times as large, as far as the view allows. False: the tool has no size. */
export function resizeHand(k: number): boolean {
  const s = S();
  const key = SIZED[s.tool];
  if (!key) return false;
  const [least, most] = sizeLimits(s, key);
  s.setHand({ [key]: Math.min(most, Math.max(least, sizeNow(s, key) * k)) });
  return true;
}

/** The layer each tool draws on, which may be locked against it. */
const LAYER_OF: Partial<Record<DrawnTool, DrawnLayer>> = { land: 'ground', water: 'ground', lake: 'ground', river: 'rivers', biome: 'biomes', road: 'roads', route: 'roads', fog: 'fog' };

/** A tool whose layer is locked: a click tells so, as on a world's map, and nothing is drawn. */
const lockedOut: Tool = {
  down() {
    const fog = S().tool === 'fog';
    S().notify(fog ? t('The Fog layer is locked: unlock it to cover things with fog') : t('That layer is locked — unlock it in the Layers panel'), 'error');
  },
};

/** The tool that has the pointer: while a settlement is generated it is for that alone. */
export const toolNow = (): Tool => {
  const { tool, sites, trial, sketch, doc } = S();
  if (tool === 'select' && (sites || trial || sketch)) return settle;
  const layer = LAYER_OF[tool];
  return doc && layer && isLocked(doc, layer) ? lockedOut : DRAWN_TOOLS[tool];
};
