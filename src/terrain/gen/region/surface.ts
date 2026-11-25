import { clamp, smoothstep } from '../../../core/math';
import type { Belts } from './belts';
import { blurGrid, insidePoly, stampLine, wobbleLine } from './lines';
import type { Rifts } from './rifts';
import type { Setting } from './setting';
import type { Shore } from './shore';

/** Over this many km from the coast a belt's mountains come down to the shore. */
const COAST_EASE_KM = 12;

/** The land's surface before its valleys are cut: its heights, the ranges' share of them, and how deep and from where valleys may cut. */
export interface Surface {
  /** The ranges' relief, on land, m. */
  rangeRel: Float32Array;
  /** The surface, m. */
  surf: Float32Array;
  /** A drawn layout's broad surfaces, m. */
  planBase: Float32Array | null;
  /** How deep the valleys may cut, m; and (1, or less on a volcano's flanks) how much land must drain to a valley's head. */
  cutM: Float32Array;
  headAt: Float32Array;
}

/**
 * The land beyond the belts: plains, hills, foothills, plateaus; and the belts, ranges carved by
 * rivers as drawn ranges are. Real plains and hill country are not bumps: they are uplands, smooth
 * between the valleys. The surface: the coastal plain rising inland, tablelands, broad swells, the
 * land rising toward the ranges, volcanoes and a crater's rim, and the ranges themselves.
 */
export function surfaceOf(setting: Setting, shore: Shore, rifts: Rifts, belts: Belts): Surface {
  const { g, o, w, h, N, kmCell, rnd, n2, xKm, yKm, mountains, rough, plan } = setting;
  const { craterD, craterR } = shore;
  const { rift, cones, coneDist, planRiftDepth, planShoulder, land } = rifts;
  const { ranges, piedmont, belt, foot, carveRanges, planRaw, marine, marineDrop, coastKm } = belts;
  o.progress?.('Carving valleys', 0);
  // tablelands: hundreds of metres above the plains around them, risen over tens of km
  const plateauH = (120 + 380 * rnd()) * (0.4 + 0.6 * rough);
  // the local relief of the land beyond the belts, metres: low swells on plains, a few hundred
  // metres in hill country, more where it is rugged (the "Hills" setting)
  const hillAmp = 30 + 670 * rough ** 1.8;
  const footAmp = 60 + 200 * mountains;
  // a crater's rim: hundreds of metres to a couple of km
  const craterRim = (400 + 1600 * rnd()) * (0.5 + 0.5 * mountains);
  /** Volcanoes: steep cones, their foot not a circle (lava flows and spurs run out further on some sides). */
  const coneAt = (x: number, y: number) => {
    let v = 0;
    for (const c of cones) {
      const dx = x - c.x;
      const dy = y - c.y;
      const reach2 = c.r * 2 * Math.max(c.stretch ?? 1, 1);
      if (Math.abs(dx) > reach2 || Math.abs(dy) > reach2) continue;
      const d = c.stretch === undefined ? (Math.hypot(dx, dy) / c.r) * (1 + 0.15 * n2(x, y, c.r * 1.2, 2, 29.3)) : coneDist(c, x, y);
      // (a ring stands highest on its rim)
      const on = c.ring ? Math.abs(d - c.ring - 0.25) / 0.75 : d / 1.6;
      if (d < 1.6 && on < 1) v = Math.max(v, c.hM * (1 - on) ** 1.6);
    }
    return v;
  };
  // ---- the belts: ranges carved by rivers, as drawn ranges are
  const rangeRel = new Float32Array(N);
  if (ranges.length) {
    const raw = planRaw ?? carveRanges();
    // on land only, easing down to the coast over some km (no cliff where a belt meets the sea)
    for (let k = 0; k < N; k++) rangeRel[k] = marine && marine[k] > 0.3 && land[k] && raw[k] > marineDrop ? raw[k] - marineDrop : land[k] ? raw[k] * smoothstep(0, COAST_EASE_KM, coastKm[k]) : 0;
    // the foothills are worn by creep like the hills beyond them: rounded where the land is gentle
    // (the "Hills" setting), sharp-cut where it is rugged; the main ranges keep their valleys
    const soft = Float32Array.from(rangeRel);
    blurGrid(soft, w, h, Math.max(1, Math.round(1.5 / kmCell)));
    const keepFoot = 0.3 + 0.65 * rough;
    for (let k = 0; k < N; k++) {
      const t2 = Math.max(keepFoot, smoothstep(0.2, 0.7, belt[k]));
      rangeRel[k] = soft[k] + (rangeRel[k] - soft[k]) * t2;
    }
  }

  // ---- the land beyond the belts: a smooth surface with valleys cut into it
  // Real plains and hill country are not bumps: they are uplands, smooth between the valleys,
  // with a branching network of valleys cut into them, deeper and wider the more water they carry
  // (the balkas of the steppe, the dales of a plateau); big rivers have flat floors. The surface:
  // the coastal plain rising inland, tablelands, broad swells, the land rising toward the ranges,
  // volcanoes and a crater's rim, and the ranges themselves (their rivers run on into the plains).
  const cone = new Float32Array(N);
  const surf = new Float32Array(N);
  // (a drawn layout's broad surfaces: plateaus and tablelands at their own heights)
  const planBase = plan ? new Float32Array(N) : null;
  if (plan?.surfaces)
    for (const q of plan.surfaces) {
      const m = new Float32Array(N);
      const us = q.pts.map((p2) => p2[0]);
      const vs = q.pts.map((p2) => p2[1]);
      const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
      for (let j = 0; j < h; j++) {
        const v = (g.y0 + (j + 0.5) * g.step) / g.H;
        if (v < v0 - 0.08 || v > v1 + 0.08) continue;
        for (let i = 0; i < w; i++) {
          const u = (g.x0 + (i + 0.5) * g.step) / g.W;
          if (u < u0 - 0.08 || u > u1 + 0.08) continue;
          // (its outline bends with the ranges along it, and wanders on its own)
          const kx = u * g.W * o.cellKm;
          const ky = v * g.H * o.cellKm;
          const wk = q.warpKm ?? 60;
          const wu = u - (95 * n2(kx, ky, 600, 3, 81.3) + wk * n2(kx, ky, 260, 4, 115.1, 0.6)) / (g.W * o.cellKm);
          const wv = v - (95 * n2(kx, ky, 600, 3, 83.9) + wk * n2(kx, ky, 260, 4, 117.3, 0.6)) / (g.H * o.cellKm);
          if (insidePoly(q.pts, wu, wv)) m[j * w + i] = 1;
        }
      }
      blurGrid(m, w, h, Math.max(1, Math.round((q.softKm ?? 60) / kmCell / 2)));
      const [fu, fv] = q.from ?? [0, 0];
      const [tu, tv] = q.to ?? [1, 0];
      const den = Math.max(1e-9, (tu - fu) ** 2 + (tv - fv) ** 2);
      for (let k = 0; k < N; k++) {
        if (m[k] <= 0) continue;
        const u = (g.x0 + ((k % w) + 0.5) * g.step) / g.W;
        const v = (g.y0 + (((k / w) | 0) + 0.5) * g.step) / g.H;
        const kx = u * g.W * o.cellKm;
        const ky = v * g.H * o.cellKm;
        // (never an even slope: on one, water runs down in parallel lines. Its level lines bend, and
        // broad swells and troughs gather the water into river systems)
        const f = clamp(((u - fu) * (tu - fu) + (v - fv) * (tv - fv)) / den + 0.3 * n2(kx, ky, 800, 3, 127.1), 0, 1);
        planBase![k] += m[k] * (q.h0 + ((q.h1 ?? q.h0) - q.h0) * f) * (1 + 0.14 * n2(kx, ky, 520, 3, 119.9) + 0.2 * n2(kx, ky, 230, 3, 129.7));
      }
    }
  // how deep the valleys may cut here, metres
  const cutM = new Float32Array(N);
  const headAt = new Float32Array(N);
  const isles = o.layout === 'isle' || o.layout === 'archipelago';
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!land[k]) continue;
      const x = xKm(i);
      const y = yKm(j);
      // hill country here and there, gentler land between
      const hills = 0.3 + 0.7 * smoothstep(-0.1, 0.45, n2(x, y, 160, 3, 5.1));
      // tablelands: broad, raised, their margins easing down over tens of km
      // (across a drawn plain thousands of km wide, broad uplands easing down over hundreds of km)
      const pl = (plan ? smoothstep(0, 0.8, n2(x, y, 1000, 3, 7.7)) : smoothstep(-0.05, 0.6, n2(x, y, 300, 2, 7.7))) * (1 - foot[k]) * smoothstep(5, 60, coastKm[k]);
      // swells between the valleys, tens of km across, and a little unevenness that lets the
      // drainage branch instead of running in parallel lines
      // (low next to the valleys cut into them: on plains the valleys draw the land, not the swells)
      const swell = hillAmp * hills * (0.16 * (0.5 + 0.5 * n2(x, y, 30, 3, 41.3)) + 0.1 * n2(x, y, 10, 2, 45.1) + 0.08 * n2(x, y, 3, 2, 43.9));
      cone[k] = cones.length ? coneAt(x, y) : 0;
      // coastal plains rise gently inland (half a metre to a metre a km); islands rise steeply
      // from their shores (an island is the top of a high block, or a volcano's)
      // (the islands of an archipelago are the tops of drowned hills and blocks: small, but steep,
      // hundreds of metres high a few km in, as in the Aegean or the Philippines)
      // (a drawn layout may hold thousands of km of plain: it rises slowly all the way to its ranges,
      // as the Amazon and the Ganges do, then up the piedmont)
      // (with broad swells and troughs a thousand km and more across, which gather its water into a
      // few great rivers rather than many running side by side)
      const rise = piedmont
        ? Math.max(3, 3 + 0.09 * coastKm[k] + 45 * (1 - Math.exp(-coastKm[k] / 35)) + piedmont[k] + planBase![k] + 130 * n2(x, y, 1500, 2, 87.1) * smoothstep(0, 400, coastKm[k]))
        : o.layout === 'archipelago'
        ? 3 + 28 * Math.min(coastKm[k], 20) * (1 + 0.45 * n2(x, y, 12, 2, 47.7))
        : isles
          ? 3 + 8 * Math.min(coastKm[k], 50) * (1 + 0.35 * n2(x, y, 25, 2, 47.7))
          : 3 + 0.7 * Math.min(coastKm[k], 350);
      // (steep ground is uneven in proportion: water on it branches instead of running straight down)
      const wobble = (isles ? 0.08 * rise : 0) + 0.08 * cone[k];
      let v = rise + pl * plateauH + swell + footAmp * foot[k] * (1 - belt[k]) * (plan ? 0.2 + 0.8 * smoothstep(-0.3, 0.45, n2(x, y, 280, 3, 125.3)) : 1) + cone[k] + wobble * n2(x, y, 3, 3, 49.3);
      if (o.layout === 'crater') {
        // the rim a ring of steep hills, the ejecta thinning outward; the central peak
        const d = craterD(x, y);
        const rim = Math.exp(-(((d - 0.93) / 0.12) ** 2)) + (d > 0.93 ? 0.35 * Math.exp(-(d - 0.93) / 0.5) : 0);
        v += craterRim * rim * (0.75 + 0.5 * smoothstep(-0.4, 0.4, n2(x, y, 0.3 * craterR, 3, 23.3))) * (1 + 0.25 * n2(x, y, 6, 3, 25.9));
        if (d < 0.14) v += craterRim * 0.8 * (1 - d / 0.14) ** 1.5;
      }
      // a rift's floor is low and level: the land's own swells and hills dropped away
      v = Math.max(2, v * (1 - 0.55 * rift[k]) - (pl * plateauH + swell) * 0.8 * rift[k]);
      if (planRiftDepth) v = Math.max(8, v - planRiftDepth[k] + planShoulder![k]);
      surf[k] = v + rangeRel[k];
      // (the ranges have their own valleys; the land rising toward them and the volcanoes are cut deeper)
      cutM[k] = (hillAmp * hills + 0.6 * footAmp * foot[k] + 0.5 * cone[k] + (isles ? 0.4 * rise : 0)) * (1 - belt[k]);
      // (the great rivers of a drawn plain run well below it, whatever the hills around)
      if (plan) cutM[k] = Math.max(cutM[k], (1 - belt[k]) * Math.max(40, 0.75 * (v - planBase![k]) + 0.16 * planBase![k]));
      // (on a volcano's flanks gullies start high up)
      headAt[k] = cone[k] > 50 ? 0.25 : 1;
    }
  // (drawn valleys: a river's course at its own level, whatever stands there)
  if (plan?.troughs) {
    const dT = new Float32Array(N).fill(1e9);
    const wT = new Float32Array(N);
    const lT = new Float32Array(N);
    for (const q of plan.troughs)
      stampLine(wobbleLine(q.pts, o.cellKm, g, 95, (x, y, z) => n2(x, y, 260, 4, z, 0.55)), g, o.cellKm, q.widthKm, (k, d, f) => {
        if (d < dT[k]) {
          dT[k] = d;
          wT[k] = q.widthKm;
          lT[k] = q.h0 + (q.h1 - q.h0) * f;
        }
      });
    for (let k = 0; k < N; k++) if (land[k] && dT[k] < 1e9 && surf[k] > lT[k]) surf[k] = lT[k] + (surf[k] - lT[k]) * smoothstep(0.15, 1, dT[k] / wT[k]);
  }
  return { rangeRel, surf, planBase, cutM, headAt };
}
