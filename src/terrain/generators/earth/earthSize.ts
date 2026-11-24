import type { GenParams } from './engine/generator';

/**
 * A flat map from this size up to this, km across, has its land laid of whole pieces of the real
 * Earth where the Earth can be read (see `generateOnEarth` in generator.ts). Up to: a piece is
 * three quarters of the map across, and a piece much greater than this is a country anyone knows
 * on a map of the world.
 */
export const EARTH_KM_FROM = 80;
export const EARTH_KM_TO = 1000;

/** Is a map of these settings of the kind whose land is laid of pieces of the real Earth? */
export function earthSized(p: GenParams): boolean {
  const flatKm = p.flat?.cellKm ? Math.max(p.W, p.H) * p.flat.cellKm : 0;
  const whole = !p.region || p.type === 'continents' || p.type === 'pangaea';
  // (a meteorite's crater is the generator's own to build: that preset's land stays its own)
  return whole && !p.sketch && !p.surface && !p.plan && p.template !== 'crater' && flatKm >= EARTH_KM_FROM && flatKm <= EARTH_KM_TO;
}
