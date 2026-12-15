import { hash2 } from '../../core/math';
import type { Plot } from '../../model/plots';
import { biomeOf, SOFTNESS } from '../../model/drawn/biomes';
import { clearField, noise, readField, riverHalf, windowFields, type Lattice } from '../../model/drawn/fields';
import { alongOf, wayOf, type Run } from '../../model/drawn/lines';
import { meets, type Box, type DrawnBiome, type DrawnDoc, type DrawnPlace, type Pt } from '../../model/drawn/types';
import { pick, type Art, type Texture } from './art';
import { drawBuilding, tallM, type HouseView } from './house';
import type { DrawnStyle, Rgb } from './styles';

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

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface Window {
  /** The north-west corner, metres. */
  x0: number;
  y0: number;
  /** Metres to a pixel. */
  mpp: number;
  /** The picture's sides, pixels. */
  w: number;
  h: number;
  /** Pixels to a css pixel: what is as broad on the screen at any scale (a pen's line) is told in these. */
  u: number;
}

/** The lattice of the fields: a point every so many pixels. */
const lattice = (u: number) => (u >= 1.5 ? 4 : 2);
/** How far out from a shore distances are told, css pixels. */
const REACH = 46;
/** Trees are drawn this tall and down to half of it, css pixels, until they come to their true height. */
const TREE_PX = 21;
/** The height all plants' heights are told against, metres. */
const TREE_M = 17;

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

interface Standing {
  /** Where its foot is, pixels down the picture. */
  y: number;
  draw(): void;
}

export interface PaintNeeds {
  doc: DrawnDoc;
  art: Art;
  style: DrawnStyle;
  /** Only the sheet and the biomes' drawings (a biome's sample). */
  bare?: boolean;
}

/** How much of a place's plan is worth drawing: none of it until a house is a couple of pixels broad. */
export const planShows = (p: Pick<DrawnPlace, 'w' | 'h' | 'buildings'>, mpp: number, u: number) => p.buildings.length > 0 && (Math.max(p.w, p.h) / mpp / u >= 130 || 9 / mpp / u >= 1.1);

export function paintWindow(ctx: Ctx, win: Window, needs: PaintNeeds) {
  const { doc, art, style } = needs;
  const { mpp, w, h, u, x0, y0 } = win;
  const s = lattice(u);
  // (things stand up from below the window's edge and lean in from its sides)
  const M = Math.ceil((86 * u) / s) * s;
  const g: Lattice = { x0: x0 - M * mpp, y0: y0 - M * mpp, step: s * mpp, nx: Math.ceil((w + 2 * M) / s) + 1, ny: Math.ceil((h + 2 * M) / s) + 1 };
  const reach = REACH * u * mpp;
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

  sheet(ctx, win, g, M, ground, cover.ids.map((id, i) => ({ biome: biomes.get(id), share: cover.share[i] })).filter((c): c is { biome: DrawnBiome; share: Float32Array } => !!c.biome), needs);

  const px = (x: number) => (x - x0) / mpp;
  const py = (y: number) => (y - y0) / mpp;

  // ---- what lies on the sheet
  const bound: { pts: Pt[]; half: (i: number) => number }[] = [];
  const standing: Standing[] = [];
  const places = needs.bare ? [] : Object.values(doc.places).filter((p) => planShows(p, mpp, u) && meets({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h }, wide));
  for (const p of places) plots(ctx, p, win, style, wide, bound);

  const lines = needs.bare ? [] : Object.values(doc.lines);
  const deepAt = (x: number, y: number) => readField(ground, g, x, y) / mpp;
  for (const l of lines) {
    if (l.kind !== 'river') continue;
    const runs = wayOf(l, wide, 3 * u * mpp);
    if (!runs) continue;
    for (const r of runs) bound.push({ pts: r.pts, half: (i) => Math.max(riverHalf(l, r.t[i]), 0.8 * u * mpp) + 3 * u * mpp });
    river(ctx, runs, (t) => riverHalf(l, t) / mpp, u, px, py, (x, y) => readField(land, g, x, y) / mpp, style);
  }
  const road = (runs: Run[], width: number, along?: (t: number) => number) => {
    const main = !!along;
    const half = width / 2 / mpp;
    if (half >= 1.1 * u) {
      const bank = runs.map((r) => wet(r, deepAt, u));
      strip(ctx, runs, half, px, py, style, u);
      runs.forEach((r, i) => bridge(ctx, r, bank[i], half, px, py, style, u));
      return;
    }
    ctx.strokeStyle = style.road;
    ctx.globalAlpha = main ? 0.95 : 0.5;
    ctx.lineWidth = (main ? 1.7 : 0.8) * u;
    ctx.lineCap = 'round';
    for (const r of runs) {
      if (along) dashes(ctx, r, (t) => along(t) / mpp, [5.5 * u, 4.6 * u], px, py);
      else {
        ctx.beginPath();
        r.pts.forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  };
  for (const p of places)
    for (const st of p.streets) {
      if (st.width / mpp < 0.7 * u) continue;
      const half = st.width / 2;
      bound.push({ pts: st.pts, half: () => half + 2 });
      road([{ pts: st.pts, t: st.pts.map(() => 0) }], st.width);
    }
  for (const l of lines) {
    if (l.kind !== 'road') continue;
    const runs = wayOf(l, wide, 3 * u * mpp);
    if (!runs) continue;
    for (const r of runs) bound.push({ pts: r.pts, half: () => Math.max(l.width / 2 + 2, 4 * u * mpp) });
    road(runs, l.width, alongOf(l));
  }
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
  for (const p of places)
    for (const b of p.buildings) {
      const r = Math.max(b.w, b.d) / 2;
      const up = tallM(b, hv.rise);
      if (b.x + r + up < box.x0 || b.x - r > box.x1 || b.y + r < box.y0 || b.y - r - up > box.y1) continue;
      const turn: Pt[] = [[b.x - (Math.cos(b.rot) * b.w) / 2, b.y - (Math.sin(b.rot) * b.w) / 2], [b.x + (Math.cos(b.rot) * b.w) / 2, b.y + (Math.sin(b.rot) * b.w) / 2]];
      const half = b.d / 2 + 2.5;
      bound.push({ pts: turn, half: () => half });
      const front = Math.abs(Math.sin(b.rot)) * b.w * 0.5 + Math.abs(Math.cos(b.rot)) * b.d * 0.5;
      standing.push({ y: py(b.y + front * 0.5), draw: () => drawBuilding(ctx, b, hv) });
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
      y: role.flat ? -1e9 : Y,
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
  if (doc.view.trees && cover.ids.length) plants(ctx, win, g, ground, cover, biomes, bound, art, standing);

  standing.sort((a, b) => a.y - b.y);
  for (const o of standing) o.draw();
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
        const near = 1 + d / W.shallowAt;
        if (near > 0) {
          const a = near * near * 0.85;
          r += (W.shallow[0] - r) * a;
          gr += (W.shallow[1] - gr) * a;
          b += (W.shallow[2] - b) * a;
        }
        // ripples: lines that follow the shore, fainter farther out, broken here and there
        if (d > -30)
          for (let q = 0; q < S.ripples.length; q++) {
            const o = Math.abs(-d - S.ripples[q]);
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
        if (S.burn && d < 15) {
          const a = (1 - d / 15) ** 2 * S.burn;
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

function strip(ctx: Ctx, runs: Run[], half: number, px: (x: number) => number, py: (y: number) => number, style: DrawnStyle, u: number) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [color, width, alpha] of [[style.ink, half * 2 + 1.6 * u, 0.62], [style.roadFill, half * 2, 1]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = alpha;
    for (const r of runs) {
      ctx.beginPath();
      r.pts.forEach((p, i) => (i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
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

// ------------------------------------------------------------------ plots

const PLOT: Partial<Record<Plot['use'], string>> = { garden: '#9aa05f', orchard: '#a3a868', pen: '#b7a36d', green: '#a8ad6b', square: '#d9c7a0', yard: '#cbb789', churchyard: '#9ca26a', court: '#d3c19a', paddock: '#b3ae70', jetty: '#9a7449', woodyard: '#b59867', vineyard: '#9a9c5c', pleasance: '#a0ab66', cloister: '#a3a868', fair: '#c9b684', racks: '#bda777', apiary: '#a8a868' };
const CROPS = ['#d6b35c', '#a98257', '#b5ab6c', '#a4ab5c', '#d9c07c', '#b0b46a'];

/** The fields and yards of a place, as patches with their furrows. */
function plots(ctx: Ctx, p: DrawnPlace, win: Window, style: DrawnStyle, box: Box, bound: { pts: Pt[]; half: (i: number) => number }[]) {
  const { mpp, u, x0, y0 } = win;
  const plain = style.id === 'plan';
  for (const q of p.plots) {
    const r = Math.hypot(q.w, q.d) / 2;
    if (q.x + r < box.x0 || q.x - r > box.x1 || q.y + r < box.y0 || q.y - r > box.y1) continue;
    const c = Math.cos(q.rot);
    const n = Math.sin(q.rot);
    const at = (a: number, b: number): [number, number] => [(q.x + a * c - b * n - x0) / mpp, (q.y + a * n + b * c - y0) / mpp];
    const hw = q.w / 2;
    const hd = q.d / 2;
    const long = q.w > q.d;
    const e = long ? hw - hd * 0.4 : hd - hw * 0.4;
    if (q.use !== 'orchard') bound.push({ pts: long ? [[q.x - e * c, q.y - e * n], [q.x + e * c, q.y + e * n]] : [[q.x + e * n, q.y - e * c], [q.x - e * n, q.y + e * c]], half: () => Math.min(hw, hd) });
    const pts = [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)];
    ctx.beginPath();
    pts.forEach((v, i) => (i ? ctx.lineTo(v[0], v[1]) : ctx.moveTo(v[0], v[1])));
    ctx.closePath();
    const field = q.use === 'strip';
    ctx.fillStyle = field ? CROPS[(q.crop ?? 0) % CROPS.length] : (PLOT[q.use] ?? '#b7a96f');
    ctx.globalAlpha = plain ? 0.16 : field ? 0.62 : 0.55;
    ctx.fill();
    const small = Math.min(q.w, q.d) / mpp;
    ctx.strokeStyle = style.ink;
    if (small > 4 * u) {
      ctx.globalAlpha = field ? 0.22 : 0.42;
      ctx.lineWidth = 0.8 * u;
      ctx.stroke();
    }
    if (small > 9 * u && (field || q.use === 'garden' || q.use === 'vineyard')) {
      // furrows along the longer side
      const k = Math.min(24, Math.floor(small / (3.6 * u)));
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 0.7 * u;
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
    if (q.use === 'orchard' && small > 8 * u) {
      const step = 7;
      ctx.fillStyle = plain ? '#9fb0a0' : '#7f8a4a';
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 0.7 * u;
      const R = Math.min(2.4, step * 0.36) / mpp;
      for (let a = -hw + step / 2; a < hw; a += step)
        for (let b = -hd + step / 2; b < hd; b += step) {
          const v = at(a, b);
          ctx.beginPath();
          ctx.arc(v[0], v[1], R, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
    }
    ctx.globalAlpha = 1;
  }
}

// ------------------------------------------------------------------ plants

/**
 * What the biomes grow. A plant stands at a chance place of a lattice, and whether it stands
 * there is told by the place and by how much of the biome lies on it; nothing of it is kept.
 * From afar trees are drawn larger than they are, as on an old map, and fewer; every
 * doubling nearer they are sown anew, smaller and more, until they are as large as trees are.
 */
function plants(ctx: Ctx, win: Window, g: Lattice, ground: Float32Array, cover: { ids: string[]; share: Float32Array[]; density: Float32Array }, biomes: Map<string, DrawnBiome>, bound: { pts: Pt[]; half: (i: number) => number }[], art: Art, standing: Standing[]) {
  const { mpp, u, w, h, x0, y0 } = win;
  const css = mpp * u;
  // (the step of sowing: every doubling of the scale)
  const step = 2 ** Math.floor(Math.log2(css) + 1e-6);
  const F = Math.max(1, (TREE_PX * step) / TREE_M);
  const even = F > 1 ? 1 - 0.55 * clamp01(Math.log2(F) / 3) : 1;
  const tree = TREE_M * F;
  const sx = tree * 0.56;
  const sy = tree * 0.35;
  const clear = clearField(g, 10 * u * mpp, bound);
  const most = tree * 1.35;
  const j0 = Math.floor((y0 - sy) / sy);
  const j1 = Math.ceil((y0 + h * mpp + most) / sy);
  const i0 = Math.floor((x0 - most) / sx);
  const i1 = Math.ceil((x0 + w * mpp + most) / sx);
  const salt = Math.round(Math.log2(step)) * 7919;
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const a = hash2(i + salt, j);
      const b = hash2(i, j + salt + 101);
      const x = (i + 0.5 * (j & 1) + 0.12 + 0.76 * a) * sx;
      const y = (j + 0.1 + 0.8 * b) * sy;
      if (x < g.x0 || y < g.y0 || x > g.x0 + (g.nx - 1) * g.step || y > g.y0 + (g.ny - 1) * g.step) continue;
      let at = -1;
      let most = 0.18;
      for (let c = 0; c < cover.ids.length; c++) {
        const v = readField(cover.share[c], g, x, y);
        if (v > most) {
          most = v;
          at = c;
        }
      }
      if (at < 0) continue;
      const biome = biomes.get(cover.ids[at]);
      if (!biome?.plants.length || !biome.density) continue;
      const chance = hash2(i + 311, j + salt);
      const thick = biome.density * readField(cover.density, g, x, y) * clamp01(most * 1.5 - 0.2);
      if (chance > thick) continue;
      if (readField(ground, g, x, y) < 2.5 * u * mpp || readField(clear, g, x, y) < tree * 0.1) continue;
      // which plant
      let total = 0;
      for (const p of biome.plants) total += p.share;
      let t = hash2(i + 57, j + 991) * total;
      let plant = biome.plants[0];
      for (const p of biome.plants) {
        plant = p;
        t -= p.share;
        if (t <= 0) break;
      }
      const v = hash2(i + 13, j + 17);
      // (the least are at the wood's edge)
      const size = TREE_M * F * Math.pow(plant.heightM / TREE_M, even) * (0.78 + 0.4 * v) * (0.8 + 0.2 * clamp01(most * 1.3));
      const tall = size / mpp;
      const X = (x - x0) / mpp;
      const Y = (y - y0) / mpp;
      if (tall < 2 * u || Y - tall > h || X + tall < 0 || X - tall > w) continue;
      const n = Math.floor(v * 997);
      standing.push({
        y: Y,
        draw: () => {
          const d = pick(art, plant.art, n, tall);
          if (!d) return;
          const across = tall * d.aspect;
          ctx.drawImage(d.img, X - across / 2, Y - tall * d.role.foot, across, tall);
        },
      });
    }
}
