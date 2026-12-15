import { hash2 } from '../../core/math';
import { isWall, kindOf, type Building } from '../../model/buildings';
import type { Plot, PlotUse } from '../../model/plots';
import type { Box, DrawnPlace, Pt } from '../../model/drawn/types';
import type { Art } from './art';
import { setDown, type Ctx, type Standing, type Window } from './standing';
import type { DrawnStyle } from './styles';

/*
 * The ground of a settlement that is someone's: its patches with their furrows and fences, and,
 * from near, what is grown and kept on them and what stands about by the houses' doors.
 */

const PLOT: Partial<Record<PlotUse, string>> = { garden: '#9aa05f', orchard: '#a3a868', pen: '#b7a36d', green: '#a8ad6b', square: '#d9c7a0', yard: '#cbb789', churchyard: '#9ca26a', court: '#d3c19a', paddock: '#b3ae70', jetty: '#9a7449', woodyard: '#b59867', vineyard: '#9a9c5c', pleasance: '#a0ab66', cloister: '#a3a868', fair: '#c9b684', racks: '#bda777', apiary: '#a8a868' };
const CROPS = ['#d6b35c', '#a98257', '#b5ab6c', '#a4ab5c', '#d9c07c', '#b0b46a'];
const PAVED = new Set<PlotUse>(['square', 'court']);
const OPEN = new Set<PlotUse>(['square', 'fair']);
const FENCED = new Set<PlotUse>(['garden', 'orchard', 'pen', 'paddock', 'churchyard', 'vineyard', 'apiary', 'cloister', 'pleasance']);

/** What is kept on a plot, in rows: every `along` and `across` metres, this share of the places filled, so far from its place by chance. */
interface Row {
  art: string;
  m: number;
  along: number;
  across: number;
  chance: number;
  loose: number;
}
const row = (art: string, m: number, along: number, across: number, chance = 1, loose = 0.1): Row => ({ art, m, along, across, chance, loose });

const KEPT: Partial<Record<PlotUse, Row[]>> = {
  garden: [row('cabbage', 0.42, 0.9, 1.5, 0.8), row('flower', 0.5, 2.3, 4.5, 0.4, 0.3)],
  orchard: [row('broadleaf', 5, 7, 7, 0.94)],
  vineyard: [row('vine', 1.6, 1.5, 2.2, 0.95, 0.05)],
  pen: [row('sheep', 0.95, 4, 4, 0.4, 0.4)],
  paddock: [row('cow', 1.5, 11, 10, 0.4, 0.45), row('tuft', 0.4, 3, 3, 0.5, 0.45)],
  green: [row('sheep', 0.95, 12, 11, 0.25, 0.45), row('flower', 0.45, 3, 3, 0.35, 0.45), row('tuft', 0.4, 2.2, 2.2, 0.5, 0.45)],
  churchyard: [row('grave', 1.1, 2.4, 3, 0.62, 0.12)],
  apiary: [row('hive', 1.1, 3, 3, 0.75, 0.2)],
  woodyard: [row('woodpile', 1.4, 5, 3.6, 0.75, 0.15)],
  racks: [row('barrel', 1.1, 5, 4, 0.35, 0.3)],
  square: [row('stall', 2.6, 7, 7.5, 0.4, 0.2), row('barrel', 1.1, 9, 8, 0.3, 0.4)],
  fair: [row('stall', 2.6, 8, 8, 0.4, 0.25), row('cow', 1.5, 9, 10, 0.3, 0.4), row('cart', 1.7, 14, 13, 0.4, 0.4)],
  yard: [row('crate', 1.1, 6, 5, 0.3, 0.4), row('barrel', 1.1, 5, 6, 0.25, 0.4), row('cart', 1.7, 13, 12, 0.35, 0.3), row('woodpile', 1.3, 11, 9, 0.3, 0.35)],
  court: [row('barrel', 1.1, 7, 6, 0.35, 0.4), row('well', 3, 60, 60, 0.6, 0.2)],
  pleasance: [row('flower', 0.55, 1.2, 1.6, 0.8), row('bush', 1.5, 5, 5, 0.8, 0.05)],
  cloister: [row('flower', 0.5, 1.2, 1.5, 0.7), row('bush', 1.2, 5, 5, 0.6, 0.05)],
  jetty: [row('barrel', 1, 5, 2, 0.35, 0.2)],
};
/** On the strips of the fields, by what they bear (see Plot.crop). */
const SOWN: Row[][] = [
  [row('wheat', 1.05, 1.35, 1, 0.92, 0.12)],
  [row('pebble', 0.2, 4, 3, 0.4, 0.45)],
  [row('tuft', 0.5, 2, 1.7, 0.6, 0.4), row('flower', 0.5, 3.5, 3, 0.4, 0.45)],
  [row('tuft', 0.42, 0.85, 1, 0.9, 0.1)],
  [row('sheaf', 1.2, 6, 5, 0.8, 0.2)],
  [row('hay', 2.4, 13, 11, 0.6, 0.3), row('tuft', 0.3, 2.2, 2, 0.5, 0.4)],
];

const seedOf = (id: string) => {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return h;
};

/** Ground that is taken: a line and how far out from it. */
export interface Bound {
  pts: Pt[];
  half: (i: number) => number;
}

/** The plots of a settlement. `open`: its squares and fairground, which lie over the streets that end at them; else all the rest. */
export function plots(ctx: Ctx, p: DrawnPlace, open: boolean, win: Window, style: DrawnStyle, box: Box, art: Art, standing: Standing[], paving: CanvasPattern | null) {
  const { mpp, u, x0, y0 } = win;
  const plain = style.id === 'plan';
  const perM = 1 / mpp / u;
  for (const q of p.plots) {
    if (OPEN.has(q.use) !== open) continue;
    const r = Math.hypot(q.w, q.d) / 2;
    if (q.x + r < box.x0 || q.x - r > box.x1 || q.y + r < box.y0 || q.y - r > box.y1) continue;
    const c = Math.cos(q.rot);
    const n = Math.sin(q.rot);
    const at = (a: number, b: number): Pt => [(q.x + a * c - b * n - x0) / mpp, (q.y + a * n + b * c - y0) / mpp];
    const hw = q.w / 2;
    const hd = q.d / 2;
    const long = q.w > q.d;
    const pts = [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)];
    const trace = () => {
      ctx.beginPath();
      pts.forEach((v, i) => (i ? ctx.lineTo(v[0], v[1]) : ctx.moveTo(v[0], v[1])));
      ctx.closePath();
    };
    trace();
    const field = q.use === 'strip';
    ctx.fillStyle = field ? CROPS[(q.crop ?? 0) % CROPS.length] : (PLOT[q.use] ?? '#b7a96f');
    // (a square hides the rounded ends of its streets)
    ctx.globalAlpha = open ? 1 : plain ? 0.16 : field ? 0.62 : 0.55;
    if (open && plain) ctx.fillStyle = style.roadFill;
    ctx.fill();
    if (paving && PAVED.has(q.use)) {
      ctx.fillStyle = paving;
      ctx.globalAlpha = pavingShown(perM) * (plain ? 0.3 : 0.75);
      ctx.fill();
    }
    const small = Math.min(q.w, q.d) / mpp;
    ctx.strokeStyle = style.ink;
    const fence = FENCED.has(q.use) && perM > 4;
    if (small > 4 * u && !fence) {
      ctx.globalAlpha = field ? 0.22 : 0.42;
      ctx.lineWidth = 0.8 * u;
      ctx.stroke();
    }
    if (small > 9 * u && (field || q.use === 'garden' || q.use === 'vineyard')) {
      // furrows along the longer side: as many as there are, once there is room for them
      const k = Math.min(Math.ceil(Math.min(q.w, q.d) / 0.75), Math.floor(small / (3.6 * u)), 400);
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = Math.max(0.7 * u, 0.06 / mpp);
      ctx.beginPath();
      for (let i = 1; i < k; i++) {
        const t = -1 + (2 * i) / k;
        const a = long ? at(-hw * 0.97, hd * t) : at(hw * t, -hd * 0.97);
        const b = long ? at(hw * 0.97, hd * t) : at(hw * t, hd * 0.97);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (fence) fenceOf(ctx, q, at, win, style, standing);
    furnish(ctx, q, win, art, standing, box);
  }
}

/** How strongly the stones of a paved street are seen. */
export const pavingShown = (perM: number) => Math.max(0, Math.min(1, (perM - 4) / 5));

/** What is kept on a plot, set down in its rows. */
function furnish(ctx: Ctx, q: Plot, win: Window, art: Art, standing: Standing[], box: Box) {
  const rows = q.use === 'strip' ? SOWN[(q.crop ?? 0) % SOWN.length] : KEPT[q.use];
  if (!rows) return;
  const seed = seedOf(q.id);
  const c = Math.cos(q.rot);
  const n = Math.sin(q.rot);
  for (const [k, r] of rows.entries()) {
    // (seen once it is some points tall; the trees of an orchard from farther, as they are its whole look)
    if (r.m / win.mpp < (q.use === 'orchard' ? 2.2 : 4) * win.u) continue;
    const nu = Math.max(1, Math.floor(q.w / r.along));
    const nv = Math.max(1, Math.floor(q.d / r.across));
    // (a great field is not walked through for the corner of it that is seen)
    const ends: [number, number][] = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]].map(([x, y]) => [(x - q.x) * c + (y - q.y) * n, -(x - q.x) * n + (y - q.y) * c]);
    const du = q.w / nu;
    const dv = q.d / nv;
    const from = (m: number, side: number, d: number) => Math.max(0, Math.floor((m + side / 2) / d) - 1);
    const to = (m: number, side: number, d: number, all: number) => Math.min(all - 1, Math.ceil((m + side / 2) / d) + 1);
    const us = ends.map((v) => v[0]);
    const vs = ends.map((v) => v[1]);
    for (let j = from(Math.min(...vs), q.d, dv); j <= to(Math.max(...vs), q.d, dv, nv); j++)
      for (let i = from(Math.min(...us), q.w, du); i <= to(Math.max(...us), q.w, du, nu); i++) {
        const h = hash2(i + seed, j + k * 977);
        if (h > r.chance) continue;
        const a = (i + 0.5 + (hash2(i + seed + 7, j + k * 31) - 0.5) * 2 * r.loose) * du - q.w / 2;
        const b = (j + 0.5 + (hash2(i + seed + 19, j + k * 53) - 0.5) * 2 * r.loose) * dv - q.d / 2;
        setDown(ctx, win, art, standing, r.art, Math.floor(h * 9973), q.x + a * c - b * n, q.y + a * n + b * c, r.m * (0.88 + 0.24 * hash2(j + seed, i + 5)));
      }
  }
}

/** A fence of posts and two rails about a plot; a churchyard's is a low wall of stone. */
function fenceOf(ctx: Ctx, q: Plot, at: (a: number, b: number) => Pt, win: Window, style: DrawnStyle, standing: Standing[]) {
  const ppm = 1 / win.mpp;
  const u = win.u;
  const hw = q.w / 2 - 0.15;
  const hd = q.d / 2 - 0.15;
  const ring: Pt[] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  const stone = q.use === 'churchyard' || q.use === 'cloister' || q.use === 'pleasance';
  const up = (stone ? 0.8 : 0.95) * 0.7 * ppm;
  ring.forEach((p, i) => {
    const r = ring[(i + 1) % 4];
    const len = Math.hypot(r[0] - p[0], r[1] - p[1]);
    const n = Math.max(1, Math.round(len / 2.4));
    // (a gate is left in the side by the street)
    const gate = i === 2 && n > 2 ? Math.floor(n / 2) : -1;
    for (let k = 0; k < n; k++) {
      if (k === gate) continue;
      const a = at(p[0] + ((r[0] - p[0]) * k) / n, p[1] + ((r[1] - p[1]) * k) / n);
      const b = at(p[0] + ((r[0] - p[0]) * (k + 1)) / n, p[1] + ((r[1] - p[1]) * (k + 1)) / n);
      if (Math.max(a[0], b[0]) < -4 || Math.min(a[0], b[0]) > win.w + 4 || Math.max(a[1], b[1]) < -4 || Math.min(a[1], b[1]) - up > win.h + 4) continue;
      standing.push({
        y: Math.max(a[1], b[1]),
        draw: () => {
          ctx.lineCap = 'round';
          ctx.strokeStyle = style.ink;
          if (stone) {
            ctx.beginPath();
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(a[0], a[1] - up);
            ctx.lineTo(b[0], b[1] - up);
            ctx.lineTo(b[0], b[1]);
            ctx.closePath();
            ctx.fillStyle = style.walls.shade;
            ctx.fill();
            ctx.lineWidth = Math.max(0.8 * u, 0.06 * ppm);
            ctx.stroke();
            return;
          }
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
          if (0.1 * ppm > 1.2 * u) line(0.08 * ppm, '#a98355');
        },
      });
    }
  });
}

/** What stands about by a house: told by the house, so it is there each time. */
export function byTheHouse(ctx: Ctx, b: Building, win: Window, art: Art, standing: Standing[]) {
  if (1.2 / win.mpp < 5 * win.u || isWall(b) || b.state || b.w < 4 || b.d < 3) return;
  const kind = kindOf(b.kind ?? '');
  if (kind && !/house|hut|farm|barn|inn|smith|shop|mill|bak|brew|stable|store|work/i.test(b.kind ?? '')) return;
  const seed = seedOf(b.id);
  const t = hash2(seed, 3);
  if (t > 0.62) return;
  const thing = t < 0.16 ? ['barrel', 1.1] : t < 0.28 ? ['crate', 1.05] : t < 0.42 ? ['woodpile', 1.2] : t < 0.47 ? ['cart', 1.7] : ['bush', 1.2];
  // (by a corner, at the wall that looks down the sheet, or else it would be hidden by the house)
  const c = Math.cos(b.rot);
  const n = Math.sin(b.rot);
  const side = hash2(seed, 5) < 0.5 ? -1 : 1;
  const out = b.d / 2 + 0.75;
  const along = side * (b.w / 2 - 0.9);
  const s = c >= 0 ? 1 : -1;
  setDown(ctx, win, art, standing, thing[0] as string, Math.floor(t * 9973), b.x + along * c - s * out * n, b.y + along * n + s * out * c, thing[1] as number);
}
