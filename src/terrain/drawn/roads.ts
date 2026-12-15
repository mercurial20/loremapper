import { mulberry32, simplifyPath } from '../../core/math';
import { crossingsOf, squared } from '../../model/drawn/crossings';
import { riverHalf } from '../../model/drawn/fields';
import type { Ground } from '../../model/drawn/ground';
import { nearestOn, wayOf } from '../../model/drawn/lines';
import type { DrawnDoc, DrawnLine, Pt } from '../../model/drawn/types';
import { routeRoad, wornWay, type RouteLand } from '../../model/roadRoute';
import { placeOf, type Grid } from './grid';
import type { Land } from './land';
import { spread, stepCost, type Site } from './people';
import type { Water } from './water';

/*
 * The roads of a generated map. Which places are joined, and round which mountains, is thought
 * out on the map's lattice; then each road is led as a world's roads are (model/roadRoute.ts),
 * over a lattice four times as fine and by the shores and rivers as they are drawn: it keeps off a
 * river's banks, crosses where the crossing is short, and crosses square.
 */

/** Steps of a road's lattice to one of the map's. */
const FINE = 4;
/** A river is kept off by so many steps of the map's lattice beyond its banks. */
const BANK = 0.3;
/** Cells of the map's lattice that a road is led over at a time. */
const LEG = 10;
/** A step of a road's lattice is taken for so many metres, whatever the map's scale: what a bridge, a slope and a sway cost there is told in them. */
const STEP_M = 150;

/** Roads from each place to the nearest of those there are already, or to the place before. `at`: where each place stands. */
export function roadsOf(g: Grid, sites: Site[], land: Land, water: Water, at: Map<number, Pt>, doc: DrawnDoc, ground: Ground, seed: number): DrawnLine[] {
  const { nx, ny, step } = g;
  const on = new Uint8Array(nx * ny);
  const ways: number[][] = [];
  const joints = new Set<number>(sites.map((s) => s.k));
  const far = Math.max(nx, ny) * 0.55;
  for (const s of sites) {
    if (on[s.k]) continue;
    const { end, back } = spread(g, [s.k], (k) => (ground.at((k % nx) * step, Math.floor(k / nx) * step) < step * 0.25 ? Infinity : stepCost(land, water, k)), (k, d) => (on[k] > 0 && k !== s.k) || d > far);
    if (end >= 0 && on[end]) {
      const cells: number[] = [];
      for (let k = end; k >= 0; k = back[k]) cells.push(k);
      for (const k of cells) on[k] = 1;
      joints.add(end);
      if (cells.length > 1) ways.push(cells.reverse());
    }
    on[s.k] = 1;
  }

  // ---- the country as a road sees it
  const fine = step / FINE;
  const [fx, fy] = [nx * FINE, ny * FINE];
  const banks = new Uint8Array(fx * fy);
  const rivers = Object.values(doc.lines).filter((l) => l.kind === 'river');
  for (const l of rivers)
    for (const run of wayOf(l, { x0: 0, y0: 0, x1: doc.w, y1: doc.h }, fine * 0.7) ?? [])
      run.pts.forEach(([x, y], q) => {
        const r = (riverHalf(l, run.t[q]) + BANK * step) / fine;
        const [ci, cj] = [x / fine, y / fine];
        for (let j = Math.max(0, Math.ceil(cj - r)); j <= Math.min(fy - 1, cj + r); j++) for (let i = Math.max(0, Math.ceil(ci - r)); i <= Math.min(fx - 1, ci + r); i++) if ((i - ci) ** 2 + (j - cj) ** 2 <= r * r) banks[j * fx + i] = 1;
      });
  const high = (x: number, y: number) => {
    const [u, v] = [Math.max(0, Math.min(nx - 1.001, x / step)), Math.max(0, Math.min(ny - 1.001, y / step))];
    const k = Math.floor(v) * nx + Math.floor(u);
    const [a, b] = [u % 1, v % 1];
    const of = (q: number) => land.height[q] * 250 + land.ridge[q] * 500;
    return (of(k) * (1 - a) + of(k + 1) * a) * (1 - b) + (of(k + nx) * (1 - a) + of(k + nx + 1) * a) * b;
  };
  const country: RouteLand = {
    heightAt: high,
    waterAt: (x, y) => (ground.at(x, y) < step * 0.12 ? 'open' : banks[Math.max(0, Math.min(fy - 1, Math.round(y / fine))) * fx + Math.max(0, Math.min(fx - 1, Math.round(x / fine)))] ? 'river' : 'dry'),
    mx: STEP_M / fine,
    my: STEP_M / fine,
  };
  const dry = ([x, y]: Pt) => country.waterAt(x, y) === 'dry';
  /** Where a road goes through a cell: its place, or the nearest dry one, off the banks. */
  const set = new Map<number, Pt | null>(at);
  const through = (k: number): Pt | null => {
    const had = set.get(k);
    if (had !== undefined) return had;
    const p = placeOf(g, k);
    let best: Pt | null = dry(p) ? p : null;
    for (let r = 1; r <= 2 * FINE && !best; r++)
      for (let a = 0; a < 16 && !best; a++) {
        const q: Pt = [p[0] + Math.cos((a * Math.PI) / 8) * r * fine, p[1] + Math.sin((a * Math.PI) / 8) * r * fine];
        if (dry(q)) best = q;
      }
    set.set(k, best);
    return best;
  };

  // ---- each road, leg by leg
  const rnd = mulberry32(seed + 91);
  const made: DrawnLine[] = [];
  for (const cells of ways) {
    const stops: { p: Pt; joint: boolean }[] = [];
    let since = 0;
    cells.forEach((k, i) => {
      const joint = i === 0 || i === cells.length - 1 || joints.has(k);
      if (!joint && (++since < LEG || cells.length - i < LEG / 2)) return;
      const p = through(k) ?? (joint ? placeOf(g, k) : null);
      if (!p) return;
      stops.push({ p, joint });
      since = 0;
    });
    let pts: Pt[] = [stops[0].p];
    let run: Pt[] = [stops[0].p];
    let from = stops[0].p;
    for (let i = 1; i < stops.length; i++) {
      const to = stops[i].p;
      const way = routeRoad(country, from, to, fine, 4 * FINE) ?? routeRoad(country, from, to, fine, 16 * FINE);
      // (no way there over dry land: on to the next stop from where it is)
      if (!way && !stops[i].joint) continue;
      // (an arm of the sea lies between, though the map's lattice did not tell of it: no road)
      if (!way) {
        pts = [];
        break;
      }
      run.push(...(wornWay(country, way, fine, rnd) as Pt[]).slice(1));
      from = to;
      if (!stops[i].joint) continue;
      pts.push(...(simplifyPath(run, fine * 0.35) as Pt[]).slice(1));
      run = [stops[i].p];
    }
    if (pts.length < 2) continue;
    pts = joined(pts, made, fine);
    made.push({ id: `w${made.length}`, kind: 'road', pts: squared(doc, pts, 9), width: 9, wind: 0.35 });
  }
  return made;
}

/** A road ends where it first comes to one that is there. */
function joined(pts: Pt[], made: DrawnLine[], fine: number): Pt[] {
  // (it may begin on one: what lies by its beginning is passed)
  const met = crossingsOf(pts, made.map((l) => ({ ...l, wind: 0 })), () => fine * 0.5).find((c) => c.along > fine * 2);
  if (!met) return pts;
  const on = nearestOn(made.find((l) => l.id === met.line)!, met.at[0], met.at[1], 5, fine);
  const out = pts.slice(0, met.i + 1);
  while (out.length > 1 && Math.hypot(out[out.length - 1][0] - met.at[0], out[out.length - 1][1] - met.at[1]) < fine * 0.6) out.pop();
  return [...out, on?.at ?? met.at];
}
