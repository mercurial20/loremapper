/*
 * The map's shader noise, worked out here as the shader works it out (render/shaders.ts: `hash12`,
 * `vnoiseP`, `vn`, `fbmW`): on the same lattices and in its 32-bit sums. What the picture draws by
 * a pattern (a shore's fretting, a forest's glades) can so be had as data at the same places.
 */

export const f32 = Math.fround;
const fract = (v: number) => f32(v - Math.floor(v));

/** The shader's `hash12`: a number in [0, 1) of a lattice point. */
export function hash12(px: number, py: number): number {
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

/** The shader's `vn`: value noise in [0, 1] at about `k` cycles a cell of the map, on a lattice that goes once round a map `W` cells wide. */
export function valueNoise(wx: number, wy: number, W: number, k: number, off: number): number {
  const P = Math.max(1, Math.floor(W * k + 0.5));
  const scale = f32(P / W);
  const o = f32(off);
  const px = f32(f32(f32(wx) * scale) + o);
  const py = f32(f32(f32(wy) * scale) + o);
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const at = (lx: number, ly: number) => hash12(lx - P * Math.floor(lx / P), ly);
  const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * ux;
  const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * ux;
  return top + (bottom - top) * uy;
}

/** The shader's `fbmW`: octaves of value noise, each twice as fine and half as strong, brought back to [0, 1]. */
export function fbm(wx: number, wy: number, W: number, k: number, off: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(wx, wy, W, k, off + i * 17.1);
    norm += amp;
    k *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}
