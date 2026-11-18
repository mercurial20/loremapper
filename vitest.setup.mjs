// Tests generate maps as the app generates them: with the library of real relief, which the app's
// worker loads over the network (without it the generator falls back on a formula for the land's
// fine relief).
import { readFileSync } from 'node:fs';
import { parseReliefLibrary, setReliefLibrary } from './src/terrain/reliefDetail.ts';

const file = readFileSync(new URL('./public/relief/library.bin', import.meta.url));
setReliefLibrary(parseReliefLibrary(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)));
