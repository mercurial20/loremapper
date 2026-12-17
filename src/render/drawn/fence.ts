import { hash2 } from '../../core/math';
import { eavesM, isFenceGate, type Building, type FenceKind } from '../../model/buildings';
import type { Pt } from '../../model/drawn/types';
import { lit } from './house';
import type { Ctx, Standing, Window } from './standing';
import type { BuildingPalette } from '../buildingView';

/*
 * Fences as they stand on a drawn map: those laid by hand, each of its own kind, and those that
 * go about gardens and churchyards with the plot itself. A fence is drawn span by span, each where
 * it stands on the sheet, so what is nearer hides it and it hides what is farther.
 */

/** A fence is drawn lower than it is, as the houses' walls are seen from above. */
const LOOK = 0.7;
/** A span between two posts, metres. */
const SPAN_M = 2.4;
/** From so many css pixels to a metre a fence is seen for what it is; before that it is a line. */
export const FENCES_FROM = 4;

const COLOR: Record<FenceKind, string> = { 'fence-rail': '#a98355', 'fence-wattle': '#b08f5c', 'fence-picket': '#efe6cf', 'fence-palisade': '#a5804f', 'fence-stone': '#b9b3a4', 'fence-hedge': '#6f8a4a', 'fence-gate': '#a98355', 'fence-cart': '#875839', 'fence-iron': '#414046' };

/** What a fence is drawn with: pixels to a metre, pixels to a css pixel. */
interface Pen {
  ppm: number;
  u: number;
  style: BuildingPalette;
  rise?: number;
  shadow?: boolean;
}

/** The spans of a straight run of fence, in pixels. */
export function spans(a: Pt, b: Pt, ppm: number): [Pt, Pt][] {
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (SPAN_M * ppm)));
  const at = (k: number): Pt => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
  return Array.from({ length: n }, (_, k): [Pt, Pt] => [at(k), at(k + 1)]);
}

/** One span from a point to another, `tall` metres high and `thick` through; `seed` tells its chances. */
export function drawSpan(ctx: Ctx, kind: FenceKind, a: Pt, b: Pt, tall: number, thick: number, pen: Pen, seed: number) {
  const { ppm, u, style } = pen;
  const up = tall * (pen.rise ?? LOOK) * ppm;
  const ink = Math.max(0.8 * u, 0.06 * ppm);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = style.ink;
  if (kind === 'fence-iron') {
    const count = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (0.32 * pen.ppm)));
    ctx.save();
    ctx.strokeStyle = COLOR[kind];
    ctx.lineWidth = Math.max(0.75 * pen.u, pen.ppm * 0.07);
    ctx.beginPath();
    for (const h of [0.2, 0.78]) {
      ctx.moveTo(a[0], a[1] - up * h);
      ctx.lineTo(b[0], b[1] - up * h);
    }
    for (let i = 0; i <= count; i++) {
      const x = a[0] + (b[0] - a[0]) * i / count;
      const y = a[1] + (b[1] - a[1]) * i / count;
      const h = i === 0 || i === count ? up * 1.15 : up;
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - h);
      ctx.moveTo(x - up * 0.055, y - h * 0.94);
      ctx.lineTo(x, y - h * 1.06);
      ctx.lineTo(x + up * 0.055, y - h * 0.94);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (kind === 'fence-rail') return rails(ctx, a, b, up, pen);
  if (pen.shadow !== false) {
    ctx.fillStyle = 'rgba(46,30,14,.17)';
    quad(ctx, [a, b, [b[0] + up * 0.6, b[1] + up * 0.25], [a[0] + up * 0.6, a[1] + up * 0.25]]);
    ctx.fill();
  }
  ctx.lineWidth = ink;
  if (kind === 'fence-stone') return stones(ctx, a, b, up, thick, pen, seed);
  if (kind === 'fence-wattle') return wattle(ctx, a, b, up, thick, pen);
  if (kind === 'fence-hedge') return hedge(ctx, a, b, up, thick, pen, seed);
  pales(ctx, kind, a, b, up, pen, seed);
}

function quad(ctx: Ctx, pts: Pt[]) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
}

/** Posts and two rails. */
function rails(ctx: Ctx, a: Pt, b: Pt, up: number, { ppm, u, style }: Pen) {
  const line = (w: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    for (const t of [0.45, 0.85]) {
      ctx.moveTo(a[0], a[1] - up * t);
      ctx.lineTo(b[0], b[1] - up * t);
    }
    for (const e of [a, b]) {
      ctx.moveTo(e[0], e[1]);
      ctx.lineTo(e[0], e[1] - up * 1.1);
    }
    ctx.stroke();
  };
  line(Math.max(1.1 * u, 0.15 * ppm), style.ink);
  if (0.1 * ppm > 1.2 * u) line(0.08 * ppm, COLOR['fence-rail']);
}

/** A block as long as the span and as thick as the fence: its sides, the farther ones first, and its top. */
function block(ctx: Ctx, a: Pt, b: Pt, up: number, half: number, side: string, top: string) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const n: Pt = [(-(b[1] - a[1]) / len) * half, ((b[0] - a[0]) / len) * half];
  const foot: Pt[] = [[a[0] - n[0], a[1] - n[1]], [b[0] - n[0], b[1] - n[1]], [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]];
  const faces = foot.map((p, i): [Pt, Pt] => [p, foot[(i + 1) % 4]]).sort((p, q) => p[0][1] + p[1][1] - q[0][1] - q[1][1]);
  ctx.fillStyle = side;
  for (const [p, q] of faces) {
    quad(ctx, [p, q, [q[0], q[1] - up], [p[0], p[1] - up]]);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = top;
  quad(ctx, foot.map((p): Pt => [p[0], p[1] - up]));
  ctx.fill();
  ctx.stroke();
}

/** A low wall of stones laid dry. */
function stones(ctx: Ctx, a: Pt, b: Pt, up: number, thick: number, { ppm, u, style }: Pen, seed: number) {
  block(ctx, a, b, up, Math.max(0.6 * u, (thick / 2) * ppm), style.walls.shade, style.walls.light);
  if (up < 9 * u) return;
  // (the joints between the stones of its near side, a course over another)
  const at = (t: number, h: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + (thick / 2) * ppm * 0.5 - up * h];
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = Math.max(0.6 * u, 0.035 * ppm);
  ctx.beginPath();
  for (const [row, h] of [0.36, 0.7].entries()) {
    ctx.moveTo(...at(0, h));
    ctx.lineTo(...at(1, h));
    for (let k = 0; k < 4; k++) {
      const t = (k + 0.25 + 0.5 * hash2(seed + k, row)) / 4;
      ctx.moveTo(...at(t, h));
      ctx.lineTo(...at(t, h - 0.34));
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** A hurdle of withies woven about stakes. */
function wattle(ctx: Ctx, a: Pt, b: Pt, up: number, thick: number, { ppm, u, style }: Pen) {
  block(ctx, a, b, up * 0.9, Math.max(0.5 * u, (thick / 4) * ppm), lit(COLOR['fence-wattle'], 0.95), lit(COLOR['fence-wattle'], 1.15));
  const at = (t: number, h: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - up * h];
  const near = up > 8 * u;
  ctx.lineWidth = Math.max(0.6 * u, 0.04 * ppm);
  if (near) {
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (const [row, h] of [0.18, 0.36, 0.54, 0.72].entries())
      for (let k = 0; k < 6; k++) {
        const bend = ((k + row) % 2 ? 1 : -1) * 0.07;
        ctx.moveTo(...at(k / 6, h));
        ctx.quadraticCurveTo(...at((k + 0.5) / 6, h + bend), ...at((k + 1) / 6, h));
      }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = style.ink;
  ctx.lineWidth = Math.max(u, 0.09 * ppm);
  ctx.beginPath();
  for (const t of near ? [0, 1 / 3, 2 / 3, 1] : [0, 1]) {
    ctx.moveTo(...at(t, 0));
    ctx.lineTo(...at(t, 1.08));
  }
  ctx.stroke();
}

/** Pales nailed to a rail, or logs side by side: each with its pointed head. */
function pales(ctx: Ctx, kind: FenceKind, a: Pt, b: Pt, up: number, { ppm, u, style }: Pen, seed: number) {
  const logs = kind === 'fence-palisade';
  const lenM = Math.hypot(b[0] - a[0], b[1] - a[1]) / ppm;
  // (never so close that they run together on the screen)
  const each = Math.max(logs ? 0.42 : 0.32, (3.4 * u) / ppm);
  const n = Math.max(1, Math.round(lenM / each));
  const half = Math.max(0.7 * u, (logs ? 0.2 : 0.095) * ppm);
  ctx.strokeStyle = style.ink;
  if (!logs) {
    ctx.lineWidth = Math.max(u, 0.09 * ppm);
    ctx.beginPath();
    for (const t of [0.35, 0.72]) {
      ctx.moveTo(a[0], a[1] - up * t);
      ctx.lineTo(b[0], b[1] - up * t);
    }
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(0.6 * u, (logs ? 0.05 : 0.035) * ppm);
  // (the farther first)
  const order = Array.from({ length: n }, (_, k) => k);
  if (a[1] > b[1]) order.reverse();
  for (const k of order) {
    const t = (k + 0.5) / n;
    const x = a[0] + (b[0] - a[0]) * t;
    const y = a[1] + (b[1] - a[1]) * t;
    const high = up * (logs ? 0.92 + 0.16 * hash2(seed, k) : 1);
    const point = half * (logs ? 1.3 : 1.1);
    quad(ctx, [[x - half, y], [x - half, y - high + point], [x, y - high - point * 0.2], [x + half, y - high + point], [x + half, y]]);
    ctx.fillStyle = lit(COLOR[kind], 0.94 + 0.14 * hash2(k, seed));
    ctx.fill();
    ctx.stroke();
  }
}

/** A clipped hedge: one bush into the next, their tops in the light. */
function hedge(ctx: Ctx, a: Pt, b: Pt, up: number, thick: number, { ppm, u, style }: Pen, seed: number) {
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (0.8 * ppm)));
  const r = Math.max(1.2 * u, (thick / 2) * ppm);
  const bush = (grow: number, color: string, lift: number, aside: number) => {
    ctx.fillStyle = color;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = a[0] + (b[0] - a[0]) * t + aside;
      const y = a[1] + (b[1] - a[1]) * t;
      const rx = r * (0.95 + 0.2 * hash2(seed, k)) * grow;
      const top = up * (0.94 + 0.12 * hash2(k, seed)) * lift;
      ctx.beginPath();
      ctx.ellipse(x, y - top / 2, rx, Math.max(rx * 0.7, (top / 2) * grow + r * 0.2), 0, 0, 2 * Math.PI);
      ctx.fill();
    }
  };
  bush(1 + (1.6 * ctx.lineWidth) / r, style.ink, 1, 0);
  bush(1, lit(COLOR['fence-hedge'], 0.88), 1, 0);
  if (up > 5 * u) bush(0.62, lit(COLOR['fence-hedge'], 1.1), 1.34, -r * 0.18);
}

/** How far a gate's leaves stand open, radians. */
const AJAR = 0.6;
/** A gate: two leaves, each two bars and a brace, ajar between their posts. */
function gate(ctx: Ctx, a: Pt, b: Pt, tall: number, pen: Pen, cart: boolean) {
  const { ppm, u, style } = pen;
  const up = tall * (pen.rise ?? LOOK) * ppm;
  const [x, y] = [b[0] - a[0], b[1] - a[1]];
  ctx.lineCap = 'round';
  const trace = (post: number, leaf: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = leaf;
    ctx.beginPath();
    for (const side of [1, -1]) {
      const from = side > 0 ? a : b;
      const [c, n] = [Math.cos(AJAR) * 0.47 * side, Math.sin(AJAR) * 0.47];
      const to: Pt = [from[0] + x * c - y * n, from[1] + y * c + x * n];
      if (cart) {
        ctx.fillStyle = COLOR['fence-cart'];
        const boards = new Path2D();
        boards.moveTo(from[0], from[1] - up);
        boards.lineTo(to[0], to[1] - up * 0.9);
        boards.lineTo(to[0], to[1] - up * 0.08);
        boards.lineTo(from[0], from[1] - up * 0.08);
        ctx.fill(boards);
      }
      for (const h of [0.2, 0.8]) {
        ctx.moveTo(from[0], from[1] - up * h);
        ctx.lineTo(to[0], to[1] - up * h);
      }
      ctx.moveTo(from[0], from[1] - up * 0.2);
      ctx.lineTo(to[0], to[1] - up * 0.8);
      ctx.moveTo(to[0], to[1] - up * 0.12);
      ctx.lineTo(to[0], to[1] - up * 0.88);
    }
    ctx.stroke();
    ctx.lineWidth = post;
    ctx.beginPath();
    for (const p of [a, b]) {
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(p[0], p[1] - up * 1.25);
    }
    ctx.stroke();
  };
  trace(Math.max(2 * u, 0.32 * ppm), Math.max(1.1 * u, 0.16 * ppm), style.ink);
  if (0.1 * ppm > 1.2 * u) trace(0.22 * ppm, 0.09 * ppm, lit(COLOR['fence-gate'], 1.06));
}

/** The two ends of a length of fence on the picture. */
function ends(b: Building, x0: number, y0: number, ppm: number): [Pt, Pt] {
  const c = (Math.cos(b.rot) * b.w) / 2;
  const n = (Math.sin(b.rot) * b.w) / 2;
  return [[(b.x - c - x0) * ppm, (b.y - n - y0) * ppm], [(b.x + c - x0) * ppm, (b.y + n - y0) * ppm]];
}

const seedOf = (id: string) => {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return h & 0xffff;
};

/** A length of fence from afar: a line of its own colour. */
function thread(ctx: Ctx, b: Building, a: Pt, z: Pt, { ppm, u, style }: Pen) {
  ctx.lineCap = 'round';
  for (const pen of [true, false]) {
    ctx.strokeStyle = pen ? style.ink : COLOR[b.kind as FenceKind];
    ctx.globalAlpha = pen ? 0.7 : 1;
    ctx.lineWidth = Math.max((pen ? 1.5 : 0.7) * u, b.d * ppm + (pen ? 0.9 * u : 0));
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...z);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** A length of fence laid by hand, put among what stands on the sheet. */
export function standFence(ctx: Ctx, b: Building, win: Window, style: BuildingPalette, standing: Standing[]) {
  const ppm = 1 / win.mpp;
  const pen: Pen = { ppm, u: win.u, style };
  const [a, z] = ends(b, win.x0, win.y0, ppm);
  if (ppm < FENCES_FROM * win.u) {
    standing.push({ y: Math.min(a[1], z[1]), draw: () => thread(ctx, b, a, z, pen) });
    return;
  }
  if (isFenceGate(b)) {
    standing.push({ y: Math.max(a[1], z[1]), draw: () => gate(ctx, a, z, eavesM(b), pen, b.kind === 'fence-cart') });
    return;
  }
  const seed = seedOf(b.id);
  const off = (eavesM(b) + b.d) * ppm + 4;
  spans(a, z, ppm).forEach(([p, q], k) => {
    if (Math.max(p[0], q[0]) < -off || Math.min(p[0], q[0]) > win.w + off || Math.max(p[1], q[1]) < -off || Math.min(p[1], q[1]) > win.h + off) return;
    standing.push({ y: Math.max(p[1], q[1]), draw: () => drawSpan(ctx, b.kind as FenceKind, p, q, eavesM(b), b.d, pen, seed + k * 17) });
  });
}

/** A length of fence drawn at once: the one about to be laid. */
export function drawFence(ctx: Ctx, b: Building, view: Pen & { x0: number; y0: number }) {
  const [a, z] = ends(b, view.x0, view.y0, view.ppm);
  if (view.ppm < FENCES_FROM * view.u) return thread(ctx, b, a, z, view);
  if (isFenceGate(b)) return gate(ctx, a, z, eavesM(b), view, b.kind === 'fence-cart');
  const seed = seedOf(b.id);
  const all = spans(a, z, view.ppm);
  if (a[1] > z[1]) all.reverse();
  all.forEach(([p, q], k) => drawSpan(ctx, b.kind as FenceKind, p, q, eavesM(b), b.d, view, seed + k * 17));
}
