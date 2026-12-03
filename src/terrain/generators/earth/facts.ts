import { N_ } from '../../../i18n/mark';
import { earthSized } from './earthSize';
import type { GeneratorInfo, Realism, WorldRequest } from '../contract';
import { earthParams } from './request';

/** How long the engine's own rules take at each realism on a flat map of 4096 × 2048 cells, seconds (measured). */
const SECONDS: Record<Realism, number> = { easy: 19, medium: 22, high: 28, ultra: 33 };

/** Is the map asked for one whose land is laid of pieces of the real Earth? */
const laidOfEarth = (request: WorldRequest) => earthSized(earthParams(request));

/** What the dialog says of the Earth generator. */
export const earthInfo: GeneratorInfo = {
  id: 'earth',
  name: N_('Real land'),
  about: N_('The land is laid of pieces of the real Earth, found to fit the map and sewn together. On trial: for maps of 80 to 1000 km, with the net; any other map it makes by rules of its own.'),
  alpha: true,
  mountainAge: true,
  // (land laid of the Earth is read as it is: no realism to choose)
  realism: (request) =>
    laidOfEarth(request)
      ? { applies: false, title: N_('Real land'), note: N_('The land is laid of real places of the Earth, found to fit this map and sewn together; its relief is read over the net while the map is made. Without the net the land is drawn by rules instead.') }
      : { applies: true },
  // (offered where the land would be laid of the Earth: elsewhere it has only rules of its own to give)
  offer: (request) => (laidOfEarth(request) ? N_('New: this map can be laid of pieces of the real Earth: real coasts, ranges and valleys, found to fit it and sewn together. Needs the net.') : null),
  seconds: (request) => {
    const { map, choices } = request;
    const cells = map.W * map.H;
    // (laid of the Earth: by the map's cells, whatever the realism. Else most of the time goes on
    // grids of one size whatever the map's detail, a fifth of it grows with the map's cells; a
    // globe, whose fine valleys are not carved, takes half. Measured.)
    return laidOfEarth(request) ? 13 + (3.3 * cells) / 1e6 : SECONDS[choices.realism] * (0.79 + (0.21 * cells) / (4096 * 2048)) * (map.flat ? 1 : 0.5);
  },
};
