import { N_ } from '../i18n/mark';

/**
 * A region of the real Earth the app has a map of, ready made: its file and its picture lie in
 * public/real-world (see scripts/build-real-world.mjs), fetched when they are wanted.
 */
export interface RealRegion {
  id: string;
  name: string;
  /** One line for the card. */
  tagline: string;
  widthKm: number;
  heightKm: number;
  /** The file's size, MB. */
  megabytes: number;
}

export const REAL_REGIONS: RealRegion[] = [
  { id: 'europe', name: N_('Europe'), tagline: N_('From Iceland to the Urals: the Alps, the Danube and the Volga'), widthKm: 5600, heightKm: 4200, megabytes: 7.8 },
  { id: 'mediterranean', name: N_('The Mediterranean'), tagline: N_('From Gibraltar to the Nile, with the Alps and the Atlas'), widthKm: 4400, heightKm: 2200, megabytes: 5.1 },
  { id: 'caucasus', name: N_('The Caucasus'), tagline: N_('Elbrus, Ararat and Kazbek between the Black Sea and the Caspian'), widthKm: 1200, heightKm: 900, megabytes: 5.7 },
  { id: 'levant', name: N_('The Levant'), tagline: N_('From the Nile to the Euphrates, with Cyprus and the Dead Sea'), widthKm: 1600, heightKm: 1200, megabytes: 5.6 },
  { id: 'central-asia', name: N_('Central Asia'), tagline: N_('Steppes and deserts from the Caspian to the Tian Shan and the Pamirs'), widthKm: 3000, heightKm: 2250, megabytes: 7.6 },
  { id: 'cis', name: N_('Russia and the CIS'), tagline: N_('From the Carpathians to Chukotka: the Volga, the Urals, Siberia and Baikal'), widthKm: 9400, heightKm: 5875, megabytes: 6.7 },
  { id: 'india', name: N_('India and the Himalaya'), tagline: N_('Everest, K2 and the Ganges, down to Sri Lanka'), widthKm: 3600, heightKm: 3600, megabytes: 7.3 },
  { id: 'east-asia', name: N_('East Asia'), tagline: N_('China, Korea and Japan, with Tibet and the Gobi'), widthKm: 6000, heightKm: 4500, megabytes: 8.5 },
  { id: 'southeast-asia', name: N_('Southeast Asia'), tagline: N_('Indochina and the islands from Sumatra to New Guinea'), widthKm: 5600, heightKm: 4200, megabytes: 6.5 },
  { id: 'oceania', name: N_('Australia and Oceania'), tagline: N_('Australia, New Guinea and New Zealand'), widthKm: 7400, heightKm: 5550, megabytes: 6.2 },
  { id: 'africa', name: N_('Africa'), tagline: N_('The whole continent, from the Atlas to the Cape of Good Hope'), widthKm: 8300, heightKm: 8300, megabytes: 6.4 },
  { id: 'north-america', name: N_('North America'), tagline: N_('From Alaska to Mexico, with the Rockies and the Great Lakes'), widthKm: 9600, heightKm: 7200, megabytes: 7.0 },
  { id: 'central-america', name: N_('Central America and the Caribbean'), tagline: N_('From Mexico to the Orinoco, with the islands of the Caribbean Sea'), widthKm: 4600, heightKm: 2875, megabytes: 4.7 },
  { id: 'south-america', name: N_('South America'), tagline: N_('The Andes and the Amazon, down to Cape Horn'), widthKm: 5900, heightKm: 7867, megabytes: 7.2 },
];
