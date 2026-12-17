import { CostHeap } from '../../core/heap';
import { hash2 } from '../../core/math';
import type { DrawnLine, Pt } from '../../model/drawn/types';
import { CULTURES, type Culture } from '../../model/styles';
import { ringsOf, smoothed, type Grid } from './grid';
import type { Land } from './land';
import type { Site } from './livelihood';
import { adjacent } from './network';
import { distance } from './passages';
import type { Travel } from './roads';
import { society } from './society';
import type { Water } from './water';
import type { SketchWish } from './wish';

export interface Realm {
  seat: number;
  size: number;
}

/** A second pass after trade. Specialisation affects the street plan and the
 * same population estimate subsequently affects the choice of capitals. */
export function prosper(sites: Site[], wish: SketchWish) {
  const s = society(wish);
  const centres = sites.filter((p) => p.wish.what === 'town');
  const roots: Site[] = [];
  const languages: Culture[] = [];
  const candidates = centres.length ? centres : sites;
  while (roots.length < Math.min(s.cultures, candidates.length)) {
    let best = -1, chosen: Site | undefined;
    for (const c of candidates) {
      if (roots.includes(c)) continue;
      const separation = roots.reduce((d, r) => Math.min(d, distance(c.at, r.at)), Math.max(wish.w, wish.h));
      const score = separation * (c.weight + 0.25);
      if (score > best) { chosen = c; best = score; }
    }
    if (!chosen) break;
    roots.push(chosen);
    const home = chosen.wish.culture;
    const available = CULTURES.filter((c) => !languages.includes(c));
    languages.push(home && home !== 'auto' && available.includes(home) ? home : available[Math.floor(hash2(chosen.k, wish.seed) * available.length)]);
  }
  for (const p of sites) {
    if (s.tradition === 'auto' && roots.length) {
      let best = Infinity, origin = 0;
      roots.forEach((r, i) => {
        const d = distance(p.at, r.at) * (languages[i] === p.wish.culture ? 0.62 : 1);
        if (d < best) { best = d; origin = i; }
      });
      p.wish.culture = languages[origin];
    }
    const traffic = s.trade * (p.degree + (p.shore ? 0.75 : 0));
    p.weight += traffic * 0.19;
    p.info.people = Math.round(p.info.people * (1 + 0.28 * traffic * (0.5 + s.history)));
    if (p.wish.what === 'village' && p.degree >= 4 && s.urban && p.weight > 0.95) {
      p.wish.what = 'town';
      p.info.people = Math.max(1100, p.info.people * 3);
      p.info.role = 'market';
      p.info.showAt = Math.max(450, p.info.showAt * 3);
    }
    if (p.wish.what === 'town' && p.info.role === 'market' && p.degree <= 2 && p.info.resource === 'timber') p.info.role = 'craft';
  }
}

export function specialise(p: Site) {
  const role = p.info.vocation ?? p.info.role;
  if (p.wish.what === 'town') {
    p.wish.form = role === 'seaport' || role === 'riverport' ? 'harbour' :
      role === 'crossing' && p.info.feature === 'bridge' ? 'bridge' : role === 'caravan' || role === 'pass' ? 'street' :
      role === 'craft' ? 'grid' : 'market';
    if (p.info.role === 'capital' || p.info.role === 'frontier' || role === 'citadel') p.wish.walls = 'yes';
  } else if (p.wish.what === 'village') {
    p.wish.form = p.info.resource === 'fish' ? 'waterside' : role === 'pass' || role === 'mining' ? 'terraces' :
      p.degree >= 2 ? 'street' : p.info.resource === 'grain' ? 'green' : 'cluster';
  }
}

/** Political influence follows actual supply lines. Unreached islands and
 * distant hinterlands remain independent. The sea itself is never claimed. */
export function realmsOf(g: Grid, wish: SketchWish, sites: Site[], land: Land, water: Pick<Water, 'lake' | 'stream'>, travel: Travel): { of: Int16Array; realms: Realm[]; borders: DrawnLine[] } {
  const { nx, ny, step } = g;
  const n = nx * ny;
  const of = new Int16Array(n).fill(-1);
  const options = society(wish);
  const seats: Site[] = [];
  if (wish.realms < 2) return { of, realms: [], borders: [] };
  const power = (p: Site) => (Math.log2(1 + p.info.people) + 3 * p.weight + p.degree) *
    (0.85 + hash2(p.k, wish.seed + options.politics) * (0.22 + options.history * 0.35));
  const towns = sites.filter((p) => p.wish.what === 'town' || p.wish.what === 'orda').sort((a, b) => power(b) - power(a));
  for (let gap = Math.max(wish.w, wish.h) * 0.32; seats.length < wish.realms && gap > step; gap *= 0.72) {
    for (const t of towns) {
      if (seats.length >= wish.realms) break;
      if (seats.every((u) => distance(u.at, t.at) > gap)) seats.push(t);
    }
  }
  if (!seats.length) return { of, realms: [], borders: [] };
  const heap = new CostHeap();
  const d = new Float64Array(n).fill(Infinity);
  const seen = new Uint8Array(n);
  const reach = Math.max(wish.w, wish.h) / Math.sqrt(seats.length);
  const limit = reach * (0.4 + options.power * 1.55) * (1.45 - 1.28 * options.frontier);
  seats.forEach((t, i) => {
    of[t.k] = i;
    d[t.k] = -Math.min(0.11 * reach, power(t) * step * 0.36);
    heap.push(d[t.k], t.k);
    t.seat = i;
    t.info.vocation = t.info.role;
    t.info.role = 'capital';
    t.info.showAt = 1e7;
  });
  while (heap.size) {
    const k = heap.pop();
    if (seen[k]) continue;
    seen[k] = 1;
    const relax = (q: number, metres: number) => {
      if (seen[q] || land.level[q] <= 0 || water.lake[q]) return;
      const river = water.stream[q] * 8;
      const slope = land.ridge[q] * 18;
      const cost = d[k] + metres * (1 + slope + river) / (1 + travel.road[q] * 0.72);
      if (cost >= d[q] || cost > limit || (of[q] !== -1 && d[q] < 0 && seats[of[q]].k === q)) return;
      of[q] = of[k];
      d[q] = cost;
      heap.push(cost, q);
    };
    adjacent(g, k, (q, metres) => {
      // Cells that only touch at a corner across a strait are separate islands.
      if (metres > step) {
        const a = Math.floor(k / nx) * nx + q % nx;
        const b = Math.floor(q / nx) * nx + k % nx;
        if ((land.level[a] <= 0 || water.lake[a]) && (land.level[b] <= 0 || water.lake[b])) return;
      }
      relax(q, metres);
    });
    for (const q of travel.shipping.get(k) ?? []) relax(q, step * Math.hypot(k % nx - q % nx, Math.floor(k / nx) - Math.floor(q / nx)) * 2);
  }
  const realms: Realm[] = seats.map((s) => ({ seat: s.k, size: 0 }));
  for (let k = 0; k < n; k++) if (of[k] >= 0) realms[of[k]].size++;
  for (const site of sites) {
    const r = of[site.k];
    if (r < 0) continue;
    site.info.polity = 'realm-' + seats[r].k;
    if (site.seat !== undefined || site.wish.what !== 'town') continue;
    if ([site.k + 1, site.k - 1, site.k + nx, site.k - nx].some((k) => land.level[k] > 0 && !water.lake[k] && of[k] !== r)) {
      site.info.vocation = site.info.role;
      site.info.role = 'frontier';
    }
  }
  // ---- a border is told once, by the first of the two it parts, and over land only
  const borders: DrawnLine[] = [];
  const f = new Float32Array(n);
  realms.forEach((_, r) => {
    for (let k = 0; k < n; k++) f[k] = of[k] === r ? 0.5 : -0.5;
    for (const ring of ringsOf(g, smoothed(g, f, 4), 4)) {
      const keep = ring.map(([x, y]) => {
        const [i, j] = [Math.round(x / step), Math.round(y / step)];
        if (i < 1 || j < 1 || i >= nx - 1 || j >= ny - 1 || land.level[j * nx + i] <= 0 || water.lake[j * nx + i]) return false;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
          const k = Math.max(0, Math.min(ny - 1, j + b)) * nx + Math.max(0, Math.min(nx - 1, i + a));
          if (of[k] === r || land.level[k] <= 0 || water.lake[k]) continue;
          if (of[k] > r || of[k] < 0) return true;
        }
        return false;
      });
      const m = ring.length;
      const from = keep.findIndex((v, i) => v && !keep[(i + m - 1) % m]);
      if (from < 0) {
        if (keep[0]) borders.push(line(borders.length, ring.filter((_, i) => i % 3 === 0), step, true));
        continue;
      }
      let run: Pt[] = [];
      for (let i = 0; i <= m; i++) {
        if (i < m && keep[(from + i) % m]) run.push(ring[(from + i) % m]);
        else {
          if (run.length > 9) borders.push(line(borders.length, run.filter((_, q) => q % 3 === 0 || q === run.length - 1), step, false));
          run = [];
        }
      }
    }
  });
  return { of, realms, borders };
}

const line = (i: number, pts: Pt[], step: number, closed: boolean): DrawnLine => ({ id: `o${i}`, kind: 'border', generated: 'realm', pts, width: Math.min(220, step * 0.28), wind: 0.15, ...(closed ? { closed } : {}) });
