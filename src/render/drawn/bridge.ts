import type { CrossingKind } from '../../model/drawn/settlement';
import type { Bridge } from '../../model/drawn/bridges';
import type { Run } from '../../model/drawn/lines';
import type { Pt } from '../../model/drawn/types';
import { lit } from './house';
import type { Ctx } from './standing';
import type { DrawnStyle } from './styles';

/*
 * A bridge from above: its shadow on the water, its piers showing on either side, the deck, and a
 * parapet along each edge. A broad or a paved road has a bridge of stone, another one of planks.
 * All of it is set out in metres from the bridge's own beginning.
 */

export interface BridgeView {
  px: (x: number) => number;
  py: (y: number) => number;
  /** Pixels to a metre, and to a css pixel. */
  ppm: number;
  u: number;
  style: DrawnStyle;
}

/** A road without the stretches that its bridges are in the stead of. */
export function offBridges(runs: Run[], bridges: Bridge[]): Run[] {
  if (!bridges.length) return runs;
  const out: Run[] = [];
  for (const r of runs) {
    let now: Run | null = null;
    r.pts.forEach((p, i) => {
      if (bridges.some((b) => r.t[i] > b.from && r.t[i] < b.to)) {
        now = null;
        return;
      }
      if (!now) out.push((now = { pts: [], t: [] }));
      now.pts.push(p);
      now.t.push(r.t[i]);
    });
  }
  return out;
}

/** The points beside a line, `aside` metres from it: its corners mitred. */
function edge(deck: Pt[], aside: number): Pt[] {
  return deck.map((p, i) => {
    const way = (a: Pt, b: Pt): Pt => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const d0 = way(deck[Math.max(0, i - 1)], deck[Math.max(1, i)]);
    const d1 = way(deck[Math.min(deck.length - 2, i)], deck[Math.min(deck.length - 1, i + 1)]);
    const m = way([0, 0], [d0[0] + d1[0], d0[1] + d1[1]]);
    const k = aside / Math.max(0.5, m[0] * d1[0] + m[1] * d1[1]);
    return [p[0] - m[1] * k, p[1] + m[0] * k];
  });
}

export function drawBridge(ctx: Ctx, b: Bridge, paved: boolean, { px, py, ppm, u, style }: BridgeView, crossing?: CrossingKind) {
  const stone = crossing ? crossing === 'stone' || crossing === 'monumental' : paved || b.half >= 2.4;
  const half = b.half * 1.12 + 0.25;
  const rail = Math.max(0.35, b.half * 0.13);
  const path = (pts: Pt[], close = false) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
    if (close) ctx.closePath();
  };
  const band = (aside: number, from = -aside): Pt[] => [...edge(b.deck, aside), ...edge(b.deck, from).reverse()];
  const stations = (gap: number, f: (x: number, y: number, dx: number, dy: number) => void, ends = false) => {
    for (let i = 1; i < b.deck.length; i++) {
      const [ax, ay] = b.deck[i - 1];
      const l = Math.hypot(b.deck[i][0] - ax, b.deck[i][1] - ay);
      const [dx, dy] = [(b.deck[i][0] - ax) / l, (b.deck[i][1] - ay) / l];
      const n = Math.max(1, Math.round(l / gap));
      for (let k = ends ? 0 : 1; k < n + (ends ? 1 : 0); k++) f(ax + (dx * l * k) / n, ay + (dy * l * k) / n, dx, dy);
    }
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  const light = stone ? style.walls.light : lit(style.roofs.shingle[0], 1.28);
  const dark = stone ? style.walls.shade : lit(style.roofs.shingle[0], 0.9);

  // its shadow on the water, away from the light
  const low = 1.6 * ppm;
  if (low > 0.8 * u) {
    ctx.save();
    ctx.translate(low * 0.8, low);
    path(band(half), true);
    ctx.fillStyle = style.ink;
    ctx.globalAlpha = 0.2;
    ctx.fill();
    ctx.restore();
  }
  ctx.strokeStyle = style.ink;
  // the piers: a pointed foot of stone, or a pair of posts
  if (crossing === 'pontoon') {
    ctx.lineWidth = Math.max(0.7 * u, 0.12 * ppm);
    ctx.fillStyle = dark;
    stations(3.5, (x, y, dx, dy) => {
      const float = (a: number, s: number): Pt => [x + dx * a - dy * s, y + dy * a + dx * s];
      const end = half + 1.2;
      path([float(-0.8, half), float(0, end), float(0.8, half), float(0.8, -half), float(0, -end), float(-0.8, -half)], true);
      ctx.fill();
      ctx.stroke();
    });
  } else if (crossing !== 'suspension' && ppm > 0.9 * u) {
    ctx.lineWidth = Math.min(1.1 * u, 0.12 * ppm + 0.5 * u);
    ctx.fillStyle = dark;
    stations(stone ? Math.max(7, half * 2.6) : Math.max(4, half * 2.2), (x, y, dx, dy) => {
      const w = stone ? 1.3 : 0.35;
      const out = half + (stone ? 1.5 : 0.5);
      for (const s of [-1, 1]) {
        const p = (along: number, aside: number): Pt => [x + dx * along - dy * aside * s, y + dy * along + dx * aside * s];
        path(stone ? [p(-w, half * 0.6), p(-w, half + 0.2), p(0, out), p(w, half + 0.2), p(w, half * 0.6)] : [p(-w, half * 0.6), p(-w, out), p(w, out), p(w, half * 0.6)], true);
        ctx.fill();
        ctx.stroke();
      }
    });
  }
  // the deck
  path(band(half), true);
  ctx.fillStyle = light;
  ctx.fill();
  // (its planks, or the courses of its paving, once they are far enough apart to be told)
  const apart = stone ? 1.6 : 0.45;
  const seen = Math.min(1, (apart * ppm) / u / 3 - 0.7);
  if (seen > 0) {
    ctx.globalAlpha = seen * (stone ? 0.22 : 0.4);
    ctx.lineWidth = 0.8 * u;
    ctx.beginPath();
    stations(apart, (x, y, dx, dy) => {
      ctx.moveTo(px(x - dy * half), py(y + dx * half));
      ctx.lineTo(px(x + dy * half), py(y - dx * half));
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // its parapets, and the pen about them
  const line = Math.min(1.3 * u, 0.35 * u + 0.14 * ppm);
  ctx.lineWidth = line;
  if (rail * ppm > 1.4 * u) {
    for (const s of [-1, 1]) {
      path(band(s * half, s * (half - rail)), true);
      ctx.fillStyle = stone ? lit(style.walls.light, 1.1) : dark;
      ctx.fill();
      ctx.stroke();
    }
    // (a post at each end, and along the rail of a wooden one)
    const post = rail * (stone ? 1.5 : 0.8);
    const set = (x: number, y: number, dx: number, dy: number) => {
      for (const s of [-1, 1]) {
        const p = (a: number, c: number): Pt => [x + dx * a - dy * s * (half - rail / 2 + c), y + dy * a + dx * s * (half - rail / 2 + c)];
        path([p(-post, -post), p(post, -post), p(post, post), p(-post, post)], true);
        ctx.fillStyle = stone ? style.walls.light : lit(dark, 0.85);
        ctx.fill();
        ctx.stroke();
      }
    };
    if (stone) {
      const n = b.deck.length;
      for (const [p, q] of [[b.deck[0], b.deck[1]], [b.deck[n - 1], b.deck[n - 2]]]) {
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        set(p[0] + ((q[0] - p[0]) / l) * post, p[1] + ((q[1] - p[1]) / l) * post, (q[0] - p[0]) / l, (q[1] - p[1]) / l);
      }
    } else if (rail * ppm > 2.2 * u) stations(2.4, set, true);
  } else
    for (const s of [-1, 1]) {
      path(edge(b.deck, s * half));
      ctx.stroke();
    }
}
