import type { DrawnStyle } from './styles';

/*
 * The drawings and textures a tile is painted with, as a worker holds them. A drawing is kept at
 * several sizes, so a tree is as crisp at twenty pixels as a mountain at five hundred. Only the
 * small ones are sent at first; a greater one is asked for when it is first needed.
 */

export interface ArtVariant {
  /** Width by height. */
  aspect: number;
  /** Sizes by height in pixels, least first. */
  mips: { h: number; img: ImageBitmap }[];
  /** The greatest size there is to be had. */
  most: number;
}

export interface ArtRole {
  /** Where its foot is, as a share of its height. */
  foot: number;
  /** It lies on the sheet and does not stand: placed by its middle. */
  flat: boolean;
  /** A land form: nothing grows through it. */
  land: boolean;
  variants: ArtVariant[];
}

export interface Texture {
  size: number;
  /** Red, green and blue, row by row. */
  px: Uint8ClampedArray;
}

export interface Art {
  roles: Map<string, ArtRole>;
  textures: Map<string, Texture>;
  /** What was wanted greater than it is at hand: `role|variant|height`. */
  wanted: Set<string>;
}

/** The sizes drawings are kept at. */
export const MIPS = [24, 48, 96, 192, 384, 768];
/** Up to this size they are sent at once. */
export const MIPS_AT_ONCE = 96;

/** The drawing of a role's variant for a height in pixels; what is missing is noted as wanted. */
export function pick(art: Art, role: string, variant: number, h: number): { img: ImageBitmap; aspect: number; role: ArtRole } | null {
  const r = art.roles.get(role);
  if (!r?.variants.length) return null;
  const n = r.variants.length;
  const i = ((variant % n) + n) % n;
  const v = r.variants[i];
  if (!v.mips.length) return null;
  const ask = Math.min(v.most, MIPS.find((m) => m >= h * 0.8) ?? MIPS[MIPS.length - 1]);
  const at = v.mips.find((m) => m.h >= ask) ?? v.mips[v.mips.length - 1];
  if (at.h < ask) art.wanted.add(`${role}|${i}|${ask}`);
  return { img: at.img, aspect: v.aspect, role: r };
}

/** A drawing's pixels in a style's colours. */
export function colour(data: Uint8ClampedArray, a: DrawnStyle['art']) {
  if (a.saturate === 1 && a.light === 1 && !a.amount) return;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const m = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    for (let c = 0; c < 3; c++) {
      const v = (m + (data[i + c] - m) * a.saturate) * a.light;
      data[i + c] = v + (a.tint[c] - v) * a.amount * (1 - m / 300);
    }
  }
}
