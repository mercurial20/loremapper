import type { Geo } from '../core/geo';
import { curveLengths, ownWidth, riverCurve } from '../model/rivers';
import type { PathFeature, Vec2 } from '../model/types';
import { sinuosity } from './meander';

export const median = (values: number[]) => {
  if (!values.length) return NaN;
  const sorted = values.slice().sort((a, b) => a - b);
  const i = sorted.length >> 1;
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
};

/** Reproducible source acceptance measurements, also used for the browser evidence. */
export function riverMetrics(p: PathFeature, geo: Geo, minLoop = 0.3, visible: (p: Vec2) => boolean = () => true) {
  const pts = riverCurve(p.points);
  const hidden = [0];
  for (const p of pts) hidden.push(hidden.at(-1)! + (visible(p) ? 0 : 1));
  const cum = curveLengths(pts);
  const total = cum.at(-1)!;
  const widths = cum.map((s) => Math.max(minLoop, ownWidth(p, s / total)));
  const reaches: number[] = [];
  let straight = 0;
  const straightReaches: Vec2[][] = [];
  let checked = 0;
  let last = -Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const width = widths[i];
    if (cum[i] - last < width) continue;
    last = cum[i];
    let j = i + 1;
    while (j < pts.length - 1 && cum[j] - cum[i] < 40 * width) j++;
    if (cum[j] - cum[i] >= 40 * width && hidden[j + 1] === hidden[i]) reaches.push(sinuosity(pts.slice(i, j + 1)));
    j = i + 1;
    while (j < pts.length - 1 && cum[j] - cum[i] < 15 * width) j++;
    if (cum[j] - cum[i] < 15 * width) continue;
    if (hidden[j + 1] !== hidden[i]) continue;
    const [ax, ay] = pts[i];
    const [bx, by] = pts[j];
    const dx = bx - ax, dy = by - ay;
    const length = Math.hypot(dx, dy);
    let deviation = 0;
    for (let k = i + 1; k < j; k++) deviation = Math.max(deviation, Math.abs(dx * (pts[k][1] - ay) - dy * (pts[k][0] - ax)) / Math.max(1e-9, length));
    checked++;
    if (deviation < 0.2 * width) { straight++; straightReaches.push([pts[i], pts[(i + j) >> 1], pts[j]]); }
  }
  // Measure across the local valley, whose direction comes from a twenty-width window.
  // A fixed map axis misses bends when the valley turns; curvature peaks can count both
  // shoulders of a single loop. The transverse extreme is the bend vertex in either case.
  const across = new Float64Array(pts.length);
  let left = 0, right = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    while (left < i - 1 && cum[left + 1] < cum[i] - 10 * widths[i]) left++;
    right = Math.max(right, i + 1);
    while (right < pts.length - 1 && cum[right] < cum[i] + 10 * widths[i]) right++;
    const dx = pts[right][0] - pts[left][0], dy = pts[right][1] - pts[left][1];
    across[i] = (dx * (pts[i][1] - pts[left][1]) - dy * (pts[i][0] - pts[left][0])) / Math.max(1e-9, Math.hypot(dx, dy));
  }
  const peaks: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) if (across[i] > 0 && across[i] > across[i - 1] && across[i] >= across[i + 1]) {
    const last = peaks.at(-1);
    if (last !== undefined && cum[i] - cum[last] < 4 * widths[i]) { if (across[i] > across[last]) peaks[peaks.length - 1] = i; }
    else peaks.push(i);
  }
  const waves: number[] = [];
  for (let i = 1; i < peaks.length; i++) {
    const from = peaks[i - 1], to = peaks[i];
    if (hidden[to + 1] !== hidden[from]) continue;
    const w = (widths[from] + widths[to]) / 2;
    if (cum[to] - cum[from] < 2 * w) continue;
    waves.push(geo.distanceKm(...pts[from], ...pts[to]) / (w * geo.kmPerCellY));
  }
  return {
    sinuosity: median(reaches), wavelength: median(waves), straight, straightReaches, checked,
    qSource: p.flow?.[0] ?? 0, qMouth: p.flow?.at(-1) ?? 0,
    lengthKm: pts.slice(1).reduce((length, q, i) => length + geo.distanceKm(...pts[i], ...q), 0),
  };
}
