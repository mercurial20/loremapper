/**
 * The ground as the map draws it close up. The map's shader does not draw the cells' own heights
 * but a smooth surface laid through them, a cubic B-spline (render/shaders.ts, `hSmoothGrad`): at
 * a cell's middle that surface stands at two thirds of the cell's own height each way and a sixth
 * of each neighbour's. So the shore on the screen is not the shore of the cells' heights: a cape
 * is blunter, a bay shallower, and an islet of one low cell is not there at all. Whatever is to
 * lie on the shore the map shows (a realm's outline, a landmass's when it is picked) is worked out
 * on this surface. (The shader also frets the shore with a fine pattern as one zooms in, a few
 * tenths of a cell: see drawnShore.ts for the shore with it.)
 */

/** The cubic B-spline's weights of four cells in a row, `t` of the way from the second's middle to the third's. */
export function bspline(t: number): [number, number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  return [(1 - 3 * t + 3 * t2 - t3) / 6, (4 - 6 * t2 + 3 * t3) / 6, (1 + 3 * t + 3 * t2 - 3 * t3) / 6, t3 / 6];
}

/** The drawn height at a point (in cells: cell `i`'s middle is at `i + 0.5`), of cells whose own heights `at` gives (clamped or wrapped at the map's edge as the map is). */
export function drawnAt(at: (i: number, j: number) => number, x: number, y: number): number {
  const u = x - 0.5;
  const v = y - 0.5;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const wx = bspline(u - i);
  const wy = bspline(v - j);
  let sum = 0;
  for (let b = 0; b < 4; b++) {
    let row = 0;
    for (let a = 0; a < 4; a++) row += wx[a] * at(i + a - 1, j + b - 1);
    sum += wy[b] * row;
  }
  return sum;
}

/** The drawn height at a point and its slope there, metres a cell each way (the shader's `hSmoothGrad`). */
export function drawnWithSlope(at: (i: number, j: number) => number, x: number, y: number): [h: number, gx: number, gy: number] {
  const u = x - 0.5;
  const v = y - 0.5;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fx = u - i;
  const fy = v - j;
  const wx = bspline(fx);
  const wy = bspline(fy);
  const dx = [-0.5 * (1 - fx) * (1 - fx), 1.5 * fx * fx - 2 * fx, 0.5 + fx - 1.5 * fx * fx, 0.5 * fx * fx];
  const dy = [-0.5 * (1 - fy) * (1 - fy), 1.5 * fy * fy - 2 * fy, 0.5 + fy - 1.5 * fy * fy, 0.5 * fy * fy];
  let h = 0;
  let gx = 0;
  let gy = 0;
  for (let b = 0; b < 4; b++) {
    let row = 0;
    let drow = 0;
    for (let a = 0; a < 4; a++) {
      const val = at(i + a - 1, j + b - 1);
      row += wx[a] * val;
      drow += dx[a] * val;
    }
    h += wy[b] * row;
    gx += wy[b] * drow;
    gy += dy[b] * row;
  }
  return [h, gx, gy];
}

/**
 * The drawn height at every cell's middle, row by row from the top: `read` fills a row of the
 * cells' own heights, `each` is given the drawn row (the same array every time: copy what is
 * kept). `wrap`: the map joins left to right; its other edges carry on as their last cells.
 * (A row is read once, before the rows above it are given: `each` may write over what `read` reads.)
 */
export function drawnRows(W: number, H: number, wrap: boolean, read: (y: number, into: Float32Array) => void, each: (y: number, row: Float32Array) => void) {
  const own = new Float32Array(W);
  let above = new Float32Array(W);
  let here = new Float32Array(W);
  let below = new Float32Array(W);
  const out = new Float32Array(W);
  const across = (y: number, into: Float32Array) => {
    read(y, own);
    for (let x = 0; x < W; x++) {
      const l = x > 0 ? own[x - 1] : wrap ? own[W - 1] : own[0];
      const r = x < W - 1 ? own[x + 1] : wrap ? own[0] : own[W - 1];
      into[x] = (l + 4 * own[x] + r) / 6;
    }
  };
  across(0, here);
  above.set(here);
  for (let y = 0; y < H; y++) {
    if (y < H - 1) across(y + 1, below);
    else below.set(here);
    for (let x = 0; x < W; x++) out[x] = (above[x] + 4 * here[x] + below[x]) / 6;
    each(y, out);
    const spare = above;
    above = here;
    here = below;
    below = spare;
  }
}
