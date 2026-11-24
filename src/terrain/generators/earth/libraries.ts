import type { GeneratorServices } from '../contract';
import { parseEarth, setEarth } from '../../gen/earth';
import { parseLandLibrary, setLandLibrary } from '../../gen/realLand';

/**
 * The Earth generator's two files, read once and given to its engine: the whole Earth in small
 * (relief/earth.bin: by it the pieces that fit a map are found) and a library of real land
 * (relief/land.bin: the relief of land the Earth's pieces do not cover). Without one of them the
 * engine makes that land by its own rules. Returns: wait for them (asked any number of times).
 */
export function earthLibraries(services: GeneratorServices): () => Promise<void> {
  let reading: Promise<void> | null = null;
  const read = () =>
    Promise.all([
      services.asset('relief/land.bin').then(async (file) => {
        if (file) setLandLibrary(await parseLandLibrary(file));
      }),
      services.asset('relief/earth.bin').then(async (file) => {
        if (file) setEarth(await parseEarth(file));
      }),
    ]).then(
      () => {},
      () => {},
    );
  return () => (reading ??= read());
}
