import { clamp, smoothstep } from '../../../core/math';
import { distanceField } from '../grid';
import type { RegionLayout } from '../region';
import type { Setting } from './setting';

/** What kind of mountains each layout has: belts where plates collide, island arcs, rifts. */
const MOUNTAIN_STYLE: Record<RegionLayout, { belts: number; arcs: number; rifts: number }> = {
  part: { belts: 1.2, arcs: 0.1, rifts: 1 },
  coast: { belts: 1, arcs: 0.2, rifts: 1 },
  peninsula: { belts: 0.8, arcs: 0.2, rifts: 0.6 },
  inland: { belts: 1.2, arcs: 0, rifts: 1 },
  isle: { belts: 0.45, arcs: 0.3, rifts: 0 },
  crater: { belts: 0, arcs: 0, rifts: 0 },
  continents: { belts: 1, arcs: 0.3, rifts: 1 },
  pangaea: { belts: 1, arcs: 0.2, rifts: 1 },
  mainland: { belts: 0.8, arcs: 0.7, rifts: 0.5 },
  archipelago: { belts: 0.2, arcs: 1, rifts: 0.3 },
  innerSea: { belts: 0.8, arcs: 0.2, rifts: 0.6 },
  shattered: { belts: 0.8, arcs: 0.2, rifts: 0.5 },
};

/** Where the land is to lie: how far inside the land each cell is (`landness`: above the sea's level, land), and what the layout says of the land's middle, its mountains and its crater. */
export interface Shore {
  landness: Float32Array;
  /** The middle of the land, in fractions of the map. */
  cu: number;
  cv: number;
  /** What kind of mountains the layout has. */
  style: { belts: number; arcs: number; rifts: number };
  /** A meteorite's crater: how far a place lies from its middle, in its radii; and its radius, km. */
  craterD: (x: number, y: number) => number;
  craterR: number;
  /** The shore is where the land's own shape puts it: there is no share of sea to meet. */
  fixedShore: boolean;
}

/** Land and sea: fields as large as the region, a fractal coast down to the cell; on a great map, bodies of land of their true size; a drawn coast where there is a plan. */
export function shoreOf(setting: Setting): Shore {
  const { g, o, w, h, N, kmCell, mapKm, fk, big, rnd, n2, xKm, yKm, plan } = setting;
  o.progress?.('Shaping coasts', 0);
  const landness = new Float32Array(N);
  const coastOct = Math.max(3, Math.round(Math.log2((0.18 * fk) / (2 * kmCell))));
  // the middle of the land, a little off the map's middle
  // (an island stays nearer the middle: off it, the sea round the map would cut its side straight)
  const off = o.layout === 'isle' || o.layout === 'mainland' ? 0.07 : 0.16;
  const cu = 0.5 + (rnd() - 0.5) * off;
  const cv = 0.5 + (rnd() - 0.5) * off;
  // the side open layouts face (where their land lies): a direction, unit length
  const side = rnd() * Math.PI * 2;
  const dirX = Math.cos(side);
  const dirY = Math.sin(side);
  const style = MOUNTAIN_STYLE[o.layout];
  // a meteorite's crater (Chicxulub is 180 km across): its middle and size
  const craterX = (0.4 + 0.2 * rnd()) * g.W * o.cellKm;
  const craterY = (0.4 + 0.2 * rnd()) * g.H * o.cellKm;
  const craterR = (0.16 + 0.1 * rnd()) * mapKm;
  // (its outline not ruled: its radius wanders by some per cent around it)
  const craterD = (x: number, y: number) => Math.hypot(x - craterX, y - craterY) / craterR + 0.07 * n2(x, y, 0.35 * craterR, 3, 24.1);
  // inland and crater maps are land wherever their own shape says (no share of sea to meet)
  const fixedShore = o.layout === 'inland' || o.layout === 'crater' || !!plan;
  // a drawn coast: how far each cell lies inside its land, km (negative at sea)
  let planKm: Float32Array | null = null;
  if (plan) {
    const isLand = new Uint8Array(N);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const lx = Math.min(plan.landW - 1, Math.floor(((g.x0 + (i + 0.5) * g.step) / g.W) * plan.landW));
        const ly = Math.min(plan.landH - 1, Math.floor(((g.y0 + (j + 0.5) * g.step) / g.H) * plan.landH));
        isLand[j * w + i] = plan.land[ly * plan.landW + lx];
      }
    const toSea = distanceField(g, Uint8Array.from(isLand, (v) => 1 - v)).dist;
    const toLand = distanceField(g, isLand).dist;
    planKm = new Float32Array(N);
    for (let k = 0; k < N; k++) planKm[k] = isLand[k] ? toSea[k] : -toLand[k];
  }
  // ---- big maps (over 3000 km): the land placed as bodies of their true size: continents of
  // their own (or a supercontinent split by rifts, or groups of islands), set apart across the map
  type Body = { x: number; y: number; r: number; e: number; a: number; group: number };
  const bodies: Body[] = [];
  const splits: { x: number; y: number; a: number; w: number; len: number }[] = [];
  const mains: { x: number; y: number; r: number }[] = [];
  const bigLayout = big && (o.layout === 'continents' || o.layout === 'shattered' || o.layout === 'archipelago');
  if (bigLayout) {
    const Wkm = g.W * o.cellKm;
    const Hkm = g.H * o.cellKm;
    const arch = o.layout === 'archipelago';
    const n = o.layout === 'shattered' ? 1 : arch ? 4 + Math.floor(4 * rnd()) : 3 + Math.floor(3 * rnd()) + (mapKm > 7000 ? 1 : 0);
    // their area: the land asked for (groups of islands hold as much sea as land)
    const area = o.landFraction * Wkm * Hkm * (arch ? 2.4 : 1.15);
    const wts = Array.from({ length: n }, () => 0.35 + rnd());
    const sum = wts.reduce((a, b) => a + b, 0);
    for (let b = 0; b < n; b++) {
      const rb = Math.sqrt((area * wts[b]) / sum / Math.PI);
      // of some places tried, the one farthest from the landmasses already set (by their sizes):
      // oceans between them, not one land of touching blobs
      let best = { x: Wkm / 2, y: Hkm / 2, s: -Infinity };
      for (let t = 0; t < 60; t++) {
        const x = (0.12 + 0.76 * rnd()) * Wkm;
        const y = (0.12 + 0.76 * rnd()) * Hkm;
        // (and clear of the map's edges, where the frame of sea would cut it straight)
        let sc = Math.min(x, Wkm - x, y, Hkm - y) / (1.5 * rb);
        for (const q of mains) sc = Math.min(sc, Math.hypot(q.x - x, q.y - y) / (q.r + rb));
        if (sc > best.s) best = { x, y, s: sc };
      }
      mains.push({ x: best.x, y: best.y, r: rb });
      // a continent of a main body and two or three lobes off it: its outline its own, with
      // peninsulas and gulfs, not an ellipse
      const lobes = arch ? 1 : 3 + Math.floor(3 * rnd());
      for (let l = 0; l < lobes; l++) {
        const main = l === 0;
        const rr = main ? rb * (arch ? 1 : 0.72) : rb * (0.22 + 0.33 * rnd());
        const ang = rnd() * 2 * Math.PI;
        const off = main ? 0 : rb * (0.45 + 0.5 * rnd());
        bodies.push({ x: best.x + Math.cos(ang) * off, y: best.y + Math.sin(ang) * off, r: rr, e: 0.45 + 0.55 * rnd(), a: rnd() * Math.PI, group: b });
      }
    }
    if (o.layout === 'shattered') {
      // narrow seas along rifts across the land, 60–200 km wide, nearly straight, crossing it
      // here and there (not all through one point)
      const m = 3 + Math.floor(3 * rnd());
      const q = mains[0];
      for (let b = 0; b < m; b++) {
        const a = rnd() * Math.PI;
        const c = (rnd() - 0.5) * 1.2 * q.r;
        splits.push({ x: q.x - Math.sin(a) * c, y: q.y + Math.cos(a) * c, a, w: 30 + 70 * rnd(), len: (0.35 + 0.45 * rnd()) * fk });
      }
    }
  }
  /**
   * 1 in the middle of the nearest body, 0 at its edge (its outline wandering), below beyond; and
   * how near another landmass comes (the second highest of the landmasses' values), where a strait
   * keeps them apart.
   */
  const groupV = new Float32Array(16);
  let second = -1;
  let topV = -1;
  const bodyAt = (x: number, y: number) => {
    let v = -3;
    groupV.fill(-3);
    for (const [gi, m] of mains.entries()) {
      // (a landmass far from here adds nothing: skipped, its noise not worked out)
      if (Math.hypot(x - m.x, y - m.y) > 2.7 * m.r) continue;
      // its outline bent by a few hundred km: peninsulas and gulfs, not a round blob (one bend for
      // all its lobes)
      const wx = x + 0.45 * m.r * n2(x, y, 0.55 * m.r, 3, 70.1 + gi) + 0.15 * m.r * n2(x, y, 0.17 * m.r, 2, 74.1 + gi);
      const wy = y + 0.45 * m.r * n2(x, y, 0.55 * m.r, 3, 72.3 + gi) + 0.15 * m.r * n2(x, y, 0.17 * m.r, 2, 76.7 + gi);
      for (const q of bodies) {
        if (q.group !== gi) continue;
        const dx = wx - q.x;
        const dy = wy - q.y;
        const along = dx * Math.cos(q.a) + dy * Math.sin(q.a);
        const across = (-dx * Math.sin(q.a) + dy * Math.cos(q.a)) / q.e;
        const d = Math.hypot(along, across) / (q.r / Math.sqrt(q.e));
        const b = 1 - d * d;
        v = Math.max(v, b);
        if (gi < 16 && b > groupV[gi]) groupV[gi] = b;
      }
    }
    let top = -3;
    second = -3;
    for (const gv of groupV)
      if (gv > top) {
        second = top;
        top = gv;
      } else if (gv > second) second = gv;
    topV = top;
    return v;
  };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = xKm(i);
      const y = yKm(j);
      const k = j * w + i;
      const coast = 0.32 * n2(x, y, 0.18 * fk, coastOct, 2.9, 0.6);
      // where on the map: u, v across it (0 … 1), r from its middle
      const u = x / (g.W * o.cellKm);
      const v = y / (g.H * o.cellKm);
      // (a landmass's outline wanders: bays and peninsulas hundreds of km across, not a disc)
      const wu = u + 0.12 * n2(x, y, 0.4 * fk, 3, 11.1);
      const wv = v + 0.12 * n2(x, y, 0.4 * fk, 3, 12.7);
      const r0 = Math.hypot(wu - cu, wv - cv) / 0.5;
      // (an island's outline has lobes and bays: capes and gulfs tens of km deep)
      const r = o.layout === 'isle' || o.layout === 'mainland' ? r0 * (1 + 0.32 * n2(x, y, 0.22 * fk, 2, 33.3)) : r0;
      // the sea round the map's edges: a frame between a circle and the map's square (1 at the
      // middle of each edge), its width wandering, so the land's outline is its own and not the
      // map's square with its sides and corners
      const se = ((Math.abs(u - 0.5) / 0.5) ** 3 + (Math.abs(v - 0.5) / 0.5) ** 3) ** (1 / 3);
      const out = se - 0.88 + 0.1 * n2(x, y, 0.25 * fk, 3, 15.5);
      // (a big map's continents are set clear of it: its edge softer and more wandering)
      const frame = bigLayout ? smoothstep(-0.3, 0.08, out + 0.08 * n2(x, y, 450, 2, 15.9)) : smoothstep(-0.15, 0.05, out);
      // which way the land lies, for layouts open to one side: 0 … 1 across the map
      const toward = (u - 0.5) * dirX + (v - 0.5) * dirY + 0.5;
      let L: number;
      if (bigLayout) {
        const body = bodyAt(x, y);
        if (o.layout === 'archipelago') {
          // islands of tens to a hundred or two km in each group, sea between them
          L = 0.55 * Math.max(-0.6, body) + 0.8 * n2(x, y, 180, 4, 6.2, 0.55) + 0.4 * coast - 0.45 - 1.6 * frame;
        } else {
          // (its coast as fractal as a region's: bays and capes at every scale down to the cell)
          // (falling on past the body's edge: the ocean between continents stays ocean, however the
          // coast's noise wanders)
          L = 1.1 * Math.max(-2.5, body) + 0.3 * n2(x, y, 700, 3, 1.7) + 0.3 * n2(x, y, 300, 3, 3.3) + 1.6 * coast - 1.4 * frame;
          // a sea between any two continents that come near each other: along the line where they
          // are equally near, hundreds of km wide (not a strait closing as the coast is drawn)
          if (o.layout === 'continents' && second > -2.5) L -= 2 * (1 - smoothstep(0.2, 1.7, topV - second)) * smoothstep(-2.5, -1.2, second);
          for (const sp of splits) {
            const dx = x - sp.x;
            const dy = y - sp.y;
            const along = dx * Math.cos(sp.a) + dy * Math.sin(sp.a);
            // (wandering, wider and narrower along its length, dying out at its ends)
            const off = Math.abs(-dx * Math.sin(sp.a) + dy * Math.cos(sp.a) + 260 * n2(along, sp.w, 1100, 3, 77.7));
            const wd = sp.w * (0.45 + 0.9 * smoothstep(-0.5, 0.5, n2(along, sp.w, 400, 2, 79.9)));
            L -= 2.2 * (1 - smoothstep(0.5 * wd, wd, off)) * (1 - smoothstep(0.6 * sp.len, sp.len, Math.abs(along)));
          }
        }
      } else switch (o.layout) {
        case 'part':
          // a region of a bigger land: land runs off the map on most sides, the sea on one
          L = 0.55 * n2(x, y, 0.8 * fk, 2, 0.3) + 0.25 * n2(x, y, 0.35 * fk, 2, 1.7) + coast + 0.9 * smoothstep(0, 0.45, toward);
          break;
        case 'coast':
          // land on one side, sea on the other, the coast winding between
          L = 2.2 * (toward - 0.5) + 0.35 * n2(x, y, 0.35 * fk, 3, 1.7) + coast;
          break;
        case 'peninsula': {
          // a tongue of land from one side of the map out into the sea, narrowing to its tip
          const across = (u - 0.5) * -dirY + (v - 0.5) * dirX + 0.07 * n2(x, y, 0.3 * fk, 2, 19.3);
          const half = 0.07 + 0.2 * smoothstep(0.2, 0.95, toward);
          L = 1 - Math.abs(across) / half + 0.25 * n2(x, y, 0.3 * fk, 2, 1.7) + coast - 2.5 * (1 - smoothstep(0.12, 0.32, toward));
          break;
        }
        case 'inland':
          // no sea at all
          L = 1;
          break;
        case 'isle':
          // one island
          L = 1.2 * (1 - Math.min(1.6, r / 0.7) ** 2) + 0.3 * n2(x, y, 0.3 * fk, 3, 1.7) + coast - 2 * frame;
          break;
        case 'crater':
          // a land struck by a meteorite: the crater a lake or a bay of the sea, its rim standing
          L = 1;
          break;
        case 'pangaea':
          // one landmass filling most of the map
          L = 1.1 * (1 - r * r) + 0.3 * n2(x, y, 0.45 * fk, 2, 1.7) + coast - 1.6 * frame;
          break;
        case 'mainland':
          // one large landmass and island chains around it
          // (on a big map its islands in groups of their own sizes, not a ring of beads)
          L = big
            ? 1.2 * (1 - Math.min(1.5, r / 0.65) ** 2) + 0.25 * n2(x, y, 0.4 * fk, 2, 1.7) + 1.6 * coast + 1.8 * smoothstep(0.62, 0.9, r) * smoothstep(0.1, 0.45, n2(x, y, 600, 2, 4.9)) * smoothstep(0.05, 0.5, n2(x, y, 90, 4, 4.4, 0.55)) - 1.6 * frame
            : 1.2 * (1 - Math.min(1.5, r / 0.65) ** 2) + 0.25 * n2(x, y, 0.4 * fk, 2, 1.7) + coast + 1.6 * smoothstep(0.7, 0.85, r) * smoothstep(0.15, 0.5, n2(x, y, 0.06 * fk, 3, 4.4)) - 1.6 * frame;
          break;
        case 'archipelago':
          // many islands, none large
          L = 0.35 * n2(x, y, 0.5 * fk, 2, 0.3) + 0.6 * n2(x, y, 0.09 * fk, 4, 6.2, 0.55) + 0.5 * coast - 1.6 * frame;
          break;
        case 'innerSea':
          // lands all round a sea in the middle, running on past the edges (on a big map: a broad
          // ring of land of its own size, the noise not breaking it into blotches)
          L = big
            ? 1.1 * (1 - ((r - 0.7) / 0.34) ** 2) + 0.3 * n2(x, y, 700, 3, 1.7) + 1.6 * coast
            : 0.55 * smoothstep(0.35, 0.8, r) - 0.7 * (1 - smoothstep(0.15, 0.55, r)) + 0.3 * n2(x, y, 0.35 * fk, 2, 1.7) + coast;
          break;
        case 'shattered':
          // one land broken apart by narrow seas along rifts
          L = 1.0 * (1 - r * r) + 0.25 * n2(x, y, 0.45 * fk, 2, 1.7) + coast - 1.1 * (1 - smoothstep(0.02, 0.07, Math.abs(n2(x, y, 0.3 * fk, 2, 8.8)))) - 1.6 * frame;
          break;
        default:
          // several landmasses, all on the map
          L = 0.6 * n2(x, y, 0.55 * fk, 2, 0.3) + 0.2 * n2(x, y, 0.3 * fk, 2, 1.7) + coast - 1.4 * frame;
      }
      if (o.layout === 'crater') {
        // the crater: its floor flooded, its rim a ring of hills, a peak in its middle
        const d = craterD(x, y);
        L = d < 0.82 + 0.04 * n2(x, y, 0.1 * fk, 2, 21.1) ? -1 : 1;
        if (d < 0.12) L = 1;
      }
      // (the drawn coast, as fractal as a generated one: its bays and capes some tens of km deep)
      if (planKm) L = clamp(planKm[k] / 200, -1.5, 1.5) + 0.75 * n2(x, y, 420, 8, 111.7, 0.68) + 0.3 * n2(x, y, 90, 5, 113.3, 0.62);
      landness[k] = L;
    }
  return { landness, cu, cv, style, craterD, craterR, fixedShore };
}
