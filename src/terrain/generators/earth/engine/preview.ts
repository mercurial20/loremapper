import { clamp } from '../../../../core/math';
import { BIOME_CHANNELS } from '../../../../core/planet';
import { NO_LAKE } from '../../contract';
import type { EngineResult } from './params';

/** Small RGBA picture of a generated world for previews (biomes, depth and hill shading). */
export function previewImage(r: EngineResult, w: number): Uint8ClampedArray {
  const H = r.region.h;
  const out = new Uint8ClampedArray(w * H * 4);
  const pal: [number, number, number][] = [
    [150, 170, 104],
    [79, 116, 62],
    [190, 170, 110],
    [214, 190, 135],
    [104, 120, 84],
    [240, 242, 246],
    [140, 132, 120],
    [196, 184, 120],
  ];
  for (let j = 0; j < H; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const lakeAt = r.lake && r.lake[k] !== NO_LAKE;
      const v = lakeAt ? -60 : r.height[k];
      const o = k * 4;
      if (v <= 0) {
        const d = Math.min(1, -v / 5000);
        out[o] = 92 - 50 * d;
        out[o + 1] = 140 - 60 * d;
        out[o + 2] = 170 - 50 * d;
      } else {
        let cr = 0;
        let cg = 0;
        let cb = 0;
        let tw = 0;
        if (r.biome) {
          const bo = (Math.min(r.biomeRegion.h - 1, j >> 1) * r.biomeRegion.w + Math.min(r.biomeRegion.w - 1, i >> 1)) * BIOME_CHANNELS;
          for (let c = 0; c < BIOME_CHANNELS; c++) {
            const wv = r.biome[bo + c];
            cr += pal[c][0] * wv;
            cg += pal[c][1] * wv;
            cb += pal[c][2] * wv;
            tw += wv;
          }
        }
        if (tw < 1) {
          [cr, cg, cb] = [160, 170, 115];
          tw = 1;
        }
        const e = Math.min(1, v / 6000);
        out[o] = (cr / tw) * (1 - e * 0.3) + 200 * e * 0.3;
        out[o + 1] = (cg / tw) * (1 - e * 0.3) + 190 * e * 0.3;
        out[o + 2] = (cb / tw) * (1 - e * 0.3) + 180 * e * 0.3;
      }
      const l = r.height[j * w + ((i - 1 + w) % w)];
      const u = r.height[Math.max(0, j - 1) * w + i];
      const shade = clamp(1 + ((Math.max(0, l) - Math.max(0, v)) + (Math.max(0, u) - Math.max(0, v))) / 1800, 0.6, 1.3);
      out[o] *= shade;
      out[o + 1] *= shade;
      out[o + 2] *= shade;
      out[o + 3] = 255;
    }
  return out;
}
