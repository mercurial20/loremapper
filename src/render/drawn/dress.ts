import { isGatehouse, partsOf, type Building } from '../../model/buildings';
import { dressOf, type DressPoint, type Gnome, type Wreath } from '../../model/holidayDress';
import type { HouseView } from './house';

/*
 * The holiday dress of a wall, a tower or a gate that is drawn standing up (see house.ts, which
 * draws its snow with its roofs): the strings of lamps on the sides that are seen, the wreath over
 * a gate and the gnomes at the posts. From afar there are fewer lamps and the gnomes are drawn
 * larger than they are, so that both are still seen.
 */

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export const SNOW = '#f1f5fb';
const WIRE = '#2b5a37';
const PINE = '#2f6b3c';
const RED = '#c62a26';
const FUR = '#f6f3ea';
const FACE = '#efbd99';
const NOSE = '#e08a70';
const GOLD = '#f2bd45';
const LAMPS = ['#ffcf52', '#f0453a', '#5aa6ff', '#4fd672'];
const COATS: Record<Gnome['kind'], string> = { guard: '#2f6e42', lantern: '#58697f', sleeper: '#a2493c' };

/** Smaller than this, css pixels to a metre, the dress is not seen but for its snow. */
export const DRESS_FROM = 0.8;
/** Lamps no nearer to each other than this, and none smaller, css pixels. */
const LAMPS_APART = 3.4;
const LAMP_LEAST = 1.05;
/** How tall a gnome is, metres; how tall he is drawn at the least, css pixels; and how much larger than he is, at the most. */
const GNOME_M = 2.3;
const GNOME_LEAST = 13;
const GNOME_MOST = 3.6;

/**
 * What of the dress is behind the building (drawn before it), or before it (after). `middle`: a
 * gate's middle part as it is drawn standing, which is not always as it is built.
 */
export function drawDress(ctx: Ctx, b: Building, o: HouseView, side: 'behind' | 'before', middle: (p: Building) => Building) {
  const { ppm, u, rise } = o;
  const parts = partsOf({ ...b, x: b.x - o.x0, y: b.y - o.y0 }, { mx: 1, my: 1 }).map((p, i, all) => (isGatehouse(b) && all.length > 1 && i === 1 ? middle(p) : p));
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  parts.forEach((part, index) => {
    const dress = dressOf(b, parts, index);
    const cos = Math.cos(part.rot);
    const sin = Math.sin(part.rot);
    const at = ([x, y, z]: DressPoint): [number, number] => [(part.x + x * cos - y * sin) * ppm, (part.y + x * sin + y * cos - z * rise) * ppm];
    /** Whether what hangs by a point of the part's sides is on a side that is seen: one that looks south, east or west. */
    const seen = ([x, y]: DressPoint) => {
      const [nx, ny] = part.figure === 'round' ? [x, y] : Math.abs(y) - part.d / 2 > Math.abs(x) - part.w / 2 ? [0, Math.sign(y)] : [Math.sign(x), 0];
      return (nx * sin + ny * cos) / (Math.hypot(nx, ny) || 1) > -0.25;
    };
    const scale = Math.min(GNOME_MOST, Math.max(1.3, (GNOME_LEAST * u) / (GNOME_M * rise * ppm)));
    for (const g of dress.gnomes) {
      const back = g.facing * cos < -0.05;
      if ((back && g.ground ? 'behind' : 'before') === side) gnome(ctx, at(g.at), GNOME_M * scale * ppm * Math.max(rise, 0.6), g, back, o);
    }
    if (side === 'behind') return;
    ctx.strokeStyle = WIRE;
    ctx.lineWidth = Math.max(0.6 * u, 0.09 * ppm);
    ctx.beginPath();
    for (const wire of dress.wires)
      for (let i = 0; i + 1 < wire.length; i++) {
        if (!seen(wire[i]) || !seen(wire[i + 1])) continue;
        ctx.moveTo(...at(wire[i]));
        ctx.lineTo(...at(wire[i + 1]));
      }
    ctx.stroke();
    const r = Math.max(LAMP_LEAST * u, 0.19 * ppm);
    let last: [number, number] | null = null;
    for (const l of dress.lamps) {
      if (!seen(l.at)) continue;
      const p = at(l.at);
      if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < LAMPS_APART * u) continue;
      last = p;
      ctx.fillStyle = LAMPS[l.hue];
      if (r > 2 * u) {
        ctx.globalAlpha = 0.28;
        dot(ctx, p, r * 1.9);
        ctx.globalAlpha = 1;
      }
      dot(ctx, p, r);
    }
    for (const w of dress.wreaths) if (seen(w.at)) wreath(ctx, at(w.at), w, o);
  });
  ctx.restore();
}

function dot(ctx: Ctx, [x, y]: [number, number], r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fill();
}

function wreath(ctx: Ctx, [x, y]: [number, number], w: Wreath, { ppm, u }: HouseView) {
  const r = Math.max(w.r * ppm * 0.9, 2 * u);
  ctx.strokeStyle = PINE;
  ctx.lineWidth = r * 0.55;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.8, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = RED;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.8);
    ctx.lineTo(x + s * r * 0.6, y + r * 0.45);
    ctx.lineTo(x + s * r * 0.6, y + r * 1.15);
    ctx.closePath();
    ctx.fill();
  }
}

/** A gnome from before, or from behind, his feet at a point and he `h` pixels tall. */
function gnome(ctx: Ctx, [x, y]: [number, number], h: number, g: Gnome, back: boolean, { style, u }: HouseView) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(h, h);
  ctx.strokeStyle = style.ink;
  ctx.lineWidth = Math.min(0.045, Math.max(0.018, (0.5 * u) / h));
  const shape = (pts: [number, number][], fill: string, line = true) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (line) ctx.stroke();
  };
  const blob = (cx: number, cy: number, rx: number, ry: number, fill: string, line = false) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    if (line) ctx.stroke();
  };
  const rod = (x0: number, y0: number, x1: number, y1: number, w: number, col: string) => {
    ctx.save();
    ctx.lineWidth = w;
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  };
  const hand = back ? -g.hand : g.hand;
  if (g.kind === 'sleeper') {
    shape([[-0.24, 0], [0.24, 0], [0.24, -0.2], [-0.24, -0.2]], '#3f6f9d');
    rod(0, -0.01, 0, -0.19, 0.06, GOLD);
    ctx.translate(0, -0.16);
  } else for (const s of [-1, 1]) blob(s * 0.1, -0.02, 0.1, 0.05, '#4a3022', true);
  // his coat, his face and his beard
  shape([[-0.24, -0.05], [0.24, -0.05], [0.19, -0.36], [0.11, -0.47], [-0.11, -0.47], [-0.19, -0.36]], COATS[g.kind]);
  if (!back) {
    blob(0, -0.48, 0.15, 0.11, FACE, true);
    shape([[-0.17, -0.44], [0.17, -0.44], [0.12, -0.24], [0, -0.13], [-0.12, -0.24]], FUR);
    blob(0, -0.45, 0.05, 0.042, NOSE);
  }
  // his hat
  const cap = g.kind === 'sleeper' ? '#4b8a5f' : RED;
  const tip: [number, number] = g.kind === 'sleeper' ? [0.26 * hand, -0.72] : [0.07 * hand, -1];
  shape([[-0.19, -0.53], [0.19, -0.53], tip], cap);
  rod(-0.17, -0.53, 0.17, -0.53, 0.09, g.kind === 'lantern' ? '#9c1f1d' : FUR);
  if (g.kind !== 'lantern') blob(tip[0], tip[1], 0.055, 0.055, FUR);
  const side = 0.3 * hand;
  if (g.kind === 'guard') {
    rod(side, 0, side, -0.92, 0.055, FUR);
    for (let k = 0; k < 6; k++) rod(side - 0.02, -0.08 - k * 0.14, side + 0.02, -0.13 - k * 0.14, 0.05, RED);
    shape([[side - 0.05, -0.9], [side, -1.12], [side + 0.05, -0.9]], '#c3ccd6');
    if (!back) {
      blob(-0.17 * hand, -0.22, 0.14, 0.14, '#a52420', true);
      star(-0.17 * hand, -0.22, 0.095, shape);
    }
  } else {
    if (g.kind === 'lantern') rod(side, 0, side, -0.78, 0.035, '#6d4c30');
    const y0 = g.kind === 'lantern' ? -0.66 : 0.02;
    const x0 = g.kind === 'lantern' ? side + 0.07 * hand : side + 0.08 * hand;
    ctx.globalAlpha = 0.35;
    blob(x0, y0, 0.13, 0.13, '#ffd77a');
    ctx.globalAlpha = 1;
    shape([[x0 - 0.05, y0 + 0.07], [x0 + 0.05, y0 + 0.07], [x0 + 0.05, y0 - 0.07], [x0, y0 - 0.12], [x0 - 0.05, y0 - 0.07]], GOLD);
  }
  ctx.restore();
}

function star(x: number, y: number, r: number, shape: (pts: [number, number][], fill: string, line?: boolean) => void) {
  shape(
    Array.from({ length: 10 }, (_, i): [number, number] => {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const q = i % 2 ? r * 0.45 : r;
      return [x + q * Math.cos(a), y + q * Math.sin(a)];
    }),
    GOLD,
    false,
  );
}
