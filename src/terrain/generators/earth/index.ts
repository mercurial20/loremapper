import type { GeneratorFactory } from '../contract';
import { generateOnEarth } from './engine/generator';
import { previewImage } from './engine/preview';
import { earthLibraries } from './libraries';
import { earthParams } from './request';
import { tileSource } from './tileSource';

/*
 * The Earth generator: a map's land laid of whole pieces of the real Earth, found to fit the map
 * and sewn together (flat maps of a region's size, while the Earth can be read over the net);
 * any other land by the engine's own rules. On trial.
 *
 *   index.ts       the generator as the contract has it (this file)
 *   request.ts     a world request in its engine's terms
 *   libraries.ts   the files of the Earth it reads, once
 *   tileSource.ts  the Earth's relief over the net, tile by tile
 *   facts.ts       what the dialog says of it
 *   earthSize.ts   which maps are made at their true size on the Earth
 *   engine/        the engine itself: generator.ts runs its stages, the rest are its parts
 *
 * What the engine shares with the editor (the grid, the flow of water, the climate, a drawn
 * layout, a built-in world's sketch) stays in terrain/gen/.
 */
export const createEarthGenerator: GeneratorFactory = (services) => {
  const libraries = earthLibraries(services);
  const fetchTile = tileSource(services);
  return {
    async generate(request, progress) {
      await libraries();
      const params = earthParams(request);
      // (this engine makes every flat map at its true size)
      return { ...(await generateOnEarth(params, progress, fetchTile)), trueSize: !!params.flat };
    },
    async picture(request) {
      await libraries();
      const params = earthParams(request);
      const world = await generateOnEarth(params, () => {}, fetchTile);
      return { image: previewImage(world, params.W), w: params.W, h: params.H };
    },
  };
};
