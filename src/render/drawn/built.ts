import { isFence } from '../../model/buildings';
import { bridgesOf, type Bridge } from '../../model/drawn/bridges';
import { beside, broadWay, type Run } from '../../model/drawn/lines';
import type { Box, DrawnDoc, DrawnLine, Pt } from '../../model/drawn/types';
import type { Art, Texture } from './art';
import { drawBridge, offBridges } from './bridge';
import { standFence } from './fence';
import { placesIn } from './field';
import { drawBuilding, lit, tallM, type HouseView } from './house';
import { joinedWalls } from './joined';
import { HOUSES_FROM, mass, PLOTS_FROM } from './mass';
import { byTheHouse, pavingShown, plots } from './plots';
import type { Ctx, Standing, Window } from './standing';
import type { DrawnStyle } from './styles';

export type { Window } from './standing';

/*
 * What is built, as a picture with nothing about it: the settlements' plots, streets and houses,
 * the roads of the country once they are as broad as they are, their bridges, and the wash of a
 * realm's ground. What lies first and then what stands, the farther up the sheet first, so the
 * nearer hides the farther. All is told by the map alone, so neighbouring pieces agree without
 * knowing of one another.
 */

/** What stands south of a piece reaches into it, css pixels, and metres. */
const MARGIN = 24;
/** A road whose half is so many css pixels is drawn as broad as it is, its bridges with it. */
const BROAD = 0.7;

export interface PaintNeeds {
  doc: DrawnDoc;
  art: Art;
  style: DrawnStyle;
}

/** Paints a window; null: there is nothing in it. */
export function paintBuilt(win: Window, needs: PaintNeeds): OffscreenCanvas | null {
  const { doc, art, style } = needs;
  const { mpp, w, h, u, x0, y0 } = win;
  const box: Box = { x0, y0, x1: x0 + w * mpp, y1: y0 + h * mpp };
  const M = MARGIN * u * mpp + Math.min(30, 60 * u * mpp);
  const wide: Box = { x0: x0 - M, y0: y0 - M, x1: box.x1 + M, y1: box.y1 + M };
  const css = mpp * u;
  const perM = 1 / css;
  const places = placesIn(doc, css, wide);
  const all = Object.values(doc.lines);
  const strips: Strip[] = [];
  for (const l of all) {
    // (a street is seen once it is a line among houses; a road of the country is a row of dashes until it is broad)
    if (l.kind !== 'road' || l.width * perM < (l.place ? 0.35 : 1.4)) continue;
    const runs = broadWay(l, wide, 3 * css);
    if (!runs) continue;
    const half = l.width / 2 / mpp;
    const bridges = half >= BROAD * u ? bridgesOf(doc, l, wide) : [];
    strips.push({ line: l, runs: offBridges(runs, bridges), half, bridges });
  }
  const realms = doc.view.borders ? all.flatMap((l) => (l.kind === 'border' && l.closed ? [{ l, runs: broadWay(l, wide, 3 * css, true) }] : [])).filter((r) => r.runs) : [];
  if (!places.length && !strips.length && !realms.length) return null;

  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const px = (x: number) => (x - x0) / mpp;
  const py = (y: number) => (y - y0) / mpp;
  for (const r of realms) realm(ctx, r.runs, r.l.color ?? style.border, r.l.fill ?? 0.09, px, py);

  // ---- what lies on the sheet
  const standing: Standing[] = [];
  const paving = perM > 2 ? pattern(ctx, art.textures.get('cobble'), win) : null;
  if (perM >= PLOTS_FROM) for (const p of places) plots(ctx, p, false, win, style, wide, art, standing, paving);
  const broad: Strip[] = [];
  ctx.lineCap = 'round';
  for (const s of strips) {
    if (s.half >= BROAD * u) {
      broad.push(s);
      continue;
    }
    ctx.strokeStyle = style.road;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 0.9 * u;
    for (const r of s.runs) {
      ctx.beginPath();
      r.pts.forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  roads(ctx, broad, px, py, style, u, paving, perM > 2 ? pattern(ctx, art.textures.get('track'), win) : null, pavingShown(perM), mpp);
  if (perM >= PLOTS_FROM) for (const p of places) plots(ctx, p, true, win, style, wide, art, standing, paving);
  for (const s of broad) for (const b of s.bridges) drawBridge(ctx, b, !!s.line.paved, { px, py, ppm: 1 / mpp, u, style }, s.line.crossing);

  // ---- what stands
  const hv: HouseView = { x0, y0, ppm: 1 / mpp, u, rise: 0.25 + 0.75 * doc.view.tilt, style };
  for (const p of places) {
    if (perM < HOUSES_FROM) {
      mass(ctx, p, { x0, y0, mpp, u, box: wide }, style);
      continue;
    }
    for (const b of joinedWalls(p)) {
      if (isFence(b)) {
        standFence(ctx, b, win, style, standing);
        continue;
      }
      const r = b.kind === 'windmill' || b.kind === 'crane' ? b.w * 1.15 : Math.hypot(b.w, b.d) / 2;
      const up = tallM(b, hv.rise);
      if (b.x + r + up < box.x0 || b.x - r > box.x1 || b.y + r + 3 < box.y0 || b.y - r - up > box.y1) continue;
      const front = Math.abs(Math.sin(b.rot)) * b.w * 0.5 + Math.abs(Math.cos(b.rot)) * b.d * 0.5;
      standing.push({ y: py(b.y + front * 0.5), draw: () => drawBuilding(ctx, b, hv) });
      byTheHouse(ctx, b, win, art, standing);
    }
  }
  standing.sort((a, b) => a.y - b.y);
  for (const o of standing) o.draw();
  return canvas;
}

const sheets = new WeakMap<Texture, OffscreenCanvas[]>();
/** The sides of a texture told in metres. */
const PAVING_M = 8;

/** A texture laid on the map as large as life, to fill roads and squares with. */
function pattern(ctx: Ctx, t: Texture | undefined, win: Window): CanvasPattern | null {
  if (!t) return null;
  let list = sheets.get(t);
  if (!list) {
    const c = new OffscreenCanvas(t.size, t.size);
    const q = c.getContext('2d')!;
    const img = q.createImageData(t.size, t.size);
    for (let i = 0, k = 0; i < img.data.length; i += 4, k += 3) {
      img.data[i] = t.px[k];
      img.data[i + 1] = t.px[k + 1];
      img.data[i + 2] = t.px[k + 2];
      img.data[i + 3] = 255;
    }
    q.putImageData(img, 0, 0);
    list = [c];
    while (list[list.length - 1].width > 32) {
      const last = list[list.length - 1];
      const half = new OffscreenCanvas(last.width / 2, last.height / 2);
      const h = half.getContext('2d')!;
      h.imageSmoothingQuality = 'high';
      h.drawImage(last, 0, 0, half.width, half.height);
      list.push(half);
    }
    sheets.set(t, list);
  }
  const side = PAVING_M / win.mpp;
  const c = list.findLast((q) => q.width >= side) ?? list[0];
  const p = ctx.createPattern(c, 'repeat');
  const k = side / c.width;
  const mod = (v: number) => -(((v % PAVING_M) + PAVING_M) % PAVING_M) / win.mpp;
  p?.setTransform(new DOMMatrix([k, 0, 0, k, mod(win.x0), mod(win.y0)]));
  return p;
}

// ------------------------------------------------------------------ lines

const shape = (ctx: Ctx, outlines: Pt[][]) => {
  ctx.beginPath();
  for (const o of outlines) {
    ctx.moveTo(o[0][0], o[0][1]);
    for (let i = 1; i < o.length; i++) ctx.lineTo(o[i][0], o[i][1]);
    ctx.closePath();
  }
};

/** A road broad enough to be drawn as broad as it is. */
interface Strip {
  line: DrawnLine;
  runs: Run[];
  /** Half its breadth, pixels. */
  half: number;
  bridges: Bridge[];
}

/** Roads and streets: the pen's line about all of them first and their ground over it, so that where they meet they are one. */
function roads(ctx: Ctx, list: Strip[], px: (x: number) => number, py: (y: number) => number, style: DrawnStyle, u: number, paving: CanvasPattern | null, earth: CanvasPattern | null, shown: number, mpp: number) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const trace = (r: Run) => {
    ctx.beginPath();
    r.pts.forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
  };
  for (const pen of [true, false])
    for (const s of list) {
      ctx.strokeStyle = pen ? style.ink : s.line.paved ? lit(style.roadFill, 0.93) : style.roadFill;
      ctx.lineWidth = s.half * 2 + (pen ? 1.6 * u : 0);
      for (const r of s.runs) {
        trace(r);
        if (pen) {
          // (a solid line in a paler ink: one half seen through would show its joints)
          ctx.strokeStyle = lit(style.ink, 1.3);
        }
        ctx.stroke();
      }
    }
  // (from near: the stones of a paved street, the pebbles of a road)
  if (shown > 0) {
    for (const paved of [false, true]) {
      ctx.globalAlpha = shown * (style.id === 'plan' ? 0.25 : paved ? 0.8 : 0.5);
      for (const s of list) {
        const fill = paved ? paving : earth;
        if (!!s.line.paved !== paved || !fill) continue;
        ctx.strokeStyle = fill;
        ctx.lineWidth = s.half * 2;
        for (const r of s.runs) {
          trace(r);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  for (const s of list) if (!s.line.paved) tracks(ctx, s.runs, s.half, px, py, style, u, mpp);
}

function tracks(ctx: Ctx, runs: Run[], half: number, px: (x: number) => number, py: (y: number) => number, style: DrawnStyle, u: number, mpp: number) {
  // (cart tracks, close up)
  if (half > 5 * u) {
    ctx.strokeStyle = style.road;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = u;
    for (const r of runs)
      for (const side of [-1, 1]) {
        ctx.beginPath();
        const aside = half * 0.4 * side * mpp;
        beside(r, () => aside).forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
        ctx.stroke();
      }
    ctx.globalAlpha = 1;
  }
}

/** The ground a closed border holds, washed with its colour. */
function realm(ctx: Ctx, ring: Run[] | null, color: string, fill: number, px: (x: number) => number, py: (y: number) => number) {
  if (!ring || fill <= 0) return;
  ctx.fillStyle = color;
  ctx.globalAlpha = fill;
  shape(ctx, ring.map((r) => r.pts.map((p): Pt => [px(p[0]), py(p[1])])));
  ctx.fill();
  ctx.globalAlpha = 1;
}

