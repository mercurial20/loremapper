import type { LabelFont } from '../types';
import type { LabelLook } from './types';

/** How each look of a drawn name is written, unless the name has its own font, slant or capitals: its font, weight, slant and capitals, and how far apart its letters are (heights of them). */
export const LOOKS: Record<LabelLook, { family: LabelFont; weight: number; italic: boolean; caps: boolean; gap: number }> = {
  land: { family: 'display', weight: 500, italic: false, caps: true, gap: 0.22 },
  water: { family: 'serif', weight: 500, italic: true, caps: false, gap: 0.1 },
  place: { family: 'serif', weight: 600, italic: false, caps: false, gap: 0.01 },
  note: { family: 'script', weight: 400, italic: true, caps: false, gap: 0.01 },
};
