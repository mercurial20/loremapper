import type { TFunction } from 'i18next';
import type { TownSize } from '../model/town';
import type { Tempo, TownHistory } from '../model/townHistory';

/*
 * A town's history (see model/townHistory.ts) told in a few sentences, as its place's card tells
 * it: how it began, what it lived by, how fast it grew into each stage, and what each stage it
 * outgrew left of its wall.
 */

/** How it began: grown out of a village, or founded as a town at once, and by whom. */
function began(h: TownHistory, t: TFunction): string {
  if (h.founded === 'village') return t('It grew out of a village.');
  switch (h.cause) {
    case 'trade':
      return t('It was founded as a town at once, by merchants on a trade road.');
    case 'harbour':
      return t('It was founded as a town at once, by a harbour.');
    case 'mines':
      return t('It was founded as a town at once, over mines.');
    case 'fields':
      return t('It was founded as a town at once, on good ploughland.');
    default:
      return t('It was founded as a town at once, by a lord.');
  }
}

/** What it lived by. */
function livedBy(h: TownHistory, t: TFunction): string {
  switch (h.cause) {
    case 'trade':
      return t('It grew rich by trade.');
    case 'harbour':
      return t('It grew rich by its harbour.');
    case 'mines':
      return t('It grew rich by its mines.');
    case 'fields':
      return t('It lived by its fields.');
    default:
      return t('It grew by its lord’s will.');
  }
}

const tempoWord = (tempo: Tempo, t: TFunction): string =>
  tempo === 'slow' ? t('slowly') : tempo === 'steady' ? t('step by step') : tempo === 'fast' ? t('fast') : t('within a generation');

/** How fast it grew into each stage: the first a sentence's start, the rest after it. */
function grew(h: TownHistory, t: TFunction): string {
  const first: Record<TownSize, string> = { town: t('It became a market town {tempo}'), city: t('It became a city {tempo}'), metropolis: t('It became a great city {tempo}') };
  const then: Record<TownSize, string> = { town: t('then a market town {tempo}'), city: t('then a city {tempo}'), metropolis: t('then a great city {tempo}') };
  // (a town founded at once did not grow into its first stage: it was laid out as it)
  const steps = h.founded === 'planted' ? h.steps.slice(1) : h.steps;
  if (!steps.length) return '';
  return steps.map((s, k) => (k ? then[s.to] : first[s.to]).replace('{tempo}', tempoWord(s.tempo, t))).join(', ') + '.';
}

/** What each stage it outgrew left of its wall. */
function walls(h: TownHistory, t: TFunction): string[] {
  const out: string[] = [];
  for (let k = 0; k + 1 < h.steps.length; k++) {
    const stage = h.steps[k].to as 'town' | 'city';
    const wall = h.walls.find((w) => w.stage === stage)?.wall;
    const leapt = h.steps[k + 1].tempo === 'leap';
    if (stage === 'town')
      out.push(wall === 'standing' ? t('The wall of its market town days stands within it.') : wall === 'razed' ? t('The wall of its market town days was pulled down: a broad street runs where it stood, a gate of it left here and there.') : leapt ? t('It outgrew the market town too fast to wall it.') : t('It was not walled as a market town.'));
    else out.push(wall === 'standing' ? t('The wall of its city days stands within it.') : wall === 'razed' ? t('The wall of its city days was pulled down: a broad street runs where it stood, a gate of it left here and there.') : leapt ? t('It outgrew the city too fast to wall it.') : t('It was not walled as a city.'));
  }
  return out;
}

/** A town's history in sentences, in order. */
export function historyText(h: TownHistory, t: TFunction): string[] {
  // (a town founded at once was founded by what it lived by: told once)
  return [began(h, t), h.founded === 'village' ? livedBy(h, t) : '', grew(h, t), ...walls(h, t)].filter(Boolean);
}
