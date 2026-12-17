import { hash2 } from '../../core/math';
import { BLOCK_M } from '../buildingDetails';
import type { BuildingPalette } from '../buildingView';

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/**
 * Dressed stone or running bond, in the surface's own metres. Only the strength of
 * the wash depends on the view: the joints must meet across tiles and zoom levels.
 */
export function courses(ctx: Ctx, style: BuildingPalette, w: number, h: number, px: number, brick: boolean, side = 0) {
  const [dx, depth] = brick ? BLOCK_M.brick : BLOCK_M.stone;
  const fade = Math.min(1, (px * depth - 1.8) / 3);
  if (fade <= 0) return;
  const rows = Math.max(1, Math.round(h / depth));
  const dy = h / rows;
  const wash = style.id !== 'plan';
  ctx.save();
  ctx.lineWidth = Math.max(0.035, 0.7 / px);
  ctx.strokeStyle = style.ink;
  ctx.beginPath();
  for (let r = 0; r < rows; r++) {
    const y = r * dy;
    const seed = side * 113 + r;
    if (r) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    const stagger = (r % 2) * 0.5 + (brick ? 0 : 0.32 * hash2(seed, 13));
    let x = 0;
    for (let i = 1; x < w; i++) {
      const end = Math.min(w, dx * (i - stagger + (brick ? 0 : 0.32 * (hash2(i, seed) - 0.5))));
      const tint = hash2(i, seed + 71);
      if (wash && (tint < 0.28 || tint > 0.73)) {
        ctx.fillStyle = tint < 0.28 ? style.ink : style.roofs.plaster[0];
        ctx.globalAlpha = fade * (tint < 0.28 ? 0.1 : 0.23);
        ctx.fillRect(x, y, end - x, dy);
      }
      if (end < w) {
        ctx.moveTo(end, y);
        ctx.lineTo(end, y + dy);
      }
      x = end;
    }
  }
  ctx.globalAlpha = fade * (wash ? 0.33 : 0.16);
  ctx.stroke();
  ctx.restore();
}
