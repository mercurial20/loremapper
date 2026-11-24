import { useMemo, useState } from 'react';
import type { PlanetSettings } from '../../../core/planet';
import { SMALL_MAP_KM, type GenerateOptions } from '../../../editor/generation/request';
import { defaultWindFrom } from '../../../terrain/gen/climate';
import { DEFAULT_GENERATOR } from '../../../terrain/generators/catalog';
import type { GeneratorId, Realism, RiverAmount } from '../../../terrain/generators/contract';
import { presetOf, type Preset } from './presets';
import { randomSeed, seedNumber } from './seeds';

/** Everything the map maker sets in the Generate dialog. */
export interface WorldSettings {
  presetId: string;
  generator: GeneratorId;
  realism: Realism;
  seed: string;
  /** The share of the map (or of the view) that is to be land. */
  land: number;
  mountains: number;
  ranges: number;
  /** The mountains' age: in the middle (0), as the world's plates left them. */
  age: number;
  /** Hills, 0 … 1: the middle is land as on Earth. */
  hills: number;
  warmth: number;
  wetness: number;
  /** Flat maps: where the prevailing wind blows from, degrees; null until set: it follows the climate belt. */
  windFrom: number | null;
  windStrength: number;
  windHumidity: number;
  windTemp: number;
  rivers: RiverAmount;
  biomes: boolean;
  settlements: boolean;
  /** Flat maps: the climate belt, as a latitude (the value of one of CLIMATE_ZONES). */
  climateLat: string;
}

/** The map the dialog is opened on, as far as its choices go by it. */
export interface MapKind {
  flat: boolean;
  /** A small flat map: a region at its true size, with kinds of land of its own. */
  small: boolean;
  /** The land a world is given unless a preset says otherwise: a big flat map's as on Earth, a planet's own setting. */
  defaultLand: number;
}

export function mapKind(planet: PlanetSettings | undefined): MapKind {
  const flat = planet?.mapType === 'flat';
  const small = flat && !!planet && Math.max(planet.gridWidth, planet.gridHeight) * (planet.cellKm ?? 1) < SMALL_MAP_KM;
  return { flat, small, defaultLand: flat && !small ? 0.3 : (planet?.landFraction ?? 0.29) };
}

function firstSettings(map: MapKind): WorldSettings {
  const presetId = map.small ? 'part' : 'continents';
  return {
    presetId,
    generator: DEFAULT_GENERATOR,
    realism: 'medium',
    seed: randomSeed(),
    land: presetOf(presetId).land ?? map.defaultLand,
    // (a region's highest peaks as an average range's, a few km; a whole world's, its highest range's)
    mountains: map.small ? 0.4 : 0.75,
    ranges: 0.5,
    age: 0,
    hills: 0.5,
    warmth: 0,
    wetness: 0,
    windFrom: null,
    windStrength: 0.5,
    windHumidity: 0,
    windTemp: 0,
    rivers: 'normal',
    biomes: true,
    settlements: false,
    climateLat: '45',
  };
}

/** The "Hills" setting as the generators take it: its middle is land as on Earth (0.35). */
const roughness = (hills: number) => (hills < 0.5 ? hills * 0.7 : 0.35 + (hills - 0.5) * 1.3);

/**
 * The Generate dialog's choices: what is set, how to set it, and what it comes to as a world
 * asked of a generator.
 */
export function useWorldChoices(planet: PlanetSettings | undefined) {
  const map = mapKind(planet);
  const [settings, setSettings] = useState<WorldSettings>(() => firstSettings(map));
  const set = <K extends keyof WorldSettings>(key: K, value: WorldSettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const preset = presetOf(settings.presetId);
  const s = settings;

  const choosePreset = (p: Preset) => {
    // every visit to a waterless planet is a new one
    const seed = p.surface ? randomSeed() : null;
    setSettings((old) => ({ ...old, presetId: p.id, land: p.land ?? map.defaultLand, seed: seed ?? old.seed }));
  };

  const rough = roughness(s.hills);
  const windFrom = s.windFrom ?? defaultWindFrom(Number(s.climateLat));
  const wind = useMemo(() => (map.flat ? { fromDeg: windFrom, strength: s.windStrength, humidity: s.windHumidity, temp: s.windTemp } : undefined), [map.flat, windFrom, s.windStrength, s.windHumidity, s.windTemp]);

  // the land itself: what a preview shows as well as the map
  const shape = useMemo(
    () => ({ type: preset.type, template: preset.template, landFraction: s.land, mountains: s.mountains, ranges: s.ranges, mountainAge: s.age, roughness: rough, warmth: s.warmth, wetness: s.wetness, biomes: s.biomes, climateLat: Number(s.climateLat), surface: preset.surface, wind }),
    [preset, s.land, s.mountains, s.ranges, s.age, rough, s.warmth, s.wetness, s.biomes, s.climateLat, wind],
  );
  // everything chosen but the seed (the dialog also shows the same choices by other seeds)
  const chosen = useMemo<Omit<GenerateOptions, 'seed'>>(
    () => ({ ...shape, generator: s.generator, realism: s.realism, rivers: s.rivers, settlements: s.settlements, region: preset.view ? 'view' : 'world' }),
    [shape, s.generator, s.realism, s.rivers, s.settlements, preset.view],
  );
  // the live preview: exactly this seed and this land, as the quickest small world (rivers and
  // erosion are added when the map is made); none for land added in view
  const previewOptions = useMemo<GenerateOptions | null>(
    () => (preset.view ? null : { ...shape, generator: s.generator, realism: 'easy', seed: seedNumber(s.seed), rivers: 'none', settlements: false, region: 'world' }),
    [shape, preset.view, s.generator, s.seed],
  );
  const options = (seed: string): GenerateOptions => ({ ...chosen, seed: seedNumber(seed) });

  return { map, settings, set, preset, choosePreset, windFrom, chosen, options, previewOptions };
}

export type WorldChoices = ReturnType<typeof useWorldChoices>;
