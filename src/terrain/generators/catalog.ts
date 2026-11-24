import { GENERATOR_IDS, type GeneratorId, type GeneratorInfo } from './contract';
import { earthInfo } from './earth/facts';
import { proceduralInfo } from './procedural/facts';

/*
 * The generators there are, as the app may know them without loading one: their names, what is
 * said of each, which is on trial. (Only each generator's facts are read here: its engine is
 * loaded in the worker, when a world is asked of it. See load.ts.)
 */

const INFO: Record<GeneratorId, GeneratorInfo> = { earth: earthInfo, procedural: proceduralInfo };

/** The generators the map maker may choose from, in the order they are offered. */
export const GENERATORS: readonly GeneratorInfo[] = GENERATOR_IDS.map((id) => INFO[id]);

/** The generator a world is made by unless another is chosen. */
export const DEFAULT_GENERATOR: GeneratorId = GENERATOR_IDS[0];

export const generatorInfo = (id: GeneratorId): GeneratorInfo => INFO[id];
