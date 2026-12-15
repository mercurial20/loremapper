import { biomeOf, SOFTNESS } from '../../model/drawn/biomes';
import { clearField, noise, readField, riverHalf, windowFields, type Lattice } from '../../model/drawn/fields';
import { alongOf, wayOf, type Run } from '../../model/drawn/lines';
import { builtBox } from '../../model/drawn/places';
import { meets, type Box, type DrawnBiome, type DrawnDoc, type DrawnLine, type DrawnPlace, type Pt } from '../../model/drawn/types';
import { pick, type Art, type Texture } from './art';
import { drawBuilding, lit, tallM, type HouseView } from './house';
import { HOUSES_FROM, mass, MASS_FROM, PLOTS_FROM } from './mass';
import { byTheHouse, pavingShown, plots, type Bound } from './plots';
import { sow } from './sow';
import { FLAT_Y, type Ctx, type Standing, type Window } from './standing';
import type { DrawnStyle, Rgb } from './styles';

export type { Window } from './standing';

/*
 * A piece of the drawn map, painted. It is the same function for the screen's tiles, for a
 * picture to save and for a biome's sample: a window of the map, a scale, and a canvas.
 *
 * First the sheet, point by point, from the fields of fields.ts: the paper, the water with its
 * ripples, the biomes' grounds, the shore's line. Then what lies on it (a trace picture, fields,
 * rivers, roads), and last what stands up (mountains, trees, houses), the farther up the sheet
 * first, so the nearer hides the farther. Whatever decides where a thing stands is told by the
 * map alone, so neighbouring tiles agree without knowing of one another.
 */

/** The lattice of the fields: a point every so many pixels. */
const lattice = (u: number) => (u >= 1.5 ? 4 : 2);
/** How far out from a shore distances are told, css pixels. */
const REACH = 46;
/** And at the least, metres, once one is near enough to see a beach. */
const SHORE_M = 16;
/** A settlement's ground is clear of woods this far out, metres. */
const GLADE_M = 14;
/** The tallest that may stand below the window and reach into it, metres: what is seen once trees are larger than the margin. */
const TALL_M = 30;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const hex = (c: string): Rgb => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

/** Reads a texture between its points, wherever on the map: `k` of its points to a pixel. */
function sampler(t: Texture | undefined, win: Window, scale: number) {
  if (!t) return null;
  const n = t.size;
  // (a texture is drawn at a size between the screen's points and the picture's, so it is neither coarse nor lost)
  const k = 1 / (Math.max(0.1, scale) * (win.u > 1 ? win.u * 0.72 : 1));
  const mod = (v: number) => ((v % n) + n) % n;
  const bx = mod((win.x0 / win.mpp) * k);
  const by = mod((win.y0 / win.mpp) * k);
  const px = t.px;
  const out = new Float32Array(3);
  return (i: number, j: number) => {
    const x = bx + i * k;
    const y = by + j * k;
    const x0 = x | 0;
    const y0 = y | 0;
    const fx = x - x0;
    const fy = y - y0;
    const xa = x0 % n;
    const xb = xa + 1 === n ? 0 : xa + 1;
    const ya = (y0 % n) * n;
    const yb = ya + n === n * n ? 0 : ya + n;
    const a = (ya + xa) * 3;
    const b = (ya + xb) * 3;
    const c = (yb + xa) * 3;
    const d = (yb + xb) * 3;
    for (let q = 0; q < 3; q++) {
      const top = px[a + q] + (px[b + q] - px[a + q]) * fx;
      const low = px[c + q] + (px[d + q] - px[c + q]) * fx;
      out[q] = top + (low - top) * fy;
    }
    return out;
  };
}

export interface PaintNeeds {
  doc: DrawnDoc;
  art: Art;
  style: DrawnStyle;
  /** Only the sheet and the biomes' drawings (a biome's sample). */
  bare?: boolean;
}

export function paintWindow(ctx: Ctx, win: Window, needs: PaintNeeds) {
  const { doc, art, style } = needs;
  const { mpp, w, h, u, x0, y0 } = win;
  const s = lattice(u);
  // (things stand up from below the window's edge and lean in from its sides)
  const M = Math.ceil((86 * u) / s) * s;
  const g: Lattice = { x0: x0 - M * mpp, y0: y0 - M * mpp, step: s * mpp, nx: Math.ceil((w + 2 * M) / s) + 1, ny: Math.ceil((h + 2 * M) / s) + 1 };
  // (from near the shore is told in metres: a beach, the shallows)
  const reach = Math.max(REACH * u * mpp, u * mpp < 1 ? SHORE_M : 0);
  const riverFrom = 5 * u * mpp;
  const biomes = new Map<string, DrawnBiome>();
  const soft = (id: string) => {
    const b = biomeOf(doc, id);
    if (b) biomes.set(id, b);
    return b ? SOFTNESS[b.edge] : 0.3;
  };
  const { land, ground, cover } = windowFields(doc, g, { reach, riverFrom }, soft);
  const box: Box = { x0, y0, x1: x0 + w * mpp, y1: y0 + h * mpp };
  const wide: Box = { x0: g.x0, y0: g.y0, x1: box.x1 + M * mpp, y1: box.y1 + M * mpp };
  const perM = 1 / mpp / u;
  const places = needs.bare || perM < MASS_FROM ? [] : Object.values(doc.places).filter((p) => (p.buildings.length > 0 || p.plots.length > 0) && meets({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h }, wide));
  const yards = places.flatMap((p) => yardsOf(p, wide));
  const gladeM = Math.max(GLADE_M, 10 * u * mpp);
  const glade = yards.length ? clearField(g, gladeM, yards) : null;
  if (glade) thinWoods(cover, biomes, glade, gladeM);

  sheet(ctx, win, g, M, ground, cover.ids.map((id, i) => ({ biome: biomes.get(id), share: cover.share[i] })).filter((c): c is { biome: DrawnBiome; share: Float32Array } => !!c.biome), needs);

  const px = (x: number) => (x - x0) / mpp;
  const py = (y: number) => (y - y0) / mpp;

  // ---- what lies on the sheet
  const bound: Bound[] = [];
  const standing: Standing[] = [];
  const paving = perM > 2 ? pattern(ctx, art.textures.get('cobble'), win) : null;
  if (perM >= PLOTS_FROM) for (const p of places) plots(ctx, p, false, win, style, wide, art, standing, paving);

  const lines = needs.bare ? [] : Object.values(doc.lines);
  const deepAt = (x: number, y: number) => readField(ground, g, x, y) / mpp;
  for (const l of lines) {
    if (l.kind !== 'river') continue;
    const runs = wayOf(l, wide, 3 * u * mpp);
    if (!runs) continue;
    for (const r of runs) bound.push({ pts: r.pts, half: (i) => Math.max(riverHalf(l, r.t[i]), 0.8 * u * mpp) + 3 * u * mpp });
    river(ctx, runs, (t) => riverHalf(l, t) / mpp, u, px, py, (x, y) => readField(land, g, x, y) / mpp, style);
  }
  const broad: Strip[] = [];
  ctx.lineCap = 'round';
  for (const l of lines) {
    if (l.kind !== 'road') continue;
    // (a street is seen once it is a line among houses; a road of the country from any distance, in dashes)
    if (l.place && l.width * perM < 0.35) continue;
    const runs = wayOf(l, wide, 3 * u * mpp);
    if (!runs) continue;
    for (const r of runs) bound.push({ pts: r.pts, half: () => Math.max(l.width / 2 + 2, (l.place ? 1 : 4) * u * mpp) });
    const half = l.width / 2 / mpp;
    if (half >= 1.1 * u) {
      broad.push({ line: l, runs, half });
      continue;
    }
    ctx.strokeStyle = style.road;
    ctx.globalAlpha = l.place ? 0.5 : 0.95;
    ctx.lineWidth = (l.place ? 0.9 : 1.7) * u;
    if (l.place)
      for (const r of runs) {
        ctx.beginPath();
        r.pts.forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
        ctx.stroke();
      }
    else {
      const along = alongOf(l);
      for (const r of runs) dashes(ctx, r, (t) => along(t) / mpp, [5.5 * u, 4.6 * u], px, py);
    }
    ctx.globalAlpha = 1;
  }
  roads(ctx, broad, px, py, style, u, paving, perM > 2 ? pattern(ctx, art.textures.get('track'), win) : null, pavingShown(perM));
  if (perM >= PLOTS_FROM) for (const p of places) plots(ctx, p, true, win, style, wide, art, standing, paving);
  for (const s of broad) for (const r of s.runs) bridge(ctx, r, wet(r, deepAt, u), s.half, px, py, style, u);
  if (doc.view.borders)
    for (const l of lines) {
      if (l.kind !== 'border') continue;
      const along = alongOf(l);
      if (l.closed) realm(ctx, wayOf(l, wide, 3 * u * mpp, true), l.color ?? style.border, px, py);
      const runs = wayOf(l, wide, 3 * u * mpp);
      if (runs) border(ctx, runs, px, py, l.color ?? style.border, u, (t) => along(t) / mpp);
    }

  // ---- what stands
  const hv: HouseView = { x0, y0, ppm: 1 / mpp, u, rise: 0.25 + 0.75 * doc.view.tilt, style };
  const near = perM >= HOUSES_FROM;
  for (const p of places) if (!near) mass(ctx, p, { x0, y0, mpp, u, box: wide }, style);
  if (near)
    for (const p of places)
      for (const b of p.buildings) {
        const r = Math.max(b.w, b.d) / 2;
        const up = tallM(b, hv.rise);
        if (b.x + r + up < box.x0 || b.x - r > box.x1 || b.y + r + 3 < box.y0 || b.y - r - up > box.y1) continue;
        const front = Math.abs(Math.sin(b.rot)) * b.w * 0.5 + Math.abs(Math.cos(b.rot)) * b.d * 0.5;
        standing.push({ y: py(b.y + front * 0.5), draw: () => drawBuilding(ctx, b, hv) });
        byTheHouse(ctx, b, win, art, standing);
      }
  for (const id in needs.bare ? {} : doc.stamps) {
    const st = doc.stamps[id];
    const tall = st.size / mpp;
    if (tall < 3 * u || tall > 2600 * u) continue;
    const role = art.roles.get(st.art);
    if (!role) continue;
    const v = role.variants[((st.variant % role.variants.length) + role.variants.length) % role.variants.length];
    const across = tall * (v?.aspect ?? 1);
    const X = px(st.x);
    const Y = py(st.y);
    const r = st.rot ? Math.hypot(across, tall) / 2 : 0;
    if (X + Math.max(across / 2, r) < 0 || X - Math.max(across / 2, r) > w || Y + Math.max(tall * (1 - role.foot), r) + 2 < 0 || Y - Math.max(tall, r) > h) {
      if (!role.land || !meets({ x0: st.x - st.size, y0: st.y - st.size, x1: st.x + st.size, y1: st.y + st.size }, wide)) continue;
    }
    // (a drawing far larger than the screen is no drawing: it thins away, and the ground under it is seen)
    const alpha = 1 - clamp01((tall / u - 900) / 1500);
    if (role.land && alpha > 0.3) {
      const hw = (across * mpp) / 2;
      bound.push({ pts: [[st.x - hw * 0.62, st.y - st.size * 0.12], [st.x + hw * 0.62, st.y - st.size * 0.12]], half: () => st.size * 0.16 });
    }
    standing.push({
      y: role.flat ? FLAT_Y : Y,
      draw: () => {
        const d = pick(art, st.art, st.variant, tall);
        if (!d) return;
        ctx.globalAlpha = alpha;
        if (st.flip || st.rot) {
          ctx.save();
          ctx.translate(X, Y);
          if (st.rot) ctx.rotate(st.rot);
          if (st.flip) ctx.scale(-1, 1);
          ctx.drawImage(d.img, -across / 2, -tall * d.role.foot, across, tall);
          ctx.restore();
        } else ctx.drawImage(d.img, X - across / 2, Y - tall * d.role.foot, across, tall);
        ctx.globalAlpha = 1;
      },
    });
  }
  if (doc.view.trees) {
    // (a tree far larger than the window's margin stands below it and reaches in: then the ground is asked again, farther about and coarser)
    const soil = M * mpp >= TALL_M ? { g, ground, cover } : widerSoil(doc, win, s, reach, riverFrom, soft);
    const clear = clearField(soil.g, gladeM, yards.length ? [...bound, ...yards] : bound);
    if (soil.g !== g && yards.length) thinWoods(soil.cover, biomes, clear, gladeM);
    sow(ctx, win, { ...soil, biomes, clear, bare: !needs.bare }, art, standing);
  }

  standing.sort((a, b) => a.y - b.y);
  for (const o of standing) o.draw();
}

/** The ground that a settlement's houses and plots hold. */
function yardsOf(p: DrawnPlace, box: Box): Bound[] {
  const out: Bound[] = [];
  const hold = (o: { x: number; y: number; w: number; d: number; rot: number }, more: number) => {
    const r = Math.hypot(o.w, o.d) / 2;
    if (o.x + r < box.x0 || o.x - r > box.x1 || o.y + r < box.y0 || o.y - r > box.y1) return;
    const long = o.w > o.d;
    const e = Math.max(0.1, Math.abs(o.w - o.d) / 2);
    const c = Math.cos(o.rot) * e;
    const s = Math.sin(o.rot) * e;
    const half = Math.min(o.w, o.d) / 2 + more;
    out.push({ pts: long ? [[o.x - c, o.y - s], [o.x + c, o.y + s]] : [[o.x + s, o.y - c], [o.x - s, o.y + c]], half: () => half });
  };
  for (const b of p.buildings) hold(b, 1);
  for (const q of p.plots) hold(q, 0);
  // (no tree grows in a castle's court)
  if (p.what === 'castle') {
    const c = builtBox(p);
    hold({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, w: c.x1 - c.x0, d: c.y1 - c.y0, rot: 0 }, 0);
  }
  return out;
}

type Cover = ReturnType<typeof windowFields>['cover'];

/** No wood stands among the houses, nor its floor lies there. */
function thinWoods(cover: Cover, biomes: Map<string, DrawnBiome>, away: Float32Array, reach: number) {
  cover.ids.forEach((id, c) => {
    const b = biomes.get(id);
    if (!b || b.density < 0.4 || !b.plants.some((p) => p.heightM >= 5)) return;
    const f = cover.share[c];
    for (let k = 0; k < f.length; k++) f[k] *= clamp01((away[k] / reach) * 1.4 - 0.15);
  });
}

/** The fields about a window as far as a tall tree reaches into it. Its lattice lies where the map has it and not the window, so neighbours agree. */
function widerSoil(doc: DrawnDoc, win: Window, s: number, reach: number, riverFrom: number, soft: (id: string) => number) {
  const span = Math.max(win.w, win.h) * win.mpp + 2 * TALL_M;
  const fine = s * win.mpp;
  const step = fine * 2 ** Math.max(0, Math.ceil(Math.log2(span / fine / 180)));
  const from = (v: number) => Math.floor((v - TALL_M) / step) * step;
  const g: Lattice = { x0: from(win.x0), y0: from(win.y0), step, nx: Math.ceil(span / step) + 2, ny: Math.ceil(span / step) + 2 };
  const { ground, cover } = windowFields(doc, g, { reach, riverFrom }, soft);
  return { g, ground, cover };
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

// ------------------------------------------------------------------ the sheet

function sheet(ctx: Ctx, win: Window, g: Lattice, M: number, ground: Float32Array, covers: { biome: DrawnBiome; share: Float32Array }[], needs: PaintNeeds) {
  const { style, art } = needs;
  const { w, h, u, mpp } = win;
  const s = lattice(u);
  const img = ctx.createImageData(w, h);
  const out = img.data;
  const land = style.land.texture ? sampler(art.textures.get(style.land.texture), win, 1) : null;
  const water = style.water.texture ? sampler(art.textures.get(style.water.texture), win, 1) : null;
  const ink = hex(style.ink);
  const L = style.land;
  const W = style.water;
  const S = style.shore;
  const layers = covers.map((c) => {
    const b = c.biome;
    return { share: c.share, read: sampler(art.textures.get(b.texture), win, b.scale), tint: hex(b.tint), amount: b.tintAmount, light: b.light, strength: Math.min(1, b.strength * style.biome), edge: b.edge };
  });
  const toPx = 1 / mpp / u;
  // (from near a shore is as broad as it is: the shallows, the beach, the ripples off it)
  const shallowAt = Math.max(W.shallowAt, 9 * toPx);
  const beach = Math.max(15, 3.2 * toPx);
  const swell = Math.max(1, toPx / 9);
  const { nx } = g;
  const off = M / s;
  const row = new Float32Array(w);
  const rows = layers.map(() => new Float32Array(w));
  const between = (f: Float32Array, j: number, into: Float32Array) => {
    const v = j / s + off;
    const j0 = Math.floor(v);
    const fv = v - j0;
    const a = j0 * nx + off;
    const b = a + nx;
    let left = f[a] + (f[b] - f[a]) * fv;
    for (let i = 0, c = 1; i < w; c++) {
      const right = f[a + c] + (f[b + c] - f[a + c]) * fv;
      for (let q = 0; q < s && i < w; q++, i++) into[i] = left + ((right - left) * q) / s;
      left = right;
    }
  };
  // (broad light and shade of the paper, which never repeats as a texture does)
  const shade = new Float32Array(ground.length);
  for (let y = 0, k = 0; y < g.ny; y++)
    for (let x = 0; x < nx; x++, k++) {
      const X = (g.x0 + x * g.step) * toPx;
      const Y = (g.y0 + y * g.step) * toPx;
      shade[k] = 1 + style.shade * (noise(X / 210, Y / 170) + 0.6 * noise(X / 83 + 40, Y / 71 + 12));
    }
  const light = new Float32Array(w);
  const half = S.width / 2;
  const soft = 0.5 / u;
  for (let j = 0, k = 0; j < h; j++) {
    between(ground, j, row);
    between(shade, j, light);
    for (let c = 0; c < layers.length; c++) between(layers[c].share, j, rows[c]);
    const wy = j / (9 * u) + (win.y0 / mpp / (9 * u)) % 256;
    const wx0 = (win.x0 / mpp / (9 * u)) % 256;
    for (let i = 0; i < w; i++, k += 4) {
      const d = row[i] * toPx;
      let r: number;
      let gr: number;
      let b: number;
      if (d < 0) {
        if (water) {
          const t = water(i, j);
          r = t[0] + (W.color[0] - t[0]) * W.amount;
          gr = t[1] + (W.color[1] - t[1]) * W.amount;
          b = t[2] + (W.color[2] - t[2]) * W.amount;
        } else [r, gr, b] = W.color;
        // paler towards the shore
        const near = 1 + d / shallowAt;
        if (near > 0) {
          const a = near * near * 0.85;
          r += (W.shallow[0] - r) * a;
          gr += (W.shallow[1] - gr) * a;
          b += (W.shallow[2] - b) * a;
        }
        // ripples: lines that follow the shore, fainter farther out, broken here and there
        if (d > -30 * swell)
          for (let q = 0; q < S.ripples.length; q++) {
            const o = Math.abs(-d - S.ripples[q] * swell);
            if (o > 1.2) continue;
            const gap = clamp01(0.75 + 1.5 * noise(wx0 + i / (9 * u) + q * 17, wy + q * 31));
            const a = clamp01(0.95 - o) * (0.62 - 0.17 * q) * gap;
            r += (S.rippleInk[0] - r) * a;
            gr += (S.rippleInk[1] - gr) * a;
            b += (S.rippleInk[2] - b) * a;
          }
      } else {
        let grain = 0.5;
        if (land) {
          const t = land(i, j);
          r = t[0] + (L.color[0] - t[0]) * L.amount;
          gr = t[1] + (L.color[1] - t[1]) * L.amount;
          b = t[2] + (L.color[2] - t[2]) * L.amount;
        } else [r, gr, b] = L.color;
        for (let c = 0; c < layers.length; c++) {
          let a = rows[c][i];
          if (a < 0.004) continue;
          const y = layers[c];
          if (!y.read) continue;
          const t = y.read(i, j);
          if (y.edge !== 'soft') {
            grain = y.edge === 'ragged' ? 0.5 + 0.42 * noise(wx0 + i / (3.5 * u), wy * 2.57) : 0.5;
            a = clamp01((a - grain) * (y.edge === 'ragged' ? 6 : 9) + 0.5);
          }
          a *= y.strength;
          const q = y.amount;
          const tr = (t[0] + ((t[0] * y.tint[0]) / 190 - t[0]) * q) * y.light;
          const tg = (t[1] + ((t[1] * y.tint[1]) / 190 - t[1]) * q) * y.light;
          const tb = (t[2] + ((t[2] * y.tint[2]) / 190 - t[2]) * q) * y.light;
          r += (tr - r) * a;
          gr += (tg - gr) * a;
          b += (tb - b) * a;
        }
        // the burnt edge
        if (S.burn && d < beach) {
          const a = (1 - d / beach) ** 2 * S.burn;
          r += (S.burnInk[0] - r) * a;
          gr += (S.burnInk[1] - gr) * a;
          b += (S.burnInk[2] - b) * a;
        }
      }
      r *= light[i];
      gr *= light[i];
      b *= light[i];
      const e = d < 0 ? -d : d;
      if (e < half + 1.4) {
        // (the pen pressed here more, there less)
        const t = half * (0.82 + 0.42 * noise(wx0 + i / (9 * u) + 91, wy + 7));
        const a = clamp01((t - e) / (2 * soft) + 0.5) * 0.94;
        r += (ink[0] - r) * a;
        gr += (ink[1] - gr) * a;
        b += (ink[2] - b) * a;
      }
      out[k] = r;
      out[k + 1] = gr;
      out[k + 2] = b;
      out[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// ------------------------------------------------------------------ lines

/** The two sides of a run `half` pixels out from it, as one outline. */
function sides(r: Run, half: (i: number) => number, px: (x: number) => number, py: (y: number) => number, keep?: (i: number) => boolean): Pt[][] {
  const out: Pt[][] = [];
  let L: Pt[] = [];
  let R: Pt[] = [];
  const end = () => {
    if (L.length > 1) out.push([...L, ...R.reverse()]);
    L = [];
    R = [];
  };
  const n = r.pts.length;
  for (let i = 0; i < n; i++) {
    if (keep && !keep(i)) {
      end();
      continue;
    }
    const a = r.pts[Math.max(0, i - 1)];
    const b = r.pts[Math.min(n - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const h = half(i);
    const x = px(r.pts[i][0]);
    const y = py(r.pts[i][1]);
    const nx = (-(b[1] - a[1]) / l) * h;
    const ny = ((b[0] - a[0]) / l) * h;
    L.push([x + nx, y + ny]);
    R.push([x - nx, y - ny]);
  }
  end();
  return out;
}

const shape = (ctx: Ctx, outlines: Pt[][]) => {
  ctx.beginPath();
  for (const o of outlines) {
    ctx.moveTo(o[0][0], o[0][1]);
    for (let i = 1; i < o.length; i++) ctx.lineTo(o[i][0], o[i][1]);
    ctx.closePath();
  }
};

/** A river's narrow part, drawn as a line: what is broad is cut into the sheet with the sea (see fields.ts). `deep`: pixels inside the land. */
function river(ctx: Ctx, runs: Run[], half: (t: number) => number, u: number, px: (x: number) => number, py: (y: number) => number, deep: (x: number, y: number) => number, style: DrawnStyle) {
  for (const r of runs) {
    const thin = (i: number) => half(r.t[i]) < 3 * u;
    const wide = (i: number) => Math.max(half(r.t[i]), u * (0.42 + 0.55 * Math.min(1, r.t[i] * 1.6)));
    ctx.fillStyle = style.ink;
    ctx.globalAlpha = 0.9;
    shape(ctx, sides(r, (i) => wide(i) + 0.75 * u, px, py, (i) => thin(i) && deep(r.pts[i][0], r.pts[i][1]) > 0.5 * u));
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = style.river;
    shape(ctx, sides(r, wide, px, py, (i) => thin(i) && deep(r.pts[i][0], r.pts[i][1]) > -2.5 * u));
    ctx.fill();
  }
}

/** A road broad enough to be drawn as broad as it is. */
interface Strip {
  line: DrawnLine;
  runs: Run[];
  /** Half its breadth, pixels. */
  half: number;
}

/** Roads and streets: the pen's line about all of them first and their ground over it, so that where they meet they are one. */
function roads(ctx: Ctx, list: Strip[], px: (x: number) => number, py: (y: number) => number, style: DrawnStyle, u: number, paving: CanvasPattern | null, earth: CanvasPattern | null, shown: number) {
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
  for (const s of list) if (!s.line.paved) tracks(ctx, s.runs, s.half, px, py, style, u);
}

function tracks(ctx: Ctx, runs: Run[], half: number, px: (x: number) => number, py: (y: number) => number, style: DrawnStyle, u: number) {
  // (cart tracks, close up)
  if (half > 5 * u) {
    ctx.strokeStyle = style.road;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = u;
    for (const r of runs)
      for (const side of [-1, 1]) {
        ctx.beginPath();
        r.pts.forEach((p, i) => {
          const a = r.pts[Math.max(0, i - 1)];
          const b = r.pts[Math.min(r.pts.length - 1, i + 1)];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const x = px(p[0]) - ((b[1] - a[1]) / l) * half * 0.4 * side;
          const y = py(p[1]) + ((b[0] - a[0]) / l) * half * 0.4 * side;
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        ctx.stroke();
      }
    ctx.globalAlpha = 1;
  }
}

/** Where a road goes over water: stretches of its points. */
function wet(r: Run, deep: (x: number, y: number) => number, u: number): [number, number][] {
  const out: [number, number][] = [];
  let from = -1;
  r.pts.forEach((p, i) => {
    const w = deep(p[0], p[1]) < -0.3 * u;
    if (w && from < 0) from = i;
    if ((!w || i === r.pts.length - 1) && from >= 0) {
      out.push([Math.max(0, from - 1), Math.min(r.pts.length - 1, i)]);
      from = -1;
    }
  });
  return out;
}

function bridge(ctx: Ctx, r: Run, spans: [number, number][], half: number, px: (x: number) => number, py: (y: number) => number, style: DrawnStyle, u: number) {
  for (const [a, b] of spans) {
    const piece: Run = { pts: r.pts.slice(a, b + 1), t: r.t.slice(a, b + 1) };
    if (piece.pts.length < 2) continue;
    for (const o of sides(piece, () => half * 1.25, px, py)) {
      shape(ctx, [o]);
      ctx.fillStyle = style.walls.light;
      ctx.fill();
      ctx.strokeStyle = style.ink;
      ctx.lineWidth = 1.5 * u;
      ctx.stroke();
      const n = o.length / 2;
      ctx.lineWidth = 0.6 * u;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        ctx.moveTo(o[i][0], o[i][1]);
        ctx.lineTo(o[o.length - 1 - i][0], o[o.length - 1 - i][1]);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

/** A run drawn in dashes: their lengths and the gaps between, by turns, pixels; `along`: how far along its way a share of it lies. */
function dashes(ctx: Ctx, r: Run, along: (t: number) => number, pattern: number[], px: (x: number) => number, py: (y: number) => number) {
  const period = pattern.reduce((a, b) => a + b, 0);
  const marks: number[] = [0];
  for (const v of pattern) marks.push(marks[marks.length - 1] + v);
  ctx.beginPath();
  for (let i = 0; i < r.pts.length - 1; i++) {
    const s0 = along(r.t[i]);
    const s1 = along(r.t[i + 1]);
    const [ax, ay] = [px(r.pts[i][0]), py(r.pts[i][1])];
    const [bx, by] = [px(r.pts[i + 1][0]), py(r.pts[i + 1][1])];
    if (s1 <= s0) continue;
    for (let n = Math.floor(s0 / period); n * period < s1; n++)
      for (let q = 0; q < pattern.length; q += 2) {
        const a = Math.max(s0, n * period + marks[q]);
        const b = Math.min(s1, n * period + marks[q + 1]);
        if (b <= a) continue;
        const f = (a - s0) / (s1 - s0);
        const g = (b - s0) / (s1 - s0);
        ctx.moveTo(ax + (bx - ax) * f, ay + (by - ay) * f);
        ctx.lineTo(ax + (bx - ax) * g, ay + (by - ay) * g);
      }
  }
  ctx.stroke();
}

/** The ground a closed border holds, washed with its colour. */
function realm(ctx: Ctx, ring: Run[] | null, color: string, px: (x: number) => number, py: (y: number) => number) {
  if (!ring) return;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.09;
  shape(ctx, ring.map((r) => r.pts.map((p): Pt => [px(p[0]), py(p[1])])));
  ctx.fill();
  ctx.globalAlpha = 1;
}

function border(ctx: Ctx, runs: Run[], px: (x: number) => number, py: (y: number) => number, color: string, u: number, along: (t: number) => number) {
  for (const r of runs) {
    ctx.beginPath();
    r.pts.forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
    ctx.lineCap = 'butt';
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = 9 * u;
    ctx.stroke();
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1.8 * u;
    dashes(ctx, r, along, [9 * u, 4 * u, 1.8 * u, 4 * u], px, py);
    ctx.globalAlpha = 1;
  }
}
