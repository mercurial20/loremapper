import { smoothstep } from '../core/math';
import { drawnWithSlope } from './drawnHeight';

/*
 * The shore as the map draws it close up, with its fretting. Over the smooth ground (see
 * drawnHeight.ts) the map's shader lays a fine fractal pattern near the sea's level, the stronger
 * the steeper the ground, and finer as one zooms in (render/shaders.ts: `coastDetail`, and `hD` in
 * the terrain shader). It gives a shore its small capes and bays, and stands islets off it and
 * ponds behind it that no cell of the map holds. To tell what lies under the pointer as the screen
 * shows it, an islet of tens of metres or the sea, the same sum is worked out here, in the
 * shader's own 32-bit arithmetic (its lattices lie where the shader's do). Not to the last bit: a
 * shore here lies within a small part of a pixel of the shore drawn.
 */

const f32 = Math.fround;
const fract = (v: number) => f32(v - Math.floor(v));

/** The shader's `hash12`. */
function hash12(px: number, py: number): number {
  let x = fract(f32(f32(px) * f32(0.1031)));
  let y = fract(f32(f32(py) * f32(0.1031)));
  let z = x;
  const k = f32(33.33);
  const d = f32(f32(f32(x * f32(y + k)) + f32(y * f32(z + k))) + f32(z * f32(x + k)));
  x = f32(x + d);
  y = f32(y + d);
  z = f32(z + d);
  return fract(f32(f32(x + y) * z));
}

/** The shader's `vnoiseP`: value noise on a lattice that repeats every `P` cells across. */
function vnoiseP(px: number, py: number, P: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const mx = (c: number) => c - P * Math.floor(c / P);
  const a = hash12(mx(ix), iy);
  const b = hash12(mx(ix + 1), iy);
  const c = hash12(mx(ix), iy + 1);
  const d = hash12(mx(ix + 1), iy + 1);
  return a + (b - a) * ux + (c + (d - c) * ux - (a + (b - a) * ux)) * uy;
}

/** The shader's `coastDetail` at a zoom (screen pixels a cell): octaves finer than a few pixels are left out. */
function coastDetail(wx: number, wy: number, W: number, seed: number, zoom: number): number {
  let s = 0;
  let a = 0.75;
  let f = 0.45;
  for (let i = 0; i < 9; i++) {
    const fade = smoothstep(2.5, 7, zoom / f);
    if (fade <= 0) break;
    // (`vn`: the lattice wraps once round the map; its place is kept in 32 bits, as the shader keeps it)
    const P = Math.max(1, Math.floor(W * f + 0.5));
    const scale = f32(P / W);
    const off = f32(i * 17.31 + seed);
    s += a * fade * (vnoiseP(f32(f32(f32(wx) * scale) + off), f32(f32(f32(wy) * scale) + off), P) - 0.5);
    f *= 2;
    a *= 0.52;
  }
  return s;
}

/**
 * How high the drawn ground stands over the sea at a point, metres (above zero: the screen shows
 * land there), at a zoom, with the shore's fretting: of cells whose own heights `at` gives, on a
 * map `W` cells wide, the sea at `sea`; `seed` is the pattern's (the shader's `uSeed`).
 */
export function drawnShore(at: (i: number, j: number) => number, W: number, sea: number, seed: number, zoom: number): (x: number, y: number) => number {
  return (x, y) => {
    const [h, gx, gy] = drawnWithSlope(at, x, y);
    // (it fades out in deeper water, so steep undersea slopes sprout no phantom coasts)
    const near = h < sea ? 1 - smoothstep(15, 150, sea - h) : 1;
    return h + coastDetail(x, y, W, seed, zoom) * Math.min(Math.hypot(gx, gy), 3000) * 1.3 * near - sea;
  };
}
