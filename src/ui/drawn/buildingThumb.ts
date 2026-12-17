import { isFence, isFenceRun, isWall, kindOf, STOREY_M, type Building } from '../../model/buildings';
import type { DrawnStyleId } from '../../model/drawn/types';
import { drawFence } from '../../render/drawn/fence';
import { drawBuilding } from '../../render/drawn/house';
import { DRAWN_STYLES } from '../../render/drawn/styles';

const kept = new Map<string, string>();

/** Show the building as it stands on the sheet. Turn the shop front to the
 * viewer, and show a few bays of a long wall so its construction is clear. */
export function drawnThumb(kind: string, size: number, style: DrawnStyleId) {
  const key = [kind, size, style].join('|');
  const cached = kept.get(key);
  if (cached) return cached;
  const k = kindOf(kind);
  if (!k) return '';
  const b: Building = { ...k.shape, kind, id: kind, x: 0, y: 0, rot: -0.27 };
  if (isFenceRun(b)) b.w = 4;
  if (isWall(b)) b.w = 15;
  if (kind.startsWith('yurt') || kind === 'townhouse-shop' || kind === 'house-porch') b.rot += Math.PI;
  if (kind === 'mill') b.rot = 0.7;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const u = 2;
  canvas.width = canvas.height = size * u;
  const rise = 0.75;
  const width = Math.abs(Math.cos(b.rot)) * b.w + Math.abs(Math.sin(b.rot)) * b.d;
  const depth = Math.abs(Math.sin(b.rot)) * b.w + Math.abs(Math.cos(b.rot)) * b.d;
  const lift = isFence(b) ? 1.8 : (Math.max(b.storeys, ...(k.parts?.map((p) => p.storeys) ?? [])) * STOREY_M + Math.min(b.w, b.d) * 0.6) * rise;
  const ppm = canvas.width * 0.89 / Math.max(width, depth + lift);
  const view = { ppm, rise, u, style: DRAWN_STYLES[style], x0: -canvas.width / (2 * ppm), y0: -canvas.height / (2 * ppm) - lift / 2 };
  if (isFence(b)) drawFence(ctx, b, view);
  else drawBuilding(ctx, b, view);
  const url = canvas.toDataURL();
  kept.set(key, url);
  return url;
}
