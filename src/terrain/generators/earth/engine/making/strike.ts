import { mulberry32 } from '../../../../../core/math';
import { subSeed } from '../../../../../core/noise3';
import { dyKm, latOf, lonOf } from '../../../../gen/grid';
import { type Crater, type Struck, stampCraters } from '../craters';
import type { Shaped } from './landAndSea';
import type { Making } from './making';

/**
 * A meteorite's crater on the working grid: the "crater" preset's, in the map's middle; and, on
 * one map in a thousand of any kind, a crater of any size and age wherever on the land it fell.
 * Null where none fell (`real`: the land is laid from the Earth, and is as the Earth has it).
 */
export function struckBy(m: Making, shaped: Shaped, real: boolean): Struck | null {
  const { p, R, whole, piece, ox, oy, mid } = m;
  const { land } = shaped;
  const craters: Crater[] = [];
  const rnd = mulberry32(subSeed(p.seed, 95));
  const mapKm = p.flat?.cellKm ? Math.max(p.W, p.H) * p.flat.cellKm : 2 * Math.PI * R;
  const cell = dyKm(mid);
  const at = (wx: number, wy: number): Crater['p'] => {
    const la = latOf(mid, wy);
    const lo = lonOf(mid, wx);
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  };
  if (real) {
    // (land laid from the Earth is as the Earth has it)
  } else if (piece === 'crater') {
    // (as great as the greatest the Earth keeps, Vredefort and Chicxulub, on a map with room for one)
    const radiusKm = Math.max(5 * cell, Math.min(150, (0.16 + 0.1 * rnd()) * mapKm));
    craters.push({ p: at(ox + (0.4 + 0.2 * rnd()) * p.W, oy + (0.4 + 0.2 * rnd()) * p.H), radiusKm, fresh: 0.6 + 0.4 * rnd() });
  } else if (whole && !p.sketch && !p.surface && subSeed(p.seed, 96) % 1000 === 0) {
    const least = Math.max(4 * cell, 2);
    const most = Math.min(120, 0.15 * mapKm);
    if (most > least)
      for (let a = 0; a < 40; a++) {
        const wx = ox + rnd() * p.W;
        const wy = oy + (0.08 + 0.84 * rnd()) * p.H;
        const i = Math.min(mid.w - 1, Math.max(0, Math.floor((wx - mid.x0) / mid.step)));
        const j = Math.min(mid.h - 1, Math.max(0, Math.floor((wy - mid.y0) / mid.step)));
        if (!land[j * mid.w + i]) continue;
        craters.push({ p: at(wx, wy), radiusKm: least * Math.pow(most / least, rnd()), fresh: Math.pow(rnd(), 0.7) });
        break;
      }
  }
  return craters.length ? stampCraters(mid, craters, p.seed, land, shaped.lakeId, shaped.lakeKind, shaped.lakeDeep) : null;
}
