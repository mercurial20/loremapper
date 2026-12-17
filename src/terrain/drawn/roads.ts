import { hash2, simplifyPath } from '../../core/math';
import type { Ground } from '../../model/drawn/ground';
import type { DrawnLine, Pt } from '../../model/drawn/types';
import { placeOf, type Grid } from './grid';
import type { Land } from './land';
import type { Site } from './livelihood';
import { network } from './network';
import { between, distance, passage, type Channels, type Cut } from './passages';
import { society, type CrossingKind, type RoadUse } from './society';
import type { SketchWish } from './wish';

export interface Travel {
  lines: DrawnLine[];
  /** Rank of the best road through a cell. */
  road: Uint8Array;
  /** Only a port on a known shipping lane projects power across the sea. */
  shipping: Map<number, number[]>;
}

type Link = { a: number; b: number; rank: number };
const seaPassage = (c: CrossingKind) => c === 'ferry' || c === 'boat';
const key = (a: number, b: number) => Math.min(a, b) * 1e7 + Math.max(a, b);

/** Build major trade corridors first. Joining the existing network is then
 * cheap, including at an already paid-for crossing. All costs are in metres. */
export function roadsOf(g: Grid, sites: Site[], land: Land, ground: Ground, channels: Channels, rivers: DrawnLine[], wish: SketchWish): Travel {
  const settings = society(wish);
  const n = g.nx * g.ny;
  const road = new Uint8Array(n);
  const shipping = new Map<number, number[]>();
  const lines: DrawnLine[] = [];
  const result = { lines, road, shipping };
  if (!settings.roads || sites.length < 2) return result;
  const here = new Map(sites.map((s) => [s.k, s]));
  const points: Pt[] = Array.from({ length: n }, (_, k) => here.get(k)?.at ?? placeOf(g, k, 0.29));
  const wet = new Uint8Array(n);
  const near = new Uint8Array(n);
  const ports = new Map<number, number>();
  for (let k = 0; k < n; k++) {
    const at = points[k];
    wet[k] = Number(at[0] < 0 || at[0] > wish.w || at[1] < 0 || at[1] > wish.h || ground.at(...at) <= g.step * 0.06);
    if (here.has(k)) wet[k] = 0;
    if (!wet[k] && channels.near(at, g.step * 1.9).distance < g.step * 1.9) near[k] = 1;
  }
  const links = new Map<number, Link>();
  const crossingCost = new Map<number, number>();
  const slope = (a: number, b: number) => Math.max(land.ridge[a], land.ridge[b]);
  const pass = (a: number, b: number, trunk: boolean) => {
    const id = key(a, b);
    const known = crossingCost.get(id);
    if (known !== undefined) return known;
    const at = points[a], to = points[b];
    let price = 0;
    if (ground.at(...between(at, to, 0.5)) < 0 || ground.at(...between(at, to, 0.25)) < 0 || ground.at(...between(at, to, 0.75)) < 0) price = Infinity;
    else if (near[a] || near[b]) {
      let previous: Cut | undefined;
      for (const c of channels.cuts(at, to, true)) {
        // Leave room on dry land to turn into each bridge. Pay for a detour
        // when two bends would put their approaches on top of one another.
        if (previous && distance(previous.at, c.at) < 0.7 * (previous.width + c.width) + 24) { price = Infinity; break; }
        previous = c;
        const choice = passage(settings, c, slope(a, b), trunk);
        if (!choice || Math.min(distance(at, c.at), distance(to, c.at)) < c.width * 0.58 + 10) { price = Infinity; break; }
        price += choice.cost / c.angle + g.step * (seaPassage(choice.kind) ? 2.1 : 0.55);
      }
    }
    crossingCost.set(id, price);
    return price;
  };
  const lay = (centres: Site[], trunk: boolean) => {
    crossingCost.clear();
    const cost = (a: number, b: number, metres: number) => {
      if (wet[b]) return Infinity;
      if (links.has(key(a, b))) return metres * 0.31;
      const grade = Math.abs(land.height[a] - land.height[b]) * 1800 / metres;
      const friction = 1 + 12 * slope(a, b) + Math.min(7, 45 * grade * grade);
      return metres * friction + pass(a, b, trunk);
    };
    const loops = settings.roads ** 2 * (trunk ? 0.54 : 0.21) * settings.trade;
    network(g, centres.map((s) => s.k), cost, loops, wish.seed, (path, from, to) => {
      const chief = (k: number) => here.get(k)?.wish.size !== 'town';
      const rank = trunk ? (chief(from) || chief(to) ? 3 : 2) : 1;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        if (links.has(key(a, b))) continue;
        links.set(key(a, b), { a, b, rank });
        road[a] = Math.max(road[a], rank);
        road[b] = Math.max(road[b], rank);
      }
    });
  };
  const centres = sites.filter((s) => s.wish.what === 'town' || s.wish.what === 'orda');
  lay(centres, true);
  lay(sites.filter((s) => s.wish.what === 'town' || hash2(s.k, wish.seed + 99) < settings.roads * 2.25), false);

  const add = (line: Omit<DrawnLine, 'id' | 'generated'>) => {
    if (line.pts.length > 1) lines.push({ ...line, id: 'w' + lines.length, generated: 'journey' });
  };
  const side = new Map<number, Link[]>();
  for (const l of links.values()) for (const k of [l.a, l.b]) {
    const list = side.get(k) ?? [];
    list.push(l);
    side.set(k, list);
  }
  const used = new Set<Link>();
  const end = (k: number) => here.has(k) || side.get(k)?.length !== 2;
  const features: { at: Pt; kind: CrossingKind }[] = [];
  const draw = (first: Link, start: number) => {
    const path = [start];
    let link: Link | undefined = first;
    while (link && !used.has(link)) {
      used.add(link);
      const next: number = path.at(-1) === link.a ? link.b : link.a;
      path.push(next);
      if (end(next)) break;
      link = side.get(next)?.find((e) => !used.has(e) && e.rank === first.rank);
    }
    const { rank } = first;
    const home = here.get(start) ?? here.get(path.at(-1)!);
    const use: RoadUse = rank === 3 ? settings.era === 'imperial' ? 'imperial' : 'royal' :
      home?.info.role === 'caravan' ? 'caravan' : rank === 2 ? settings.trade >= 0.5 ? 'trade' : 'regional' :
      home?.info.resource === 'timber' ? 'forest' : path.some((k) => land.ridge[k] > 0.08) ? 'mountain' : 'local';
    const width = [0, 2.8, 5.4, 8][rank] * (0.7 + settings.roads * 0.6);
    const roadLine: Omit<DrawnLine, 'id' | 'pts'> = { kind: 'road', width, use, sharp: true, wind: 0,
      rank: rank === 3 ? 'highway' : rank === 1 ? 'trail' : 'road', paved: rank >= 2 && (settings.era === 'modern' || settings.era === 'imperial'),
      showAt: rank === 3 ? 1e7 : rank === 2 ? Math.max(1100, g.step * 0.38) : Math.max(160, g.step * 0.1) };
    let run: Pt[] = [points[start]];
    const emit = () => {
      if (run.length < 2) return;
      // Do not smooth a turn through the bank after the planner has paid to avoid it.
      const pts = run.flatMap((p, i) => {
        if (!i || i === run.length - 1 || channels.near(p, g.step).distance < g.step || ground.at(...p) < g.step) return [p];
        return [between(p, run[i - 1], 0.2), between(p, run[i + 1], 0.2)];
      });
      add({ ...roadLine, pts });
    };
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const cuts: Cut[] = near[a] || near[b] ? channels.cuts(points[a], points[b], true) : [];
      for (const c of cuts) {
        const p = passage(settings, c, slope(a, b), rank >= 2);
        if (!p) { emit(); return; }
        const span = c.width * 0.57 + width + 2;
        const bank = (sign: number): Pt => [c.at[0] + sign * c.normal[0] * span, c.at[1] + sign * c.normal[1] * span];
        const left = bank(-1), right = bank(1);
        run.push(left);
        emit();
        const water = seaPassage(p.kind) || p.kind === 'ford';
        add({ ...roadLine, kind: water ? 'route' : 'road', pts: [left, right], crossing: p.kind });
        features.push({ kind: p.kind, at: c.at });
        run = [right];
      }
      run.push(points[b]);
    }
    emit();
  };
  for (const [k, edges] of side) if (end(k)) for (const l of edges) if (!used.has(l)) draw(l, k);
  for (const l of links.values()) if (!used.has(l)) draw(l, l.a);

  for (const s of sites) {
    s.degree = side.get(s.k)?.length ?? 0;
    if (s.degree > 2 && !s.info.feature) s.info.feature = 'cross';
    let best = s.wish.what === 'town' ? 1700 : 750;
    for (const f of features) {
      const d = distance(s.at, f.at);
      if (d >= best) continue;
      best = d;
      if (s.wish.what === 'town' || s.wish.what === 'village') s.info.role = 'crossing';
      s.info.feature = f.kind === 'ford' ? 'ford' : seaPassage(f.kind) ? undefined : 'bridge';
    }
    // A harbour is on the actual coast, not merely in the same coarse cell.
    if (!s.shore || s.wish.what !== 'town') continue;
    let sea = -1, far = Infinity;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
      const k = s.k + j * g.nx + i;
      if (!wet[k] || land.level[k] > 0 || ground.at(...points[k]) >= 0) continue;
      const d = distance(s.at, points[k]);
      if (d < far) { far = d; sea = k; }
    }
    if (sea < 0) {
      if (s.info.role === 'seaport') s.info.role = 'market';
      if (s.info.feature === 'port') delete s.info.feature;
      continue;
    }
    s.info.role = 'seaport';
    s.info.feature = 'port';
    ports.set(sea, s.k);
  }
  if (settings.trade > 0) {
    network(g, [...ports.keys()], (_, b, len) => wet[b] && land.level[b] <= 0 ? len : Infinity, settings.trade * 0.2, wish.seed, (path, a, b) => {
      const x = ports.get(a)!, y = ports.get(b)!;
      if (path.length > 50 + settings.trade * 175) return;
      const pts = simplifyPath([points[x], ...path.map((k) => points[k]), points[y]], g.step * 0.24) as Pt[];
      add({ kind: 'route', use: 'shipping', sharp: true, width: 2, wind: 0, pts });
      shipping.set(x, [...(shipping.get(x) ?? []), y]);
      shipping.set(y, [...(shipping.get(y) ?? []), x]);
    });
    for (const l of rivers) {
      if (l.seasonal || l.width < 60 / settings.trade) continue;
      const pts = l.pts.slice(Math.floor(l.pts.length / 2));
      if (pts.length > 2) add({ kind: 'route', use: 'navigation', width: 1, wind: l.wind, pts, showAt: 450 });
    }
  }
  return result;
}
