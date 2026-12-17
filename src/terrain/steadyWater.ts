import { CellHeap } from '../core/heap';
import type { FlowFrame, FlowGrid } from './flowGrid';
import { isLake } from './TerrainModel';

/** Equilibrium after an edit. A priority flood from all open outlets gives
 * each bed cell its lowest escape level and a downstream neighbour. Reverse
 * pop order is a topological order even across a perfectly flat pool. */
export function steadyWater(grid: FlowGrid): FlowFrame {
  const { w, h, bed, depth, drains, feeds, lakes, cellM } = grid;
  const n = w * h;
  const parent = new Int32Array(n).fill(-2);
  const order = new Int32Array(n);
  const stage = new Float32Array(n);
  const discharge = new Float32Array(n);
  const queue = new CellHeap(n);
  const steps = new Float64Array(n);
  const data = new Float32Array(n * 4);
  let count = 0, inflow = 0, outflow = 0, volume = 0;
  for (const [i, q] of feeds) {
    if (q <= 0) continue;
    discharge[i] += q;
    inflow += q;
  }
  // Where a river continues beyond the place it must still meet that reach
  // at the edge. An arbitrary dry edge would leave a newly diverted channel
  // hanging in the middle of a field. Keep sea outlets and open springs.
  const connected = drains.some((open, i) => !!open && depth[i] > 0);
  for (let i = 0; i < n; i++) {
    // Spill height follows the bed. A flowing outlet's normal depth is
    // added only to its moving section, never to a flat catchment.
    stage[i] = lakes && isLake(lakes[i]) ? Math.max(bed[i], lakes[i]) : bed[i];
    if (!drains[i] || (connected && !depth[i] && drains[i] !== 2)) continue;
    parent[i] = -1;
    queue.push(i, stage[i]);
  }
  while (queue.size) {
    const i = queue.pop();
    order[count++] = i;
    const x = i % w;
    for (let start = i >= w ? i - w : i; start <= Math.min(n - 1, i + w); start += w) {
      for (let k = x ? start - 1 : start; k <= (x < w - 1 ? start + 1 : start); k++) {
        if (parent[k] !== -2) continue;
        parent[k] = i;
        stage[k] = Math.max(stage[k], stage[i]);
        // A small friction head along the route breaks ties on flats.
        // Following a cut channel costs less than crossing bare ground.
        const turn = parent[i] >= 0 && i - parent[i] !== k - i;
        const distance = (k !== start && start !== i ? Math.SQRT2 : 1) + (turn ? 0.5 : 0);
        steps[k] = steps[i] + distance * (depth[k] ? 0.2 : 1);
        queue.push(k, stage[k] + steps[k] * cellM * 0.0001);
      }
    }
  }
  // A stream leaving its former bed needs a wetted section on dry ground.
  // Walk downstream first, then raise the upstream side to the spill level
  // including that section. A dry hollow elsewhere remains dry.
  for (let a = count - 1; a >= 0; a--) {
    const i = order[a], to = parent[i];
    if (!discharge[i]) continue;
    if (to >= 0) discharge[to] += discharge[i];
    else outflow += discharge[i];
  }
  let first = 0, last = 0;
  const wet = new Int32Array(n);
  for (let a = 0; a < count; a++) {
    const i = order[a], to = parent[i], q = discharge[i];
    if (!q) continue;
    // Where the channel is unresolved, estimate the normal depth for
    // a cell-wide section (Manning, 0.035 roughness and a 1:1000 grade).
    const normal = depth[i] || (q * 0.035 / (cellM * Math.sqrt(0.001))) ** 0.6;
    const level = Math.max(bed[i] + normal, stage[i], to >= 0 ? data[4 * to] : -Infinity);
    data[4 * i] = level;
    data[4 * i + 1] = level - bed[i];
    wet[last++] = i;
    if (to < 0 || level > bed[i] + normal + 0.01) continue;
    const dx = to % w - i % w, dy = Math.floor(to / w) - Math.floor(i / w);
    const v = q / (cellM * (level - bed[i]) * Math.hypot(dx, dy));
    data[4 * i + 2] = v * dx;
    data[4 * i + 3] = v * dy;
  }
  // Spread across the wetted cross-section and backed-up hollows, never
  // over a dry lip or down a neighbouring, independently draining valley.
  while (first < last) {
    const i = wet[first++], level = data[4 * i];
    for (const k of [i - 1, i + 1, i - w, i + w]) {
      if (k < 0 || k >= n || (Math.abs(k - i) === 1 && Math.abs(k % w - i % w) > 1) || data[4 * k + 1] > 0) continue;
      if (bed[k] >= level) continue;
      // The normal depth of the *moving* stream is not a flood level.
      // Outside its banks only depressions below their spill can retain water.
      if (!depth[k] && (bed[k] >= stage[k] || Math.abs(stage[k] - stage[i]) > 0.001)) continue;
      if (depth[k] && stage[k] < stage[i] - 0.01 && parent[k] !== i) continue;
      data[4 * k] = level;
      data[4 * k + 1] = level - bed[k];
      wet[last++] = k;
    }
  }
  for (let i = 0; i < n; i++) {
    // Preserve standing lakes and abandoned channels without feeding them.
    if ((!inflow || (lakes && isLake(lakes[i]))) && depth[i] > data[4 * i + 1]) {
      data[4 * i] = bed[i] + depth[i];
      data[4 * i + 1] = depth[i];
    }
    volume += data[4 * i + 1] * cellM ** 2;
  }
  return { w, h, data, seconds: 0, cellM, volume, inflow, outflow, still: true };
}
