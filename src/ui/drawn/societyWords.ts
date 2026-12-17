import { W_ } from '../../i18n/drawn';
import type { Era, Role, Resource, RoadUse, CrossingKind } from '../../terrain/drawn/society';

export const ERA: Record<Era, string> = {
  wild: W_('Wilderness'),
  early: W_('Early settlements'),
  antique: W_('Antiquity'),
  medieval: W_('Middle Ages'),
  imperial: W_('Empire'),
  maritime: W_('Maritime powers'),
  pastoral: W_('Nomadic steppe'),
  industrial: W_('Industrial age'),
  modern: W_('Modern world'),
  aftermath: W_('After the fall'),
};

export const ROLE: Record<Role, string> = {
  capital: W_('Capital'),
  market: W_('Market town'),
  seaport: W_('Seaport'),
  riverport: W_('River port'),
  crossing: W_('River crossing'),
  citadel: W_('Stronghold'),
  mining: W_('Mining settlement'),
  craft: W_('Craft centre'),
  sacred: W_('Sacred site'),
  farming: W_('Rural settlement'),
  oasis: W_('Oasis'),
  caravan: W_('Caravan stop'),
  frontier: W_('Border town'),
  pass: W_('Mountain pass'),
};

export const RESOURCE: Record<Resource, string> = {
  fish: W_('Fishing'),
  grain: W_('Grain'),
  timber: W_('Timber'),
  ore: W_('Ore'),
  herds: W_('Herding'),
  water: W_('Fresh water'),
};

export const ROADUSE: Record<RoadUse, string> = {
  imperial: W_('Imperial highway'),
  royal: W_('Main highway'),
  trade: W_('Trade road'),
  regional: W_('Regional road'),
  local: W_('Country road'),
  forest: W_('Forest path'),
  mountain: W_('Mountain road'),
  caravan: W_('Caravan route'),
  shipping: W_('Sea lane'),
  navigation: W_('River navigation'),
};

export const CROSSINGKIND: Record<CrossingKind, string> = {
  ford: W_('Ford'),
  timber: W_('Wooden bridge'),
  stone: W_('Stone bridge'),
  pontoon: W_('Pontoon bridge'),
  ferry: W_('Ferry'),
  boat: W_('Boat crossing'),
  suspension: W_('Suspension bridge'),
  monumental: W_('Long-span bridge'),
};
