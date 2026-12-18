import { track } from '../../analytics';
import { simplifyPath, uid } from '../../core/math';
import { pickAll, withThing } from '../../editor/drawn/edit';
import { layRiver, riverMagnet } from '../../editor/drawn/riverDraw';
import { catchRoad, caughtEnds } from '../../editor/drawn/roadSnap';
import { say } from '../../i18n/drawn';
import { squared } from '../../model/drawn/crossings';
import { wayOf } from '../../model/drawn/lines';
import { FLAT } from '../../model/drawn/places';
import { partStrips } from '../../model/fieldRoads';
import type { DrawnDoc, DrawnLine, Pt } from '../../model/drawn/types';
import { useDrawn } from '../../store/drawn';
import { sizeNow } from '../../store/drawnSizes';
import { snaps } from '../reach';
import type { At, Tool } from './tool';
import { useEditor } from '../../store/editorStore';

/*
 * A river, a road, a route, a border, a slope: drawn with one sweep, or laid point by point with clicks and
 * ended with a double click or Enter. While it is laid, what its end would be drawn to is marked;
 * laid, it is the one that is picked, as a line on a world's map is.
 */

const S = useDrawn.getState;
const mpp = () => S().mpp;

interface Kind {
  /** What a line's end at a point would be drawn to. */
  magnet?: (x: number, y: number) => Pt | null;
  /** Whether lines of this kind are drawn to things at all. */
  snap?: () => boolean;
  /** The points put down by clicks are drawn to things too, not the ends alone. */
  everyPoint?: boolean;
  /** One that comes back to its beginning is closed. */
  rings?: boolean;
  /** Puts the line on the map. `free`: just where it was drawn. */
  lay: (pts: Pt[], o: { closed: boolean; free: boolean }) => void;
}

function lineTool(kind: Kind): Tool {
  const draws = (alt: boolean) => !!kind.magnet && snaps(kind.snap?.() ?? true, alt);
  /** Marks what the end would be drawn to. */
  const feel = (a: At) => {
    if (!kind.magnet) return;
    const magnet = draws(a.alt) ? kind.magnet(a.x, a.y) : null;
    if (magnet || S().magnet) S().set({ magnet });
  };
  let free = false;
  let from: At | null = null;
  let sweep = false;
  const end = () => {
    let pts = S().line ?? [];
    S().set({ line: null, magnet: null });
    if (pts.length < 2) return;
    const m = mpp();
    pts = simplifyPath(pts, 1.6 * m) as Pt[];
    const a = pts[0];
    const b = pts[pts.length - 1];
    const closed = !!kind.rings && pts.length > 3 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 16 * m;
    if (closed) pts = pts.slice(0, -1);
    // (the second click of a double click is no point more)
    if (pts.length < 2 || (pts.length === 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 3 * m)) return;
    kind.lay(pts, { closed, free });
  };
  return {
    down(a) {
      from = a;
      sweep = false;
      free = !draws(a.alt);
      const had = S().line;
      if (had && kind.rings && had.length > 2) {
        const [x, y] = had[0];
        if (Math.hypot(a.x - x, a.y - y) < 12 * mpp()) {
          S().set({ line: [...had, [x, y]] });
          from = null;
          return end();
        }
      }
      const at = (kind.everyPoint && !free && kind.magnet?.(a.x, a.y)) || [a.x, a.y];
      S().set({ line: [...(had ?? []), at as Pt], pick: null, group: null });
    },
    drag(a) {
      if (!from) return;
      feel(a);
      free = !draws(a.alt);
      if (!sweep && Math.hypot(a.sx - from.sx, a.sy - from.sy) < 7) return;
      sweep = true;
      const had = S().line ?? [];
      const l = had[had.length - 1];
      if (!l || Math.hypot(a.x - l[0], a.y - l[1]) > 2.5 * mpp()) S().set({ line: [...had, [a.x, a.y]] });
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

/** The field strips a road is led over are parted for it, as on a world's map (model/fieldRoads.ts). */
function fieldsParted(d: DrawnDoc, l: DrawnLine): DrawnDoc {
  let places = d.places;
  for (const p of Object.values(d.places)) {
    const strips = p.plots.filter((q) => q.use === 'strip');
    const runs = strips.length ? wayOf(l, { x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h }, 3) : null;
    if (!runs) continue;
    const parted = partStrips(strips, runs.map((r) => ({ id: l.id, pts: r.pts, halfM: l.width / 2 })), FLAT, () => uid('plot-'));
    if (parted.size) places = { ...places, [p.id]: { ...p, plots: p.plots.flatMap((q) => parted.get(q.id) ?? [q]) } };
  }
  return places === d.places ? d : { ...d, places };
}

/** Puts one line on the map and picks it; `also`: what else the same step does. */
function put(step: string, l: Omit<DrawnLine, 'id'>, also: (d: DrawnDoc, l: DrawnLine) => DrawnDoc = (d) => d) {
  const v: DrawnLine = { id: uid('l-'), ...l };
  S().apply(step, (d) => also(withThing(d, 'line', v), v));
  pickAll([{ kind: 'line', id: v.id }]);
}

export const river = lineTool({ magnet: riverMagnet, lay: (pts, { free }) => layRiver(pts, free) });

export const road = lineTool({
  magnet: (x, y) => catchRoad(x, y)?.at ?? null,
  snap: () => useEditor.getState().snap.roads,
  everyPoint: true,
  lay(raw, { free }) {
    const { roadM, roadWind, roadRank, roadInherit, roadStraight } = S().hand;
    const on = free ? undefined : catchRoad(...raw[0])?.road;
    const like = roadInherit && on ? S().doc!.lines[on] : undefined;
    const width = like?.width ?? roadM;
    const rank = like ? like.rank : roadRank === 'road' ? undefined : roadRank;
    // (no bend of it is sharper than its breadth can take)
    const pts = simplifyPath(raw, Math.max(1.6 * mpp(), width * 0.3)) as Pt[];
    const road: Omit<DrawnLine, 'id'> = { kind: 'road', pts: free ? pts : squared(S().doc!, caughtEnds(pts), width), width, wind: roadStraight ? 0 : roadWind, ...(roadStraight ? { sharp: true } : {}), ...(rank ? { rank } : {}), ...(like?.paved ? { paved: true } : {}) };
    const end = !free && !!catchRoad(...raw[raw.length - 1])?.road;
    track('road_drawn', { snap: on ? (end ? 'both' : 'start') : end ? 'end' : 'none', kind: like ? 'as_joined' : 'own', lay: roadStraight ? 'straight' : 'curve' });
    put(say('Road'), road, fieldsParted);
  },
});

export const slope = lineTool({
  rings: true,
  lay(pts, { closed }) {
    put(say('Slope'), { kind: 'slope', pts, width: sizeNow(S(), 'slopeM'), wind: 0.15, ...(closed ? { closed } : {}), ...(S().hand.slopeBoth ? { both: true } : {}) });
  },
});

export const route = lineTool({ lay: (pts) => put(say('Route'), { kind: 'route', pts, width: 0, wind: S().hand.roadWind, color: S().hand.routeColor }) });

export const border = lineTool({
  rings: true,
  lay(pts, { closed }) {
    const { borderColor, borderDash, borderFill } = S().hand;
    put(say('Border'), { kind: 'border', pts, width: S().doc!.w / 350, wind: 0.25, closed, color: borderColor, ...(borderDash === 'mixed' ? {} : { dash: borderDash }), ...(closed ? { fill: borderFill } : {}) });
  },
});
