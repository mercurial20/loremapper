import type { GeneratorFactory } from '../contract';
import { generate, previewImage } from './release/generator';
import { madeAtTrueSize, releaseParams } from './request';

/*
 * The procedural generator: land raised by rules (plates, rivers, rain), as the release has it.
 *
 *   release/     the release's generator, file for file as it was released (only the paths of its
 *                imports are other): not to be edited. release.test.ts holds it to the release's
 *                own worlds, to the bit.
 *   request.ts   a world request in the release's terms, as the release's editor made them
 *   facts.ts     what the dialog says of it
 *   index.ts     the generator as the contract has it (this file)
 *
 * It needs nothing from outside itself: no files, no net.
 */
export const createProceduralGenerator: GeneratorFactory = () => ({
  async generate(request, progress) {
    return { ...generate(releaseParams(request), progress), trueSize: madeAtTrueSize(request) };
  },
  async picture(request) {
    const params = releaseParams(request);
    return { image: previewImage(generate(params), params.W), w: params.W, h: params.H };
  },
});
