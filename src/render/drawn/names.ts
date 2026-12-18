import { wayOf } from '../../model/drawn/lines';
import type { DrawnDoc, DrawnLabel, DrawnPlace, LabelLook, Pt } from '../../model/drawn/types';
import { FONT_STACK } from '../fonts';
import { LOOKS } from '../../model/drawn/looks';
import { pick, type Art } from './art';
import { coreBox, markOf, signShare } from './mass';
import { drawSign, signHalf, signOf } from './signs';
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
  if (p.what === 'aul' || p.what === 'orda') return 'nomad-camp';
  if (p.what === 'town') return p.size === 'town' ? 'town' : 'capital';
  return p.what;
}

/** A sign's height, css pixels. */
const SIGN: Record<string, number> = { capital: 54, town: 42, castle: 46, village: 30, farm: 26, port: 38, monastery: 38, fort: 34, camp: 26 };
export const signHeight = (p: Pick<DrawnPlace, 'what' | 'size' | 'symbol'>) => SIGN[symbolOf(p)] ?? 36;

const RANK = (p: DrawnPlace) => (p.settlement?.role === 'capital' ? 5 : p.what === 'town' ? (p.size === 'metropolis' ? 5 : p.size === 'city' ? 4 : 3) : p.what === 'castle' ? 3 : p.what === 'village' ? 1 : 2);

const family = (f: keyof typeof FONT_STACK) => FONT_STACK[f].map((s) => (s.includes(' ') ? `"${s}"` : s)).join(',');
/** A name's face: its look's, with the font, slant and capitals the name has of its own (model/drawn/types.ts DrawnLabel). */
type Own = Partial<Pick<DrawnLabel, 'font' | 'italic' | 'caps'>>;
const face = (look: LabelLook, own: Own = {}) => {
  const l = LOOKS[look];
  const italic = own.italic ?? l.italic;
  const f = own.font ?? l.family;
  return { font: (px: number) => `${italic ? 'italic ' : ''}${f === 'sans' ? 500 : l.weight} ${px}px ${family(f)}`, caps: own.caps ?? l.caps, gap: l.gap };
};

/** A name's letters and how far each lies from the name's middle, in heights of its letters. */
function letters(ctx: Ctx, text: string, look: LabelLook, gap = 0, own?: Own): { chars: { c: string; at: number }[]; width: number } {
  const l = face(look, own);
  const t = l.caps ? text.toLocaleUpperCase() : text;
  ctx.font = l.font(100);
  const chars: { c: string; at: number }[] = [];
  let x = 0;
  for (const c of t) {
    const w = ctx.measureText(c).width / 100;
    chars.push({ c, at: x + w / 2 });
    x += w + l.gap + gap;
  }
  x -= l.gap + gap;
  for (const c of chars) c.at -= x / 2;
  return { chars, width: x };
}

/** A name's sides, metres, before it is turned: for picking it. */
export function labelSize(ctx: Ctx, l: DrawnLabel): { w: number; h: number } {
  return { w: Math.max(l.size * 0.6, letters(ctx, l.text || ' ', l.look, l.gap, l).width * l.size), h: l.size * (1 + Math.abs(l.arc) * 1.5) };
}

/** How plainly a name of this height is seen, css pixels: not at all when too small to read or larger than the view. */
export const labelAlpha = (px: number) => Math.max(0, Math.min(1, (px - 5.5) / 3)) * Math.max(0, Math.min(1, (420 - px) / 180));

function label(o: Over, l: DrawnLabel, style: DrawnStyle, alpha: number) {
  const { ctx } = o;
  const px = l.size / o.mpp;
  const s = style.label[l.look];
  const { chars, width } = letters(ctx, l.text, l.look, l.gap, l);
  ctx.save();
  ctx.translate((l.x - o.x0) / o.mpp, (l.y - o.y0) / o.mpp);
  ctx.rotate(l.rot);
  ctx.font = face(l.look, l).font(px);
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
  if (!l.plain) each((c, x, y) => ctx.strokeText(c, x, y));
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

/** Draws names and signs. `fade`: how plainly a name is seen that is to be seen or not, so that it comes and goes softly; none: at once. */
export function paintNames(o: Over, doc: DrawnDoc, art: Art, style: DrawnStyle, fade: (id: string, shown: boolean) => number = (_, shown) => (shown ? 1 : 0)) {
  const { ctx, u, mpp } = o;
  const seen = (x: number, y: number, r: number) => x > -r && y > -r && x < o.w + r && y < o.h + r;
  const taken: [number, number, number, number][] = [];
  const places = Object.values(doc.places)
    .filter((p) => !p.settlement || p.mark || mpp * u <= p.settlement.showAt)
    .sort((a, b) => RANK(b) - RANK(a) || a.y + a.h / 2 - (b.y + b.h / 2));
  /** `y`: the middle of its letters; `full`: the settlement fills the view, and needs no name in it. */
  const names: { p: DrawnPlace; x: number; y: number; full: boolean }[] = [];
  const s = style.label.place;
  for (const p of places) {
    const [mx, my] = signAt(p);
    const x = (mx - o.x0) / mpp;
    const y = (my - o.y0) / mpp;
    const b = coreBox(p);
    const high = (b.y1 - b.y0) / mpp;
    if (!seen(x, y, high + 200 * u)) continue;
    const mark = markOf(doc, p);
    if (p.settlement && !p.mark && mpp * u > 20 && taken.some(([x0, y0, x1, y1]) =>
      x > x0 - 5 * u && x < x1 + 5 * u && y > y0 - 5 * u && y < y1 + 5 * u)) continue;
    const share = signShare(p, 1 / mpp / u, mark);
    // (come nearer it is its own shape, and its name stands over it until that fills the view)
    const over = (b.y0 - o.y0) / mpp - 10 * u;
    let under = y + 20 * u;
    // (an empty place has no shape of its own: it is a sign however places are marked)
    if (mark === 'symbol' || (mark === 'off' && share > 0)) {
      const r = signHalf(p) * u;
      under = y + r + (9.5 + RANK(p)) * u;
      if (share > 0) {
        ctx.globalAlpha = share;
        drawSign(ctx, signOf(p), x, y, r, style.ink, s.halo);
        ctx.globalAlpha = 1;
      }
      if (share > 0.5) taken.push([x - r, y - r, x + r, y + r]);
    } else if (mark === 'drawing') {
      const h = signHeight(p) * u;
      const d = pick(art, symbolOf(p), 0, h) ?? pick(art, symbolOf({ ...p, symbol: undefined }), 0, h);
      under = y + h * (d?.role.foot ?? 1) * 0.28 + (9 + RANK(p)) * u;
      if (d && share > 0) {
        ctx.globalAlpha = share;
        ctx.drawImage(d.img, x - (h * d.aspect) / 2, y - h * d.role.foot * 0.72, h * d.aspect, h);
        ctx.globalAlpha = 1;
      }
      if (share > 0.5) taken.push([x - h * 0.6, y - h * 0.7, x + h * 0.6, y + h * 0.3]);
    }
    names.push({ p, x, y: over + (under - over) * share, full: share < 0.5 && high > o.h * 1.1 });
  }
  // A ferry has a navigable gap instead of a bridge deck. Mark the passage
  // while the route is visible, leaving the road and settlements legible.
  if (doc.view.roads && mpp * u <= 55) for (const l of Object.values(doc.lines)) {
    if (l.kind !== 'route' || !l.crossing || l.pts.length < 2) continue;
    const [a, b] = l.pts;
    const x = ((a[0] + b[0]) / 2 - o.x0) / mpp, y = ((a[1] + b[1]) / 2 - o.y0) / mpp;
    if (!seen(x, y, 12 * u) || taken.some(([x0, y0, x1, y1]) => x > x0 - 8 * u && x < x1 + 8 * u && y > y0 - 8 * u && y < y1 + 8 * u)) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(u, u);
    ctx.strokeStyle = style.ink;
    ctx.fillStyle = s.halo;
    ctx.lineWidth = 1.3;
    if (l.crossing === 'ford') {
      ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
      for (const d of [-5, 0, 5]) {
        ctx.beginPath();
        ctx.arc(d, 0, 1.7, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(-7, -1);
      ctx.lineTo(7, -1);
      ctx.lineTo(4, 3);
      ctx.lineTo(-4, 3);
      ctx.closePath();
      if (l.crossing === 'ferry') ctx.rect(-3, -5, 6, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    taken.push([x - 8 * u, y - 6 * u, x + 8 * u, y + 5 * u]);
  }
  if (!doc.view.labels) return;
  const realms: typeof taken = [];
  const labels = Object.values(doc.labels).sort((a, b) => Number(!!b.polity) - Number(!!a.polity));
  for (const l of labels) {
    const px = l.size / mpp;
    const a = labelAlpha(px / u);
    if (a <= 0 || !l.text || !seen((l.x - o.x0) / mpp, (l.y - o.y0) / mpp, px * l.text.length)) continue;
    if (l.original === l.text) {
      const { w, h } = labelSize(ctx, l);
      const cx = (l.x - o.x0) / mpp, cy = (l.y - o.y0) / mpp;
      const dx = (Math.abs(Math.cos(l.rot)) * w + Math.abs(Math.sin(l.rot)) * h) / (2 * mpp);
      const dy = (Math.abs(Math.sin(l.rot)) * w + Math.abs(Math.cos(l.rot)) * h) / (2 * mpp);
      if (realms.some(([x0, y0, x1, y1]) => cx + dx > x0 && cx - dx < x1 && cy + dy > y0 && cy - dy < y1)) continue;
      const box: (typeof taken)[number] = [cx - dx, cy - dy, cx + dx, cy + dy];
      if (l.polity) realms.push(box);
      taken.push(box);
    }
    label(o, l, style, a);
  }
  names.sort((a, b) => RANK(b.p) - RANK(a.p));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const n of names) {
    if (!n.p.name) continue;
    const size = (12.5 + RANK(n.p) * 1.5) * u;
    ctx.font = face('place').font(size);
    const w = ctx.measureText(n.p.name).width;
    const box: [number, number, number, number] = [n.x - w / 2, n.y - size * 0.5, n.x + w / 2, n.y + size * 0.6];
    const hidden = n.full || taken.some((t) => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1] && Math.abs((t[0] + t[2]) / 2 - n.x) > 1);
    if (!hidden) taken.push(box);
    const a = fade(n.p.id, !hidden);
    if (a <= 0) continue;
    ctx.globalAlpha = 0.85 * a;
    ctx.strokeStyle = s.halo;
    ctx.lineWidth = 3.2 * u;
    ctx.strokeText(n.p.name, n.x, n.y);
    ctx.globalAlpha = a;
    ctx.fillStyle = s.color;
    ctx.fillText(n.p.name, n.x, n.y);
  }
  ctx.globalAlpha = 1;
  lineNames(o, doc, style, taken);
}

/** A way laid again at even steps and smoothed `times` over, so that letters set along it stand evenly. */
function smoothed(pts: Pt[], step: number, times: number): Pt[] {
  let out: Pt[] = [pts[0]];
  let left = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = step - left; t < d; t += step) out.push([a[0] + ((b[0] - a[0]) * t) / d, a[1] + ((b[1] - a[1]) * t) / d]);
    left = (left + d) % step;
  }
  out.push(pts[pts.length - 1]);
  for (let k = 0; k < times; k++) out = out.map((p, i) => (i === 0 || i === out.length - 1 ? p : [(out[i - 1][0] + 2 * p[0] + out[i + 1][0]) / 4, (out[i - 1][1] + 2 * p[1] + out[i + 1][1]) / 4]));
  return out;
}

/** How a line's name is written: a river's as the water's names are, a road's as a place's, a border's as a land's; css pixels. */
const LINE_NAME: Record<'river' | 'road' | 'route' | 'border', { look: LabelLook; px: number }> = {
  river: { look: 'water', px: 13 },
  road: { look: 'place', px: 11 },
  route: { look: 'place', px: 11 },
  border: { look: 'land', px: 10 },
};

/**
 * The names of rivers, roads and borders, written along them as a world's map writes them
 * (model/names.ts): where its owner put it along the line (`nameAt`, the middle at first), upright,
 * as large on the screen at any scale, and not where a name already stands or the line is too short for it.
 */
function lineNames(o: Over, doc: DrawnDoc, style: DrawnStyle, taken: [number, number, number, number][]) {
  const { ctx, u, mpp } = o;
  const win = { x0: o.x0, y0: o.y0, x1: o.x0 + o.w * mpp, y1: o.y0 + o.h * mpp };
  for (const l of Object.values(doc.lines)) {
    if (!l.name?.trim() || l.hidden || l.showName === false || l.place || l.kind === 'slope') continue;
    if (!(l.kind === 'river' ? doc.view.rivers : l.kind === 'border' ? doc.view.borders : doc.view.roads)) continue;
    const runs = wayOf(l, win, 3 * mpp * u, true);
    if (!runs?.length) continue;
    const how = LINE_NAME[l.kind];
    const px = how.px * u;
    // (the letters follow the line's way, not each of its windings)
    const pts = smoothed(runs[0].pts.map(([x, y]) => [(x - o.x0) / mpp, (y - o.y0) / mpp] as Pt), px / 2, 30);
    const at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = at[at.length - 1];
    const { chars, width } = letters(ctx, l.name, how.look, 0.06);
    const long = width * px;
    if (long > total * 0.9) continue;
    /** The point and the way of the line so far along it. */
    const along = (d: number): [number, number, number] => {
      let i = 1;
      while (i < at.length - 1 && at[i] < d) i++;
      const f = (d - at[i - 1]) / (at[i] - at[i - 1] || 1);
      const [a, b] = [pts[i - 1], pts[i]];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0])];
    };
    // (where its owner put it; left where it was put, elsewhere along it when another name stands there)
    const tries = l.nameAt !== undefined ? [l.nameAt] : [0.5, 0.35, 0.65, 0.2, 0.8];
    let mid = -1;
    let back = false;
    for (const f of tries) {
      const m = Math.max(long / 2, Math.min(total - long / 2, f * total));
      const [cx, cy] = along(m);
      if (cx < -long || cy < -long || cx > o.w + long || cy > o.h + long) continue;
      // (written from left to right: the way the line runs there, or the other)
      const [x0, y0] = along(m - long / 2);
      const [x1, y1] = along(m + long / 2);
      const box: [number, number, number, number] = [Math.min(x0, x1) - px / 2, Math.min(y0, y1) - px * 1.6, Math.max(x0, x1) + px / 2, Math.max(y0, y1) + px * 1.6];
      if (taken.some((t) => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1])) continue;
      taken.push(box);
      mid = m;
      back = x1 < x0;
      break;
    }
    if (mid < 0) continue;
    const s = style.label[how.look];
    ctx.font = face(how.look).font(px);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // (a river's name lies beside its water, not on it)
    const lift = Math.max(px * 0.8, l.width / mpp / 2 + px * 0.65);
    const each = (f: (c: string) => void) => {
      for (const q of chars) {
        if (q.c === ' ') continue;
        const [x, y, a] = along(mid + (back ? -q.at : q.at) * px);
        const turn = back ? a + Math.PI : a;
        ctx.save();
        ctx.translate(x + Math.sin(turn) * lift, y - Math.cos(turn) * lift);
        ctx.rotate(turn);
        f(q.c);
        ctx.restore();
      }
    };
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = s.halo;
    ctx.lineWidth = 3 * u;
    each((c) => ctx.strokeText(c, 0, 0));
    ctx.globalAlpha = 1;
    ctx.fillStyle = l.kind === 'border' ? (l.color ?? s.color) : s.color;
    each((c) => ctx.fillText(c, 0, 0));
  }
}
