import type { DrawnDoc, DrawnLabel, DrawnPlace, LabelLook } from '../../model/drawn/types';
import { FONT_STACK } from '../fonts';
import { pick, type Art } from './art';
import { coreBox, signShows } from './mass';
import type { DrawnStyle } from './styles';

/*
 * What lies over the painted map: its names, and settlements as the signs they are from afar.
 * Names written on the map grow with it and go when they are too small or too large to read; a
 * settlement's sign and name are as large on the screen at any scale.
 */

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface Over {
  ctx: Ctx;
  /** The view's corner, metres; metres to a pixel; pixels to a css pixel; the picture's sides, pixels. */
  x0: number;
  y0: number;
  mpp: number;
  u: number;
  w: number;
  h: number;
}

/** The drawing a place is from afar. */
export function symbolOf(p: Pick<DrawnPlace, 'what' | 'size' | 'symbol'>): string {
  if (p.symbol) return p.symbol;
  if (p.what === 'town') return p.size === 'town' ? 'town' : 'capital';
  return p.what;
}

/** A sign's height, css pixels. */
const SIGN: Record<string, number> = { capital: 54, town: 42, castle: 46, village: 30, farm: 26, port: 38, monastery: 38, fort: 34, camp: 26 };
export const signHeight = (p: Pick<DrawnPlace, 'what' | 'size' | 'symbol'>) => SIGN[symbolOf(p)] ?? 36;

const RANK = (p: DrawnPlace) => (p.what === 'town' ? (p.size === 'metropolis' ? 5 : p.size === 'city' ? 4 : 3) : p.what === 'castle' ? 3 : p.what === 'village' ? 1 : 2);

const family = (f: keyof typeof FONT_STACK) => FONT_STACK[f].map((s) => (s.includes(' ') ? `"${s}"` : s)).join(',');
const LOOKS: Record<LabelLook, { font: (px: number) => string; caps: boolean; gap: number }> = {
  land: { font: (px) => `500 ${px}px ${family('display')}`, caps: true, gap: 0.22 },
  water: { font: (px) => `italic 500 ${px}px ${family('serif')}`, caps: false, gap: 0.1 },
  place: { font: (px) => `600 ${px}px ${family('serif')}`, caps: false, gap: 0.01 },
  note: { font: (px) => `italic 400 ${px}px ${family('script')}`, caps: false, gap: 0.01 },
};

/** A name's letters and how far each lies from the name's middle, in heights of its letters. */
function letters(ctx: Ctx, text: string, look: LabelLook): { chars: { c: string; at: number }[]; width: number } {
  const l = LOOKS[look];
  const t = l.caps ? text.toLocaleUpperCase() : text;
  ctx.font = l.font(100);
  const chars: { c: string; at: number }[] = [];
  let x = 0;
  for (const c of t) {
    const w = ctx.measureText(c).width / 100;
    chars.push({ c, at: x + w / 2 });
    x += w + l.gap;
  }
  x -= l.gap;
  for (const c of chars) c.at -= x / 2;
  return { chars, width: x };
}

/** A name's sides, metres, before it is turned: for picking it. */
export function labelSize(ctx: Ctx, l: DrawnLabel): { w: number; h: number } {
  return { w: Math.max(l.size * 0.6, letters(ctx, l.text || ' ', l.look).width * l.size), h: l.size * (1 + Math.abs(l.arc) * 1.5) };
}

/** How plainly a name of this height is seen, css pixels: not at all when too small to read or larger than the view. */
export const labelAlpha = (px: number) => Math.max(0, Math.min(1, (px - 5.5) / 3)) * Math.max(0, Math.min(1, (420 - px) / 180));

function label(o: Over, l: DrawnLabel, style: DrawnStyle, alpha: number) {
  const { ctx } = o;
  const px = l.size / o.mpp;
  const s = style.label[l.look];
  const { chars, width } = letters(ctx, l.text, l.look);
  ctx.save();
  ctx.translate((l.x - o.x0) / o.mpp, (l.y - o.y0) / o.mpp);
  ctx.rotate(l.rot);
  ctx.font = LOOKS[l.look].font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // (an arc: the letters on a circle of which the name takes up to a third)
  const bend = l.arc * 1.9;
  const R = Math.abs(bend) > 0.02 ? (width * px) / bend : 0;
  const each = (f: (c: string, x: number, y: number) => void) => {
    for (const q of chars) {
      if (q.c === ' ') continue;
      if (!R) f(q.c, q.at * px, 0);
      else {
        const a = (q.at * px) / R;
        ctx.save();
        ctx.translate(Math.sin(a) * R, R - Math.cos(a) * R);
        ctx.rotate(a);
        f(q.c, 0, 0);
        ctx.restore();
      }
    }
  };
  ctx.globalAlpha = alpha * 0.8;
  ctx.strokeStyle = s.halo;
  ctx.lineWidth = Math.max(2.2 * o.u, px * 0.16);
  each((c, x, y) => ctx.strokeText(c, x, y));
  ctx.globalAlpha = alpha;
  ctx.fillStyle = l.color ?? s.color;
  each((c, x, y) => ctx.fillText(c, x, y));
  ctx.restore();
}

/** Where a settlement's sign stands: the middle of what is built. */
export const signAt = (p: DrawnPlace): [number, number] => {
  const b = coreBox(p);
  return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
};

/** A settlement's sign as the world's maps have it: a ring for a town, a square for a stronghold, a dot for a village. */
function symbol(ctx: Ctx, p: DrawnPlace, x: number, y: number, u: number, style: DrawnStyle) {
  const strong = p.what === 'castle' || p.what === 'fort';
  const r = (p.what === 'town' ? 4.6 + (p.size === 'town' ? 0 : p.size === 'city' ? 1.2 : 2.2) : strong ? 4.2 : 3) * u;
  const ring = (k: number) => {
    ctx.beginPath();
    if (strong) ctx.rect(x - k, y - k, 2 * k, 2 * k);
    else ctx.arc(x, y, k, 0, Math.PI * 2);
  };
  ring(r + 1.6 * u);
  ctx.fillStyle = style.label.place.halo;
  ctx.fill();
  ring(r);
  ctx.fillStyle = p.what === 'town' ? style.label.place.halo : style.ink;
  ctx.fill();
  ctx.strokeStyle = style.ink;
  ctx.lineWidth = 1.7 * u;
  ctx.stroke();
  if (p.what === 'town') {
    ring(p.size === 'town' ? r * 0.34 : r * 0.5);
    ctx.fillStyle = style.ink;
    ctx.fill();
  }
}

/** Draws names and signs. `skip`: the name being typed. */
export function paintNames(o: Over, doc: DrawnDoc, art: Art, style: DrawnStyle, skip?: string) {
  const { ctx, u, mpp } = o;
  const seen = (x: number, y: number, r: number) => x > -r && y > -r && x < o.w + r && y < o.h + r;
  const taken: [number, number, number, number][] = [];
  const places = Object.values(doc.places).sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  /** `y`: the middle of its letters, or with a sign the foot of the sign. */
  const names: { p: DrawnPlace; x: number; y: number }[] = [];
  for (const p of places) {
    const [mx, my] = signAt(p);
    const x = (mx - o.x0) / mpp;
    const y = (my - o.y0) / mpp;
    if (!signShows(p, 1 / mpp / u)) {
      // (come nearer it is its own shape, and its name stands over it until that fills the view)
      const b = coreBox(p);
      if ((b.y1 - b.y0) / mpp < o.h * 1.1 && seen(x, (b.y0 - o.y0) / mpp, 200 * u)) names.push({ p, x, y: (b.y0 - o.y0) / mpp - 10 * u });
      continue;
    }
    if (!seen(x, y, 120 * u)) continue;
    const marks = doc.view.marks;
    if (marks !== 'drawing') {
      if (marks === 'symbol') symbol(ctx, p, x, y, u, style);
      names.push({ p, x, y: y + (marks === 'symbol' ? 15 + RANK(p) : 20) * u });
      taken.push([x - 8 * u, y - 8 * u, x + 8 * u, y + 8 * u]);
      continue;
    }
    const h = signHeight(p) * u;
    const d = pick(art, symbolOf(p), Math.floor(p.seed) % 7, h);
    if (d) ctx.drawImage(d.img, x - (h * d.aspect) / 2, y - h * d.role.foot * 0.72, h * d.aspect, h);
    taken.push([x - h * 0.6, y - h * 0.7, x + h * 0.6, y + h * 0.3]);
    names.push({ p, x, y: y + h * (d?.role.foot ?? 1) * 0.28 + (9 + RANK(p)) * u });
  }
  if (!doc.view.labels) return;
  for (const id in doc.labels) {
    const l = doc.labels[id];
    const px = l.size / mpp;
    const a = labelAlpha(px / u);
    if (id === skip || a <= 0 || !l.text || !seen((l.x - o.x0) / mpp, (l.y - o.y0) / mpp, px * l.text.length)) continue;
    label(o, l, style, a);
  }
  names.sort((a, b) => RANK(b.p) - RANK(a.p));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const s = style.label.place;
  for (const n of names) {
    if (!n.p.name) continue;
    const size = (12.5 + RANK(n.p) * 1.5) * u;
    ctx.font = LOOKS.place.font(size);
    const w = ctx.measureText(n.p.name).width;
    const box: [number, number, number, number] = [n.x - w / 2, n.y - size * 0.5, n.x + w / 2, n.y + size * 0.6];
    if (taken.some((t) => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1] && Math.abs((t[0] + t[2]) / 2 - n.x) > 1)) continue;
    taken.push(box);
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = s.halo;
    ctx.lineWidth = 3.2 * u;
    ctx.strokeText(n.p.name, n.x, n.y);
    ctx.globalAlpha = 1;
    ctx.fillStyle = s.color;
    ctx.fillText(n.p.name, n.x, n.y);
  }
}
