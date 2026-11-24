import { N_ } from '../../../i18n/mark';
import type { GeneratorInfo, Realism } from '../contract';

/** How long the release's generator takes at each realism on a map of 4096 × 2048 cells, seconds (the release's own figures; the time goes by the map's cells). */
const SECONDS: Record<Realism, number> = { easy: 3, medium: 3.5, high: 4.5, ultra: 9 };

/** What the dialog says of the procedural generator. */
export const proceduralInfo: GeneratorInfo = {
  id: 'procedural',
  name: N_('Procedural'),
  about: N_('The land is raised by rules: plates lift it, rivers and rain wear it. The generator of the release, as it was.'),
  alpha: false,
  mountainAge: false,
  realism: () => ({ applies: true }),
  seconds: ({ choices, map }) => (SECONDS[choices.realism] * map.W * map.H) / (4096 * 2048),
};
