import { session } from '../../editor/drawn/session';
import { W_, useSay } from '../../i18n/drawn';
import type { BorderDash, LabelLook, PlaceWish } from '../../model/drawn/types';
import type { SettlementKind } from '../../model/steads';
import type { Culture, Faith } from '../../model/styles';
import { useDrawn, type Pick } from '../../store/drawn';

/*
 * What the things of a drawn map are called in its panels.
 */

/** What the drawings of the pack are called. */
export function useArtName() {
  const say = useSay();
  return (id: string) => (id.startsWith('user:') ? (session.assets.get(id.slice(5))?.name ?? '') : say(ART_NAMES[id] ?? id));
}

export const ART_NAMES: Record<string, string> = {
  'fishing-village': W_('Fishing village'),
  'mountain-village': W_('Mountain village'),
  'oasis-city': W_('Oasis city'),
  'nomad-camp': W_('Nomad encampment'),
  'northern-village': W_('Northern village'),
  'mountain-fort': W_('Mountain fortress'),
  citadel: W_('Citadel'),
  'cliff-temple': W_('Cliff temple'),
  'flooded-ruins': W_('Flooded ruins'),
  'mage-academy': W_('Academy of magic'),
  'tree-city': W_('Elven tree city'),
  'underground-city': W_('Underground city'),
  bamboo: W_('Bamboo'),
  maple: W_('Maple'),
  chestnut: W_('Chestnut'),
  saxaul: W_('Saxaul'),
  juniper: W_('Juniper'),
  agave: W_('Agave'),
  'tree-fern': W_('Giant fern'),
  'lantern-tree': W_('Glowing tree'),
  mesa: W_('Mesa'),
  'rock-arch': W_('Rock arch'),
  glacier: W_('Glacier'),
  cave: W_('Cave entrance'),
  canyon: W_('Canyon'),
  sinkhole: W_('Sinkhole'),
  'ice-spire': W_('Ice spire'),
  'floating-island': W_('Floating island'),
  lantern: W_('Street lantern'),
  'shop-sign': W_('Shop sign'),
  bench: W_('Bench'),
  trough: W_('Water trough'),
  signpost: W_('Signpost'),
  awning: W_('Awning'),
  'fishing-net': W_('Fishing net'),
  'coil-rope': W_('Coil of rope'),
  bollard: W_('Bollard'),
  buoy: W_('Buoy'),
  gangplank: W_('Gangplank'),
  horse: W_('Horse'),
  donkey: W_('Donkey'),
  goat: W_('Goat'),
  dog: W_('Dog'),
  geese: W_('Geese'),
  longship: W_('Longship'),
  galley: W_('Galley'),
  junk: W_('Junk'),
  dhow: W_('Dhow'),
  dragon: W_('Dragon'),
  kraken: W_('Kraken'),
  whale: W_('Whale'),
  griffin: W_('Griffin'),
  'shield-sun': W_('Sun shield'),
  'shield-moon': W_('Moon shield'),
  'shield-pine': W_('Pine shield'),
  'shield-crown': W_('Crown shield'),
  scroll: W_('Scroll'),
  ribbon: W_('Ribbon'),
  cartouche: W_('Cartouche'),
  tablet: W_('Tablet'),
  mountain: W_('Mountains'),
  peak: W_('Snowy peaks'),
  hill: W_('Hills'),
  volcano: W_('Volcano'),
  rock: W_('Rocks'),
  'rock-dark': W_('Dark rocks'),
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
  pine: W_('Pine'),
  birch: W_('Birch'),
  'birch-autumn': W_('Birch in autumn'),
  cypress: W_('Cypress'),
  olive: W_('Olive tree'),
  acacia: W_('Acacia'),
  baobab: W_('Baobab'),
  jungle: W_('Jungle tree'),
  mangrove: W_('Mangrove'),
  willow: W_('Willow'),
  blossom: W_('Blossoming tree'),
  charred: W_('Charred tree'),
  toadstool: W_('Giant mushroom'),
  crystal: W_('Crystals'),
  'crystal-rose': W_('Rose crystals'),
  crag: W_('Cliff'),
  'crag-basalt': W_('Black cliff'),
  stack: W_('Sea stack'),
  dune: W_('Dune'),
  geyser: W_('Geyser'),
  crater: W_('Crater'),
  'crater-lake': W_('Crater with a lake'),
  'crater-lava': W_('Crater with lava'),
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
  tuft: W_('Tuft of grass'),
  flower: W_('Flowers'),
  fern: W_('Fern'),
  mushroom: W_('Mushrooms'),
  leaves: W_('Fallen leaves'),
  lily: W_('Water lilies'),
  pebble: W_('Pebbles'),
  crack: W_('Cracked earth'),
  ripple: W_('Ripples on sand'),
  drift: W_('Snowdrift'),
  puddle: W_('Puddle'),
  wave: W_('Waves'),
  shell: W_('Shell'),
  bone: W_('Bones'),
  stump: W_('Tree stump'),
  log: W_('Log'),
  barrel: W_('Barrels'),
  crate: W_('Crates'),
  woodpile: W_('Woodpile'),
  cart: W_('Cart'),
  stall: W_('Market stall'),
  hay: W_('Haystack'),
  sheaf: W_('Sheaf'),
  wheat: W_('Wheat'),
  cabbage: W_('Cabbage'),
  vine: W_('Vine'),
  hive: W_('Beehive'),
  grave: W_('Gravestone'),
  well: W_('Well'),
  cow: W_('Cow'),
  sheep: W_('Sheep'),
  boat: W_('Boat'),
  'tuft-dry': W_('Dry tuft'),
};

/** The kinds of settlements, their sizes and whose they are. */
export function usePlaceWords() {
  const say = useSay();
  return {
    kinds: [
      { value: 'town', label: say('Permanent town') },
      { value: 'village', label: say('Village') },
      { value: 'aul', label: say('Aul') },
      { value: 'orda', label: say('Khan’s court') },
      { value: 'castle', label: say('Castle') },
      { value: 'fort', label: say('Fort') },
      { value: 'monastery', label: say('Monastery') },
      { value: 'farm', label: say('Farm') },
      { value: 'camp', label: say('Camp') },
    ] as { value: SettlementKind; label: string }[],
    sizes: [
      { value: 'town', label: say('Market town, about 400 buildings') },
      { value: 'city', label: say('City, about 1000') },
      { value: 'metropolis', label: say('Great city, 2000 and more') },
    ] as { value: 'town' | 'city' | 'metropolis'; label: string }[],
    forms: {
      town: [
        { value: 'auto', label: say('As its land suggests') },
        { value: 'market', label: say('Streets from a market square') },
        { value: 'street', label: say('Along a highway') },
        { value: 'grid', label: say('A grid') },
        { value: 'bridge', label: say('By a bridge, on both banks') },
        { value: 'harbour', label: say('By a harbour') },
      ],
      village: [
        { value: 'auto', label: say('As its land suggests') },
        { value: 'street', label: say('One street') },
        { value: 'cluster', label: say('Huddled together') },
        { value: 'green', label: say('Round a green') },
        { value: 'row', label: say('A loose row') },
        { value: 'waterside', label: say('Along the water') },
        { value: 'banks', label: say('On both banks') },
        { value: 'hamlets', label: say('Several hamlets') },
      ],
    } as Record<'town' | 'village', { value: PlaceWish['form']; label: string }[]>,
    walls: [
      { value: 'auto', label: say('Walls by terrain') },
      { value: 'yes', label: say('With walls') },
      { value: 'no', label: say('Without walls') },
    ] as { value: PlaceWish['walls']; label: string }[],
    faiths: [
      { value: 'auto', label: say('By its people') },
      { value: 'church', label: say('Church') },
      { value: 'mosque', label: say('Mosque') },
      { value: 'temple', label: say('Temple of the old gods') },
      { value: 'sky', label: say('The open sky') },
    ] as { value: Faith | 'auto'; label: string }[],
    cultures: [
      { value: 'auto', label: say('By its land') },
      { value: 'west', label: say('Temperate lands') },
      { value: 'desert', label: say('Desert people') },
      { value: 'highland', label: say('Highlanders') },
      { value: 'coast', label: say('Warm coast') },
      { value: 'nomad', label: say('Steppe peoples') },
      { value: 'north', label: say('Northern lands') },
      { value: 'slavic', label: say('Slavic lands') },
      { value: 'east', label: say('East Asia') },
    ] as { value: Culture | 'auto'; label: string }[],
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

/** Colours offered for realms, their borders and routes. */
export const REALM_COLORS = ['#8c2f24', '#2f5d8c', '#3f7a45', '#8a6a1f', '#6a3d82', '#33312e'];

/** The looks of a border. */
export function useDashes() {
  const say = useSay();
  return [
    { value: 'mixed', label: say('Dash and dot') },
    { value: 'solid', label: say('Solid') },
    { value: 'dots', label: say('Dots') },
  ] as { value: BorderDash; label: string }[];
}

/** What a thing of the map is called: its own name, or what it is. */
export function useThingName() {
  const say = useSay();
  const art = useArtName();
  const doc = useDrawn((s) => s.doc);
  return (p: Pick): string => {
    if (!doc) return '';
    if (p.kind === 'place') return doc.places[p.id]?.name ?? '';
    if (p.kind === 'label') return doc.labels[p.id]?.text ?? '';
    if (p.kind === 'stamp') return art(doc.stamps[p.id]?.art ?? '');
    const l = doc.lines[p.id];
    if (!l) return '';
    return l.name || (l.closed && l.kind === 'border' ? say('A realm with no name') : { river: say('River'), road: say('Road'), border: say('Border'), route: say('Route'), slope: say('Slope') }[l.kind]);
  };
}
