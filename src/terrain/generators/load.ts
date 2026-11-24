import type { GeneratorFactory, GeneratorId, GeneratorServices, WorldGenerator } from './contract';

/** Where each generator's code is: read only when that generator is first asked for. */
const FACTORIES: Record<GeneratorId, () => Promise<GeneratorFactory>> = {
  earth: () => import('./earth').then((m) => m.createEarthGenerator),
  procedural: () => import('./procedural').then((m) => m.createProceduralGenerator),
};

/** A generator by its id, made with the services it is to work with. */
export async function loadGenerator(id: GeneratorId, services: GeneratorServices): Promise<WorldGenerator> {
  const create = await FACTORIES[id]();
  return create(services);
}
