import { N_ } from '../i18n/mark';

/** The sizes a river is offered at, by its true width (m), on both kinds of map (ui/panels/RiverWidth.tsx). */
export const RIVER_SIZES = [
  { m: 5, label: N_('Brook') },
  { m: 30, label: N_('Small river') },
  { m: 150, label: N_('River') },
  { m: 600, label: N_('Large river') },
  { m: 2000, label: N_('Great river') },
];

/** The offered size nearest to a width, as the eye compares widths: by their ratio. */
export const nearestRiverSize = (m: number) => RIVER_SIZES.reduce((a, b) => (Math.abs(Math.log(b.m / m)) < Math.abs(Math.log(a.m / m)) ? b : a)).m;
