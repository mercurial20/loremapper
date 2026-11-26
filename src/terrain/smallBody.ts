/*
 * What lies under a point as the screen shows it. The map's cells say which land or water a cell
 * is (see geography.ts); but the drawn shore runs between the cells and is fretted by the shader,
 * so a point of drawn land may lie over a cell of the sea: on a cape of the land beside it, or on
 * an islet that stands off the shore and is no cell's at all. (And a point of drawn water over a
 * cell of land: in a bay, or in a pond.) Here the drawn body under the point is followed, on a
 * grid of points about it, until it is known which it is.
 */

/** A body the map draws and no cell of it holds: an islet, a pond. */
export interface SmallBody {
  land: boolean;
  /** A grid of `n` × `n` points over `rect` (world cells; the point asked about is the middle one): 255 where the body is, and a little round it; 0 elsewhere. */
  own: Uint8Array;
  n: number;
  rect: { x0: number; y0: number; x1: number; y1: number };
  /** Its area, in cells of the map; its shore's length, in cells' sides. */
  area: number;
  shore: number;
  /** Its bounds, world cells. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Its highest point over the sea (a water's: its deepest, below zero), and the mean, metres; and where the first is. */
  extreme: number;
  extremeX: number;
  extremeY: number;
  mean: number;
}

/** Half the grid's side, in points. */
const R = 160;

/**
 * The body under (x, y): the labels of the lands (or waters) of the map's cells it joins (see
 * Geography.labels; the one under the point first), or a small body of its own, or `open` where
 * it could not be told (too great to follow on the grids given, with no cell of its kind met;
 * `land`: which kind it is). A cell is a land's where the drawn ground at its middle is land: so
 * the body is a land's if it reaches the middle of one of its cells; and of several, where a neck
 * the map draws between two lands passes no cell's middle (one island on the screen, two lands of
 * cells). It is a body of its own if it closes without reaching any (an islet in a cell of the
 * sea; and as well a pond among the islets there, which is not the sea).
 * `over`: how high the drawn ground stands over the sea at a point, or just whether it does, above
 * zero (see MapRenderer.drawnLand: the editor asks the shader); `labelAt`: the label of the cell a
 * point lies in; `fine`: the finest grid's step, cells (a pixel); `coarse`: the coarsest grid's.
 */
export function bodyAt(over: (x: number, y: number) => number, labelAt: (x: number, y: number) => number, x: number, y: number, fine: number, coarse: number): { labels: number[] } | { small: SmallBody } | { open: true; land: boolean } {
  const land = over(x, y) > 0;
  const same = (label: number) => label >= 0 === land;
  const n = 2 * R + 1;
  // (of each point: 0 not looked at, 1 the body's kind, 2 the other; and the body's own points)
  const kind = new Uint8Array(n * n);
  const own = new Uint8Array(n * n);
  const queue = new Int32Array(n * n);
  for (let step = fine; ; step *= 2) {
    kind.fill(0);
    own.fill(0);
    const at = (a: number, b: number): [number, number] => [x + (a - R) * step, y + (b - R) * step];
    const kindAt = (k: number) => {
      if (!kind[k]) {
        const [px, py] = at(k % n, (k / n) | 0);
        kind[k] = over(px, py) > 0 === land ? 1 : 2;
      }
      return kind[k];
    };
    let head = 0;
    let tail = 0;
    let closed = true;
    // (the lands or waters of the cells whose middles it reaches, in the order it reaches them)
    const labels: number[] = [];
    const start = R * n + R;
    kind[start] = 1;
    own[start] = 255;
    queue[tail++] = start;
    while (head < tail) {
      const k = queue[head++];
      const a = k % n;
      const b = (k / n) | 0;
      const [px, py] = at(a, b);
      // (it reaches the middle of a cell of its kind: it is that land's, or that water's)
      if (Math.abs(px - Math.floor(px) - 0.5) <= step / 2 && Math.abs(py - Math.floor(py) - 0.5) <= step / 2) {
        const label = labelAt(px, py);
        if (same(label) && !labels.includes(label)) labels.push(label);
      }
      if (a === 0 || b === 0 || a === n - 1 || b === n - 1) {
        closed = false;
        break;
      }
      for (const q of [k - 1, k + 1, k - n, k + n])
        if (!own[q] && kindAt(q) === 1) {
          own[q] = 255;
          queue[tail++] = q;
        }
    }
    // (closed round: the lands it joins are all known; not, on the coarsest grid: those it met)
    if (labels.length && (closed || step * 2 > coarse)) {
      const under = labelAt(x, y);
      return { labels: same(under) && labels.includes(under) ? [under, ...labels.filter((l) => l !== under)] : labels };
    }
    if (!closed) {
      if (step * 2 > coarse) return { open: true, land };
      continue;
    }
    // ---- a body of its own: its measures, and its points with a little round them
    let shore = 0;
    let sum = 0;
    let extreme = 0;
    let extremeX = x;
    let extremeY = y;
    let a0 = n;
    let a1 = 0;
    let b0 = n;
    let b1 = 0;
    for (let i = 0; i < tail; i++) {
      const k = queue[i];
      const a = k % n;
      const b = (k / n) | 0;
      for (const q of [k - 1, k + 1, k - n, k + n]) if (!own[q]) shore++;
      const [px, py] = at(a, b);
      const v = over(px, py);
      sum += v;
      if (land ? v > extreme : v < extreme) {
        extreme = v;
        extremeX = px;
        extremeY = py;
      }
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    // (two points out, over what is not another body of its kind: the drawn shore lies within)
    const wide = own.slice();
    for (let i = 0; i < tail; i++) {
      const k = queue[i];
      const a = k % n;
      const b = (k / n) | 0;
      for (let db = -2; db <= 2; db++)
        for (let da = -2; da <= 2; da++) {
          const qa = a + da;
          const qb = b + db;
          if (qa < 0 || qb < 0 || qa >= n || qb >= n) continue;
          const q = qb * n + qa;
          if (!own[q] && kind[q] !== 1) wide[q] = 255;
        }
    }
    const half = (R + 0.5) * step;
    return {
      small: {
        land,
        own: wide,
        n,
        rect: { x0: x - half, y0: y - half, x1: x + half, y1: y + half },
        area: tail * step * step,
        // (a shore counted along a grid's steps is longer than the shore: by 4 / π on the average)
        shore: (shore * step * Math.PI) / 4,
        x0: x + (a0 - R - 0.5) * step,
        y0: y + (b0 - R - 0.5) * step,
        x1: x + (a1 - R + 0.5) * step,
        y1: y + (b1 - R + 0.5) * step,
        extreme,
        extremeX,
        extremeY,
        mean: sum / tail,
      },
    };
  }
}
