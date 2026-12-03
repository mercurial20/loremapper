import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { worldRequest, type GenerateOptions } from '../../../editor/generation/request';
import { DEFAULT_GENERATOR, GENERATORS, generatorInfo } from '../../../terrain/generators/catalog';
import type { Realism } from '../../../terrain/generators/contract';
import { seedNumber } from './seeds';

/**
 * What the chosen generator says of the map asked for: whether the realism chosen tells on it,
 * and how long the map will take at each realism (in the map maker's words: "≈ 20 s"); and what
 * the other generators offer it.
 */
export function useGeneratorSays(chosen: Omit<GenerateOptions, 'seed'>, seed: string) {
  const { t } = useTranslation();
  const info = generatorInfo(chosen.generator ?? DEFAULT_GENERATOR);
  const asked = useMemo(() => worldRequest({ ...chosen, seed: seedNumber(seed) }), [chosen, seed]);
  const timeAt = (level: Realism) => {
    const seconds = info.seconds({ ...asked, choices: { ...asked.choices, realism: level } });
    return seconds < 60 ? t('≈ {n} s', { n: Math.max(1, Math.round(seconds)) }) : t('≈ {n} min', { n: Math.round(seconds / 60) });
  };
  // (what the generators not chosen offer this map)
  const offers = GENERATORS.flatMap((g) => {
    const note = g.id === info.id ? null : (g.offer?.(asked) ?? null);
    return note ? [{ generator: g, note }] : [];
  });
  return { info, byRealism: info.realism(asked), timeAt, offers };
}

export type GeneratorSays = ReturnType<typeof useGeneratorSays>;
