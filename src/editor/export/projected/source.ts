import { makeProjection, type Projection, type ProjectionParams } from '../../../core/projections';
import { renderWorldPixels, type FogExport } from '../image';

/** The terrain (and the players' fog) rendered on the editor's grid, ready to be resampled. */
export interface ProjectionSource {
  w: number;
  h: number;
  terrain: Uint8ClampedArray;
  fog: Uint8ClampedArray | null;
}

export const PI = Math.PI;

export function projectedSize(p: ProjectionParams, width: number): { width: number; height: number } {
  const proj = makeProjection(p);
  return { width, height: Math.max(1, Math.round((width * (proj.y1 - proj.y0)) / (proj.x1 - proj.x0))) };
}

/** Grid width that gives the output about one source pixel per output pixel where it matters most. */
export function sourceWidth(p: ProjectionParams, outW: number): number {
  const proj = makeProjection(p);
  // output pixels per radian at the centre, times a full turn
  const need = ((outW / (proj.x1 - proj.x0)) * proj.k0 * 2 * PI) / (p.id === 'orthographic' ? 1 : 1.1);
  return Math.max(1024, Math.min(8192, Math.round(need / 256) * 256));
}

export async function renderProjectionSource(srcW: number, fog: FogExport, onProgress?: (f: number) => void): Promise<ProjectionSource> {
  const h = srcW / 2;
  const terrain = await renderWorldPixels(srcW, h, 'terrain', (f) => onProgress?.(fog === 'revealed' ? f / 2 : f), fog === 'revealed');
  const fogPx = fog === 'revealed' ? await renderWorldPixels(srcW, h, 'fog', (f) => onProgress?.(0.5 + f / 2)) : null;
  return { w: srcW, h, terrain, fog: fogPx };
}

/** Resample an equirectangular RGBA image into the projection (bilinear; transparent outside the map). */
export async function reproject(proj: Projection, src: Uint8ClampedArray, sw: number, sh: number, W: number, H: number, shadeGlobe: boolean, onRow?: (f: number) => Promise<void>): Promise<ImageData> {
  const img = new ImageData(W, H);
  const out = img.data;
  const sx = (proj.x1 - proj.x0) / W;
  const sy = (proj.y1 - proj.y0) / H;
  for (let py = 0; py < H; py++) {
    const Y = proj.y1 - (py + 0.5) * sy;
    for (let px = 0; px < W; px++) {
      const X = proj.x0 + (px + 0.5) * sx;
      const ll = proj.inverse(X, Y);
      if (!ll) continue;
      const u = ((ll[0] / (2 * PI) + 0.5) * sw - 0.5 + sw) % sw;
      const v = Math.max(0, Math.min(sh - 1.001, ((PI / 2 - ll[1]) / PI) * sh - 0.5));
      const i0 = Math.floor(u);
      const j0 = Math.floor(v);
      const fu = u - i0;
      const fv = v - j0;
      const i1 = (i0 + 1) % sw;
      const j1 = Math.min(sh - 1, j0 + 1);
      const a = (j0 * sw + i0) * 4;
      const b = (j0 * sw + i1) * 4;
      const c = (j1 * sw + i0) * 4;
      const d = (j1 * sw + i1) * 4;
      // a globe darkens a little towards its rim, like a sphere lit from the front
      const shade = shadeGlobe ? 0.8 + 0.2 * Math.sqrt(Math.max(0, 1 - X * X - Y * Y)) : 1;
      const o = (py * W + px) * 4;
      for (let k = 0; k < 3; k++) out[o + k] = shade * ((src[a + k] * (1 - fu) + src[b + k] * fu) * (1 - fv) + (src[c + k] * (1 - fu) + src[d + k] * fu) * fv);
      out[o + 3] = (src[a + 3] * (1 - fu) + src[b + 3] * fu) * (1 - fv) + (src[c + 3] * (1 - fu) + src[d + 3] * fu) * fv;
    }
    if (onRow && (py & 63) === 0) await onRow(py / H);
  }
  return img;
}
