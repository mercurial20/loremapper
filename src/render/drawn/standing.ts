import { pick, type Art } from './art';

/*
 * What stands or lies on the sheet as a drawing of its own. All of it is gathered first and then
 * drawn from the top of the sheet down, so that the nearer hides the farther.
 */

export type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface Window {
  /** The north-west corner, metres. */
  x0: number;
  y0: number;
  /** Metres to a pixel. */
  mpp: number;
  /** The picture's sides, pixels. */
  w: number;
  h: number;
  /** Pixels to a css pixel: what is as broad on the screen at any scale (a pen's line) is told in these. */
  u: number;
}

export interface Standing {
  /** Where its foot is, pixels down the picture; what lies flat is under all that stands. */
  y: number;
  draw(): void;
}

/** What lies flat is drawn before whatever stands. */
export const FLAT_Y = -1e9;

/** Sets one drawing of the pack down on the map: `heightM` metres tall, its foot at a point. What is too small to see, or out of the picture, is left out. */
export function setDown(ctx: Ctx, win: Window, art: Art, standing: Standing[], role: string, variant: number, x: number, y: number, heightM: number) {
  const r = art.roles.get(role);
  if (!r) return;
  const tall = heightM / win.mpp;
  if (tall < 2 * win.u) return;
  const X = (x - win.x0) / win.mpp;
  const Y = (y - win.y0) / win.mpp;
  const v = r.variants[variant % r.variants.length];
  const across = tall * (v?.aspect ?? 1);
  if (Y - tall * r.foot > win.h || Y + tall * (1 - r.foot) < 0 || X + across / 2 < 0 || X - across / 2 > win.w) return;
  standing.push({
    y: r.flat ? FLAT_Y : Y,
    draw: () => {
      const d = pick(art, role, variant, tall);
      if (d) ctx.drawImage(d.img, X - across / 2, Y - tall * r.foot, across, tall);
    },
  });
}
