import { riverHalf } from '../../model/drawn/fields';
import { pointOn, wayOf } from '../../model/drawn/lines';
import type { DrawnLine, Pt } from '../../model/drawn/types';
import type { CrossingKind, Society } from './society';

export const distance = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const between = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
interface Reach {
  a: Pt;
  b: Pt;
  start: number;
  end: number;
  river: DrawnLine;
}

export interface Cut {
  at: Pt;
  width: number;
  angle: number;
  normal: Pt;
  river: DrawnLine;
}

/** Index the painted courses once, at the scale of the journey planner.
 * Where a crossing actually gets built, locate both banks at walking scale. */
export class Channels {
  private bins = new Map<number, Reach[]>();
  private side: number;

  constructor(lines: DrawnLine[], w: number, h: number, step: number) {
    this.side = step;
    for (const river of lines) {
      if (river.kind !== 'river') continue;
      for (const { pts, t } of wayOf(river, { x0: 0, y0: 0, x1: w, y1: h }, step * 0.16) ?? []) {
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1];
          const key = this.key(a);
          const bin = this.bins.get(key) ?? [];
          bin.push({ a: pointOn(river, t[i - 1], 0.5), b: pointOn(river, t[i], 0.5), start: t[i - 1], end: t[i], river });
          this.bins.set(key, bin);
        }
      }
    }
  }

  private key(p: Pt) {
    return Math.floor(p[1] / this.side) * 65536 + Math.floor(p[0] / this.side);
  }

  private around(p: Pt, radius: number, visit: (reach: Reach) => void) {
    const key = this.key(p);
    const n = Math.ceil(radius / this.side + 0.17);
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const bin = this.bins.get(key + j * 65536 + i);
      if (bin) for (const r of bin) visit(r);
    }
  }

  near(p: Pt, radius: number) {
    let best = Infinity;
    let width = 0;
    this.around(p, radius, ({ a, b, start, end, river }) => {
      const x = b[0] - a[0], y = b[1] - a[1];
      const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1)));
      const half = riverHalf(river, start + (end - start) * u);
      const d = Math.hypot(a[0] + x * u - p[0], a[1] + y * u - p[1]) - half;
      if (d < best) { best = d; width = half * 2; }
    });
    return { distance: best, width };
  }

  cuts(a: Pt, b: Pt, refine = false): Cut[] {
    const cuts: Cut[] = [];
    const x = b[0] - a[0], y = b[1] - a[1];
    const len = Math.hypot(x, y);
    // Refine only the reaches whose envelope touches the proposed road.
    // Use the same intersections in the price search and the finished drawing.
    const test = (r: Reach, depth: number) => {
      const dx = r.b[0] - r.a[0], dy = r.b[1] - r.a[1];
      const rx = r.a[0] - a[0], ry = r.a[1] - a[1];
      const wide = Math.abs(dx) + Math.abs(dy);
      if (refine && depth < 16 && wide > Math.max(1, r.river.width * 0.14)) {
        const pad = Math.min(wide * 0.5, r.river.width * 2 + wide * 0.07);
        if (Math.min(rx, rx + dx) > Math.max(0, x) + pad || Math.max(rx, rx + dx) < Math.min(0, x) - pad ||
            Math.min(ry, ry + dy) > Math.max(0, y) + pad || Math.max(ry, ry + dy) < Math.min(0, y) - pad) return;
        const side = x * ry - y * rx;
        const other = side + x * dy - y * dx;
        if (Math.min(side, other) > pad * len || Math.max(side, other) < -pad * len) return;
        const t = (r.start + r.end) / 2;
        const mid = pointOn(r.river, t, 0.5);
        test({ a: r.a, b: mid, start: r.start, end: t, river: r.river }, depth + 1);
        test({ a: mid, b: r.b, start: t, end: r.end, river: r.river }, depth + 1);
        return;
      }
      const den = x * dy - y * dx;
      if (!den) return;
      const u = (rx * dy - ry * dx) / den;
      const v = (rx * y - ry * x) / den;
      if (u <= 0 || u >= 1 || v < 0 || v >= 1) return;
      const t = r.start + (r.end - r.start) * v;
      const width = riverHalf(r.river, t) * 2;
      const at = refine ? pointOn(r.river, t, 0.5) : between(a, b, u);
      const dir = Math.sign(den) / (distance(r.a, r.b) || 1);
      const normal: Pt = [dy * dir, -dx * dir];
      cuts.push({ at, width, river: r.river, normal, angle: Math.abs(x * normal[0] + y * normal[1]) / len });
    };
    this.around(between(a, b, 0.5), len / 2, (r) => test(r, 0));
    return cuts.sort((c, d) => distance(a, c.at) - distance(a, d.at));
  }
}

export interface Passage {
  kind: CrossingKind;
  /** Cost expressed in metres of easy road. */
  cost: number;
}

/** Costs compare a detour, waiting for a boat and paying for a permanent deck.
 * The deck limit refers to the whole channel, not a single pier span. */
export function passage(s: Society, c: Cut, slope: number, trunk: boolean): Passage | undefined {
  const w = c.width;
  if (c.angle < 0.38 || slope > 0.75) return;
  const choices: Passage[] = [];
  const shallow = c.river.seasonal || w < 4;
  if (shallow && w < 14 && slope < 0.22) choices.push({ kind: 'ford', cost: 140 + 45 * w });
  const capacity = s.era === 'modern' ? 650 : s.era === 'industrial' ? 280 : s.era === 'imperial' ? 140 : 85;
  const limit = Math.max(8, capacity * (0.25 + s.bridges) * (trunk ? 1 : 0.38));
  if (s.bridges > 0 && w <= limit) {
    const kind = slope > 0.24 ? 'suspension' : w < 17 ? 'timber' : s.era === 'pastoral' || s.era === 'early' ? 'pontoon' : w > 160 ? 'monumental' : 'stone';
    const cost = (220 + 27 * w + 0.9 * w ** 2) * (1 + slope) / ((s.bridges + 0.18) * (trunk ? 1.6 : 0.68));
    choices.push({ kind, cost: s.era === 'modern' ? cost * 0.15 : cost });
  }
  if (s.ferries > 0 && w > 3 && slope < 0.27) choices.push({ kind: w < 25 ? 'boat' : 'ferry', cost: (3200 + w * 10) / s.ferries });
  return choices.sort((a, b) => a.cost - b.cost)[0];
}
