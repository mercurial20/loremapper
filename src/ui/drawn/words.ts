import { formatLength } from '../../core/units';
import { session } from '../../editor/drawn/session';
import { W_, useSay } from '../../i18n/drawn';
import type { LabelLook } from '../../model/drawn/types';
import type { SettlementKind } from '../../model/steads';
import type { Culture } from '../../model/styles';
import { useDrawn } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
/*
 * What the things of a drawn map are called in its panels.
 */

/** A length on the map for so many css pixels of the screen, in the display units. */
export function useOnMap() {
  const mpp = useDrawn((s) => s.mpp);
  const units = useEditor((s) => s.units);
  return (px: number) => formatLength((px * mpp) / 1000, units);
}

/** What the drawings of the pack are called. */
export function useArtName() {
  const say = useSay();
  return (id: string) => (id.startsWith('user:') ? (session.assets.get(id.slice(5))?.name ?? '') : say(ART_NAMES[id] ?? id));
}

const ART_NAMES: Record<string, string> = {
  mountain: W_('Mountains'),
  peak: W_('Snowy peaks'),
  hill: W_('Hills'),
  volcano: W_('Volcano'),
  rock: W_('Rocks'),
  conifer: W_('Fir'),
  'conifer-snow': W_('Fir in snow'),
  'conifer-autumn': W_('Larch in autumn'),
  broadleaf: W_('Broadleaf tree'),
  'broadleaf-dark': W_('Oak'),
  'broadleaf-autumn': W_('Tree in autumn'),
  palm: W_('Palm'),
  dead: W_('Dead tree'),
  bush: W_('Bush'),
  'bush-dry': W_('Dry bush'),
  cactus: W_('Cactus'),
  grass: W_('Grass'),
  'grass-dry': W_('Dry grass'),
  reed: W_('Reeds'),
  village: W_('Village'),
  town: W_('Town'),
  capital: W_('Capital'),
  castle: W_('Castle'),
  fort: W_('Fort'),
  monastery: W_('Monastery'),
  farm: W_('Farm'),
  port: W_('Port'),
  ruins: W_('Ruins'),
  camp: W_('Camp'),
  tower: W_('Tower'),
  watch: W_('Watchtower'),
  lighthouse: W_('Lighthouse'),
  windmill: W_('Windmill'),
  mine: W_('Mine'),
  stones: W_('Standing stones'),
  ship: W_('Ship'),
  serpent: W_('Sea serpent'),
  compass: W_('Compass rose'),
  battle: W_('Battle'),
  anchor: W_('Anchorage'),
};

/** The kinds of settlements, their sizes and whose they are. */
export function usePlaceWords() {
  const say = useSay();
  return {
    kinds: [
      { value: 'town', label: say('Town') },
      { value: 'village', label: say('Village') },
      { value: 'castle', label: say('Castle') },
      { value: 'fort', label: say('Fort') },
      { value: 'monastery', label: say('Monastery') },
      { value: 'farm', label: say('Farm') },
      { value: 'camp', label: say('Camp') },
    ] as { value: SettlementKind; label: string }[],
    sizes: [
      { value: 'town', label: say('Town') },
      { value: 'city', label: say('City') },
      { value: 'metropolis', label: say('Metropolis') },
    ] as { value: 'town' | 'city' | 'metropolis'; label: string }[],
    cultures: [
      { value: 'west', label: say('Temperate lands') },
      { value: 'desert', label: say('Desert people') },
      { value: 'highland', label: say('Highlanders') },
      { value: 'coast', label: say('Warm coast') },
      { value: 'nomad', label: say('Nomads') },
    ] as { value: Culture; label: string }[],
  };
}

/** The looks a name may have. */
export function useLooks() {
  const say = useSay();
  return [
    { value: 'land', label: say('Land') },
    { value: 'water', label: say('Water') },
    { value: 'place', label: say('Place') },
    { value: 'note', label: say('Note') },
  ] as { value: LabelLook; label: string }[];
}
